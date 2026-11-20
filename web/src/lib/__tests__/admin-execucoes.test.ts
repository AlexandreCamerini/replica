import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ABAS_RUN,
  codificarCursorExec,
  decodificarCursorExec,
  duracaoDeMs,
  esperadoParaAtributo,
  ETAPAS_CANONICAS,
  etapaChave,
  inteiro,
  lerAbaRodada,
  lerAbaRun,
  lerFiltroColetas,
  lerFiltroPublicacoes,
  lerFiltroRuns,
  lerVisao,
  medidoContraEsperado,
  motivoDoBloqueio,
  ordenarEtapas,
  primeirasLinhas,
  publicacaoRetida,
  resumoDaEtapa,
  rotuloEtapa,
  rotuloRegra,
  statusDaEtapa,
  statusDoRun,
  STATUS_RUN,
  textoDeDelta,
  textoEsperado,
  avisoDeCorte,
  type DeltaRun,
  type EtapaRun,
} from "../admin/execucoes.ts";
import { CONSULTAS_EXECUCOES, ORDEM_ETAPAS, SQL_EXEC_COLETAS, SQL_EXEC_PUBLICACOES, SQL_EXEC_RUN_DELTAS, SQL_EXEC_RUNS } from "../admin/sql-execucoes.ts";
import { colunaProibida } from "../admin/tabela-url.ts";

const etapa = (o: Partial<EtapaRun> & { etapa: string }): EtapaRun => ({ id: "1", run_id: "r", situacao: "ok", regra: null, medido: null, esperado_min: null, esperado_max: null, motivo: null, criado_em: "2026-11-20T10:00:00.000Z", ...o });
const delta = (o: Partial<DeltaRun>): DeltaRun => ({ id: "1", run_id: "r", tabela: "t", escopo: "e", apagadas: 0, denominador: 0, limite: null, bloqueado: false, desfeito: false, forcado_justificativa: null, n_chaves: 0, chaves: [], ...o });

// ------------------------------------------------------------------------------------------------------------------------ SQL

test("as consultas de Execuções só leem: nenhum comando de escrita, bloqueio de linha, jsonb sem texto nem tabela de pessoa", () => {
  assert.equal(Object.keys(CONSULTAS_EXECUCOES).length, 10);
  for (const [nome, sql] of Object.entries(CONSULTAS_EXECUCOES)) {
    const sem = sql.replace(/'(?:[^']|'')*'/g, "''");
    assert.ok(!/\b(update|delete|truncate|alter|drop|create|grant|revoke|copy|call|do|merge|lock|vacuum|insert)\b/i.test(sem), `${nome} tem comando que não é leitura`);
    assert.ok(!/\bfor\s+(update|share)\b/i.test(sem), `${nome}: bloqueio de linha`);
    assert.ok(!/\$\d+::jsonb/.test(sql), `${nome}: use $n::text::jsonb`);
    assert.ok(!/\b(people|parties|votes|persons|profiles|mandates|nome|partido|sigla_partido|popularidade)\b/i.test(sql), `${nome}: lê dado de pessoa ou partido`);
    assert.ok(!/\$\d+(?!::)/.test(sql.replace(/\$\d+::/g, "")), `${nome}: parâmetro sem cast explícito`);
  }
});

test("toda ocorrência de parâmetro tem cast explícito ($n::tipo)", () => {
  for (const [nome, sql] of Object.entries(CONSULTAS_EXECUCOES)) {
    const soltos = [...sql.matchAll(/\$\d+(?!\d)(?!::)/g)];
    assert.deepEqual(soltos, [], `${nome}: parâmetro sem cast`);
  }
});

test("a ordem canônica do SQL é a de ETAPAS_CANONICAS", () => {
  const doSql = [...ORDEM_ETAPAS.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(doSql, [...ETAPAS_CANONICAS]);
});

test("coletas: pagina antes de agregar (CTE pagina com limit), cursor (instante, id) uuid com nullif, filtro bloqueada por runs ligados, sem N+1", () => {
  const s = SQL_EXEC_COLETAS;
  assert.match(s, /with pagina as \(/);
  assert.match(s, /order by r\.iniciada_em desc, r\.id desc\s+limit \$6::int/);
  assert.match(s, /\(r\.iniciada_em, r\.id\) < \(nullif\(\$4::text, ''\)::timestamptz, nullif\(\$5::text, ''\)::uuid\)/);
  assert.match(s, /\$1::text = 'bloqueada'[\s\S]*i?\.?status = 'bloqueado'/);
  assert.match(s, /position\(\$2::text in lower\(r\.coletor\)\) > 0/);
  assert.ok(!/\bilike\b|\blike\b/i.test(s), "texto da URL em like");
  assert.match(s, /\(e\.situacao = 'reprovada'\) desc/, "a etapa de falha (reprovada) vem primeiro");
  assert.match(s, /col_deltas/);
  assert.match(s, /not d\.desfeito/, "delta desfeito não entra na soma de apagadas");
  assert.ok(!/\blateral\b/i.test(s), "sem lateral por linha: agregação em passada única por CTE");
});

test("runs: últimos 30 dias, filtros por status, fonte e dataset em position(), cursor com id uuid", () => {
  const s = SQL_EXEC_RUNS;
  assert.match(s, /interval '30 days'/);
  assert.match(s, /i\.status = \$1::text/);
  assert.match(s, /position\(\$2::text in lower\(s\.slug\)\) > 0/);
  assert.match(s, /position\(\$3::text in lower\(i\.dataset\)\) > 0/);
  assert.match(s, /\(i\.started_at, i\.id\) < \(nullif\(\$4::text, ''\)::timestamptz, nullif\(\$5::text, ''\)::uuid\)/);
  assert.match(s, /limit \$6::int/);
  assert.ok(!/\berror\b|\btraceback\b/.test(s), "log só no detalhe do run");
});

test("publicações: cursor com id inteiro (bigint), retida = não revalidou", () => {
  const s = SQL_EXEC_PUBLICACOES;
  assert.match(s, /nullif\(\$3::text, ''\)::bigint/);
  assert.match(s, /\$1::text = 'retida' and not revalidou/);
  assert.match(s, /order by criado_em desc, id desc\s+limit \$4::int/);
});

test("delta do run: as chaves vêm cortadas no banco (200) com o total em n_chaves", () => {
  assert.match(SQL_EXEC_RUN_DELTAS, /chaves_apagadas\[1:200\]/);
  assert.match(SQL_EXEC_RUN_DELTAS, /cardinality\(chaves_apagadas\)/);
});

// ------------------------------------------------------------------------------------------------------------------------ URL

test("?visao=: só os três valores; resto = coletas", () => {
  assert.equal(lerVisao({}), "coletas");
  assert.equal(lerVisao({ visao: "runs" }), "runs");
  assert.equal(lerVisao({ visao: "publicacoes" }), "publicacoes");
  assert.equal(lerVisao({ visao: "x'; drop" }), "coletas");
  assert.equal(lerVisao({ visao: ["runs", "coletas"] }), "runs");
});

test("?aba=: run padrão etapas se há etapas, senão resumo; rodada padrão resumo", () => {
  assert.equal(lerAbaRun({}, true), "etapas");
  assert.equal(lerAbaRun({}, false), "resumo");
  assert.equal(lerAbaRun({ aba: "delta" }, false), "delta");
  assert.equal(lerAbaRun({ aba: "zzz" }, true), "etapas");
  assert.deepEqual(ABAS_RUN.map((a) => a.id), ["etapas", "delta", "resumo"]);
  assert.equal(lerAbaRodada({}), "resumo");
  assert.equal(lerAbaRodada({ aba: "etapas" }), "etapas");
  assert.equal(lerAbaRodada({ aba: "delta" }), "delta");
  assert.equal(lerAbaRodada({ aba: "x" }), "resumo");
});

test("filtros de coletas: situação (inclui bloqueada) e período só de listas fechadas; coletor só identificador", () => {
  assert.deepEqual(lerFiltroColetas({ f_situacao: "bloqueada", f_coletor: " TSE.Votos ", f_periodo: "7d" }), { situacao: "bloqueada", coletor: "tse.votos", horas: 168 });
  assert.deepEqual(lerFiltroColetas({ f_situacao: "xx", f_coletor: "a b; drop", f_periodo: "1y" }), { situacao: "", coletor: "", horas: 0 });
  assert.deepEqual(lerFiltroColetas({}), { situacao: "", coletor: "", horas: 0 });
  assert.equal(lerFiltroColetas({ f_situacao: "falhou" }).situacao, "falhou");
});

test("filtros de runs: status inclui bloqueado; fonte e dataset só identificador (inclui {ano})", () => {
  assert.deepEqual(lerFiltroRuns({ f_status: "bloqueado", f_fonte: "SAPL:3509502", f_dataset: "camara.votacoes.{ano}" }), { status: "bloqueado", fonte: "sapl:3509502", dataset: "camara.votacoes.{ano}" });
  assert.deepEqual(lerFiltroRuns({ f_status: "'; --", f_fonte: "a%b", f_dataset: "x_y" }), { status: "", fonte: "", dataset: "x_y" });
  for (const s of STATUS_RUN) assert.equal(lerFiltroRuns({ f_status: s }).status, s);
});

test("filtro de publicações: retida ou liberada", () => {
  assert.equal(lerFiltroPublicacoes({ f_situacao: "retida" }).situacao, "retida");
  assert.equal(lerFiltroPublicacoes({ f_situacao: "x" }).situacao, "");
});

test("nome/partido nunca é coluna ordenável nem filtro (mesma regra do TabelaConsole)", () => {
  for (const c of ["coletor", "escopo", "situacao", "etapa", "linhas", "delta", "periodo", "duracao", "dataset", "fonte", "status", "apagadas", "inicio", "data", "origem", "invariantes", "revalidou", "motivo"]) assert.equal(colunaProibida(c), false, c);
  for (const c of ["nome", "partido", "popularidade"]) assert.equal(colunaProibida(c), true, c);
});

// ------------------------------------------------------------------------------------------------------------------------ cursor

test("cursor: ida e volta por tipo de id; defeito = primeira página, sem lançar", () => {
  const u = { ts: "2026-11-20T10:11:12.123456Z", id: "11111111-2222-4333-8444-555555555555" };
  assert.deepEqual(decodificarCursorExec(codificarCursorExec(u), "uuid"), u);
  const n = { ts: u.ts, id: "42" };
  assert.deepEqual(decodificarCursorExec(codificarCursorExec(n), "inteiro"), n);
  assert.equal(decodificarCursorExec(codificarCursorExec(n), "uuid"), null, "id inteiro não vale como uuid");
  assert.equal(decodificarCursorExec(codificarCursorExec(u), "inteiro"), null, "uuid não vale como inteiro");
  for (const ruim of [null, undefined, "", "x", "a_b", `${u.ts}_`, `${u.ts}_1_2`, "2026-11-20T10:11:12Z_1", `${u.ts}_${"9".repeat(30)}`, "x".repeat(300)]) assert.equal(decodificarCursorExec(ruim as string, "inteiro"), null, String(ruim));
});

// ------------------------------------------------------------------------------------------------------------------------ rótulos e formatação

test("rótulos de etapa em PT-BR de operador e de regra legível; regra desconhecida volta crua", () => {
  assert.deepEqual(ETAPAS_CANONICAS.map(rotuloEtapa), ["Extrair", "Receber", "Validar contrato", "Normalizar", "Portão de carga", "Carregar", "Derivar"]);
  assert.equal(rotuloRegra("volume"), "Contrato de volume");
  assert.equal(rotuloRegra("proporcao_delete"), "Trava de proporção de apagados");
  assert.equal(rotuloRegra("regra_nova_xyz"), "regra_nova_xyz");
  assert.equal(rotuloRegra(null), "sem regra");
});

test("situação da etapa: ok sucesso, registrada neutra com a explicação, reprovada erro (cor + ícone + texto vêm do Status)", () => {
  assert.deepEqual(statusDaEtapa("ok"), { tom: "sucesso", texto: "ok" });
  assert.deepEqual(statusDaEtapa("registrada"), { tom: "neutro", texto: "registrada (sem base para decidir)" });
  assert.deepEqual(statusDaEtapa("reprovada"), { tom: "erro", texto: "reprovada" });
  assert.equal(statusDaEtapa("outra").tom, "neutro");
});

test("status do run cobre os seis valores do banco, bloqueado em tom de erro, com texto", () => {
  assert.equal(STATUS_RUN.length, 6);
  for (const s of STATUS_RUN) assert.ok(statusDoRun(s).texto.length > 0, s);
  assert.deepEqual(statusDoRun("bloqueado"), { tom: "erro", texto: "Bloqueado pelo portão" });
  assert.equal(statusDoRun("succeeded").tom, "sucesso");
  assert.equal(statusDoRun("partial").tom, "alerta");
  assert.equal(statusDoRun("running").tom, "andamento");
  assert.equal(statusDoRun("skipped_unchanged").tom, "neutro");
  assert.equal(statusDoRun("desconhecido").tom, "neutro");
});

test("medido contra esperado em linguagem clara, com faixa completa, só mínimo, só máximo ou sem faixa", () => {
  assert.equal(medidoContraEsperado(120, 800, 1200), "medido 120; esperado entre 800 e 1.200");
  assert.equal(medidoContraEsperado(120, 800, null), "medido 120; esperado a partir de 800");
  assert.equal(medidoContraEsperado(5000, null, 1200), "medido 5.000; esperado até 1.200");
  assert.equal(medidoContraEsperado(4000, null, null), "medido 4.000; sem faixa esperada");
  assert.equal(medidoContraEsperado(null, 1, 2), "sem medida; esperado entre 1 e 2");
  assert.equal(textoEsperado(null, null), null);
  assert.equal(esperadoParaAtributo(800, 1200), "800-1200");
  assert.equal(esperadoParaAtributo(800, null), "800-");
  assert.equal(esperadoParaAtributo(null, null), "");
  assert.equal(inteiro(1234567), "1.234.567");
  assert.equal(inteiro(null), "—");
});

test("duração em PT-BR", () => {
  assert.equal(duracaoDeMs(850), "850 ms");
  assert.equal(duracaoDeMs(12_000), "12 s");
  assert.equal(duracaoDeMs(185_000), "3 min 05 s");
  assert.equal(duracaoDeMs(7_800_000), "2 h 10 min");
  assert.equal(duracaoDeMs(null), "—");
  assert.equal(duracaoDeMs(-5), "—");
});

// ------------------------------------------------------------------------------------------------------------------------ etapas e bloqueio

test("linha do tempo: ordem canônica independe da ordem de gravação; desempate pela hora e pelo id", () => {
  const e = [etapa({ id: "3", etapa: "derivar" }), etapa({ id: "1", etapa: "portao_carga" }), etapa({ id: "2", etapa: "extrair" }), etapa({ id: "4", etapa: "carregar" }), etapa({ id: "5", etapa: "validar_contrato" })];
  assert.deepEqual(ordenarEtapas(e).map((x) => x.etapa), ["extrair", "validar_contrato", "portao_carga", "carregar", "derivar"]);
  assert.deepEqual(e.map((x) => x.id), ["3", "1", "2", "4", "5"], "não muda a entrada");
  assert.deepEqual(ordenarEtapas([etapa({ id: "9", etapa: "etapa_nova" }), etapa({ id: "1", etapa: "extrair" })]).map((x) => x.etapa), ["extrair", "etapa_nova"]);
});

test("etapa de falha: a reprovada; sem reprovada, a última da ordem canônica; sem etapas, null", () => {
  const ok = [etapa({ id: "1", etapa: "extrair" }), etapa({ id: "2", etapa: "derivar" }), etapa({ id: "3", etapa: "carregar" })];
  assert.equal(etapaChave(ok)?.etapa, "derivar");
  const falha = [...ok, etapa({ id: "4", etapa: "portao_carga", situacao: "reprovada", regra: "volume" })];
  assert.equal(etapaChave(falha)?.etapa, "portao_carga");
  assert.equal(etapaChave([]), null);
});

test("resumo curto da etapa para as listas: título com a situação e a regra com medido contra esperado", () => {
  assert.equal(resumoDaEtapa(null), null);
  const r = resumoDaEtapa({ etapa: "portao_carga", situacao: "reprovada", regra: "volume", medido: 120, esperado_min: 800, esperado_max: 1200, motivo: null, run_id: "x" });
  assert.deepEqual(r, { titulo: "Portão de carga: reprovada", detalhe: "Contrato de volume: medido 120; esperado entre 800 e 1.200" });
  const ok = resumoDaEtapa({ etapa: "derivar", situacao: "ok", regra: null, medido: null, esperado_min: null, esperado_max: null, motivo: null, run_id: "x" });
  assert.deepEqual(ok, { titulo: "Derivar: ok", detalhe: null });
});

test("bloqueio: regra, medido e esperado da etapa reprovada, sem log; sem etapa, do delta bloqueado; sem nenhum, null", () => {
  const m = motivoDoBloqueio([etapa({ etapa: "extrair" }), etapa({ id: "2", etapa: "portao_carga", situacao: "reprovada", regra: "volume", medido: 120, esperado_min: 800, esperado_max: 1200, motivo: "fora da faixa" })], []);
  assert.equal(m?.regraNome, "Contrato de volume");
  assert.equal(m?.texto, "medido 120; esperado entre 800 e 1.200");
  assert.equal(m?.etapa, "portao_carga");
  const d = motivoDoBloqueio([], [delta({ tabela: "candidacies", escopo: "ano=2026", apagadas: 300, denominador: 1000, limite: 0.1, bloqueado: true })]);
  assert.equal(d?.regra, "proporcao_delete");
  assert.equal(d?.regraNome, "Trava de proporção de apagados");
  assert.equal(d?.texto, "medido 300; esperado até 100");
  assert.equal(motivoDoBloqueio([], [delta({})]), null);
});

test("trecho de log: primeiras 20 linhas, informa se cortou", () => {
  const t = Array.from({ length: 30 }, (_, i) => `l${i}`).join("\n");
  const r = primeirasLinhas(t, 20);
  assert.equal(r.trecho.split("\n").length, 20);
  assert.equal(r.cortou, true);
  assert.deepEqual(primeirasLinhas("a\nb"), { trecho: "a\nb", cortou: false });
  assert.deepEqual(primeirasLinhas(null), { trecho: "", cortou: false });
});

// ------------------------------------------------------------------------------------------------------------------------ delta e publicações

test("delta nas listas: só apagadas existem; col_deltas manda; sem col_deltas cai em rows_deleted; nulo = sem delta registrado; nunca + nem ~", () => {
  assert.equal(textoDeDelta({ n_deltas: 1, apagadas_delta: 30, desfeitas_delta: 0, rows_deleted: 99 }), "−30 apagadas", "não soma col_deltas com rows_deleted");
  assert.equal(textoDeDelta({ n_deltas: 1, apagadas_delta: 0, desfeitas_delta: 300, rows_deleted: 0 }), "300 apagadas e desfeitas", "delete desfeito não vira apagado");
  assert.equal(textoDeDelta({ n_deltas: 2, apagadas_delta: 10, desfeitas_delta: 5, rows_deleted: null }), "−10 apagadas; 5 apagadas e desfeitas");
  assert.equal(textoDeDelta({ n_deltas: 0, apagadas_delta: 0, desfeitas_delta: 0, rows_deleted: null }), "sem delta registrado");
  assert.equal(textoDeDelta({ n_deltas: 0, apagadas_delta: 0, desfeitas_delta: 0, rows_deleted: 0 }), "nada apagado", "zero informado é zero de verdade");
  assert.match(textoDeDelta({ n_deltas: 0, apagadas_delta: 0, desfeitas_delta: 0, rows_deleted: 1500 }), /^−1\.500 apagadas/);
  for (const d of [{ n_deltas: 1, apagadas_delta: 5, desfeitas_delta: 0, rows_deleted: 0 }, { n_deltas: 0, apagadas_delta: 0, desfeitas_delta: 0, rows_deleted: null }]) assert.ok(!/[+~]/.test(textoDeDelta(d)));
});

test("chaves apagadas: aviso 'mostrando 200 de N' só quando corta", () => {
  assert.equal(avisoDeCorte(10_000, 200), "mostrando 200 de 10.000");
  assert.equal(avisoDeCorte(200, 200), null);
  assert.equal(avisoDeCorte(3, 3), null);
});

test("publicação retida = não revalidou", () => {
  assert.equal(publicacaoRetida({ revalidou: false }), true);
  assert.equal(publicacaoRetida({ revalidou: true }), false);
});
