import "server-only";
import { ErroLeituraBanco } from "./consultas.ts";
import { sqlAdmin } from "./db.ts";
import { exigirAdmin } from "./guarda.ts";
import { codificarCursor, decodificarCursor, TAMANHO_PAGINA, type FiltroAtividade, type LinhaAtividade } from "./atividade.ts";
import { lerAndamento, type DadosVisao } from "./visao-geral.ts";
import { SQL_ATIVIDADE, SQL_VISAO_ALERTAS, SQL_VISAO_FONTES, SQL_VISAO_PUBLICACAO_RETIDA, SQL_VISAO_REFERENCIAS_VENCIDAS, SQL_VISAO_RUNS_BLOQUEADOS, SQL_VISAO_COLETA_ACOES, SQL_VISAO_COLETA_POR_SITUACAO, SQL_VISAO_EM_ANDAMENTO, SQL_VISAO_REVISAO_ACOES, SQL_VISAO_REVISAO_POR_CLASSE, SQL_VISAO_RODADAS_COM_PROBLEMA } from "./sql-visao.ts";

// Consultas da Visão geral e da Atividade (F5a). Mesma regra de consultas.ts: toda função exportada começa por `exigirAdmin()`, usa o pool próprio (db.ts) e só LÊ.
// Erro de banco vira `ErroLeituraBanco` (a mesma classe de consultas.ts: as páginas já a tratam como erro_leitura); a mensagem é fixa, sem detalhe técnico.

type Param = string | number | boolean | null;
type Linha = Record<string, unknown>;

const codigoDe = (e: unknown): string => (e && typeof e === "object" && "code" in e && typeof (e as { code: unknown }).code === "string" ? (e as { code: string }).code : "sem_codigo");

async function lendo<T>(fn: (q: <R = Linha>(texto: string, params?: Param[]) => Promise<R[]>) => Promise<T>): Promise<T> {
  try {
    const sql = sqlAdmin() as unknown as { unsafe: (texto: string, params?: never) => PromiseLike<unknown> };
    return await fn(async <R,>(texto: string, params: Param[] = []) => (await sql.unsafe(texto, params as never)) as unknown as R[]);
  } catch (e) {
    if (e instanceof ErroLeituraBanco) throw e;
    console.error("[admin] erro de leitura do banco:", codigoDe(e)); // só o código do Postgres: nunca a mensagem, a URL nem variável de ambiente
    throw new ErroLeituraBanco();
  }
}

const iso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

// ---------------------------------------------------------------------------------------------------------------------------- Visão geral

export async function dadosDaVisao(): Promise<DadosVisao> {
  await exigirAdmin();
  return lendo(async (q) => {
    const a = (await q<{ acoes_com_falha_24h: number; pendencias_vencidas: number; pendencias_vencem_24h: number; agora: unknown }>(SQL_VISAO_ALERTAS))[0];
    const problemas = await q<{ id: string; coletor: string; modo: string; status: string; iniciada_em: unknown; finalizada_em: unknown }>(SQL_VISAO_RODADAS_COM_PROBLEMA);
    const andando = await q<{ id: string; coletor: string; modo: string; status: string; iniciada_em: unknown; decorrido_s: number; andamento: unknown }>(SQL_VISAO_EM_ANDAMENTO);
    const coleta = await q<{ status: string; total: number }>(SQL_VISAO_COLETA_POR_SITUACAO);
    const revisao = await q<{ classe: string; total: number; vencidas: number; vencem_24h: number }>(SQL_VISAO_REVISAO_POR_CLASSE);
    const acoes = async (sql: string) => {
      const r = (await q<{ na_fila: number; em_execucao: number }>(sql))[0];
      return { naFila: r?.na_fila ?? 0, emExecucao: r?.em_execucao ?? 0 };
    };
    const coletaAcoes = await acoes(SQL_VISAO_COLETA_ACOES);
    const revisaoAcoes = await acoes(SQL_VISAO_REVISAO_ACOES);
    // F5b: alertas de fonte, portão, publicação e referência. Se alguma dessas leituras falhar (migração ainda não aplicada), a Visão geral inteira vira parcial: nunca mostra "sem alerta" por engano.
    const fontes = await q<{ fonte_slug: string; nome: string; estado: string; sla_vencida: boolean; ultima_boa: unknown; sla_horas: number | null }>(SQL_VISAO_FONTES);
    const bloqueados = await q<{ id: string; dataset: string; started_at: unknown; regra: string | null }>(SQL_VISAO_RUNS_BLOQUEADOS);
    const retida = (await q<{ criado_em: unknown; invariantes_quebradas: number; origem: string }>(SQL_VISAO_PUBLICACAO_RETIDA))[0];
    const refs = (await q<{ total: number; mais_antiga: unknown }>(SQL_VISAO_REFERENCIAS_VENCIDAS))[0];
    return {
      fontesAlerta: fontes.map((f) => ({ slug: f.fonte_slug, nome: f.nome, estado: f.estado, slaVencida: f.sla_vencida === true, slaHoras: f.sla_horas, ultimaBoa: iso(f.ultima_boa) })),
      runsBloqueados: bloqueados.map((b) => ({ id: b.id, dataset: b.dataset, iniciado_em: iso(b.started_at), regra: b.regra })),
      publicacaoRetida: retida ? { criado_em: iso(retida.criado_em), invariantes: retida.invariantes_quebradas, origem: retida.origem } : null,
      referenciasVencidas: { total: refs?.total ?? 0, maisAntiga: iso(refs?.mais_antiga) },
      agora: iso(a.agora),
      acoesComFalha24h: a.acoes_com_falha_24h,
      pendenciasVencidas: a.pendencias_vencidas,
      pendenciasVencem24h: a.pendencias_vencem_24h,
      rodadasComProblema: problemas.map((r) => ({ id: r.id, coletor: r.coletor, modo: r.modo, status: r.status, iniciada_em: iso(r.iniciada_em), finalizada_em: iso(r.finalizada_em) })),
      emAndamento: andando.map((r) => ({ id: r.id, coletor: r.coletor, modo: r.modo, status: r.status, iniciada_em: iso(r.iniciada_em), decorrido_s: r.decorrido_s, ...lerAndamento(r.andamento) })),
      coletaPorSituacao: Object.fromEntries(coleta.map((c) => [c.status, c.total])),
      revisaoPorClasse: Object.fromEntries(revisao.map((c) => [c.classe, { total: c.total, vencidas: c.vencidas, vencem24h: c.vencem_24h }])),
      coletaAcoes,
      revisaoAcoes,
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------------------- Atividade

export type PaginaAtividade = { linhas: LinhaAtividade[]; cursorProxima: string | null };

/** Uma página de ações. Cursor inválido = primeira página. Busca uma linha a mais para saber se há próxima, sem corte fixo. */
export async function atividade(filtro: FiltroAtividade, cursorTexto: string | null, limite = TAMANHO_PAGINA): Promise<PaginaAtividade> {
  await exigirAdmin();
  const n = Number.isInteger(limite) && limite >= 1 && limite <= 200 ? limite : TAMANHO_PAGINA;
  const c = decodificarCursor(cursorTexto);
  return lendo(async (q) => {
    const linhas = await q<Omit<LinhaAtividade, "criado_em" | "finalizado_em"> & { criado_em: unknown; finalizado_em: unknown }>(SQL_ATIVIDADE, [filtro.tipo, filtro.estado, filtro.autor, filtro.horas, c?.ts ?? "", c?.id ?? "", n + 1]);
    const pagina = linhas.slice(0, n).map((l) => ({ ...l, criado_em: iso(l.criado_em) ?? "", finalizado_em: iso(l.finalizado_em) }) as LinhaAtividade);
    const ultima = pagina[pagina.length - 1];
    return { linhas: pagina, cursorProxima: linhas.length > n && ultima ? codificarCursor({ ts: ultima.cursor_ts, id: ultima.id }) : null };
  });
}
