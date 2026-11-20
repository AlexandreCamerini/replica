import assert from "node:assert/strict";
import { test } from "node:test";
import { causaLegivel, codificarCursor, decodificarCursor, ehIdempotente, escopoDaAcao, lerFiltroAtividade, podeTentarDeNovo, type LinhaAtividade } from "../admin/atividade.ts";
import { CONSULTAS_VISAO, SQL_VISAO_COLETA_ACOES, SQL_VISAO_REVISAO_ACOES, SQL_VISAO_REVISAO_POR_CLASSE } from "../admin/sql-visao.ts";
import { alertasDaVisao, duracaoCurta, lerAndamento, percentual, type DadosVisao } from "../admin/visao-geral.ts";

const vazio: DadosVisao = { agora: null, acoesComFalha24h: 0, pendenciasVencidas: 0, pendenciasVencem24h: 0, rodadasComProblema: [], emAndamento: [], coletaPorSituacao: {}, revisaoPorClasse: {}, coletaAcoes: { naFila: 0, emExecucao: 0 }, revisaoAcoes: { naFila: 0, emExecucao: 0 }, fontesAlerta: [], runsBloqueados: [], publicacaoRetida: null, referenciasVencidas: { total: 0, maisAntiga: null } };

test("as consultas da Visão geral e da Atividade só leem (mesmas regras de admin-sql.test.ts)", () => {
  assert.ok(Object.keys(CONSULTAS_VISAO).length >= 6);
  for (const [nome, sql] of Object.entries(CONSULTAS_VISAO)) {
    const sem = sql.replace(/'(?:[^']|'')*'/g, "''");
    assert.ok(!/\b(update|delete|truncate|alter|drop|create|grant|revoke|copy|call|do|merge|lock|vacuum|insert)\b/i.test(sem), `${nome} tem comando que não é leitura`);
    assert.ok(!/\bfor\s+(update|share)\b/i.test(sem), `${nome}: bloqueio de linha`);
    assert.ok(!/\$\d+::jsonb/.test(sql), `${nome}: use $n::text::jsonb`);
    assert.ok(!/\b(people|parties|votes|persons|profiles)\b/i.test(sql), `${nome}: lê dado de pessoa`);
  }
});

test("Atividade: o SQL tem as duas filas, ordem (criado_em, id) decrescente, cursor em texto e limite parametrizado", () => {
  const s = CONSULTAS_VISAO.SQL_ATIVIDADE;
  assert.match(s, /from adm_pedidos\b/);
  assert.match(s, /from adm_pedidos_decisao\b/);
  assert.match(s, /order by criado_em desc, id desc/);
  assert.match(s, /\(criado_em, id\) < \(nullif\(\$5::text, ''\)::timestamptz, \$6::text\)/);
  assert.match(s, /limit \$7::int/);
});

test("filtros da URL: só valores conhecidos; o resto é ignorado (nada vira SQL por texto)", () => {
  assert.deepEqual(lerFiltroAtividade({ f_tipo: "rodada", f_estado: "falhou", f_periodo: "7d", f_autor: " Ana@Exemplo.com " }), { tipo: "rodada", estado: "falhou", horas: 168, autor: "ana@exemplo.com" });
  assert.deepEqual(lerFiltroAtividade({ f_tipo: "'; drop table x", f_estado: "xx", f_periodo: "1y", f_autor: "a b" }), { tipo: "", estado: "", horas: 0, autor: "" });
  assert.deepEqual(lerFiltroAtividade({}), { tipo: "", estado: "", horas: 0, autor: "" });
  assert.equal(lerFiltroAtividade({ f_autor: "cli" }).autor, "cli");
});

test("cursor: ida e volta; defeito de qualquer tipo = primeira página (null), sem lançar", () => {
  const c = { ts: "2026-11-20T10:11:12.123456Z", id: "11111111-2222-4333-8444-555555555555" };
  assert.deepEqual(decodificarCursor(codificarCursor(c)), c);
  for (const ruim of [null, undefined, "", "x", "a_b", "2026-11-20T10:11:12Z_11111111-2222-4333-8444-555555555555", `${c.ts}_nao-uuid`, `${c.ts}_${c.id}_extra`, "x".repeat(300)]) assert.equal(decodificarCursor(ruim as string), null, String(ruim));
});

const l = (o: Partial<LinhaAtividade>): LinhaAtividade => ({ origem: "pedido", id: "i", tipo: "rodada", status: "falhou", criado_em: "", finalizado_em: null, por_email: null, erro: null, rodada_id: null, pendencia_id: null, parametros: { coletor: "x" }, cursor_ts: "", ...o });

test("Tentar de novo: só rodada, recoleta e parecer que falharam ou foram interrompidos; decisão NUNCA", () => {
  assert.equal(podeTentarDeNovo(l({})), true);
  assert.equal(podeTentarDeNovo(l({ tipo: "recoleta", status: "interrompido" })), true);
  assert.equal(podeTentarDeNovo(l({ tipo: "parecer" })), true);
  assert.equal(podeTentarDeNovo(l({ status: "concluido" })), false);
  assert.equal(podeTentarDeNovo(l({ status: "na_fila" })), false);
  for (const t of ["aprovar", "corrigir", "descartar", "pedir_confirmacao"]) {
    assert.equal(ehIdempotente({ origem: "decisao", tipo: t }), false, t);
    assert.equal(podeTentarDeNovo(l({ origem: "decisao", tipo: t, parametros: null })), false, t);
  }
  assert.equal(podeTentarDeNovo(l({ parametros: null })), false, "sem parâmetros guardados não há o que reenviar");
});

test("causa legível: uma frase, sem o texto técnico; escopo da ação em português", () => {
  assert.match(causaLegivel(l({ status: "interrompido" }))!, /interrompida/);
  assert.match(causaLegivel(l({ erro: "psycopg.errors.X: timeout" }))!, /limite/);
  assert.equal(causaLegivel(l({ status: "concluido" })), null);
  assert.ok(!causaLegivel(l({ erro: "Traceback boom" }))!.includes("Traceback"));
  assert.match(escopoDaAcao(l({ parametros: { coletor: "tse.candidatos", modo: "recoletar", recorte: { anos: [2024], ufs: ["SP"], casas: [], ibges: [], extras: {} } } })), /tse\.candidatos: .*São Paulo.*2024/);
  assert.match(escopoDaAcao(l({ tipo: "recoleta", parametros: { classe: "cobertura", territorio: { nivel: "uf", ibge: "35" } } })), /Cobertura, São Paulo/);
  assert.equal(escopoDaAcao(l({ origem: "decisao", tipo: "aprovar", parametros: null })), "—");
});

test("alertas: ordem fixa (processador, execuções, ações, pendências), cada um com link; sem problema não há alerta", () => {
  assert.deepEqual(alertasDaVisao({ dados: vazio, processador: { parado: false, motivoParado: null } }), []);
  const a = alertasDaVisao({
    dados: { ...vazio, acoesComFalha24h: 2, pendenciasVencidas: 1, pendenciasVencem24h: 3, rodadasComProblema: [{ id: "a1", coletor: "tse.votos", modo: "recoletar", status: "interrompida", iniciada_em: null, finalizada_em: null }] },
    processador: { parado: true, motivoParado: "ação na fila há mais de 60 s" },
  });
  assert.deepEqual(a.map((x) => x.chave), ["processador", "rodada-a1", "acoes", "vencidas", "vencendo"]);
  for (const x of a) assert.match(x.href, /^\/admin\//);
  assert.equal(a[1].href, "/admin/rodadas/a1");
  assert.equal(a[2].href, "/admin/atividade?f_estado=falhou&f_periodo=24h");
  assert.equal(a[3].href, "/admin/revisao?f_vence=vencidas");
  assert.equal(a[4].href, "/admin/revisao?f_vence=24h");
  assert.match(a[4].texto, /vencem em 24 h/);
  assert.match(a[2].texto, /^2 ações falharam/);
});

test("andamento: barra só com 'feitas de total' numéricos e coerentes; senão só a mensagem", () => {
  assert.deepEqual(lerAndamento({ etapa: "x", mensagem: "lendo SP" }), { mensagem: "lendo SP", feitas: null, total: null });
  assert.deepEqual(lerAndamento({ feitas: 3, total: 10 }), { mensagem: null, feitas: 3, total: 10 });
  assert.deepEqual(lerAndamento({ feitas: 11, total: 10 }), { mensagem: null, feitas: null, total: null });
  assert.deepEqual(lerAndamento(null), { mensagem: null, feitas: null, total: null });
  assert.equal(percentual(3, 10), 30);
  assert.equal(percentual(null, 10), null);
  assert.equal(duracaoCurta(125), "2 min");
  assert.equal(duracaoCurta(3900), "1 h 05 min");
});

test("bloco Coleta conta adm_pedidos e adm_pedidos_fonte; decisões só no bloco Revisão (nunca somadas)", () => {
  assert.match(SQL_VISAO_COLETA_ACOES, /from adm_pedidos union all select status from adm_pedidos_fonte/);
  assert.ok(!/adm_pedidos_decisao/.test(SQL_VISAO_COLETA_ACOES), "a consulta do bloco Coleta não pode ler adm_pedidos_decisao");
  assert.match(SQL_VISAO_REVISAO_ACOES, /adm_pedidos_decisao/);
  assert.ok(!/from adm_pedidos\s*$/m.test(SQL_VISAO_REVISAO_ACOES));
});

test("revisão por classe: vencidas e vencem em 24 h são faixas separadas (sem sobreposição)", () => {
  assert.match(SQL_VISAO_REVISAO_POR_CLASSE, /vence_em < now\(\)\)::int as vencidas/);
  assert.match(SQL_VISAO_REVISAO_POR_CLASSE, /vence_em >= now\(\) and vence_em < now\(\) \+ interval '24 hours'\)::int as vencem_24h/);
});

test("alertas F5b: fonte degradada e run bloqueado aparecem com link para a causa; referência vencida e publicação retida também", () => {
  const dados: DadosVisao = {
    ...vazio,
    fontesAlerta: [{ slug: "tse", nome: "TSE", estado: "degradada", slaVencida: false, slaHoras: 24, ultimaBoa: null }, { slug: "ibge", nome: "IBGE", estado: "ativa", slaVencida: true, slaHoras: 48, ultimaBoa: null }],
    runsBloqueados: [{ id: "11111111-1111-4111-8111-111111111111", dataset: "tse.candidatos.2024", iniciado_em: null, regra: "volume" }],
    publicacaoRetida: { criado_em: null, invariantes: 2, origem: "run-due" },
    referenciasVencidas: { total: 3, maisAntiga: null },
  };
  const a = alertasDaVisao({ dados, processador: { parado: false, motivoParado: null } });
  const por = (c: string) => a.find((x) => x.chave === c)!;
  assert.equal(por("fonte-tse").href, "/admin/fontes/tse?aba=execucoes");
  assert.match(por("fonte-ibge").texto, /SLA vencida/);
  assert.equal(por("bloqueado-11111111-1111-4111-8111-111111111111").href, "/admin/execucoes/run/11111111-1111-4111-8111-111111111111");
  assert.equal(por("publicacao").href, "/admin/execucoes?visao=publicacoes");
  assert.equal(por("referencias").href, "/admin/dicionario?aba=referencias");
  assert.ok(a.every((x) => x.href.startsWith("/admin/")));
});
