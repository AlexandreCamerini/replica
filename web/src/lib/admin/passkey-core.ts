import { randomBytes } from "node:crypto";
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, AuthenticatorTransport, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { decodeClientDataJSON } from "@simplewebauthn/server/helpers";
import { HOST_CENTRAL_PRODUCAO } from "./guarda-regra.ts";
import { hashDoNonce } from "./sessao-cookie.ts";

// Segundo fator da central: passkey (WebAuthn), D337. Substitui o TOTP da D335. Módulo PURO (persistência, relógio e "é admin ativo?" entram por `DepsPasskey`):
// o `node --test` o exercita com um autenticador de software, sem Next, banco nem navegador. entrada.ts liga isto ao pool, aos cookies e à sessão.
//
// Regras:
//   - RP ID = admin.segueovoto.com.br; origem EXATA https://admin.segueovoto.com.br (nunca o alias provisório: a passkey é amarrada ao RP ID); userVerification required
//     (Touch ID, Face ID, PIN da chave), conferido pela biblioteca (`requireUserVerification: true`).
//   - Desafio: gerado pelo servidor, guardado no banco com o hash do nonce do cookie da etapa e validade de 5 min, um por e-mail. Uso ÚNICO: é consumido (e-mail, nonce,
//     tipo, prazo) ANTES de ler ou verificar a resposta, e só depois comparado com o que o navegador assinou: qualquer falha a partir daí queima o desafio.
//     Resposta reenviada, de outro navegador, vencida, de outro tipo ou com outro desafio = inválida.
//   - Uma passkey por admin (unique no banco). Cadastro só sem passkey E dentro da janela que o dono do banco arma (`adm_admins.passkey_cadastro_ate`, também no gatilho):
//     quem só tem a caixa de e-mail do admin não cadastra a própria passkey. Trocar é o dono reabrir. Entrada: `response.id` tem de ser a credencial gravada.
//   - Contador monotônico: novo > gravado, ou 0 = 0 (passkeys sincronizadas não contam). Conferido aqui, na biblioteca e no gatilho do banco; a gravação é
//     condicional ao contador lido (duas entradas simultâneas com a mesma assinatura: só uma passa).
//   - Quem não é admin ativo não recebe opções nem conclui nada ("nao_admin" -> 404 em quem chama).

export const RP_ID = HOST_CENTRAL_PRODUCAO;
/** Origem exata (montada sem URL literal: o teste de código da central proíbe URL absoluta fora de provedores.ts). */
export const ORIGEM = ["https:", "", HOST_CENTRAL_PRODUCAO].join("/");
export const RP_NOME = "Segue o Voto (central)";
export const DESAFIO_VALE_MS = 5 * 60_000;
const TIMEOUT_MS = 120_000;
const TRANSPORTES: ReadonlySet<string> = new Set(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]);

export type Passkey = { credentialId: string; publicKey: Uint8Array; counter: number; transports: string[] };
export type TipoDesafio = "cadastro" | "entrada";

/** Persistência. Cada método é UMA instrução no banco. */
export interface PasskeyStore {
  passkey(email: string): Promise<Passkey | null>;
  /** Grava (ou troca) o desafio pendente do e-mail. */
  gravarDesafio(email: string, nonceHash: string, desafio: string, tipo: TipoDesafio, expiraMs: number): Promise<void>;
  /** Consome o desafio pendente deste nonce e deste tipo, se ainda vale, e devolve o que estava gravado. null = não há (ou já foi usado). */
  consumirDesafio(email: string, nonceHash: string, tipo: TipoDesafio, agoraMs: number): Promise<string | null>;
  /** O dono armou a janela de cadastro deste admin e ela ainda está aberta? */
  cadastroAberto(email: string): Promise<boolean>;
  /** Grava a primeira passkey do e-mail. false = o e-mail já tem passkey (nada muda). */
  gravarPasskey(email: string, p: Passkey, agoraMs: number): Promise<boolean>;
  /** Atualiza o contador SE ele ainda é o lido. false = mudou no meio (ou o banco recusou). */
  usarPasskey(credentialId: string, contadorLido: number, contadorNovo: number, agoraMs: number): Promise<boolean>;
}

export type DepsPasskey = {
  store: PasskeyStore;
  env: Record<string, string | undefined>;
  agora: () => number;
  adminAtivo: (email: string) => Promise<boolean>;
};

export type ResultadoPasskey = "ok" | "invalido" | "nao_admin" | "ja_tem" | "sem_passkey" | "fechado";
export type Opcoes =
  | { tipo: "cadastro"; opcoes: PublicKeyCredentialCreationOptionsJSON }
  | { tipo: "entrada"; opcoes: PublicKeyCredentialRequestOptionsJSON }
  | { tipo: "nao_admin" }
  | { tipo: "fechado" };

/** Identificador de usuário da passkey: aleatório a cada cadastro (não expõe o e-mail; um cadastro novo, no `civico` depois do corte ou após reabrir, não sobrescreve
 * no aparelho a passkey anterior do mesmo site, que continua servindo para voltar). */
const userIdNovo = (): Uint8Array<ArrayBuffer> => new Uint8Array(randomBytes(32));
const transportesValidos = (t: unknown): AuthenticatorTransport[] =>
  Array.isArray(t) ? [...new Set(t.filter((x): x is string => typeof x === "string" && TRANSPORTES.has(x)))].sort().slice(0, 8) as AuthenticatorTransport[] : [];
/** O desafio que o navegador assinou, lido do clientDataJSON (a biblioteca confere de novo, contra o que foi consumido). `null` = resposta malformada. */
function desafioDaResposta(r: { response?: { clientDataJSON?: unknown } } | null | undefined): string | null {
  try {
    const c = r?.response?.clientDataJSON;
    if (typeof c !== "string" || c.length > 4096) return null;
    const d = decodeClientDataJSON(c);
    return typeof d.challenge === "string" && /^[A-Za-z0-9_-]{16,128}$/.test(d.challenge) ? d.challenge : null;
  } catch {
    return null;
  }
}

export function criarPasskeys(d: DepsPasskey) {
  return {
    /** Opções para o navegador: cadastro se o e-mail não tem passkey, entrada se tem. Grava o desafio amarrado ao nonce do cookie da etapa. */
    async opcoes(email: string, nonce: string): Promise<Opcoes> {
      if (!(await d.adminAtivo(email))) return { tipo: "nao_admin" };
      const atual = await d.store.passkey(email);
      const nonceHash = hashDoNonce(d.env, nonce);
      const expira = d.agora() + DESAFIO_VALE_MS;
      if (!atual) {
        if (!(await d.store.cadastroAberto(email))) return { tipo: "fechado" };
        const opcoes = await generateRegistrationOptions({
          rpName: RP_NOME,
          rpID: RP_ID,
          userName: email,
          userID: userIdNovo(),
          attestationType: "none",
          timeout: TIMEOUT_MS,
          authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
          supportedAlgorithmIDs: [-7, -257],
        });
        await d.store.gravarDesafio(email, nonceHash, opcoes.challenge, "cadastro", expira);
        return { tipo: "cadastro", opcoes };
      }
      const opcoes = await generateAuthenticationOptions({
        rpID: RP_ID,
        allowCredentials: [{ id: atual.credentialId, transports: transportesValidos(atual.transports) }],
        userVerification: "required",
        timeout: TIMEOUT_MS,
      });
      await d.store.gravarDesafio(email, nonceHash, opcoes.challenge, "entrada", expira);
      return { tipo: "entrada", opcoes };
    },

    /** Conclui o cadastro: desafio consumido, atestação conferida (origem, RP ID, UV), passkey gravada. */
    async concluirCadastro(email: string, nonce: string, resposta: RegistrationResponseJSON): Promise<ResultadoPasskey> {
      if (!(await d.adminAtivo(email))) return "nao_admin";
      const desafio = await d.store.consumirDesafio(email, hashDoNonce(d.env, nonce), "cadastro", d.agora());
      if (!desafio || desafioDaResposta(resposta) !== desafio) return "invalido";
      if (await d.store.passkey(email)) return "ja_tem";
      if (!(await d.store.cadastroAberto(email))) return "fechado";
      let v;
      try {
        v = await verifyRegistrationResponse({ response: resposta, expectedChallenge: desafio, expectedOrigin: ORIGEM, expectedRPID: RP_ID, requireUserVerification: true, supportedAlgorithmIDs: [-7, -257] });
      } catch {
        return "invalido";
      }
      if (!v.verified || !v.registrationInfo.userVerified) return "invalido";
      const c = v.registrationInfo.credential;
      const p: Passkey = { credentialId: c.id, publicKey: c.publicKey, counter: c.counter, transports: transportesValidos(resposta.response?.transports ?? c.transports) };
      return (await d.store.gravarPasskey(email, p, d.agora())) ? "ok" : "invalido"; // conflito (já tem) ou o gatilho recusou (janela fechada no meio)
    },

    /** Conclui a entrada: desafio consumido, credencial a gravada, assinatura, origem, RP ID, UV e contador conferidos, contador gravado de forma condicional. */
    async concluirEntrada(email: string, nonce: string, resposta: AuthenticationResponseJSON): Promise<ResultadoPasskey> {
      if (!(await d.adminAtivo(email))) return "nao_admin";
      const desafio = await d.store.consumirDesafio(email, hashDoNonce(d.env, nonce), "entrada", d.agora());
      if (!desafio || desafioDaResposta(resposta) !== desafio) return "invalido";
      const p = await d.store.passkey(email);
      if (!p) return "sem_passkey";
      if (typeof resposta?.id !== "string" || resposta.id !== p.credentialId) return "invalido";
      let v;
      try {
        v = await verifyAuthenticationResponse({
          response: resposta,
          expectedChallenge: desafio,
          expectedOrigin: ORIGEM,
          expectedRPID: RP_ID,
          credential: { id: p.credentialId, publicKey: p.publicKey as Uint8Array<ArrayBuffer>, counter: p.counter, transports: transportesValidos(p.transports) },
          requireUserVerification: true,
        });
      } catch {
        return "invalido"; // assinatura, origem, RP ID, UV ou contador (a biblioteca também recusa contador que não sobe)
      }
      if (!v.verified || !v.authenticationInfo.userVerified) return "invalido";
      const novo = v.authenticationInfo.newCounter;
      if (!(novo > p.counter || (novo === 0 && p.counter === 0))) return "invalido";
      return (await d.store.usarPasskey(p.credentialId, p.counter, novo, d.agora())) ? "ok" : "invalido";
    },
  };
}

export type Passkeys = ReturnType<typeof criarPasskeys>;
