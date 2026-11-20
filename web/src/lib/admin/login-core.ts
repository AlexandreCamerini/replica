import { randomInt, timingSafeEqual } from "node:crypto";
import { hashDoCodigo, hashDoNonce } from "./sessao-cookie.ts";

// Núcleo do login próprio da central (D335): código por e-mail, em Postgres. O segundo fator é a passkey (D337, passkey-core.ts; o TOTP saiu). Módulo PURO: persistência, relógio e envio entram por `DepsLogin`,
// para o teste rodar sem Next, banco ou rede. login.ts liga isto ao pool da central, ao e-mail e aos cookies.
// Quem chama já conferiu que o e-mail é de admin ATIVO (entrada.ts): aqui não se decide quem é admin.

export const CODIGO_VALE_MS = 10 * 60_000;
export const ENVIOS_POR_HORA = 3;
export const TENTATIVAS_DO_CODIGO = 5;

/** Persistência. Cada método é UMA operação atômica no banco: nenhum limite depende de ler e depois gravar. */
export interface LoginStore {
  /** Grava o código novo (e o hash do nonce de quem pediu) se o e-mail tem menos de ENVIOS_POR_HORA envios na última hora; false = limite estourado. */
  emitirCodigo(email: string, hash: string, nonceHash: string, agoraMs: number): Promise<boolean>;
  /** Conta uma tentativa e devolve o código, SÓ se o nonce é o de quem pediu. null = não há código para este nonce, ou as tentativas acabaram (quem não tem o nonce não gasta tentativa de ninguém). */
  tentarCodigo(email: string, nonceHash: string): Promise<{ hash: string; expiraMs: number } | null>;
  /** Invalida o código SE ainda for este (uso único também sob concorrência), guardando o histórico de envios. false = outro pedido já o consumiu ou trocou. */
  consumirCodigo(email: string, hash: string, agoraMs: number): Promise<boolean>;
}

export type DepsLogin = {
  store: LoginStore;
  env: Record<string, string | undefined>;
  agora: () => number;
  enviarEmail: (para: string, codigo: string) => Promise<boolean>;
  codigoAleatorio?: () => string;
};

export type ResultadoCodigo = "ok" | "invalido";

const igual = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function criarLogin(d: DepsLogin) {
  return {
    /** Emite e envia o código, amarrado ao nonce do navegador que pediu. `false` = limite por hora ou falha de envio (quem chama responde igual nos dois casos e para quem não é admin). */
    async enviarCodigo(email: string, nonce: string): Promise<boolean> {
      const codigo = (d.codigoAleatorio ?? (() => String(randomInt(0, 1_000_000)).padStart(6, "0")))();
      if (!(await d.store.emitirCodigo(email, hashDoCodigo(d.env, email, nonce, codigo), hashDoNonce(d.env, nonce), d.agora()))) return false;
      return d.enviarEmail(email, codigo);
    },

    /** Confere o código de e-mail. Vencido, errado, gasto, de outro navegador ou sem código: tudo "invalido" (a tela não distingue). */
    async verificarCodigo(email: string, nonce: string, codigo: string): Promise<ResultadoCodigo> {
      const linha = await d.store.tentarCodigo(email, hashDoNonce(d.env, nonce));
      if (linha === null) return "invalido";
      if (linha.expiraMs <= d.agora() || linha.hash === "") return "invalido";
      if (!igual(hashDoCodigo(d.env, email, nonce, codigo), linha.hash)) return "invalido";
      return (await d.store.consumirCodigo(email, linha.hash, d.agora())) ? "ok" : "invalido";
    },
  };
}

export type Login = ReturnType<typeof criarLogin>;
