import "server-only";
import { ErroNaoEncontrado } from "./consultas.ts";
import { exigirAdmin } from "./guarda.ts";
import { lendo, iso, num, type Linha } from "./leitura-banco.ts";
import {
  codificarCursorExec,
  decodificarCursorExec,
  ehUuid,
  TAMANHO_PAGINA,
  type DeltaRun,
  type EtapaChave,
  type EtapaRun,
  type FiltroColetas,
  type FiltroPublicacoes,
  type FiltroRuns,
  type LinhaColeta,
  type LinhaPublicacao,
  type LinhaRun,
  type PaginaDe,
} from "./execucoes.ts";
import {
  SQL_EXEC_COLETAS,
  SQL_EXEC_PUBLICACOES,
  SQL_EXEC_RODADA_DELTAS,
  SQL_EXEC_RODADA_ETAPAS,
  SQL_EXEC_RODADA_RUNS,
  SQL_EXEC_RUN,
  SQL_EXEC_RUN_DELTAS,
  SQL_EXEC_RUN_ETAPAS,
  SQL_EXEC_RUN_PUBLICACOES,
  SQL_EXEC_RUNS,
} from "./sql-execucoes.ts";

// Consultas da tela Execuções (D338 F5b). Mesma regra de consultas.ts: toda função exportada começa por `exigirAdmin()`, usa o pool próprio (db.ts, role admin_central) e só LÊ.
// Erro de banco vira `ErroLeituraBanco` (mensagem fixa); a página mostra o estado erro_leitura. As cadeias SQL moram em sql-execucoes.ts.

const limiteValido = (n: number): number => (Number.isInteger(n) && n >= 1 && n <= 200 ? n : TAMANHO_PAGINA);

function etapaDe(l: Linha, runId: string | null): EtapaChave | null {
  const etapa = l.etapa;
  if (typeof etapa !== "string") return null;
  return {
    etapa,
    situacao: String(l.etapa_situacao),
    regra: typeof l.etapa_regra === "string" ? l.etapa_regra : null,
    medido: num(l.etapa_medido),
    esperado_min: num(l.etapa_esperado_min),
    esperado_max: num(l.etapa_esperado_max),
    motivo: typeof l.etapa_motivo === "string" ? l.etapa_motivo : null,
    run_id: runId,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------- listas

/** Uma página de execuções pedidas (adm_rodadas) com os totais dos runs ligados por invocation. Cursor inválido = primeira página; busca uma linha a mais, sem corte fixo. */
export async function listaColetas(filtro: FiltroColetas, cursorTexto: string | null, limite = TAMANHO_PAGINA): Promise<PaginaDe<LinhaColeta>> {
  await exigirAdmin();
  const n = limiteValido(limite);
  const c = decodificarCursorExec(cursorTexto, "uuid");
  return lendo(async (q) => {
    const rows = await q(SQL_EXEC_COLETAS, [filtro.situacao, filtro.coletor, filtro.horas, c?.ts ?? "", c?.id ?? "", n + 1]);
    const pagina: LinhaColeta[] = rows.slice(0, n).map((l) => ({
      id: String(l.id),
      coletor: String(l.coletor),
      modo: String(l.modo),
      recorte: l.recorte ?? null,
      status: String(l.status),
      so_pendencias: l.so_pendencias === true,
      invocation: typeof l.invocation === "string" ? l.invocation : null,
      iniciada_em: iso(l.iniciada_em) ?? "",
      finalizada_em: iso(l.finalizada_em),
      duracao_s: num(l.duracao_s),
      n_runs: num(l.n_runs) ?? 0,
      n_bloqueados: num(l.n_bloqueados) ?? 0,
      linhas_entrada: num(l.linhas_entrada),
      linhas_saida: num(l.linhas_saida),
      linhas_rejeitadas: num(l.linhas_rejeitadas),
      apagadas_run: num(l.apagadas_run),
      n_deltas: num(l.n_deltas) ?? 0,
      apagadas_delta: num(l.apagadas_delta) ?? 0,
      desfeitas_delta: num(l.desfeitas_delta) ?? 0,
      etapa: etapaDe(l, typeof l.etapa_run_id === "string" ? l.etapa_run_id : null),
      cursor_ts: String(l.cursor_ts),
    }));
    const ultima = pagina[pagina.length - 1];
    return { linhas: pagina, cursorProxima: rows.length > n && ultima ? codificarCursorExec({ ts: ultima.cursor_ts, id: ultima.id }) : null };
  });
}

/** Uma página de runs do ETL (últimos 30 dias). */
export async function listaRuns(filtro: FiltroRuns, cursorTexto: string | null, limite = TAMANHO_PAGINA): Promise<PaginaDe<LinhaRun>> {
  await exigirAdmin();
  const n = limiteValido(limite);
  const c = decodificarCursorExec(cursorTexto, "uuid");
  return lendo(async (q) => {
    const rows = await q(SQL_EXEC_RUNS, [filtro.status, filtro.fonte, filtro.dataset, c?.ts ?? "", c?.id ?? "", n + 1]);
    const pagina: LinhaRun[] = rows.slice(0, n).map((l) => ({
      id: String(l.id),
      dataset: String(l.dataset),
      fonte_slug: String(l.fonte_slug),
      status: String(l.status),
      started_at: iso(l.started_at) ?? "",
      finished_at: iso(l.finished_at),
      duracao_ms: num(l.duracao_ms),
      rows_read: num(l.rows_read),
      rows_upserted: num(l.rows_upserted) ?? 0,
      rows_rejected: num(l.rows_rejected) ?? 0,
      rows_deleted: num(l.rows_deleted),
      invocation: typeof l.invocation === "string" ? l.invocation : null,
      n_deltas: num(l.n_deltas) ?? 0,
      apagadas_delta: num(l.apagadas_delta) ?? 0,
      desfeitas_delta: num(l.desfeitas_delta) ?? 0,
      etapa: etapaDe(l, String(l.id)),
      cursor_ts: String(l.cursor_ts),
    }));
    const ultima = pagina[pagina.length - 1];
    return { linhas: pagina, cursorProxima: rows.length > n && ultima ? codificarCursorExec({ ts: ultima.cursor_ts, id: ultima.id }) : null };
  });
}

const publicacaoDe = (l: Linha): LinhaPublicacao => ({
  id: String(l.id),
  criado_em: iso(l.criado_em) ?? "",
  origem: String(l.origem),
  invariantes_quebradas: num(l.invariantes_quebradas) ?? 0,
  revalidou: l.revalidou === true,
  motivo: typeof l.motivo === "string" ? l.motivo : null,
  cursor_ts: typeof l.cursor_ts === "string" ? l.cursor_ts : "",
});

/** Uma página de publicações (col_publicacoes, D338.3b). O id é inteiro (bigserial): o cursor valida dígitos, não uuid. */
export async function listaPublicacoes(filtro: FiltroPublicacoes, cursorTexto: string | null, limite = TAMANHO_PAGINA): Promise<PaginaDe<LinhaPublicacao>> {
  await exigirAdmin();
  const n = limiteValido(limite);
  const c = decodificarCursorExec(cursorTexto, "inteiro");
  return lendo(async (q) => {
    const rows = await q(SQL_EXEC_PUBLICACOES, [filtro.situacao, c?.ts ?? "", c?.id ?? "", n + 1]);
    const pagina = rows.slice(0, n).map(publicacaoDe);
    const ultima = pagina[pagina.length - 1];
    return { linhas: pagina, cursorProxima: rows.length > n && ultima ? codificarCursorExec({ ts: ultima.cursor_ts, id: ultima.id }) : null };
  });
}

// ---------------------------------------------------------------------------------------------------------------------------- run

export type RunDetalhe = {
  id: string;
  dataset: string;
  fonte_slug: string;
  fonte_nome: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  input_checksum: string | null;
  rows_read: number | null;
  rows_upserted: number;
  rows_rejected: number;
  rows_deleted: number | null;
  code_version: string | null;
  invocation: string | null;
  error: string | null;
  notes: string | null;
  traceback: string | null;
  rodada_id: string | null;
  agora: string | null;
};

const etapaRunDe = (l: Linha): EtapaRun => ({
  id: String(l.id),
  run_id: String(l.run_id),
  etapa: String(l.etapa),
  situacao: String(l.situacao),
  regra: typeof l.regra === "string" ? l.regra : null,
  medido: num(l.medido),
  esperado_min: num(l.esperado_min),
  esperado_max: num(l.esperado_max),
  motivo: typeof l.motivo === "string" ? l.motivo : null,
  criado_em: iso(l.criado_em) ?? "",
});

const deltaRunDe = (l: Linha): DeltaRun => ({
  id: String(l.id),
  run_id: String(l.run_id),
  tabela: String(l.tabela),
  escopo: String(l.escopo),
  apagadas: num(l.apagadas) ?? 0,
  denominador: num(l.denominador) ?? 0,
  limite: num(l.limite),
  bloqueado: l.bloqueado === true,
  desfeito: l.desfeito === true,
  forcado_justificativa: typeof l.forcado_justificativa === "string" ? l.forcado_justificativa : null,
  n_chaves: num(l.n_chaves) ?? 0,
  chaves: Array.isArray(l.chaves) ? l.chaves.map((x) => String(x)) : [],
});

export type DetalheDoRun = { run: RunDetalhe; etapas: EtapaRun[]; deltas: DeltaRun[]; publicacoes: LinhaPublicacao[] };

/** Run completo (cabeçalho, etapas, deltas e publicações próximas). Id malformado ou inexistente = ErroNaoEncontrado (a página responde 404); malformado nem chega ao banco. */
export async function detalheDoRun(id: string): Promise<DetalheDoRun> {
  await exigirAdmin();
  if (!ehUuid(id)) throw new ErroNaoEncontrado("run");
  return lendo(async (q) => {
    const r = (await q(SQL_EXEC_RUN, [id.toLowerCase()]))[0];
    if (!r) throw new ErroNaoEncontrado("run");
    const run: RunDetalhe = {
      id: String(r.id),
      dataset: String(r.dataset),
      fonte_slug: String(r.fonte_slug),
      fonte_nome: String(r.fonte_nome),
      status: String(r.status),
      started_at: iso(r.started_at) ?? "",
      finished_at: iso(r.finished_at),
      duration_ms: num(r.duration_ms),
      input_checksum: typeof r.input_checksum === "string" && r.input_checksum !== "" ? r.input_checksum : null,
      rows_read: num(r.rows_read),
      rows_upserted: num(r.rows_upserted) ?? 0,
      rows_rejected: num(r.rows_rejected) ?? 0,
      rows_deleted: num(r.rows_deleted),
      code_version: typeof r.code_version === "string" ? r.code_version : null,
      invocation: typeof r.invocation === "string" ? r.invocation : null,
      error: typeof r.error === "string" && r.error !== "" ? r.error : null,
      notes: typeof r.notes === "string" && r.notes !== "" ? r.notes : null,
      traceback: typeof r.traceback === "string" && r.traceback !== "" ? r.traceback : null,
      rodada_id: typeof r.rodada_id === "string" ? r.rodada_id : null,
      agora: iso(r.agora),
    };
    const etapas = (await q(SQL_EXEC_RUN_ETAPAS, [run.id])).map(etapaRunDe);
    const deltas = (await q(SQL_EXEC_RUN_DELTAS, [run.id])).map(deltaRunDe);
    const publicacoes = (await q(SQL_EXEC_RUN_PUBLICACOES, [run.started_at, run.finished_at ?? ""])).map(publicacaoDe);
    return { run, etapas, deltas, publicacoes };
  });
}

// ---------------------------------------------------------------------------------------------------------------------------- execução (adm_rodadas) -> runs

export type RunLigado = { id: string; dataset: string; fonte_slug: string; status: string; started_at: string; finished_at: string | null; duration_ms: number | null; rows_read: number | null; rows_upserted: number; rows_rejected: number; rows_deleted: number | null };
export type RunsDaExecucao = { runs: RunLigado[]; cortou: boolean; etapas: EtapaRun[]; deltas: DeltaRun[] };

/** Runs ligados a uma execução por `invocation`, com as etapas e os deltas de todos (3 consultas, sem N+1). Invocation vazia = nenhum run, sem tocar no banco. */
export async function runsDaExecucao(invocation: string | null): Promise<RunsDaExecucao> {
  await exigirAdmin();
  if (invocation === null || invocation.trim() === "" || invocation.length > 200) return { runs: [], cortou: false, etapas: [], deltas: [] };
  return lendo(async (q) => {
    const rows = await q(SQL_EXEC_RODADA_RUNS, [invocation]);
    const runs: RunLigado[] = rows.slice(0, 50).map((l) => ({
      id: String(l.id),
      dataset: String(l.dataset),
      fonte_slug: String(l.fonte_slug),
      status: String(l.status),
      started_at: iso(l.started_at) ?? "",
      finished_at: iso(l.finished_at),
      duration_ms: num(l.duration_ms),
      rows_read: num(l.rows_read),
      rows_upserted: num(l.rows_upserted) ?? 0,
      rows_rejected: num(l.rows_rejected) ?? 0,
      rows_deleted: num(l.rows_deleted),
    }));
    if (runs.length === 0) return { runs, cortou: false, etapas: [], deltas: [] };
    const etapas = (await q(SQL_EXEC_RODADA_ETAPAS, [invocation])).map(etapaRunDe);
    const deltas = (await q(SQL_EXEC_RODADA_DELTAS, [invocation])).map(deltaRunDe);
    return { runs, cortou: rows.length > 50, etapas, deltas };
  });
}
