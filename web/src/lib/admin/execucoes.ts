// Execuções (spec §3.3 de replica/coletor-ux-spec.md, D338 F5b): lógica PURA da tela. Sem React, sem Next, sem banco: importável pelos testes (node --test).
// Duas entidades, que a tela nunca mistura sem dizer qual é qual:
//   - execução (adm_rodadas) = o que a central pediu; liga ao ETL por `invocation`;
//   - run (ingest_runs) = o que o ETL fez (agenda, linha de comando ou processador); é onde existem `bloqueado`, col_etapas e col_deltas.
// A página lê `searchParams`, valida AQUI contra listas fechadas e só então passa o valor à consulta: nada do que vem da URL vira SQL por texto.
import { PERIODOS } from "./atividade.ts";
import type { TomStatus } from "./status-tela.ts";
import type { ParamsUrl } from "./tabela-url.ts";

export const TAMANHO_PAGINA = 50;
export const DIAS_RUNS = 30;
export const MAX_CHAVES_NA_TELA = 200;

const primeiro = (v: string | readonly string[] | undefined): string => (typeof v === "string" ? v : v && v.length > 0 ? v[0] : "");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ehUuid = (x: unknown): x is string => typeof x === "string" && UUID.test(x);

// ------------------------------------------------------------------------------------------------------------------------ visões e abas

export const VISOES = [
  { id: "coletas", rotulo: "Execuções pedidas" },
  { id: "runs", rotulo: "Runs do ETL" },
  { id: "publicacoes", rotulo: "Publicações" },
] as const;
export type VisaoExecucoes = (typeof VISOES)[number]["id"];

/** `?visao=`: só os três valores; qualquer outro = coletas (o padrão). */
export function lerVisao(params: ParamsUrl): VisaoExecucoes {
  const v = primeiro(params.visao).trim();
  return VISOES.find((x) => x.id === v)?.id ?? "coletas";
}

export const ABAS_RUN = [
  { id: "etapas", rotulo: "Etapas" },
  { id: "delta", rotulo: "Delta" },
  { id: "resumo", rotulo: "Resumo" },
] as const;
export const ABAS_RODADA = [
  { id: "resumo", rotulo: "Resumo" },
  { id: "etapas", rotulo: "Etapas" },
  { id: "delta", rotulo: "Delta" },
] as const;
export type AbaRun = (typeof ABAS_RUN)[number]["id"];
export type AbaRodada = (typeof ABAS_RODADA)[number]["id"];

/** `?aba=` do detalhe do run: etapas, delta ou resumo; sem valor válido, etapas se o run tem etapas, senão resumo. */
export function lerAbaRun(params: ParamsUrl, temEtapas: boolean): AbaRun {
  const v = primeiro(params.aba).trim();
  const achada = ABAS_RUN.find((x) => x.id === v)?.id;
  return achada ?? (temEtapas ? "etapas" : "resumo");
}

/** `?aba=` do detalhe da execução: resumo (padrão), etapas ou delta. */
export function lerAbaRodada(params: ParamsUrl): AbaRodada {
  const v = primeiro(params.aba).trim();
  return ABAS_RODADA.find((x) => x.id === v)?.id ?? "resumo";
}

// ------------------------------------------------------------------------------------------------------------------------ filtros da URL

/** Situação de uma execução pedida. `bloqueada` não existe em adm_rodadas: é "algum run ligado por invocation está `bloqueado`". */
export const SITUACOES_COLETA = ["aberta", "em_andamento", "concluida", "interrompida", "falhou", "bloqueada"] as const;
export const ROTULO_SITUACAO_COLETA: Readonly<Record<string, string>> = {
  aberta: "Aberta",
  em_andamento: "Em andamento",
  concluida: "Concluída",
  interrompida: "Interrompida",
  falhou: "Falhou",
  bloqueada: "Bloqueada pelo portão",
};

export const STATUS_RUN = ["running", "succeeded", "partial", "failed", "skipped_unchanged", "bloqueado"] as const;

export type FiltroColetas = { situacao: string; coletor: string; horas: number };
export type FiltroRuns = { status: string; fonte: string; dataset: string };
export type FiltroPublicacoes = { situacao: string };

/** Texto livre de filtro (coletor, fonte, dataset): só caracteres de identificador, até 100; qualquer outra coisa = sem filtro. O banco o usa em `position()`, nunca em `like`. */
const IDENTIFICADOR = /^[A-Za-z0-9._:\-{}]{1,100}$/;
export const textoDeFiltro = (v: string): string => {
  const t = v.trim().toLowerCase();
  return IDENTIFICADOR.test(t) ? t : "";
};

export function lerFiltroColetas(params: ParamsUrl): FiltroColetas {
  const situacao = primeiro(params.f_situacao).trim();
  const periodo = primeiro(params.f_periodo).trim();
  return {
    situacao: (SITUACOES_COLETA as readonly string[]).includes(situacao) ? situacao : "",
    coletor: textoDeFiltro(primeiro(params.f_coletor)),
    horas: PERIODOS.find((p) => p.valor === periodo)?.horas ?? 0,
  };
}

export function lerFiltroRuns(params: ParamsUrl): FiltroRuns {
  const status = primeiro(params.f_status).trim();
  return {
    status: (STATUS_RUN as readonly string[]).includes(status) ? status : "",
    fonte: textoDeFiltro(primeiro(params.f_fonte)),
    dataset: textoDeFiltro(primeiro(params.f_dataset)),
  };
}

export const SITUACOES_PUBLICACAO = ["retida", "liberada"] as const;
export function lerFiltroPublicacoes(params: ParamsUrl): FiltroPublicacoes {
  const s = primeiro(params.f_situacao).trim();
  return { situacao: (SITUACOES_PUBLICACAO as readonly string[]).includes(s) ? s : "" };
}

// ------------------------------------------------------------------------------------------------------------------------ cursor

export type CursorExec = { ts: string; id: string };
const TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const ID_NUMERICO = /^[0-9]{1,18}$/;

/** "<instante UTC com microssegundos>_<id>" da última linha da página (ordem decrescente por (instante, id)). Mesmo desenho do cursor da Atividade; o id é uuid (execuções, runs) ou inteiro (publicações). */
export const codificarCursorExec = (c: CursorExec): string => `${c.ts}_${c.id}`;

/** Cursor da URL -> campos validados contra o tipo do id da visão; qualquer defeito = null (primeira página). Nunca lança. */
export function decodificarCursorExec(texto: string | null | undefined, idTipo: "uuid" | "inteiro"): CursorExec | null {
  if (typeof texto !== "string" || texto === "" || texto.length > 100) return null;
  const partes = texto.split("_");
  if (partes.length !== 2) return null;
  const [ts, id] = partes;
  if (!TS.test(ts)) return null;
  if (idTipo === "uuid") return UUID.test(id) ? { ts, id: id.toLowerCase() } : null;
  return ID_NUMERICO.test(id) ? { ts, id } : null;
}

// ------------------------------------------------------------------------------------------------------------------------ rótulos

/** Ordem canônica das etapas de col_etapas (D338.3). `publicar` NÃO está aqui: o ADR a cita, mas o banco guarda a publicação em col_publicacoes, não em col_etapas. */
export const ETAPAS_CANONICAS = ["extrair", "receber", "validar_contrato", "normalizar", "portao_carga", "carregar", "derivar"] as const;
export type EtapaCanonica = (typeof ETAPAS_CANONICAS)[number];

export const ROTULO_ETAPA: Readonly<Record<string, string>> = {
  extrair: "Extrair",
  receber: "Receber",
  validar_contrato: "Validar contrato",
  normalizar: "Normalizar",
  portao_carga: "Portão de carga",
  carregar: "Carregar",
  derivar: "Derivar",
  publicar: "Publicar",
};
export const rotuloEtapa = (e: string): string => ROTULO_ETAPA[e] ?? e.replaceAll("_", " ");

/** Regra do portão em linguagem de operador. Regra desconhecida volta como texto cru (nada some); nula = "sem regra". */
export const ROTULO_REGRA: Readonly<Record<string, string>> = {
  volume: "Contrato de volume",
  proporcao_delete: "Trava de proporção de apagados",
};
export const rotuloRegra = (r: string | null | undefined): string => (r && r.trim() !== "" ? (ROTULO_REGRA[r] ?? r) : "sem regra");

export type SituacaoEtapa = "ok" | "registrada" | "reprovada";
const SITUACAO_ETAPA: Readonly<Record<string, { tom: TomStatus; texto: string }>> = {
  ok: { tom: "sucesso", texto: "ok" },
  registrada: { tom: "neutro", texto: "registrada (sem base para decidir)" },
  reprovada: { tom: "erro", texto: "reprovada" },
};
/** Cor (tom), ícone e texto da situação da etapa. Valor desconhecido: neutro, com o valor escrito. */
export const statusDaEtapa = (s: string): { tom: TomStatus; texto: string } => SITUACAO_ETAPA[s] ?? { tom: "neutro", texto: s.replaceAll("_", " ") };

/** Status de ingest_runs (inclui `bloqueado`) no mesmo vocabulário de cor + ícone + texto do Status. NÃO usa status-tela.ts: aqui os valores são os do ETL, não os de adm_rodadas. */
const STATUS_DO_RUN: Readonly<Record<string, { tom: TomStatus; texto: string }>> = {
  running: { tom: "andamento", texto: "Em andamento" },
  succeeded: { tom: "sucesso", texto: "Concluído" },
  partial: { tom: "alerta", texto: "Parcial" },
  failed: { tom: "erro", texto: "Falhou" },
  skipped_unchanged: { tom: "neutro", texto: "Sem mudança (pulado)" },
  bloqueado: { tom: "erro", texto: "Bloqueado pelo portão" },
};
export const statusDoRun = (s: string): { tom: TomStatus; texto: string } => STATUS_DO_RUN[s] ?? { tom: "neutro", texto: s.replaceAll("_", " ") || "Sem estado" };

export const ROTULO_STATUS_RUN: Readonly<Record<string, string>> = Object.fromEntries(STATUS_RUN.map((s) => [s, STATUS_DO_RUN[s].texto]));

// ------------------------------------------------------------------------------------------------------------------------ números

const fmt = new Intl.NumberFormat("pt-BR");
/** Inteiro em PT-BR ("1.200"); nulo = "—". */
export const inteiro = (n: number | null | undefined): string => (n === null || n === undefined || !Number.isFinite(n) ? "—" : fmt.format(n));

/** Faixa esperada em texto: "entre 800 e 1.200", "a partir de 800", "até 1.200" ou null quando não há faixa. */
export function textoEsperado(min: number | null, max: number | null): string | null {
  if (min !== null && max !== null) return `entre ${inteiro(min)} e ${inteiro(max)}`;
  if (min !== null) return `a partir de ${inteiro(min)}`;
  if (max !== null) return `até ${inteiro(max)}`;
  return null;
}

/** "medido 120; esperado entre 800 e 1.200". Sem medida: "sem medida"; sem faixa: "sem faixa esperada". */
export function medidoContraEsperado(medido: number | null, min: number | null, max: number | null): string {
  const m = medido === null ? "sem medida" : `medido ${inteiro(medido)}`;
  const e = textoEsperado(min, max);
  return `${m}; ${e === null ? "sem faixa esperada" : `esperado ${e}`}`;
}

/** Valor para data-esperado (estável para as specs): "800-1200", "800-", "-1200" ou "". */
export const esperadoParaAtributo = (min: number | null, max: number | null): string => (min === null && max === null ? "" : `${min ?? ""}-${max ?? ""}`);

/** Duração curta em PT-BR a partir de milissegundos ("850 ms", "12 s", "3 min 05 s", "2 h 10 min"); nulo = "—". */
export function duracaoDeMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, "0")} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

/** Fração em porcentagem ("10%", "2,5%"); nulo = null. */
export function porcentagem(f: number | null): string | null {
  if (f === null || !Number.isFinite(f)) return null;
  return `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(f * 100)}%`;
}

// ------------------------------------------------------------------------------------------------------------------------ tipos das linhas

export type PaginaDe<L> = { linhas: L[]; cursorProxima: string | null };

export type EtapaChave = { etapa: string; situacao: string; regra: string | null; medido: number | null; esperado_min: number | null; esperado_max: number | null; motivo: string | null; run_id: string | null };

export type LinhaColeta = {
  id: string;
  coletor: string;
  modo: string;
  recorte: unknown;
  status: string;
  so_pendencias: boolean;
  invocation: string | null;
  iniciada_em: string;
  finalizada_em: string | null;
  duracao_s: number | null;
  n_runs: number;
  n_bloqueados: number;
  linhas_entrada: number | null;
  linhas_saida: number | null;
  linhas_rejeitadas: number | null;
  apagadas_run: number | null;
  n_deltas: number;
  apagadas_delta: number;
  desfeitas_delta: number;
  etapa: EtapaChave | null;
  cursor_ts: string;
};

export type LinhaRun = {
  id: string;
  dataset: string;
  fonte_slug: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  duracao_ms: number | null;
  rows_read: number | null;
  rows_upserted: number;
  rows_rejected: number;
  rows_deleted: number | null;
  invocation: string | null;
  n_deltas: number;
  apagadas_delta: number;
  desfeitas_delta: number;
  etapa: EtapaChave | null;
  cursor_ts: string;
};

export type LinhaPublicacao = { id: string; criado_em: string; origem: string; invariantes_quebradas: number; revalidou: boolean; motivo: string | null; cursor_ts: string };

export type EtapaRun = { id: string; run_id: string; etapa: string; situacao: string; regra: string | null; medido: number | null; esperado_min: number | null; esperado_max: number | null; motivo: string | null; criado_em: string };

export type DeltaRun = {
  id: string;
  run_id: string;
  tabela: string;
  escopo: string;
  apagadas: number;
  denominador: number;
  limite: number | null;
  bloqueado: boolean;
  desfeito: boolean;
  forcado_justificativa: string | null;
  n_chaves: number;
  chaves: string[];
};

// ------------------------------------------------------------------------------------------------------------------------ delta em texto

/**
 * Coluna "Delta" das listas. REGRA (declarada, sem somar fontes diferentes): col_deltas manda quando há registro; só sem col_deltas cai no contador `rows_deleted` do run.
 * Não existem "inseridas" nem "atualizadas" no banco: a tela NÃO as inventa. `rows_deleted` nulo = o job não informou (não é zero); zero é zero de verdade.
 */
export function textoDeDelta(d: { n_deltas: number; apagadas_delta: number; desfeitas_delta: number; rows_deleted: number | null }): string {
  if (d.n_deltas > 0) {
    const partes: string[] = [];
    if (d.apagadas_delta > 0) partes.push(`−${inteiro(d.apagadas_delta)} apagadas`);
    if (d.desfeitas_delta > 0) partes.push(`${inteiro(d.desfeitas_delta)} apagadas e desfeitas`);
    return partes.length > 0 ? partes.join("; ") : "nada apagado";
  }
  if (d.rows_deleted === null) return "sem delta registrado";
  return d.rows_deleted > 0 ? `−${inteiro(d.rows_deleted)} apagadas (contador do run, sem chaves)` : "nada apagado";
}

// ------------------------------------------------------------------------------------------------------------------------ etapas e bloqueio

const posicao = (e: string): number => {
  const i = (ETAPAS_CANONICAS as readonly string[]).indexOf(e);
  return i < 0 ? ETAPAS_CANONICAS.length : i;
};

/** Etapas na ordem canônica; empate (mesma etapa, ou etapa desconhecida) pela hora e pelo id. Não muda o array de entrada. */
export function ordenarEtapas<T extends { etapa: string; criado_em: string; id: string }>(etapas: readonly T[]): T[] {
  return [...etapas].sort((a, b) => posicao(a.etapa) - posicao(b.etapa) || a.criado_em.localeCompare(b.criado_em) || Number(a.id) - Number(b.id));
}

/** Etapa que explica o run: a REPROVADA (a primeira na ordem canônica); sem reprovada, a última etapa. Sem etapas = null. */
export function etapaChave<T extends { etapa: string; situacao: string; criado_em: string; id: string }>(etapas: readonly T[]): T | null {
  const o = ordenarEtapas(etapas);
  if (o.length === 0) return null;
  return o.find((e) => e.situacao === "reprovada") ?? o[o.length - 1];
}

export type MotivoBloqueio = { regra: string | null; regraNome: string; medido: number | null; esperadoMin: number | null; esperadoMax: number | null; texto: string; motivo: string | null; etapa: string | null };

/**
 * Bloco de alerta do topo do run `bloqueado`: regra, medido e esperado, sem abrir log. Vem da etapa reprovada; sem etapa reprovada, de um col_deltas bloqueado
 * (apagadas contra o limite do denominador); sem nenhum dos dois, null (a tela diz que o run foi bloqueado mas não registrou a regra).
 */
export function motivoDoBloqueio(etapas: readonly EtapaRun[], deltas: readonly DeltaRun[]): MotivoBloqueio | null {
  const e = ordenarEtapas(etapas).find((x) => x.situacao === "reprovada");
  if (e) return { regra: e.regra, regraNome: rotuloRegra(e.regra), medido: e.medido, esperadoMin: e.esperado_min, esperadoMax: e.esperado_max, texto: medidoContraEsperado(e.medido, e.esperado_min, e.esperado_max), motivo: e.motivo, etapa: e.etapa };
  const d = deltas.find((x) => x.bloqueado);
  if (d) {
    const max = d.limite !== null ? Math.floor(d.limite * d.denominador) : null;
    return { regra: "proporcao_delete", regraNome: rotuloRegra("proporcao_delete"), medido: d.apagadas, esperadoMin: null, esperadoMax: max, texto: medidoContraEsperado(d.apagadas, null, max), motivo: `${d.tabela}: ${d.escopo}`, etapa: "portao_carga" };
  }
  return null;
}

/** Texto curto da coluna "Etapa atual ou de falha" das listas: "Portão de carga: reprovada" + (regra, medido contra esperado, quando há). */
export function resumoDaEtapa(e: EtapaChave | null): { titulo: string; detalhe: string | null } | null {
  if (!e) return null;
  const temMedida = e.medido !== null || e.esperado_min !== null || e.esperado_max !== null;
  const detalhe = e.regra || temMedida ? `${rotuloRegra(e.regra)}${temMedida ? `: ${medidoContraEsperado(e.medido, e.esperado_min, e.esperado_max)}` : ""}` : null;
  return { titulo: `${rotuloEtapa(e.etapa)}: ${statusDaEtapa(e.situacao).texto}`, detalhe: e.situacao === "ok" && !temMedida ? null : detalhe };
}

/** Trecho de log: as primeiras `n` linhas (padrão 20) do texto; informa se cortou. */
export function primeirasLinhas(texto: string | null | undefined, n = 20): { trecho: string; cortou: boolean } {
  if (!texto) return { trecho: "", cortou: false };
  const linhas = texto.split("\n");
  return { trecho: linhas.slice(0, n).join("\n"), cortou: linhas.length > n };
}

/** Publicação retida = o portão de publicação NÃO invalidou o cache. É contenção (o cache segura até o TTL de 1 h), não isolamento. */
export const publicacaoRetida = (p: Pick<LinhaPublicacao, "revalidou">): boolean => !p.revalidou;
export const TEXTO_RETENCAO = "Publicação retida contém por até 1 hora: o dado já está gravado e o cache fica até o TTL, então é contenção para corrigir ou reverter, não isolamento.";

/** Frase que a tela usa no lugar de uma lista de chaves apagadas cortada. */
export function avisoDeCorte(total: number, mostradas: number): string | null {
  return total > mostradas ? `mostrando ${inteiro(mostradas)} de ${inteiro(total)}` : null;
}
