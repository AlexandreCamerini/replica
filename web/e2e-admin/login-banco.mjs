// Prova do login próprio da central contra um Postgres de verdade (D335 e D337; migrações 0157, 0159 e 0161), com o role `admin_central`.
// Confere o que o teste unitário (persistência em memória) não alcança: os limites decididos pelo SQL de login-store.ts, o desafio de uso único e o contador
// monotônico da passkey (SQL e gatilho), a revogação e os grants (a central não lê os códigos do site, o site não lê os da central, a central não apaga nada).
//
// Uso (banco DESCARTÁVEL com as migrações até a 0161; a prova escreve e limpa só as próprias linhas):
//   LOGIN_PROVA_URL='postgres://admin_central@localhost:54329/<banco>' node e2e-admin/login-banco.mjs
// Aceita também host de socket: LOGIN_PROVA_HOST=/tmp/claude/pgs LOGIN_PROVA_PORT=54329 LOGIN_PROVA_DB=<banco>
import assert from "node:assert/strict";
import postgres from "postgres";
import { criarLogin } from "../src/lib/admin/login-core.ts";
import { fatorVerificadoDesde, loginStore, passkeyStore, revogarSessoes } from "../src/lib/admin/login-store.ts";

const conectar = (usuario) =>
  process.env.LOGIN_PROVA_URL && usuario === "admin_central"
    ? postgres(process.env.LOGIN_PROVA_URL, { max: 2, prepare: false, onnotice: () => {} })
    : postgres({ host: process.env.LOGIN_PROVA_HOST ?? "localhost", port: Number(process.env.LOGIN_PROVA_PORT ?? 5432), database: process.env.LOGIN_PROVA_DB, username: usuario, max: 2, prepare: false, onnotice: () => {} });

const sql = conectar("admin_central");
const ENV = { SESSION_SECRET: "p".repeat(48) };
const A = `prova-${process.pid}@exemplo.org`;
const B = `prova-b-${process.pid}@exemplo.org`;
const N = "a".repeat(32);
const N2 = "b".repeat(32);
const IP1 = `198.51.100.${process.pid % 200}`; // origens da prova (documentação RFC 5737); o hash fica na tabela, nunca o IP
const IP2 = `203.0.113.${process.pid % 200}`;
const IP3 = `192.0.2.${process.pid % 200}`;
// relógio da prova: começa 2 h atrás e só avança (~1 h 20 min no total), para nunca passar do relógio do banco (os gatilhos recusam horário no futuro)
const relogio = { t: Date.now() - 2 * 3600_000 };
const caixa = [];
const login = criarLogin({ store: loginStore(sql), env: ENV, agora: () => relogio.t, enviarEmail: async (_p, c) => (caixa.push(c), true) });
let feitos = 0;
const passo = async (nome, fn) => {
  await fn();
  feitos++;
  console.log(`ok  ${nome}`);
};
const recusa = (p, codigo) => assert.rejects(p, (e) => e.code === codigo, `esperava SQLSTATE ${codigo}`);

const donoJanela = conectar(process.env.LOGIN_PROVA_DONO ?? "postgres"); // o dono arma a janela de cadastro (central-ensaio.sh admin/reabrir)
try {
  await passo("conecta como admin_central", async () => {
    const [r] = await sql`select current_user as u`;
    assert.equal(r.u, "admin_central");
  });

  await passo("código: 3 envios por hora por origem e 6 por e-mail (recusados pelo SQL), 5 tentativas por código, consumo", async () => {
    assert.equal(await login.enviarCodigo(A, N, IP1), true);
    const errado = caixa[0] === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++) assert.equal(await login.verificarCodigo(A, N, errado), "invalido");
    assert.equal(await login.verificarCodigo(A, N, caixa[0]), "invalido", "sexta tentativa, com o código certo");
    assert.equal(await login.enviarCodigo(A, N, IP1), true);
    for (let i = 0; i < 20; i++) assert.equal(await login.verificarCodigo(A, N2, caixa[1]), "invalido", "outro navegador, com o código certo");
    const [t] = await sql`select attempts from login.central_codigos where email = ${A}`;
    assert.equal(t.attempts, 0, "tentativas sem o nonce de quem pediu não contam");
    const dupla = await Promise.all([login.verificarCodigo(A, N, caixa[1]), login.verificarCodigo(A, N, caixa[1])]);
    assert.deepEqual(dupla.sort(), ["invalido", "ok"], "duas verificações simultâneas com o código certo: só uma entra");
    assert.equal(await login.verificarCodigo(A, N, caixa[1]), "invalido", "reuso");
    assert.equal(await login.enviarCodigo(A, N, IP1), true);
    assert.equal(await login.enviarCodigo(A, N, IP1), false, "quarto envio da MESMA origem na hora (limite da origem, M12)");
    for (let i = 0; i < 3; i++) assert.equal(await login.enviarCodigo(A, N, IP2), true, "outra origem ainda consegue enquanto o e-mail tem folga");
    assert.equal(await login.enviarCodigo(A, N, IP3), false, "sétimo envio na hora: o e-mail esgotou (6 por hora)");
    const ips = [IP1, IP2, IP3];
    const linhasOrigem = await sql`select origem_hash from login.central_envios_origem where enviado_em > now() - interval '3 hours'`;
    assert.ok(linhasOrigem.length >= 6 && linhasOrigem.every((r) => /^[0-9a-f]{64}$/.test(r.origem_hash) && !ips.includes(r.origem_hash)), "a tabela de origens guarda só hash, nunca o IP");
    relogio.t += 3600_000 + 1000;
    assert.equal(await login.enviarCodigo(A, N, IP1), true, "a janela de uma hora reabre");
    const [l] = await sql`select code_hash, cardinality(sent_at) as n from login.central_codigos where email = ${A}`;
    assert.ok(/^[0-9a-f]{64}$/.test(l.code_hash) && !caixa.includes(l.code_hash), "o banco guarda o hash");
    assert.equal(l.n, 1, "envios de mais de uma hora saem da linha");
  });

  const pk = passkeyStore(sql);
  const cred = { credentialId: `cred${process.pid}`.padEnd(24, "A"), publicKey: new Uint8Array(64).fill(7), counter: 4, transports: ["internal"] };
  await passo("passkey: sem passkey, nenhuma sessão de nível 2 vale; só cadastra dentro da janela do dono; uma por e-mail", async () => {
    assert.equal(await fatorVerificadoDesde(sql, A), null);
    assert.equal(await pk.passkey(A), null);
    await donoJanela`insert into adm_admins (email, nome) values (${A}, 'Prova') on conflict (email) do update set passkey_cadastro_ate = null`;
    assert.equal(await pk.cadastroAberto(A), false);
    assert.equal(await pk.gravarPasskey(A, cred, Date.now()), false, "janela fechada: o gatilho recusa o cadastro");
    await donoJanela`update adm_admins set passkey_cadastro_ate = clock_timestamp() + interval '30 minutes' where email = ${A}`;
    assert.equal(await pk.cadastroAberto(A), true);
    await recusa(sql`insert into login.central_passkeys (credential_id, email, public_key, criado_em) values (${cred.credentialId}, ${A}, ${Buffer.from(cred.publicKey)}, now() - interval '1 hour')`, "42501"); // criado_em antedatado
    const t0 = Date.now();
    assert.equal(await pk.gravarPasskey(A, cred, t0), true);
    assert.equal(await pk.gravarPasskey(A, { ...cred, credentialId: "outra".padEnd(24, "B") }, Date.now()), false, "segunda passkey do mesmo e-mail");
    const p = await pk.passkey(A);
    assert.deepEqual([p.credentialId, p.counter, p.transports, Buffer.from(p.publicKey).equals(Buffer.from(cred.publicKey))], [cred.credentialId, 4, ["internal"], true]);
    assert.equal(await fatorVerificadoDesde(sql, A), Math.floor(t0 / 1000), "início de validade = cadastro da passkey");
  });

  await passo("desafio: uso único, amarrado ao nonce e ao tipo, com prazo (decidido pelo SQL)", async () => {
    const D1 = "DESAFIO-1".padEnd(24, "x");
    const agora = Date.now();
    await pk.gravarDesafio(A, "h1", D1, "entrada", agora + 300_000);
    assert.equal(await pk.consumirDesafio(A, "h2", "entrada", agora), null, "outro nonce");
    assert.equal(await pk.consumirDesafio(A, "h1", "cadastro", agora), null, "outro tipo");
    const dupla = await Promise.all([1, 2].map(() => pk.consumirDesafio(A, "h1", "entrada", agora)));
    assert.deepEqual(dupla.map(String).sort(), [D1, "null"], "dois consumos simultâneos: só um recebe o desafio");
    assert.equal(await pk.consumirDesafio(A, "h1", "entrada", agora), null, "reuso");
    await pk.gravarDesafio(A, "h1", "DESAFIO-2".padEnd(24, "x"), "entrada", agora + 300_000);
    assert.equal(await pk.consumirDesafio(A, "h1", "entrada", agora + 300_000), null, "vencido");
    await recusa(sql`update login.central_passkey_desafios set expira_em = now() + interval '1 day' where email = ${A}`, "42501"); // teto de 5 min (gatilho)
  });

  await passo("contador: condicional ao lido e monotônico no gatilho (0 -> 0 aceito)", async () => {
    assert.equal(await pk.usarPasskey(cred.credentialId, 3, 5, relogio.t), false, "contador lido desatualizado");
    assert.equal(await pk.usarPasskey(cred.credentialId, 4, 4, relogio.t), false, "igual");
    await recusa(sql`update login.central_passkeys set counter = 4, ultimo_uso = now() where email = ${A}`, "42501");
    await recusa(sql`update login.central_passkeys set counter = 1, ultimo_uso = now() where email = ${A}`, "42501");
    assert.equal(await pk.usarPasskey(cred.credentialId, 4, 5, relogio.t), true);
    const dupla = await Promise.all([pk.usarPasskey(cred.credentialId, 5, 6, relogio.t), pk.usarPasskey(cred.credentialId, 5, 6, relogio.t)]);
    assert.deepEqual(dupla.sort(), [false, true], "duas entradas simultâneas com o mesmo contador: só uma");
    await recusa(sql`update login.central_passkeys set counter = counter + 1, ultimo_uso = now() + interval '1 hour' where email = ${A}`, "42501");
    await recusa(sql`update login.central_passkeys set counter = counter + 2000000, ultimo_uso = now() where email = ${A}`, "42501"); // salto que travaria a passkey
  });

  await passo("passkey: a central não troca chave, credencial, e-mail nem data; não apaga; não cadastra já usada", async () => {
    await recusa(sql`update login.central_passkeys set public_key = '\\x00' where email = ${A}`, "42501");
    await recusa(sql`update login.central_passkeys set credential_id = 'x' where email = ${A}`, "42501");
    await recusa(sql`update login.central_passkeys set email = ${B} where email = ${A}`, "42501");
    await recusa(sql`update login.central_passkeys set criado_em = now() where email = ${A}`, "42501");
    await recusa(sql`delete from login.central_passkeys where email = ${A}`, "42501");
    await recusa(sql`truncate login.central_passkeys`, "42501");
    await recusa(sql`insert into login.central_passkeys (credential_id, email, public_key, ultimo_uso) values (${"novo".padEnd(24, "C")}, ${B}, '\\x0011223344556677889900aabbccddeeff', now())`, "42501");
    await recusa(sql`insert into login.central_fatores (email, segredo_cifrado) values (${B}, 'totp')`, "42501");
  });

  await passo("sair: sessoes_desde só avança até agora pela central", async () => {
    await revogarSessoes(sql, A);
    const [s] = await sql`select sessoes_desde from login.central_sessoes where email = ${A}`;
    assert.ok(s.sessoes_desde);
    await recusa(sql`update login.central_sessoes set sessoes_desde = sessoes_desde - interval '1 minute' where email = ${A}`, "42501");
    await recusa(sql`update login.central_sessoes set sessoes_desde = now() + interval '1 hour' where email = ${A}`, "42501");
    await recusa(sql`delete from login.central_sessoes where email = ${A}`, "42501");
    assert.ok((await fatorVerificadoDesde(sql, A)) >= Math.floor(new Date(s.sessoes_desde).getTime() / 1000), "sair adianta o início de validade");
  });

  await passo("grants: a central não apaga, não lê os códigos do site nem as sessões do site, não cria objeto no schema", async () => {
    await recusa(sql`delete from login.central_fatores where email = ${A}`, "42501");
    await recusa(sql`delete from login.central_codigos where email = ${A}`, "42501");
    await recusa(sql`delete from login.central_envios_origem`, "42501");
    await recusa(sql`update login.central_envios_origem set enviado_em = now()`, "42501");
    await recusa(sql`truncate login.central_fatores`, "42501");
    await recusa(sql`select 1 from login.codes limit 1`, "42501");
    await recusa(sql`select 1 from login.sessoes_validas_desde limit 1`, "42501");
    await recusa(sql`create table login.x (a int)`, "42501");
    await recusa(sql`insert into login.central_codigos (email, code_hash, expires_at) values ('MAIUSCULA@exemplo.org', 'h', now())`, "23514");
  });

  if (process.env.LOGIN_PROVA_DB) {
    await passo("grants: os roles do site (web_writer, web_reader) não leem nem gravam as tabelas da central", async () => {
      for (const u of ["web_writer", "web_reader"]) {
        const s = conectar(u);
        try {
          await recusa(s`select 1 from login.central_fatores limit 1`, "42501");
          await recusa(s`select 1 from login.central_codigos limit 1`, "42501");
          await recusa(s`update login.central_fatores set tentativas = 0`, "42501");
          for (const t of ["central_passkeys", "central_passkey_desafios", "central_sessoes"]) await recusa(s`select 1 from ${s("login." + t)} limit 1`, "42501");
        } finally {
          await s.end({ timeout: 1 });
        }
      }
    });
    await passo("dono do banco: desativar revoga (login.central_sessoes); reabrir o cadastro apaga a passkey, fica no log e derruba as sessões", async () => {
      const dono = conectar(process.env.LOGIN_PROVA_DONO ?? "postgres");
      try {
        await dono`insert into adm_admins (email, nome) values (${A}, 'Prova') on conflict (email) do update set ativo = true`;
        await dono`delete from login.central_sessoes where email = ${A}`; // o dono zera: daqui em diante só o gatilho grava
        await dono`update adm_admins set ativo = false where email = ${A}`;
        const [s1] = await dono`select sessoes_desde from login.central_sessoes where email = ${A}`;
        assert.ok(s1?.sessoes_desde, "desativar grava sessoes_desde (gatilho adm_admins_revoga, 0161)");
        await dono`update adm_admins set ativo = true where email = ${A}`;
        const [s2] = await dono`select sessoes_desde from login.central_sessoes where email = ${A}`;
        assert.equal(+s2.sessoes_desde, +s1.sessoes_desde, "reativar não mexe em sessoes_desde");
        for (const [rotulo, acao] of [
          ["apagar o admin", () => dono`delete from adm_admins where email = ${A}`],
          ["trocar o e-mail do admin", () => dono`update adm_admins set email = ${"outro-" + A} where email = ${A}`],
        ]) {
          await dono`insert into adm_admins (email, nome) values (${A}, 'Prova') on conflict (email) do update set ativo = true`;
          await dono`delete from login.central_sessoes where email = ${A}`;
          await acao();
          const [x] = await dono`select sessoes_desde from login.central_sessoes where email = ${A}`;
          assert.ok(x?.sessoes_desde, `${rotulo} revoga as sessões do e-mail antigo`);
          await dono`delete from adm_admins where email in (${A}, ${"outro-" + A})`;
        }
        // reabrir (o que `central-ensaio.sh reabrir` faz, numa transação)
        await dono`insert into adm_admins (email, nome) values (${A}, 'Prova') on conflict (email) do update set ativo = true`;
        assert.equal(await pk.gravarPasskey(A, { ...cred, credentialId: "fora".padEnd(24, "E") }, Date.now()), false, "admin recriado sem janela: não cadastra");
        const antes = await fatorVerificadoDesde(sql, A);
        await new Promise((r) => setTimeout(r, 2100)); // `antes` pode já estar 1 s à frente (sessoes_desde arredondado para cima)
        await dono.begin(async (t) => {
          await t`delete from login.central_passkeys where email = ${A}`;
          await t`update adm_admins set passkey_reaberta_em = clock_timestamp(), passkey_cadastro_ate = clock_timestamp() + interval '30 minutes' where email = ${A}`;
        });
        assert.equal(await fatorVerificadoDesde(sql, A), null, "sem passkey, nenhuma sessão de nível 2 vale");
        const [log] = await dono`select depois->>'passkey_reaberta_em' as q from adm_admins_log where depois->>'email' = ${A} order by em desc limit 1`;
        assert.ok(log?.q, "a reabertura ficou em adm_admins_log");
        assert.equal(await pk.gravarPasskey(A, { ...cred, credentialId: "nova".padEnd(24, "D"), counter: 0 }, Date.now()), true, "cadastro de novo possível");
        assert.ok((await fatorVerificadoDesde(sql, A)) > antes, "o início de validade passou da reabertura");
        await dono`delete from login.central_passkeys where email = ${A}`;
        await dono`delete from login.central_passkey_desafios where email = ${A}`;
        await dono`delete from login.central_sessoes where email = ${A}`;
        await dono`delete from login.central_codigos where email = ${A}`;
        await dono`delete from login.central_envios_origem where enviado_em > now() - interval '3 hours'`; // só a prova escreve num banco descartável
        await dono`delete from adm_admins where email = ${A}`;
      } finally {
        await dono.end({ timeout: 1 });
      }
    });
  }
  console.log(`\n${feitos} passos, todos ok`);
} finally {
  await sql.end({ timeout: 1 });
  await donoJanela.end({ timeout: 1 });
}
