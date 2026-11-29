import assert from "node:assert/strict";
import test from "node:test";
import { criarLogin, ENVIOS_POR_HORA, ipDoPedido, ORIGEM_POR_HORA, TENTATIVAS_DO_CODIGO, type LoginStore } from "../admin/login-core.ts";
import { assinarSessao, chaveDaCentral, hashDaOrigem, hashDoCodigo, hashDoNonce, lerSessao, VALIDADE_S } from "../admin/sessao-cookie.ts";

// D335/D337: login próprio da central (código por e-mail + cookie assinado; o segundo fator, passkey, está em admin-passkey.test.ts). Tudo puro: nenhum teste toca banco, rede ou Next.

const ENV = { SESSION_SECRET: "s".repeat(48) };

test("chaves por uso são diferentes entre si e exigem SESSION_SECRET de 32+ caracteres", () => {
  const [a, b] = (["cookie", "codigo"] as const).map((u) => chaveDaCentral(ENV, u).toString("hex"));
  assert.ok(a !== b);
  for (const s of [undefined, "", "curto", "x".repeat(31)]) assert.throws(() => chaveDaCentral({ SESSION_SECRET: s }, "cookie"), /SESSION_SECRET/);
});

test("cookie de sessão: ida e volta nos dois níveis; vencido, adulterado, de outro segredo ou malformado = null", () => {
  const t = 1_700_000_000_000;
  for (const nivel of [1, 2] as const) {
    const { valor, maxAgeS } = assinarSessao(ENV, "a@exemplo.org", nivel, t);
    assert.equal(maxAgeS, VALIDADE_S[nivel]);
    assert.deepEqual(lerSessao(ENV, valor, t + 1000), { email: "a@exemplo.org", nivel, iat: t / 1000 });
    assert.equal(lerSessao(ENV, valor, t + maxAgeS * 1000), null, "no instante do vencimento já não vale");
    assert.ok(lerSessao(ENV, valor, t + maxAgeS * 1000 - 1000));
    assert.equal(lerSessao({ SESSION_SECRET: "t".repeat(48) }, valor, t), null, "outro segredo");
    const [corpo, sig] = valor.split(".");
    assert.equal(lerSessao(ENV, `${corpo}.${sig.slice(0, -1)}${sig.endsWith("A") ? "B" : "A"}`, t), null, "assinatura adulterada");
    assert.equal(lerSessao(ENV, `${corpo}x.${sig}`, t), null, "corpo adulterado");
    assert.equal(lerSessao(ENV, `${valor}.x`, t), null, "terceira parte");
  }
  for (const v of [undefined, "", ".", "a.", ".b", "a.b", "x".repeat(2000)]) assert.equal(lerSessao(ENV, v, t), null, String(v).slice(0, 12));
});

test("cookie de sessão: nível 1 não vira nível 2 trocando o corpo, e validade maior que a do nível é recusada mesmo com assinatura certa", async () => {
  const t = 1_700_000_000_000;
  const { createHmac } = await import("node:crypto");
  const forjar = (obj: Record<string, unknown>): string => {
    const corpo = Buffer.from(JSON.stringify(obj)).toString("base64url");
    return `${corpo}.${createHmac("sha256", chaveDaCentral(ENV, "cookie")).update(corpo).digest("base64url")}`;
  };
  const iat = t / 1000;
  assert.ok(lerSessao(ENV, forjar({ e: "a@exemplo.org", n: 2, iat, exp: iat + VALIDADE_S[2] }), t), "controle: o forjador com a chave certa produz cookie válido");
  assert.equal(lerSessao(ENV, forjar({ e: "a@exemplo.org", n: 1, iat, exp: iat + VALIDADE_S[2] }), t), null, "nível 1 com validade de nível 2");
  assert.equal(lerSessao(ENV, forjar({ e: "a@exemplo.org", n: 3, iat, exp: iat + 900 }), t), null, "nível desconhecido");
  assert.equal(lerSessao(ENV, forjar({ e: "A@exemplo.org", n: 2, iat, exp: iat + VALIDADE_S[2] }), t), null, "e-mail com maiúscula");
  assert.equal(lerSessao(ENV, forjar({ e: "sem-arroba", n: 2, iat, exp: iat + VALIDADE_S[2] }), t), null);
  assert.equal(lerSessao(ENV, forjar({ e: "a@exemplo.org", n: 2, iat: iat + 3600, exp: iat + 3600 + VALIDADE_S[2] }), t), null, "emitido no futuro");
  // a chave do cookie não é a do código: um hash de código nunca serve de assinatura
  const corpo = Buffer.from(JSON.stringify({ e: "a@exemplo.org", n: 2, iat, exp: iat + VALIDADE_S[2] })).toString("base64url");
  assert.equal(lerSessao(ENV, `${corpo}.${createHmac("sha256", chaveDaCentral(ENV, "codigo")).update(corpo).digest("base64url")}`, t), null);
});

// ---- núcleo, com persistência em memória que imita as regras atômicas do banco (login-store.ts)
function memoria() {
  const codigos = new Map<string, { hash: string; nonceHash: string; expiraMs: number; tentativas: number; envios: number[] }>();
  const origens: { origemHash: string; t: number }[] = [];
  const store: LoginStore = {
    async emitirCodigo(email, hash, nonceHash, agora, origemHash) {
      const c = codigos.get(email);
      const envios = (c?.envios ?? []).filter((t) => t > agora - 3600_000);
      if (envios.length >= ENVIOS_POR_HORA) return false;
      if (origens.filter((o) => o.origemHash === origemHash && o.t > agora - 3600_000).length >= ORIGEM_POR_HORA) return false;
      origens.push({ origemHash, t: agora });
      codigos.set(email, { hash, nonceHash, expiraMs: agora + 600_000, tentativas: 0, envios: [...envios, agora] });
      return true;
    },
    async tentarCodigo(email, nonceHash) {
      const c = codigos.get(email);
      if (!c || c.nonceHash !== nonceHash || c.tentativas >= TENTATIVAS_DO_CODIGO) return null;
      c.tentativas++;
      return { hash: c.hash, expiraMs: c.expiraMs };
    },
    async consumirCodigo(email, hash, agora) {
      const c = codigos.get(email);
      if (!c || c.hash !== hash || c.hash === "") return false;
      Object.assign(c, { hash: "", expiraMs: agora });
      return true;
    },
  };
  return { store, codigos, origens };
}

function montar() {
  const m = memoria();
  const relogio = { t: 1_700_000_000_000 };
  const caixa: { para: string; codigo: string }[] = [];
  let falhaDeEmail = false;
  const login = criarLogin({
    store: m.store,
    env: ENV,
    agora: () => relogio.t,
    enviarEmail: async (para, codigo) => {
      if (falhaDeEmail) return false;
      caixa.push({ para, codigo });
      return true;
    },
  });
  return { ...m, login, relogio, caixa, falharEmail: (v: boolean) => void (falhaDeEmail = v) };
}
const A = "admin@exemplo.org";
const N = "a".repeat(32); // nonce do navegador que pediu o código
const N2 = "b".repeat(32); // outro navegador
const IP = "203.0.113.7"; // origem do pedido nos testes

test("código de e-mail: o banco guarda só o hash; certo entra uma vez; errado, vencido e reusado não entram", async () => {
  const s = montar();
  assert.equal(await s.login.enviarCodigo(A, N, IP), true);
  const { codigo } = s.caixa[0];
  assert.match(codigo, /^\d{6}$/);
  assert.equal(s.codigos.get(A)!.hash, hashDoCodigo(ENV, A, N, codigo));
  assert.equal(s.codigos.get(A)!.nonceHash, hashDoNonce(ENV, N));
  assert.ok(!JSON.stringify([...s.codigos]).includes(N), "o banco não guarda o nonce");
  assert.ok(!JSON.stringify([...s.codigos]).includes(codigo));
  assert.equal(await s.login.verificarCodigo(A, N, codigo === "000000" ? "000001" : "000000"), "invalido");
  assert.equal(await s.login.verificarCodigo("outro@exemplo.org", N, codigo), "invalido", "o código é do e-mail que o pediu");
  assert.equal(await s.login.verificarCodigo(A, N, codigo), "ok");
  assert.equal(await s.login.verificarCodigo(A, N, codigo), "invalido", "reuso");
  assert.equal(await s.login.verificarCodigo(A, N, ""), "invalido", "código consumido tem hash vazio: vazio não casa");

  assert.equal(await s.login.enviarCodigo(A, N, IP), true);
  s.relogio.t += 10 * 60_000;
  assert.equal(await s.login.verificarCodigo(A, N, s.caixa[1].codigo), "invalido", "vencido aos 10 min");
});

test("código de e-mail: 5 tentativas por código (a sexta não entra nem com o código certo) e 3 envios por hora", async () => {
  const s = montar();
  await s.login.enviarCodigo(A, N, IP);
  const certo = s.caixa[0].codigo;
  const errado = certo === "111111" ? "222222" : "111111";
  for (let i = 0; i < TENTATIVAS_DO_CODIGO; i++) assert.equal(await s.login.verificarCodigo(A, N, errado), "invalido");
  assert.equal(await s.login.verificarCodigo(A, N, certo), "invalido", "tentativas gastas");

  // o envio acima já gastou 1 do orçamento da origem: restam 2; o terceiro além dele é recusado, MESMO com folga no e-mail
  assert.equal(await s.login.enviarCodigo(A, N, IP), true);
  assert.equal(await s.login.enviarCodigo(A, N, IP), true);
  assert.equal(await s.login.enviarCodigo(A, N, IP), false, "quarto envio da mesma origem na hora");
  assert.equal(s.caixa.length, ORIGEM_POR_HORA);
  s.relogio.t += 3600_000 + 1;
  assert.equal(await s.login.enviarCodigo(A, N, IP), true);

  s.falharEmail(true);
  assert.equal(await s.login.enviarCodigo("b@exemplo.org", N, IP), false, "falha do e-mail = false");
});

test("código de e-mail: sem o nonce de quem pediu, nem o código certo entra, e a tentativa de terceiro não gasta as do admin", async () => {
  const s = montar();
  await s.login.enviarCodigo(A, N, IP);
  const certo = s.caixa[0].codigo;
  for (let i = 0; i < 50; i++) assert.equal(await s.login.verificarCodigo(A, N2, certo), "invalido", "outro navegador, com o código certo");
  assert.equal(s.codigos.get(A)!.tentativas, 0, "cinquenta tentativas de terceiro não contaram");
  assert.equal(await s.login.verificarCodigo(A, "", certo), "invalido");
  assert.equal(await s.login.verificarCodigo(A, N, certo), "ok", "quem pediu ainda entra");
});

test("código de e-mail: se outro pedido consumiu ou trocou o código entre conferir e consumir, não entra (uso único sob concorrência)", async () => {
  const s = montar();
  await s.login.enviarCodigo(A, N, IP);
  const certo = s.caixa[0].codigo;
  const original = s.store.consumirCodigo.bind(s.store);
  let primeira = true;
  s.store.consumirCodigo = async (email, hash, agora) => {
    if (primeira) {
      primeira = false;
      await original(email, hash, agora); // a outra requisição chegou antes
    }
    return original(email, hash, agora);
  };
  assert.equal(await s.login.verificarCodigo(A, N, certo), "invalido");
});

test("M12: uma origem sozinha não esgota o orçamento do e-mail do admin; são precisas ao menos duas, e o limite por e-mail continua valendo", async () => {
  assert.ok(ORIGEM_POR_HORA < ENVIOS_POR_HORA, "a origem precisa esgotar antes do e-mail");
  const s = montar();
  for (let i = 0; i < ORIGEM_POR_HORA; i++) assert.equal(await s.login.enviarCodigo(A, N, "198.51.100.1"), true, "atacante gasta o orçamento da origem dele");
  assert.equal(await s.login.enviarCodigo(A, N, "198.51.100.1"), false, "a origem do atacante acabou");
  assert.equal(await s.login.enviarCodigo(A, N2, "203.0.113.50"), true, "o admin, de outra origem, ainda consegue o código");
  // o atacante com várias origens esgota o e-mail (limite declarado): 6 envios no total
  assert.equal(await s.login.enviarCodigo(A, N, "198.51.100.2"), true);
  assert.equal(await s.login.enviarCodigo(A, N, "198.51.100.2"), true);
  assert.equal(await s.login.enviarCodigo(A, N, "198.51.100.3"), false, "sétimo envio: o e-mail esgotou");
  assert.equal(s.caixa.length, ENVIOS_POR_HORA);
});

test("origem: só o hash chega ao banco (nunca o IP), e a chave é própria da origem", () => {
  const h = hashDaOrigem(ENV, "203.0.113.7");
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.ok(!h.includes("203.0.113.7"));
  assert.equal(h, hashDaOrigem(ENV, "203.0.113.7"));
  assert.notEqual(h, hashDaOrigem(ENV, "203.0.113.8"));
  assert.equal(hashDaOrigem(ENV, ""), hashDaOrigem(ENV, "  "), "sem IP legível: um balde só");
  assert.notEqual(h, hashDoNonce(ENV, "203.0.113.7"), "não coincide com o hash de outro uso");
});

test("ipDoPedido: cabeçalho da borda primeiro, primeiro item da lista, e lixo vira balde vazio", () => {
  const h = (o: Record<string, string>) => ({ get: (n: string) => o[n] ?? null });
  assert.equal(ipDoPedido(h({ "x-vercel-forwarded-for": "203.0.113.7", "x-forwarded-for": "10.0.0.1" })), "203.0.113.7");
  assert.equal(ipDoPedido(h({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" })), "203.0.113.7");
  assert.equal(ipDoPedido(h({ "x-real-ip": "2001:db8::1" })), "2001:db8::1");
  assert.equal(ipDoPedido(h({})), "");
  assert.equal(ipDoPedido(h({ "x-forwarded-for": "<script>" })), "");
});
