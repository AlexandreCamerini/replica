import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { isoCBOR } from "@simplewebauthn/server/helpers";
import { ORIGEM, RP_ID } from "../admin/passkey-core.ts";

// Autenticador WebAuthn de SOFTWARE para as provas da passkey da central (D337): P-256, atestação `none`, chave COSE, assinatura DER sobre authData || sha256(clientDataJSON).
// Usado por admin-passkey.test.ts e por e2e-admin/login-http.mjs. Não é teste (o glob do test:unit é *.test.ts).

const b64u = (b: Uint8Array | Buffer): string => Buffer.from(b).toString("base64url");
const sha256 = (b: Uint8Array | string): Buffer => createHash("sha256").update(b).digest();

export function autenticador(opts: { contador?: number; uv?: boolean } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const credId = randomBytes(32);
  let contador = opts.contador ?? 0;
  const flagsBase = 0x01 | (opts.uv === false ? 0 : 0x04); // UP | UV
  const cose = isoCBOR.encode(new Map<number, number | Uint8Array>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]));
  const authData = (flags: number, comCredencial: boolean, rpId = RP_ID): Buffer => {
    const cnt = Buffer.alloc(4);
    cnt.writeUInt32BE(contador);
    const partes = [sha256(rpId), Buffer.from([flags | (comCredencial ? 0x40 : 0)]), cnt];
    if (comCredencial) {
      const len = Buffer.alloc(2);
      len.writeUInt16BE(credId.length);
      partes.push(Buffer.alloc(16), len, credId, Buffer.from(cose));
    }
    return Buffer.concat(partes);
  };
  const clientData = (type: string, challenge: string, origin: string): Buffer => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    credId: b64u(credId),
    cadastrar(challenge: string, origin = ORIGEM) {
      const cd = clientData("webauthn.create", challenge, origin);
      const att = isoCBOR.encode(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData(flagsBase, true)]]) as never);
      return { id: b64u(credId), rawId: b64u(credId), type: "public-key" as const, clientExtensionResults: {}, response: { clientDataJSON: b64u(cd), attestationObject: b64u(att), transports: ["internal", "hybrid", "lixo"] as never } };
    },
    entrar(challenge: string, o: { origin?: string; avancar?: number; chave?: KeyObject; rpId?: string } = {}) {
      contador += o.avancar ?? 0;
      const cd = clientData("webauthn.get", challenge, o.origin ?? ORIGEM);
      const ad = authData(flagsBase, false, o.rpId);
      const assinatura = sign("sha256", Buffer.concat([ad, sha256(cd)]), o.chave ?? privateKey);
      return { id: b64u(credId), rawId: b64u(credId), type: "public-key" as const, clientExtensionResults: {}, response: { clientDataJSON: b64u(cd), authenticatorData: b64u(ad), signature: b64u(assinatura) } };
    },
  };
}
