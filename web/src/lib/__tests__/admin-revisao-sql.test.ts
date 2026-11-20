import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { COPIADAS_DO_ETL } from "../admin/sql.ts";
import { CONSULTAS_REVISAO, ORDEM_FILA_INVERSA_SQL, ORDEM_FILA_SQL, SQL_REVISAO_PAGINA, SQL_REVISAO_PAGINA_ANTES } from "../admin/sql-revisao.ts";
import { codificarCursor, destinoDaFicha, destinoDaFila, lerCursorRevisao, lerFiltrosRevisao, lerPendenciaSelecionada } from "../admin/revisao-url.ts";
import { destacarTermo, linhaDoTempo, organizarCampos, urlSegura, type CampoFicha } from "../admin/revisao-painel.ts";
import { colunaProibida } from "../admin/tabela-url.ts";

const WEB = fileURLToPath(new URL("../../../", import.meta.url));
const norm = (s: string): string => s.replace(/\s+/g, " ").trim();
const ler = (rel: string): string => readFileSync(WEB + rel, "utf8");
const semComentarios = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
const UUID = "0a1b2c3d-0000-4000-8000-000000000001";

// ---------------------------------------------------------------------------------------------------------------------- SQL

test("a ordem da lista é LETRA POR LETRA a do SQL_FILA do ETL (restrição 7), na frente; a página anterior usa a ordem inversa exata", () => {
  const fila = COPIADAS_DO_ETL.find((c) => c.python === "SQL_FILA")!.sql;
  const ordemFila = norm(fila.slice(fila.indexOf("order by"), fila.indexOf("limit")));
  assert.equal(norm(ORDEM_FILA_SQL), ordemFila);
  const nPagina = norm(SQL_REVISAO_PAGINA);
  assert.ok(nPagina.includes(ordemFila), "a consulta da página usa a ordem do SQL_FILA sem alteração");
  assert.ok(norm(SQL_REVISAO_PAGINA_ANTES).includes(norm(ORDEM_FILA_INVERSA_SQL)));
  // a inversa troca cada termo da ordem (asc nulls last <-> desc nulls first), na mesma sequência de colunas
  assert.match(norm(ORDEM_FILA_INVERSA_SQL), /^order by array_position\(.*\) desc, array_position\(.*\) desc, vence_em desc nulls first, cobertura_recorte desc nulls first, id desc$/);
});

test("a fila com cursor não ordena nem filtra por nome, partido, pessoa ou popularidade (e não lê tabela de pessoa)", () => {
  for (const [nome, sql] of Object.entries(CONSULTAS_REVISAO)) {
    assert.ok(!/\b(nome|partido|party|parties|people|persons|pessoa|politico|popularidade|popular|votes|mandates|profiles)\b/i.test(sql), `${nome} menciona pessoa, partido ou popularidade`);
  }
  for (const sql of [SQL_REVISAO_PAGINA, SQL_REVISAO_PAGINA_ANTES]) {
    const ordem = sql.slice(sql.indexOf("order by"));
    const colunas = [...ordem.matchAll(/\b(classe|tipo|vence_em|cobertura_recorte|id)\b/g)].map((m) => m[1]);
    assert.ok(colunas.length >= 5);
    assert.ok(!/\b(nome|partido|popularidade)\b/i.test(ordem));
    // a ordenação NÃO depende de parâmetro: nenhum $n entra no order by
    assert.ok(!/\$\d/.test(ordem.slice(0, ordem.indexOf("limit"))), "order by com parâmetro");
  }
});

test("a página é por cursor, sem corte fixo: limite por parâmetro e tupla de ordenação com nulo explícito", () => {
  assert.match(SQL_REVISAO_PAGINA, /limit \$9::int/);
  assert.ok(!/limit\s+\d+/i.test(SQL_REVISAO_PAGINA));
  assert.match(SQL_REVISAO_PAGINA, /vence_em is null, coalesce\(vence_em, '-infinity'::timestamptz\), cobertura_recorte is null, coalesce\(cobertura_recorte, 0\), id\)/);
  // a referência do cursor é lida da própria tabela (microssegundos intactos), sem aceitar posição vinda do cliente
  assert.match(SQL_REVISAO_PAGINA, /from adm_pendencias r where r\.id = \$8::text::uuid/);
});

test("as consultas da revisão só leem: nenhum comando de escrita, bloqueio de linha nem jsonb solto (mesma regra do teste geral da central)", () => {
  assert.ok(Object.keys(CONSULTAS_REVISAO).length >= 6);
  for (const [nome, sql] of Object.entries(CONSULTAS_REVISAO)) {
    const sem = sql.replace(/'(?:[^']|'')*'/g, "''");
    assert.ok(!/\b(update|delete|insert|truncate|alter|drop|create|grant|revoke|copy|call|do|merge|lock|vacuum)\b/i.test(sem), `${nome} tem comando que não é leitura`);
    assert.ok(!/\bfor\s+(update|share)\b/i.test(sem), `${nome}: bloqueio de linha`);
    assert.ok(!/\$\d+::jsonb/.test(sql), `${nome}: use $n::text::jsonb`);
    assert.ok(!/adm_admins/i.test(sql), nome);
  }
});

test("os filtros de UF e fonte usam as colunas da migração 0175 e tratam nulo como 'sem'", () => {
  assert.match(SQL_REVISAO_PAGINA, /\$5::text = 'sem' and uf is null/);
  assert.match(SQL_REVISAO_PAGINA, /\$6::text = 'sem' and fonte_slug is null/);
  const mig = ler("../db/migrations/0175_adm_pendencias_uf_fonte.sql");
  assert.match(mig, /add column if not exists uf char\(2\)/);
  assert.match(mig, /add column if not exists fonte_slug text/);
});

test("a tela da revisão: nenhuma coluna ordenável, nenhuma coluna de nome/partido, e o painel só lê (sem SQL no grupo)", () => {
  const pagina = semComentarios(ler("src/app/(admin)/admin/revisao/page.admin.tsx"));
  assert.ok(!/ordenavel\s*:\s*true/.test(pagina), "sem ordenação por coluna");
  const ids = [...pagina.matchAll(/\bid:\s*"([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length >= 7);
  for (const id of ids) assert.equal(colunaProibida(id), false, `coluna ${id}`);
  assert.deepEqual(ids.filter((id) => /nome|partido|popularidade|pessoa|politico/i.test(id)), []);
  assert.ok(pagina.includes('data-pendencia={i.id}'), "mantém data-pendencia");
  assert.ok(!/\bsqlAdmin\b|from "postgres"/.test(pagina));
});

test("fila e ficha viram redirecionamento permanente, depois da guarda; a rota de API da ficha continua", () => {
  const fila = semComentarios(ler("src/app/(admin)/admin/fila/page.admin.tsx"));
  const ficha = semComentarios(ler("src/app/(admin)/admin/ficha/[classe]/[chave]/page.admin.tsx"));
  for (const src of [fila, ficha]) {
    assert.match(src, /await exigirAdmin\(\);/);
    assert.match(src, /permanentRedirect\(/);
    assert.ok(src.indexOf("exigirAdmin();") < src.indexOf("permanentRedirect("));
  }
  assert.match(ler("src/app/(admin)/admin/api/ficha/[classe]/[chave]/route.admin.ts"), /export async function GET/);
});

// ---------------------------------------------------------------------------------------------------------------------- URL

test("filtros da revisão: leitura, validação e nenhum filtro de pessoa", () => {
  const r = lerFiltrosRevisao({ f_classe: "cobertura", f_tipo: "mudanca", f_vence: "24h", f_uf: "sem", f_fonte: "tse", f_reaberta: "sim", f_campo: "status" });
  assert.ok(r.ok);
  assert.deepEqual(r.avisos, []);
  assert.deepEqual(r.filtros, { classe: "cobertura", tipo: "mudanca", venc: "24h", uf: "sem", fonte: "tse", reaberta: true, campo: "status" });
  assert.deepEqual((lerFiltrosRevisao({}) as { ok: true; filtros: unknown }).filtros, { classe: null, tipo: null, venc: null, uf: null, fonte: null, reaberta: false, campo: null });
  for (const ruim of [{ f_classe: "x" }, { f_tipo: "x" }, { f_vence: "ontem" }, { f_uf: "ZZ" }, { f_fonte: "a b" }, { f_reaberta: "nao" }, { f_campo: "email:fulano@x.com" }]) {
    // valor inválido NÃO é erro (nada de 404): o filtro é ignorado e sai um aviso
    const l = lerFiltrosRevisao(ruim);
    assert.ok(l.ok, JSON.stringify(ruim));
    assert.equal(l.avisos.length, 1, JSON.stringify(ruim));
    assert.deepEqual(Object.values(l.filtros).filter((v) => v !== null && v !== false), [], JSON.stringify(ruim));
  }
  // nome e partido nunca viram filtro, mesmo que venham na URL: são ignorados
  const sujo = lerFiltrosRevisao({ f_nome: "Maria", f_partido: "X", ordem: "nome" });
  assert.ok(sujo.ok);
  assert.deepEqual(Object.values(sujo.filtros).filter((v) => v !== null && v !== false), []);
});

test("cursor: ida e volta, e cursor malformado vale como sem cursor", () => {
  assert.equal(codificarCursor("depois", UUID.toUpperCase()), `d.${UUID}`);
  assert.deepEqual(lerCursorRevisao(`d.${UUID}`), { dir: "depois", id: UUID });
  assert.deepEqual(lerCursorRevisao(`a.${UUID}`), { dir: "antes", id: UUID });
  for (const ruim of [null, undefined, "", "x", "d.nao-e-uuid", `z.${UUID}`, `d.${UUID}; drop table x`]) assert.equal(lerCursorRevisao(ruim as string), null);
});

test("pendência selecionada: só uuid", () => {
  assert.equal(lerPendenciaSelecionada({ pendencia: UUID }), UUID);
  assert.equal(lerPendenciaSelecionada({ pendencia: "x" }), null);
  assert.equal(lerPendenciaSelecionada({}), null);
});

test("redirecionamentos: /admin/fila preserva a query (classe vira f_classe); /admin/ficha vira classe+registro", () => {
  assert.equal(destinoDaFila({}), "/admin/revisao");
  assert.equal(destinoDaFila({ classe: "cobertura" }), "/admin/revisao?f_classe=cobertura");
  assert.equal(destinoDaFila({ classe: "cobertura", dens: "confortavel", cursor: `d.${UUID}` }), `/admin/revisao?dens=confortavel&cursor=d.${UUID}&f_classe=cobertura`);
  assert.equal(destinoDaFila({ f_classe: "identidade", classe: "cobertura" }), "/admin/revisao?f_classe=identidade");
  assert.equal(destinoDaFicha("vinculo_sapl", "123"), "/admin/revisao?classe=vinculo_sapl&registro=123");
  assert.equal(destinoDaFicha("cobertura", "3550308:sapl"), "/admin/revisao?classe=cobertura&registro=3550308%3Asapl");
});

// ---------------------------------------------------------------------------------------------------------------------- painel

const campo = (c: Partial<CampoFicha> & { campo: string }): CampoFicha => ({ valorVigente: null, pendencia: null, propostas: [], decisoes: [], pareceres: [], pedidosDecisao: [], ...c });

test("painel: campos com pendência aberta no topo (o selecionado primeiro); os demais ficam recolhidos", () => {
  const cs = [
    campo({ campo: "a" }),
    campo({ campo: "b", pendencia: { id: "pb", status: "aberta" } }),
    campo({ campo: "c", pendencia: { id: "pc", status: "decidida" } }),
    campo({ campo: "d", pendencia: { id: "pd", status: "aberta" } }),
  ];
  const o = organizarCampos(cs, "d");
  assert.deepEqual(o.comPendencia.map((c) => c.campo), ["d", "b"]);
  assert.deepEqual(o.demais.map((c) => c.campo), ["a", "c"]);
  assert.deepEqual(organizarCampos(cs, null).comPendencia.map((c) => c.campo), ["b", "d"]);
});

test("painel: histórico em ordem cronológica, um evento por fato, e sem eventos quando nada aconteceu", () => {
  assert.deepEqual(linhaDoTempo(campo({ campo: "x" })), []);
  const c = campo({
    campo: "x",
    pendencia: { criada_em: new Date("2026-11-01T10:00:00Z"), pergunta: "Confirma?", reaberta: true, motivo_reabertura: "evidencia_mudou" },
    propostas: [{ lida_em: new Date("2026-11-01T09:00:00Z"), fonte_slug: "tse" }],
    pareceres: [{ criada_em: new Date("2026-11-02T10:00:00Z"), modo: "ensaio" }],
    pedidosDecisao: [{ criado_em: new Date("2026-11-03T10:00:00Z"), acao: "aprovar", por_nome: "Ana", status: "na_fila", aplicar: true }],
    decisoes: [{ criada_em: new Date("2026-11-04T10:00:00Z"), acao: "aprovar", decidido_por_nome: "Ana", justificativa: "ok", aplicada: true, aplicada_em: new Date("2026-11-05T10:00:00Z") }],
  });
  const tipos = linhaDoTempo(c).map((e) => e.tipo);
  assert.deepEqual(tipos, ["evidencia", "pendencia", "parecer", "acao", "decisao", "aplicada", "reaberta"], "reaberta não tem data e vai ao fim");
});

test("painel: termo destacado sem diferenciar caixa; termo curto ou ausente não destaca", () => {
  assert.deepEqual(destacarTermo("Contato: Camara@x.org e outro", "camara@x.org"), [
    { texto: "Contato: ", destaque: false },
    { texto: "Camara@x.org", destaque: true },
    { texto: " e outro", destaque: false },
  ]);
  assert.deepEqual(destacarTermo("abc", "x"), [{ texto: "abc", destaque: false }]);
  assert.deepEqual(destacarTermo("abc", null), [{ texto: "abc", destaque: false }]);
  assert.deepEqual(destacarTermo("", "abc"), []);
  assert.equal(destacarTermo("aa aa", "aa").filter((t) => t.destaque).length, 2);
});

test("painel: link da evidência só para http/https", () => {
  assert.equal(urlSegura("https://camara.example.gov.br/x"), "https://camara.example.gov.br/x");
  for (const ruim of ["javascript:alert(1)", "data:text/html,x", "ftp://x.example", "", null, undefined, "x y", "https://"]) assert.equal(urlSegura(ruim), null, String(ruim));
});

test("filtro de campo é por PREFIXO: sem valor pessoal na URL, no SQL nem na opção", async () => {
  const { prefixoDoCampo } = await import("../admin/revisao-url.ts");
  const { SQL_REVISAO_PAGINA, SQL_REVISAO_CAMPOS } = await import("../admin/sql-revisao.ts");
  assert.equal(prefixoDoCampo("email:fulano@x.com"), "email");
  assert.equal(prefixoDoCampo("status"), "status");
  assert.match(SQL_REVISAO_PAGINA, /split_part\(campo, ':', 1\) = \$7::text/);
  assert.match(SQL_REVISAO_CAMPOS, /split_part\(campo, ':', 1\)/);
  const ok = lerFiltrosRevisao({ f_campo: "email" });
  assert.ok(ok.ok && ok.filtros.campo === "email");
  const ruim = lerFiltrosRevisao({ f_campo: "email:fulano" });
  assert.ok(ruim.ok && ruim.filtros.campo === null && ruim.avisos.length === 1);
});

test("fonte: só slug válido vira link; inválido vira texto", async () => {
  const { hrefDaFonte } = await import("../admin/revisao-url.ts");
  assert.equal(hrefDaFonte("tse"), "/admin/fontes/tse"); // D338 F5b: a Revisão abre a ficha da fonte
  assert.equal(hrefDaFonte("ibge-sidra"), "/admin/fontes/ibge-sidra");
  assert.equal(hrefDaFonte("Tse"), null); // fora da regra do cadastro (minúsculas, números, hífen): texto, nunca um link que dê 404
  assert.equal(hrefDaFonte("sapl.x"), null);
  assert.equal(hrefDaFonte("a b"), null);
  assert.equal(hrefDaFonte("<x>"), null);
  assert.equal(hrefDaFonte(undefined), null);
});

test("evidência: link da execução só com uuid; a mais recente entre as propostas", async () => {
  const { hrefDaExecucao, execucaoMaisRecente } = await import("../admin/revisao-painel.ts");
  const A = "11111111-1111-1111-1111-111111111111";
  const B = "22222222-2222-2222-2222-222222222222";
  assert.equal(hrefDaExecucao(A), `/admin/rodadas/${A}`);
  assert.equal(hrefDaExecucao("x/../y"), null);
  assert.equal(execucaoMaisRecente([{ rodada_id: A, lida_em: "2026-01-01T00:00:00Z" }, { rodada_id: B, lida_em: "2026-02-01T00:00:00Z" }, { rodada_id: null }]), `/admin/rodadas/${B}`);
  assert.equal(execucaoMaisRecente([{ rodada_id: null }]), null);
});

test("marca de decidida sai quando o pedido termina sem decidir; fica se a pendência sumiu", async () => {
  const { retirarMarcaDeFalha } = await import("../admin/revisao-atalhos.ts");
  const dec = new Set(["a", "b"]);
  const vistas = new Set<string>();
  assert.deepEqual(retirarMarcaDeFalha(dec, vistas, [{ id: "a", ativo: true }, { id: "b", ativo: true }]), []);
  // b some da lista (decidida de verdade); a continua, agora sem ação ativa: falhou
  assert.deepEqual(retirarMarcaDeFalha(dec, vistas, [{ id: "a", ativo: false }]), ["a"]);
  assert.ok(!dec.has("a") && dec.has("b"));
});
