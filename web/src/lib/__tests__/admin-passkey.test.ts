import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { criarPasskeys, DESAFIO_VALE_MS, ORIGEM, type Passkey, type PasskeyStore, type TipoDesafio } from "../admin/passkey-core.ts";
import { hashDoNonce } from "../admin/sessao-cookie.ts";
import { autenticador } from "./apoio-passkey.ts";

// D337: segundo fator da central por passkey. Autenticador de SOFTWARE (P-256, `fmt: none`, chave COSE, assinatura DER sobre authData || sha256(clientDataJSON))
// contra a verificação real da @simplewebauthn/server. Persistência em memória com as mesmas regras do banco (0159): desafio de uso único, uma passkey por e-mail,
// contador condicional. Nada toca banco, rede ou Next.

const ENV = { SESSION_SECRET: "s".repeat(48) };
const A = "admin@exemplo.org";
const N = "a".repeat(32);
const N2 = "b".repeat(32);
const b64u = (b: Uint8Array | Buffer): string => Buffer.from(b).toString("base64url");

// ------------------------------------------------------------------ persistência em memória (regras da 0159)
function memoria() {
  const passkeys = new Map<string, Passkey>();
  const desafios = new Map<string, { nonceHash: string; desafio: string; tipo: TipoDesafio; expiraMs: number }>();
  const janela = new Set<string>([A]); // janela de cadastro armada pelo dono (adm_admins.passkey_cadastro_ate)
  const store: PasskeyStore = {
    async passkey(email) {
      const p = passkeys.get(email);
      return p ? { ...p } : null;
    },
    async gravarDesafio(email, nonceHash, desafio, tipo, expiraMs) {
      desafios.set(email, { nonceHash, desafio, tipo, expiraMs });
    },
    async consumirDesafio(email, nonceHash, tipo, agora) {
      const d = desafios.get(email);
      if (!d || d.nonceHash !== nonceHash || d.tipo !== tipo || d.desafio === "" || d.expiraMs <= agora) return null;
      const antigo = d.desafio;
      d.desafio = "";
      return antigo;
    },
    async cadastroAberto(email) {
      return janela.has(email);
    },
    async gravarPasskey(email, p) {
      if (passkeys.has(email)) return false;
      passkeys.set(email, { ...p });
      return true;
    },
    async usarPasskey(credentialId, lido, novo) {
      for (const p of passkeys.values()) {
        if (p.credentialId !== credentialId) continue;
        if (p.counter !== lido || !(novo > lido || (novo === 0 && lido === 0))) return false; // condicional + gatilho
        p.counter = novo;
        return true;
      }
      return false;
    },
  };
  return { store, passkeys, desafios, janela };
}

function montar(admins = new Set([A])) {
  const m = memoria();
  const relogio = { t: 1_700_000_000_000 };
  const pk = criarPasskeys({ store: m.store, env: ENV, agora: () => relogio.t, adminAtivo: async (e) => admins.has(e) });
  return { ...m, pk, relogio, admins };
}
async function cadastrado(contador = 0) {
  const x = montar();
  const aut = autenticador({ contador });
  const o = await x.pk.opcoes(A, N);
  assert.equal(o.tipo, "cadastro");
  if (o.tipo !== "cadastro") throw new Error();
  assert.equal(await x.pk.concluirCadastro(A, N, aut.cadastrar(o.opcoes.challenge)), "ok");
  return { ...x, aut };
}
async function desafioDeEntrada(x: Awaited<ReturnType<typeof cadastrado>>, nonce = N): Promise<string> {
  const o = await x.pk.opcoes(A, nonce);
  assert.equal(o.tipo, "entrada");
  if (o.tipo !== "entrada") throw new Error();
  return o.opcoes.challenge;
}

// ------------------------------------------------------------------ testes

test("opções: RP ID e userVerification exigidos; cadastro sem passkey, entrada com a passkey gravada; desafio no banco com o hash do nonce, 5 min", async () => {
  const x = montar();
  const o = await x.pk.opcoes(A, N);
  assert.equal(o.tipo, "cadastro");
  if (o.tipo !== "cadastro") return;
  assert.equal(o.opcoes.rp.id, "admin.segueovoto.com.br");
  assert.equal(o.opcoes.authenticatorSelection?.userVerification, "required");
  assert.ok(!JSON.stringify(o.opcoes.user).includes("@") || o.opcoes.user.name === A, "o userID não é o e-mail");
  const d = x.desafios.get(A);
  assert.deepEqual([d?.desafio, d?.tipo, d?.nonceHash, d?.expiraMs], [o.opcoes.challenge, "cadastro", hashDoNonce(ENV, N), x.relogio.t + DESAFIO_VALE_MS]);
  assert.equal(ORIGEM, "https://admin.segueovoto.com.br");
});

test("cadastro: autenticador real (P-256, fmt none) grava a passkey; transportes desconhecidos são descartados; não se cadastra uma segunda", async () => {
  const x = await cadastrado();
  const p = x.passkeys.get(A);
  assert.equal(p?.credentialId, x.aut.credId);
  assert.deepEqual(p?.transports, ["hybrid", "internal"]);
  const o = await x.pk.opcoes(A, N);
  assert.equal(o.tipo, "entrada", "com passkey, as opções são de entrada");
  // forçar um desafio de cadastro com passkey já gravada: recusa
  await x.store.gravarDesafio(A, hashDoNonce(ENV, N), "Q".repeat(43), "cadastro", x.relogio.t + 60_000);
  assert.equal(await x.pk.concluirCadastro(A, N, autenticador().cadastrar("Q".repeat(43))), "ja_tem");
});

test("entrada: a assinatura certa entra uma vez; o MESMO desafio reenviado é recusado (uso único)", async () => {
  const x = await cadastrado();
  const ch = await desafioDeEntrada(x);
  const resp = x.aut.entrar(ch);
  assert.equal(await x.pk.concluirEntrada(A, N, resp), "ok");
  assert.equal(await x.pk.concluirEntrada(A, N, resp), "invalido", "challenge reutilizado");
  assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar(ch)), "invalido", "nova assinatura sobre o desafio já usado");
});

test("desafio: de outro navegador (nonce), vencido, de outro tipo ou que o servidor não emitiu = recusado; a falha também queima o desafio", async () => {
  const x = await cadastrado();
  let ch = await desafioDeEntrada(x);
  assert.equal(await x.pk.concluirEntrada(A, N2, x.aut.entrar(ch)), "invalido", "nonce de outro navegador");
  assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar(ch)), "ok", "o desafio continua valendo para quem pediu");
  ch = await desafioDeEntrada(x);
  x.relogio.t += DESAFIO_VALE_MS;
  assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar(ch)), "invalido", "vencido");
  assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar("Z".repeat(43))), "invalido", "desafio inventado");
  ch = await desafioDeEntrada(x);
  assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar(ch, { origin: "https://evil.example" })), "invalido");
  assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar(ch)), "invalido", "a tentativa recusada queimou o desafio");
});

test("origem errada, RP ID errado, chave errada, outra credencial ou sem UV: recusado", async () => {
  const x = await cadastrado();
  for (const origin of ["https://www.segueovoto.com.br", "https://segueovoto-admin.vercel.app", "http://admin.segueovoto.com.br", "https://admin.segueovoto.com.br:8443"]) {
    assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar(await desafioDeEntrada(x), { origin })), "invalido", origin);
  }
  assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar(await desafioDeEntrada(x), { rpId: "segueovoto.com.br" })), "invalido", "RP ID");
  const outra = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
  assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar(await desafioDeEntrada(x), { chave: outra })), "invalido", "assinatura de outra chave");
  const intruso = autenticador();
  assert.equal(await x.pk.concluirEntrada(A, N, intruso.entrar(await desafioDeEntrada(x))), "invalido", "outra credencial");
  // cadastro com origem errada também não grava
  const y = montar();
  const o = await y.pk.opcoes(A, N);
  if (o.tipo !== "cadastro") throw new Error();
  assert.equal(await y.pk.concluirCadastro(A, N, autenticador().cadastrar(o.opcoes.challenge, "https://evil.example")), "invalido");
  assert.equal(y.passkeys.size, 0);
  // sem verificação do usuário (UV) não cadastra
  const o2 = await y.pk.opcoes(A, N);
  if (o2.tipo !== "cadastro") throw new Error();
  assert.equal(await y.pk.concluirCadastro(A, N, autenticador({ uv: false }).cadastrar(o2.opcoes.challenge)), "invalido");
});

test("contador: tem de subir; igual ou menor é recusado; 0 -> 0 (passkey sincronizada) é aceito", async () => {
  const x = await cadastrado(5);
  assert.equal(x.passkeys.get(A)?.counter, 5);
  assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar(await desafioDeEntrada(x))), "invalido", "contador que não sobe (5 -> 5)");
  assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar(await desafioDeEntrada(x), { avancar: 1 })), "ok", "5 -> 6");
  assert.equal(x.passkeys.get(A)?.counter, 6);
  assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar(await desafioDeEntrada(x), { avancar: -2 })), "invalido", "contador que desce (clone)");
  const z = await cadastrado(0);
  assert.equal(await z.pk.concluirEntrada(A, N, z.aut.entrar(await desafioDeEntrada(z))), "ok", "0 -> 0");
  assert.equal(await z.pk.concluirEntrada(A, N, z.aut.entrar(await desafioDeEntrada(z))), "ok", "0 -> 0 de novo");
});

test("contador: duas entradas simultâneas com respostas válidas: a gravação condicional deixa passar só uma", async () => {
  const x = await cadastrado(1);
  const ch1 = await desafioDeEntrada(x, N);
  const r1 = x.aut.entrar(ch1, { avancar: 1 });
  // o store vê o contador mudar entre a leitura e a gravação
  const original = x.store.usarPasskey.bind(x.store);
  x.store.usarPasskey = async (id, lido, novo, t) => {
    x.passkeys.get(A)!.counter = 9;
    return original(id, lido, novo, t);
  };
  assert.equal(await x.pk.concluirEntrada(A, N, r1), "invalido");
});

test("não admin: sem opções e sem conclusão (quem chama responde 404); admin desativado no meio também cai", async () => {
  const x = await cadastrado();
  assert.deepEqual(await x.pk.opcoes("ninguem@exemplo.org", N), { tipo: "nao_admin" });
  const ch = await desafioDeEntrada(x);
  x.admins.delete(A);
  assert.equal(await x.pk.opcoes(A, N).then((o) => o.tipo), "nao_admin");
  assert.equal(await x.pk.concluirEntrada(A, N, x.aut.entrar(ch, { avancar: 1 })), "nao_admin");
  assert.equal(await x.pk.concluirCadastro(A, N, autenticador().cadastrar(ch)), "nao_admin");
});

test("resposta malformada não lança: vira 'invalido'", async () => {
  const x = await cadastrado();
  for (const r of [{}, { response: {} }, { response: { clientDataJSON: "@@@" } }, { id: 1, response: { clientDataJSON: b64u(Buffer.from("{}")) } }]) {
    assert.equal(await x.pk.concluirEntrada(A, N, r as never), "invalido");
    assert.equal(await x.pk.concluirCadastro(A, N, r as never), "invalido");
  }
});

test("janela de cadastro: sem a janela armada pelo dono não há opções de cadastro nem conclusão (quem só tem o e-mail não cadastra); a entrada não depende dela", async () => {
  const x = montar();
  x.janela.clear();
  assert.deepEqual(await x.pk.opcoes(A, N), { tipo: "fechado" });
  // desafio de cadastro ainda pendente quando a janela fecha: a conclusão é recusada (e o desafio é queimado)
  x.janela.add(A);
  const o = await x.pk.opcoes(A, N);
  if (o.tipo !== "cadastro") throw new Error();
  x.janela.clear();
  assert.equal(await x.pk.concluirCadastro(A, N, autenticador().cadastrar(o.opcoes.challenge)), "fechado");
  assert.equal(x.passkeys.size, 0);
  // com passkey, a entrada segue sem janela
  const y = await cadastrado();
  y.janela.clear();
  const ch = await desafioDeEntrada(y);
  assert.equal(await y.pk.concluirEntrada(A, N, y.aut.entrar(ch)), "ok");
});

test("userID aleatório a cada cadastro (não deriva do e-mail; um cadastro novo não sobrescreve a passkey anterior no aparelho)", async () => {
  const [a, b] = [montar(), montar()];
  const [oa, ob] = [await a.pk.opcoes(A, N), await b.pk.opcoes(A, N)];
  if (oa.tipo !== "cadastro" || ob.tipo !== "cadastro") throw new Error();
  assert.notEqual(oa.opcoes.user.id, ob.opcoes.user.id);
});
