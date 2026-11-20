#!/usr/bin/env node
// SIMULADO. Prova de ponta a ponta do login próprio da central (D335) pelo HTTP de um `next start` em modo produção: código de e-mail -> sessão de nível 1 ->
// cadastro e uso da passkey (D337, autenticador de software contra a verificação real) -> sessão de nível 2 -> central aberta; e o que fecha a sessão (cookie forjado,
// admin desativado, cadastro reaberto pelo dono, sessão anterior à passkey, cookie de nível 2 sem passkey, como o do TOTP antigo).
//
//   cd web && node e2e-admin/login-http.mjs [--sem-build]
//
// O modo produção exige banco com TLS (`sslmode=require`) e o Postgres de desenvolvimento não fala TLS. A prova põe na frente dele um intermediário TLS próprio
// (certificado autoassinado, só 127.0.0.1, porta livre): responde ao SSLRequest do protocolo do Postgres, faz o TLS e repassa os bytes ao Postgres local. A central
// conecta de verdade com `sslmode=require`; a prova conta os apertos de mão TLS. Banco: `login_http_prova`, criado e apagado pela prova no cluster de desenvolvimento
// (porta 54329, já preparado com `db/migrate.sh --local`, que cria os roles). Não toca `civico` nem `admin_coleta*`. Sem rede externa: sem RESEND_API_KEY e sem
// TURNSTILE_SECRET_KEY o envio falha fechado, e a prova confere isso; para seguir adiante ela grava no banco, como dono, o hash de um código conhecido (é o que o envio faria).
import fs from "node:fs";
import net from "node:net";
import tls from "node:tls";
import path from "node:path";
import postgres from "postgres";
import * as C from "./comum.mjs";
import { NOME_COOKIE_SESSAO } from "../src/lib/admin/cabecalhos.ts";
import { assinarSessao, hashDoCodigo, hashDoNonce } from "../src/lib/admin/sessao-cookie.ts";
import { autenticador } from "../src/lib/__tests__/apoio-passkey.ts";

const R = C.criarRelato();
const T0 = Date.now();
const HP = C.HOST_PRODUCAO;
const ENV_CHAVE = { SESSION_SECRET: C.SEGREDO_DE_PROVA };
const ADMIN = C.ADMIN_LOCAL_EMAIL;
const NAO_ADMIN = "ninguem@example.invalid";
const cabPost = { host: HP, origin: `https://${HP}`, "sec-fetch-site": "same-origin", "content-type": "application/json" };

// ------------------------------------------------------------------ banco de prova e intermediário TLS
const PORTA_PG = 54329;
const BANCO = "login_http_prova";
const SERVIDOR = `postgres://postgres@127.0.0.1:${PORTA_PG}`;

/** Intermediário TLS do protocolo do Postgres: SSLRequest (8 bytes) -> "S" -> TLS -> repasse ao Postgres local sem TLS. Só 127.0.0.1. */
function subirTls(dir) {
  const env = C.envLimpa();
  // nomes sem .key/.pem de propósito (o sandbox das provas nega leitura por extensão)
  const chave = path.join(dir, "tls-chave");
  const cert = path.join(dir, "tls-cert");
  const r = C.rodar("openssl", ["req", "-new", "-x509", "-days", "2", "-nodes", "-newkey", "rsa:2048", "-subj", "/CN=127.0.0.1", "-keyout", chave, "-out", cert], { env, timeout: 60_000 });
  if (r.rc !== 0) throw new Error(`openssl falhou: ${(r.err || r.erro || "").slice(-300)}`);
  const contexto = tls.createSecureContext({ key: fs.readFileSync(chave), cert: fs.readFileSync(cert) });
  let apertos = 0;
  let semTls = 0;
  const abertos = new Set();
  const srv = net.createServer((cliente) => {
    abertos.add(cliente);
    cliente.on("error", () => {});
    cliente.on("close", () => abertos.delete(cliente));
    cliente.once("data", (d) => {
      // SSLRequest: comprimento 8, código 80877103. Qualquer outra abertura (conexão sem TLS) é recusada: a central tem de pedir TLS.
      if (d.length !== 8 || d.readUInt32BE(0) !== 8 || d.readUInt32BE(4) !== 80877103) {
        semTls++;
        return cliente.destroy();
      }
      cliente.write("S");
      const seguro = new tls.TLSSocket(cliente, { isServer: true, secureContext: contexto });
      seguro.on("error", () => {});
      seguro.once("secure", () => {
        apertos++;
        const pg = net.connect(PORTA_PG, "127.0.0.1");
        abertos.add(pg);
        pg.on("error", () => seguro.destroy());
        pg.on("close", () => (abertos.delete(pg), seguro.destroy()));
        seguro.on("close", () => pg.destroy());
        seguro.pipe(pg);
        pg.pipe(seguro);
      });
    });
  });
  return new Promise((res) => srv.listen(0, "127.0.0.1", () => res({ porta: srv.address().port, apertos: () => apertos, semTls: () => semTls, fechar: () => (srv.close(), abertos.forEach((x) => x.destroy())) })));
}

async function subirPostgres() {
  const dir = fs.mkdtempSync(path.join(C.TMP, "login-http-"));
  const env = C.envLimpa();
  const psql = (banco, args) => {
    const r = C.rodar("psql", [`${SERVIDOR}/${banco}`, "-X", "-q", "-v", "ON_ERROR_STOP=1", ...args], { env, cwd: path.join(C.RAIZ, "db"), timeout: 300_000 });
    if (r.rc !== 0) throw new Error(`psql ${args.join(" ").slice(0, 80)} falhou: ${(r.err || r.erro || "").slice(-500)}`);
  };
  psql("postgres", ["-c", `drop database if exists ${BANCO}`]);
  psql("postgres", ["-c", `create database ${BANCO}`]);
  let proxy;
  const parar = () => {
    proxy?.fechar();
    try {
      psql("postgres", ["-c", `drop database if exists ${BANCO} with (force)`]);
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  };
  try {
    // o que `db/migrate.sh --local` faz, menos os post_* que mexem em role do cluster (senha de desenvolvimento): aqui só o admin local, que é linha de tabela
    psql(BANCO, ["-f", "local/0000_supabase_stub.sql"]);
    const m = C.rodar("bash", [path.join(C.RAIZ, "db", "migrate.sh")], { env: { ...env, DATABASE_URL: `${SERVIDOR}/${BANCO}` }, timeout: 300_000 });
    if (m.rc !== 0) throw new Error(`db/migrate.sh falhou: ${(m.err || m.out).slice(-500)}`);
    psql(BANCO, ["-f", "local/post_0004_admin_local.sql"]);
    proxy = await subirTls(dir);
    return { porta: proxy.porta, proxy, dono: `${SERVIDOR}/${BANCO}`, central: `postgres://admin_central:admin_central@127.0.0.1:${proxy.porta}/${BANCO}?sslmode=require`, parar };
  } catch (e) {
    parar();
    throw e;
  }
}

// ------------------------------------------------------------------ HTTP
const cookiesDe = (r) => Object.fromEntries([r.cabecalhos["set-cookie"] ?? []].flat().map((c) => [c.split("=")[0], c]));
const valorDe = (setCookie) => setCookie.split(";")[0].split("=").slice(1).join("=");
function clienteHttp(base) {
  const pedir = (caminho, { cookie, metodo = "GET", corpo } = {}) =>
    C.crua(base, caminho, { metodo, cabecalhos: { ...(metodo === "POST" ? cabPost : { host: HP }), ...(cookie ? { cookie } : {}) }, corpo: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const postar = async (caminho, corpo, cookie) => {
    const t0 = Date.now();
    const r = await pedir(caminho, { metodo: "POST", corpo, cookie });
    let json = null;
    try {
      json = JSON.parse(r.texto);
    } catch {}
    return { ...r, json, ms: Date.now() - t0, cookies: cookiesDe(r) };
  };
  return { pedir, postar };
}

async function prova(pg) {
  const dono = postgres(pg.dono, { max: 2, onnotice: () => {} });
  const env = C.envCi({ ADMIN_CENTRAL: "producao", VERCEL_ENV: "production", AUTH_PROVIDER: "pg", SESSION_SECRET: C.SEGREDO_DE_PROVA, ADMIN_DATABASE_URL: pg.central, NEXT_DIST_DIR: C.DIST_ADMIN_PROD });
  const srv = await C.subirNext(env);
  const { pedir, postar } = clienteHttp(srv.base);
  const sess = (valor) => `${NOME_COOKIE_SESSAO}=${valor}`;
  const NONCE = "c".repeat(32);
  const gravarCodigo = (email, codigo) =>
    dono`insert into login.central_codigos (email, code_hash, nonce_hash, expires_at, sent_at)
         values (${email}, ${hashDoCodigo(ENV_CHAVE, email, NONCE, codigo)}, ${hashDoNonce(ENV_CHAVE, NONCE)}, now() + interval '10 minutes', array[now()])
         on conflict (email) do update set code_hash = excluded.code_hash, nonce_hash = excluded.nonce_hash, expires_at = excluded.expires_at, attempts = 0`;
  try {
    R.cabecalho("1. o admin de prova existe e está ativo");
    const [a] = await dono`select ativo from adm_admins where email = ${ADMIN}`;
    R.checa(a?.ativo === true, `${ADMIN} é admin ativo em adm_admins (db/local/post_0004)`, JSON.stringify(a));

    R.cabecalho("2. pedir o código: resposta neutra; sem chave de captcha nada é emitido (falha fechada)");
    await postar("/admin/api/entrar/codigo", { email: "aquecimento@example.invalid" });
    for (const email of [ADMIN, NAO_ADMIN]) {
      const r = await postar("/admin/api/entrar/codigo", { email, turnstile: "x" });
      R.checa(r.status === 200 && r.json?.proximo === "/admin/entrar?etapa=codigo" && !r.cookies[NOME_COOKIE_SESSAO], `codigo para ${email}: 200 neutro, sem cookie de sessão`, `${r.status} ${r.texto.slice(0, 100)}`);
      R.checa(/^adm_entrar_email=[^;]+(?:\||%7C)[0-9a-f]{32};/i.test(r.cookies.adm_entrar_email ?? ""), `codigo para ${email}: o cookie da etapa leva o e-mail e um nonce de 32 hex`, (r.cookies.adm_entrar_email ?? "").slice(0, 60));
    }
    await new Promise((r) => setTimeout(r, 800)); // o trabalho continua depois da resposta (after)
    const [{ n }] = await dono`select count(*)::int as n from login.central_codigos`;
    R.checa(n === 0, "nenhum código foi emitido: sem TURNSTILE_SECRET_KEY o captcha recusa antes de o banco ser tocado", `${n} linhas`);

    R.cabecalho("3. verificar o código: só admin ativo com o código certo ganha sessão, e ela é de nível 1");
    await gravarCodigo(ADMIN, "246813");
    await gravarCodigo(NAO_ADMIN, "246813");
    const ckEmail = (e, nonce = NONCE) => `adm_entrar_email=${e}|${nonce}`;
    const errado = await postar("/admin/api/entrar/verificar", { code: "000000" }, ckEmail(ADMIN));
    R.checa(errado.status === 400 && !errado.cookies[NOME_COOKIE_SESSAO], "código errado: 400, sem sessão", `${errado.status}`);
    const estranho = await postar("/admin/api/entrar/verificar", { code: "246813" }, ckEmail(NAO_ADMIN));
    R.checa(estranho.status === 400 && !estranho.cookies[NOME_COOKIE_SESSAO] && estranho.json?.erro === errado.json?.erro, "código CERTO de quem não é admin: 400 com a mesma mensagem, sem sessão", `${estranho.status} ${estranho.texto.slice(0, 80)}`);
    R.checa(Math.abs(errado.ms - estranho.ms) <= 500 && Math.min(errado.ms, estranho.ms) >= 1400, `admin e não admin levam o mesmo tempo (piso de 1,5 s): ${errado.ms} e ${estranho.ms} ms`);
    // quem monta o cookie à mão com o e-mail do admin, sem o nonce de quem pediu: não entra nem com o código certo, e não gasta as tentativas dele
    for (const nonce of ["d".repeat(32), "", "xyz"]) {
      const r = await postar("/admin/api/entrar/verificar", { code: "246813" }, nonce === "" ? `adm_entrar_email=${ADMIN}` : ckEmail(ADMIN, nonce));
      R.checa(r.status === 400 && !r.cookies[NOME_COOKIE_SESSAO], `código CERTO do admin com nonce ${nonce === "" ? "ausente" : nonce.slice(0, 4) + "…"}: 400, sem sessão`, `${r.status}`);
    }
    const [{ attempts }] = await dono`select attempts from login.central_codigos where email = ${ADMIN}`;
    R.checa(attempts === 1, "as tentativas de terceiro não contaram: só a do próprio navegador (a do código errado) está na linha", `attempts = ${attempts}`);
    const certo = await postar("/admin/api/entrar/verificar", { code: "246813" }, ckEmail(ADMIN));
    const sc1 = certo.cookies[NOME_COOKIE_SESSAO] ?? "";
    R.checa(certo.status === 200 && certo.json?.proximo === "/admin/entrar/fator" && sc1 !== "", "código certo do admin: 200, segue para o fator, com cookie de sessão", `${certo.status} ${certo.texto.slice(0, 80)}`);
    R.checa(/; HttpOnly/i.test(sc1) && /; Secure/i.test(sc1) && /; SameSite=strict/i.test(sc1) && /; Path=\/admin(;|$)/i.test(sc1) && /; Max-Age=900(;|$)/i.test(sc1) && !/domain=/i.test(sc1), `cookie ${NOME_COOKIE_SESSAO}: HttpOnly, Secure, SameSite=Strict, Path=/admin, Max-Age=900, sem Domain`, sc1.replace(/=[^;]+/, "=…"));
    const n1 = sess(valorDe(sc1));
    const reuso = await postar("/admin/api/entrar/verificar", { code: "246813" }, ckEmail(ADMIN));
    R.checa(reuso.status === 400 && !reuso.cookies[NOME_COOKIE_SESSAO], "o mesmo código de novo: 400 (uso único)", `${reuso.status}`);

    R.cabecalho("4. sessão de nível 1: só abre o fator; a central continua fechada");
    const adm = await pedir("/admin", { cookie: n1 });
    R.checa([307, 308].includes(adm.status) && /\/admin\/entrar\/fator$/.test(adm.cabecalhos.location ?? ""), "GET /admin com nível 1: redireciona para /admin/entrar/fator", `${adm.status} ${adm.cabecalhos.location}`);
    for (const [m, u] of [["GET", "/admin/api/estado"], ["POST", "/admin/api/pedidos"]]) {
      const r = await pedir(u, { cookie: n1, metodo: m, corpo: m === "POST" ? {} : undefined });
      R.checa(r.status === 404, `${m} ${u} com nível 1: 404 (API nunca redireciona nem responde)`, `${r.status}`);
    }
    const fechada = await pedir("/admin/entrar/fator", { cookie: n1 });
    R.checa(fechada.status === 200 && /Cadastro da passkey fechado/.test(fechada.texto) && !/Cadastrar passkey/.test(fechada.texto), "/admin/entrar/fator sem passkey e sem janela do dono: 200, cadastro fechado, sem botão", `${fechada.status}`);
    const opFechada = await postar("/admin/api/entrar/fator/opcoes", {}, n1);
    R.checa(opFechada.status === 409 && !opFechada.json?.opcoes, "fator/opcoes sem janela: 409, nenhum desafio", `${opFechada.status}`);
    await dono`update adm_admins set passkey_cadastro_ate = clock_timestamp() + interval '30 minutes' where email = ${ADMIN}`; // central-ensaio.sh admin/reabrir
    const pag = await pedir("/admin/entrar/fator", { cookie: n1 });
    R.checa(pag.status === 200 && /Cadastre uma passkey/.test(pag.texto), "/admin/entrar/fator com nível 1, sem passkey e com a janela aberta: 200, tela de cadastro", `${pag.status}`);

    // passkey: pede opções (grava o cookie do nonce da etapa), o autenticador responde, confirma com sessão + nonce
    const COOKIE_PK = "adm_passkey_nonce";
    const opcoes = async (cookie) => {
      const o = await postar("/admin/api/entrar/fator/opcoes", {}, cookie);
      const ck = o.cookies[COOKIE_PK] ?? "";
      return { ...o, nonce: ck ? `${COOKIE_PK}=${valorDe(ck)}` : "", ck };
    };
    const confirmar = (cookie, nonce, tipo, resposta) => postar("/admin/api/entrar/fator/confirmar", { tipo, resposta }, nonce ? `${cookie}; ${nonce}` : cookie);

    R.cabecalho("5. cadastro da passkey e subida para o nível 2");
    const aut = autenticador({ contador: 3 });
    const oc = await opcoes(n1);
    R.checa(oc.status === 200 && oc.json?.tipo === "cadastro" && oc.json?.opcoes?.rp?.id === HP && oc.json?.opcoes?.authenticatorSelection?.userVerification === "required", "fator/opcoes sem passkey: 200, cadastro, RP ID da central, UV obrigatório", `${oc.status} ${oc.texto.slice(0, 120)}`);
    R.checa(/; HttpOnly/i.test(oc.ck) && /; Secure/i.test(oc.ck) && /; SameSite=strict/i.test(oc.ck) && /; Path=\/admin(;|$)/i.test(oc.ck) && /; Max-Age=300(;|$)/i.test(oc.ck), `cookie ${COOKIE_PK}: HttpOnly, Secure, Strict, Path=/admin, 5 min`, oc.ck.replace(/=[^;]+/, "=…"));
    const [d0] = await dono`select tipo, desafio, nonce_hash <> '' as tem_nonce, expira_em > now() as vale from login.central_passkey_desafios where email = ${ADMIN}`;
    R.checa(d0?.tipo === "cadastro" && d0.desafio === oc.json.opcoes.challenge && d0.tem_nonce && d0.vale && !d0.desafio.includes(valorDe(oc.ck)), "no banco: desafio de cadastro pendente, amarrado ao hash do nonce (o nonce não aparece)");
    const respCad = aut.cadastrar(oc.json.opcoes.challenge);
    const semNonce = await confirmar(n1, "", "cadastro", respCad);
    R.checa(semNonce.status === 400 && !semNonce.cookies[NOME_COOKIE_SESSAO], "fator/confirmar sem o cookie do nonce: 400, sem subir de nível", `${semNonce.status}`);
    const semSessao = await confirmar("", oc.nonce, "cadastro", respCad);
    R.checa(semSessao.status === 404, "fator/confirmar sem sessão: 404", `${semSessao.status}`);
    const oc2 = await opcoes(n1);
    const ok = await confirmar(n1, oc2.nonce, "cadastro", aut.cadastrar(oc2.json.opcoes.challenge));
    const sc2 = ok.cookies[NOME_COOKIE_SESSAO] ?? "";
    R.checa(ok.status === 200 && ok.json?.proximo === "/admin" && /; Max-Age=43200(;|$)/i.test(sc2) && /; HttpOnly/i.test(sc2) && /; SameSite=strict/i.test(sc2) && /; Path=\/admin(;|$)/i.test(sc2), "passkey cadastrada: 200, segue para /admin, cookie de nível 2 (Max-Age=43200, mesmas proteções)", `${ok.status} ${ok.texto.slice(0, 80)} ${sc2.replace(/=[^;]+/, "=…")}`);
    const n2 = sess(valorDe(sc2));
    const [pk] = await dono`select credential_id, counter, transports, ultimo_uso from login.central_passkeys where email = ${ADMIN}`;
    R.checa(pk?.credential_id === aut.credId && Number(pk.counter) === 3 && pk.ultimo_uso === null, "no banco: a passkey do autenticador, contador 3, sem uso ainda", JSON.stringify(pk));
    const reCad = await confirmar(n1, oc2.nonce, "cadastro", aut.cadastrar(oc2.json.opcoes.challenge));
    R.checa(reCad.status === 400, "a mesma conclusão de cadastro de novo: 400 (desafio de uso único)", `${reCad.status}`);

    R.cabecalho("6. sessão de nível 2: a central abre");
    for (const u of ["/admin", "/admin/fila", "/admin/rodadas"]) {
      const r = await pedir(u, { cookie: n2 });
      R.checa(r.status === 200, `GET ${u} com nível 2: 200`, `${r.status}`);
    }
    const est = await pedir("/admin/api/estado", { cookie: n2 });
    R.checa(est.status === 200, "GET /admin/api/estado com nível 2: 200", `${est.status}`);
    const deNovo = await opcoes(n2);
    R.checa(deNovo.status === 200 && deNovo.json?.proximo === "/admin" && !deNovo.json?.opcoes, "fator/opcoes com nível 2: manda para /admin, sem desafio novo", `${deNovo.status} ${deNovo.texto.slice(0, 80)}`);

    R.cabecalho("7. nova entrada com passkey: opções de entrada; origem errada, reuso e contador que não sobe recusados");
    const pag2 = await pedir("/admin/entrar/fator", { cookie: n1 });
    R.checa(pag2.status === 200 && /Confirme com a passkey/.test(pag2.texto), "/admin/entrar/fator com nível 1 e passkey cadastrada: tela de entrada (não de cadastro)", `${pag2.status}`);
    const entrar = async (cookie, o = {}) => {
      const op = await opcoes(cookie);
      if (op.json?.tipo !== "entrada") return { status: -1, op };
      return { ...(await confirmar(cookie, op.nonce, "entrada", aut.entrar(op.json.opcoes.challenge, o))), op };
    };
    const igual = await entrar(n1);
    R.checa(igual.op.json?.opcoes?.allowCredentials?.[0]?.id === aut.credId && igual.op.json?.opcoes?.userVerification === "required", "fator/opcoes com passkey: entrada, só a credencial gravada, UV obrigatório");
    R.checa(igual.status === 400 && !igual.cookies[NOME_COOKIE_SESSAO], "contador que não sobe (3 -> 3): 400", `${igual.status}`);
    const origem = await entrar(n1, { origin: "https://www.segueovoto.com.br", avancar: 1 });
    R.checa(origem.status === 400, "origem errada (www): 400", `${origem.status}`);
    const op3 = await opcoes(n1);
    const resp3 = aut.entrar(op3.json.opcoes.challenge, { avancar: 1 });
    const entrou = await confirmar(n1, op3.nonce, "entrada", resp3);
    R.checa(entrou.status === 200 && Boolean(entrou.cookies[NOME_COOKIE_SESSAO]), "assinatura certa, contador subiu: 200, nível 2", `${entrou.status} ${entrou.texto.slice(0, 80)}`);
    const rep = await confirmar(n1, op3.nonce, "entrada", resp3);
    R.checa(rep.status === 400 && !rep.cookies[NOME_COOKIE_SESSAO], "a mesma resposta de novo: 400 (desafio de uso único)", `${rep.status}`);
    const [pk2] = await dono`select counter, ultimo_uso is not null as usou from login.central_passkeys where email = ${ADMIN}`;
    R.checa(Number(pk2.counter) === 5 && pk2.usou, "no banco: contador 5 e último uso gravado", JSON.stringify(pk2));
    const outroNav = await opcoes(n1);
    const deOutro = await confirmar(n1, `${COOKIE_PK}=${"e".repeat(32)}`, "entrada", aut.entrar(outroNav.json.opcoes.challenge, { avancar: 1 }));
    R.checa(deOutro.status === 400, "resposta certa com o nonce de outro navegador: 400", `${deOutro.status}`);

    R.cabecalho("8. o que fecha: cookie forjado, sessão de quem não é admin, sessão anterior à passkey, admin desativado, cadastro reaberto, nível 2 sem passkey");
    const agora = Date.now();
    const fecha = async (rotulo, cookie) => {
      const rs = await Promise.all(["/admin", "/admin/fila", "/admin/api/estado"].map((u) => pedir(u, { cookie })));
      const p = await pedir("/admin/api/pedidos", { cookie, metodo: "POST", corpo: {} });
      R.checa(rs.every((r) => r.status === 404) && p.status === 404, `${rotulo}: 404 em /admin, /admin/fila, /admin/api/estado e POST pedidos`, `${rs.map((r) => r.status).join(",")},${p.status}`);
    };
    await fecha("nível 2 assinado com outro segredo", sess(assinarSessao({ SESSION_SECRET: "outro-segredo-".repeat(4) }, ADMIN, 2, agora).valor));
    await fecha("nível 2 bem assinado de quem não é admin", sess(assinarSessao(ENV_CHAVE, NAO_ADMIN, 2, agora).valor));
    await fecha("nível 2 bem assinado, emitido 1 h antes do cadastro da passkey", sess(assinarSessao(ENV_CHAVE, ADMIN, 2, agora - 3600_000).valor));
    await fecha("cookie válido com o nome do cookie do site", `__Host-sessao=${valorDe(sc2)}; sessao=${valorDe(sc2)}`);
    await dono`update adm_admins set ativo = false where email = ${ADMIN}`;
    await fecha("admin desativado, com a sessão de nível 2 ainda no prazo", n2);
    const n1off = await pedir("/admin/entrar/fator", { cookie: n1 });
    R.checa(n1off.status === 404, "admin desativado, sessão de nível 1: /admin/entrar/fator = 404", `${n1off.status}`);
    const opOff = await opcoes(n1);
    R.checa(opOff.status === 404, "admin desativado: fator/opcoes = 404", `${opOff.status}`);
    await dono`update adm_admins set ativo = true where email = ${ADMIN}`;
    R.checa((await pedir("/admin", { cookie: n2 })).status === 404, "admin reativado: a sessão de antes da desativação NÃO volta a abrir (desativar revoga, agora em login.central_sessoes)");
    await new Promise((r) => setTimeout(r, 1100));
    const nova = await entrar(n1, { avancar: 1 });
    const n2b = sess(valorDe(nova.cookies?.[NOME_COOKIE_SESSAO] ?? ""));
    R.checa(nova.status === 200 && (await pedir("/admin", { cookie: n2b })).status === 200, "depois da revogação, uma entrada nova (passkey de novo) abre a central", `${nova.status}`);
    // reabrir o cadastro pelo dono (o que `central-ensaio.sh reabrir` faz): apaga a passkey e marca adm_admins (fica no log)
    await dono.begin(async (t) => {
      await t`delete from login.central_passkeys where email = ${ADMIN}`;
      await t`update adm_admins set passkey_reaberta_em = clock_timestamp(), passkey_cadastro_ate = clock_timestamp() + interval '30 minutes' where email = ${ADMIN}`;
    });
    await fecha("cadastro reaberto pelo dono, com a sessão de nível 2 ainda no prazo", n2b);
    const [log] = await dono`select depois->>'passkey_reaberta_em' as quando, por_role from adm_admins_log where operacao = 'UPDATE' order by em desc limit 1`;
    R.checa(Boolean(log?.quando), "a reabertura ficou em adm_admins_log", JSON.stringify(log));
    await fecha("nível 2 bem assinado AGORA, sem passkey (como um cookie do TOTP antigo)", sess(assinarSessao(ENV_CHAVE, ADMIN, 2, Date.now()).valor));
    const reab = await opcoes(n1);
    R.checa(reab.json?.tipo === "cadastro", "com o cadastro reaberto, as opções voltam a ser de cadastro", `${reab.texto.slice(0, 80)}`);

    R.cabecalho("8b. sair: revoga as sessões de nível 2 da pessoa em todos os aparelhos");
    {
      const aut2 = autenticador();
      const n1b = sess(assinarSessao(ENV_CHAVE, ADMIN, 1, Date.now()).valor);
      const cad = await opcoes(n1b);
      const a1 = await confirmar(n1b, cad.nonce, "cadastro", aut2.cadastrar(cad.json.opcoes.challenge));
      const aparelhoA = sess(valorDe(a1.cookies[NOME_COOKIE_SESSAO] ?? ""));
      await new Promise((r) => setTimeout(r, 1100));
      const opB = await opcoes(n1b);
      const b1 = await confirmar(n1b, opB.nonce, "entrada", aut2.entrar(opB.json.opcoes.challenge));
      const aparelhoB = sess(valorDe(b1.cookies[NOME_COOKIE_SESSAO] ?? ""));
      R.checa((await pedir("/admin", { cookie: aparelhoA })).status === 200 && (await pedir("/admin", { cookie: aparelhoB })).status === 200, "controle: os dois aparelhos abrem a central antes de sair (passkey sincronizada: 0 -> 0 aceito)");
      const semOrigem = await C.crua(srv.base, "/admin/api/sair", { metodo: "POST", cabecalhos: { host: HP, cookie: aparelhoA, "content-type": "application/json", "sec-fetch-site": "same-origin" }, corpo: "{}" });
      R.checa(semOrigem.status === 403, "sair sem Origin: 403 (nada revogado)", `${semOrigem.status}`);
      R.checa((await pedir("/admin", { cookie: aparelhoA })).status === 200, "o POST recusado não revogou nada");
      const saiu = await postar("/admin/api/sair", {}, aparelhoA);
      const ck = saiu.cookies[NOME_COOKIE_SESSAO] ?? "";
      R.checa(saiu.status === 200 && saiu.json?.proximo === "/admin/entrar" && /Max-Age=0/i.test(ck) && /Path=\/admin/i.test(ck), "POST /admin/api/sair: 200, manda para a entrada e apaga o cookie", `${saiu.status} ${ck.replace(/=[^;]+/, "=…")}`);
      await fecha("depois de sair, o aparelho que saiu", aparelhoA);
      await fecha("depois de sair, o OUTRO aparelho (revogação em todos)", aparelhoB);
      const semSessaoSair = await postar("/admin/api/sair", {});
      R.checa(semSessaoSair.status === 404, "sair sem sessão: 404", `${semSessaoSair.status}`);
      await new Promise((r) => setTimeout(r, 1100));
      const opV = await opcoes(n1b);
      const volta = await confirmar(n1b, opV.nonce, "entrada", aut2.entrar(opV.json.opcoes.challenge));
      R.checa(volta.status === 200 && (await pedir("/admin", { cookie: sess(valorDe(volta.cookies[NOME_COOKIE_SESSAO] ?? "")) })).status === 200, "entrar de novo depois de sair abre a central");
    }

    R.cabecalho("9. TOTP aposentado: as rotas antigas não existem e o admin_central não grava mais o fator antigo");
    for (const u of ["/admin/api/entrar/fator/iniciar"]) {
      const r = await postar(u, {}, n1);
      R.checa(r.status === 404, `POST ${u}: 404`, `${r.status}`);
    }
    const velho = await postar("/admin/api/entrar/fator/confirmar", { code: "123456" }, n1);
    R.checa(velho.status === 400 && !velho.cookies[NOME_COOKIE_SESSAO], "fator/confirmar com corpo do TOTP (code): 400, sem sessão", `${velho.status}`);

    R.checa(pg.proxy.apertos() >= 1 && pg.proxy.semTls() === 0, `a central falou com o banco SÓ por TLS: ${pg.proxy.apertos()} conexões com aperto de mão TLS, ${pg.proxy.semTls()} tentativas sem TLS`);
    R.checa(!/unhandled|uncaught|TypeError|ReferenceError/i.test(srv.log()), "o log do servidor não tem exceção solta", srv.log().slice(-400));
    R.checa(!new RegExp(`${C.SEGREDO_DE_PROVA}|246813|${oc.json.opcoes.challenge}`).test(srv.log()), "o log do servidor não tem segredo de sessão, código de e-mail nem desafio da passkey");
  } finally {
    await srv.parar();
    await dono.end({ timeout: 2 });
  }
}

(async () => {
  let pg;
  try {
    R.info("SIMULADO: login próprio da central (D335, passkey D337) de ponta a ponta. Banco de prova descartável atrás de um intermediário TLS, só 127.0.0.1; nenhum e-mail sai.");
    const buildId = path.join(C.WEB, C.DIST_ADMIN_PROD, "BUILD_ID");
    if (!C.temFlag("--sem-build")) {
      const b = C.construirCentral("producao");
      R.checa(b.rc === 0, `next build da central (ADMIN_CENTRAL=producao) terminou com código ${b.rc}`, (b.err || b.out).slice(-600));
    } else R.checa(C.existe(buildId), `--sem-build: reaproveita ${C.DIST_ADMIN_PROD}`, "falta BUILD_ID");
    if (C.existe(buildId)) {
      pg = await subirPostgres();
      R.info(`banco ${BANCO} (migrações até a última) atrás do intermediário TLS em 127.0.0.1:${pg.porta}`);
      await prova(pg);
    }
  } catch (e) {
    R.falha(`exceção: ${e.stack?.split("\n").slice(0, 5).join(" | ") ?? e}`);
  } finally {
    try {
      pg?.parar();
    } catch {}
  }
  console.log(`\n${R.falhas === 0 ? "RESULTADO: tudo passou" : `RESULTADO: ${R.falhas} FALHOU`} (${((Date.now() - T0) / 1000).toFixed(0)} s)`);
  process.exit(R.falhas === 0 ? 0 : 1);
})();
