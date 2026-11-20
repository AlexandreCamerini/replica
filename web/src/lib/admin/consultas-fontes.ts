import "server-only";
import { ErroLeituraBanco } from "./consultas.ts";
import { exigirAdmin } from "./guarda.ts";
import { iso, lendo, num, type Linha } from "./leitura-banco.ts";
import { lerJson, type ColunaOrdemFonte, type ConjuntoFonte, type ContratoConjunto, type EventoFonte, type FalhaDeEtapa, type FichaFonte, type FiltrosFontes, type LinhaFonte, type MedidasFonte, type QualidadeFonte, type RunFonte } from "./fontes.ts";
import { SQL_FONTE_BLOQUEADOS, SQL_FONTE_CONJUNTOS, SQL_FONTE_CONTRATOS, SQL_FONTE_EVENTOS, SQL_FONTE_FICHA, SQL_FONTE_LAYOUT, SQL_FONTE_RUNS, SQL_FONTE_SERIE_DIARIA, SQL_FONTES_ORGAOS, sqlListaFontes } from "./sql-fontes.ts";
import type { Direcao } from "./tabela-url.ts";

// Consultas das Fontes (F5b). Mesma regra de consultas.ts: toda função exportada começa por `exigirAdmin()`, usa o pool da central (leitura-banco.ts) e só LÊ (AC-19).
// Erro de banco vira `ErroLeituraBanco`; as páginas tratam como estado erro_leitura.

const texto = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

function medidasDe(r: Linha): MedidasFonte {
  return { runs: num(r.runs), sucesso: num(r.sucesso), bloqueios: num(r.bloqueios), conformidade: num(r.conformidade), estabilidade: num(r.estabilidade), pontualidade: num(r.pontualidade) };
}

function linhaDe(r: Linha): LinhaFonte {
  return {
    fonte_slug: String(r.fonte_slug),
    fonte_nome: String(r.fonte_nome),
    orgao_slug: String(r.orgao_slug),
    orgao_nome: String(r.orgao_nome),
    orgao_descricao: String(r.orgao_descricao ?? ""),
    nivel_confianca: String(r.nivel_confianca),
    acesso: String(r.acesso),
    estado: String(r.estado),
    sla_horas: num(r.sla_horas),
    ultima_boa: iso(r.ultima_boa),
    proxima_prevista: iso(r.proxima_prevista),
    sla_vencida: r.sla_vencida === true,
    agora: iso(r.agora),
    medidas: medidasDe(r),
    runs_falha: num(r.runs_falha),
  };
}

export type ListaFontes = { linhas: LinhaFonte[]; orgaos: { slug: string; nome: string }[]; medidasIndisponiveis: boolean };

/** Lista de fontes. Se a leitura das medidas (view cad_fonte_metricas) falhar, a lista volta SEM elas e com `medidasIndisponiveis` (estado parcial); se a lista em si falhar, lança ErroLeituraBanco. */
export async function listaDeFontes(f: FiltrosFontes, ordem: { coluna: ColunaOrdemFonte; dir: Direcao } | null): Promise<ListaFontes> {
  await exigirAdmin();
  const params = [f.orgao, f.estado, f.nivel, f.acesso, f.fonte];
  const orgaos = await lendo(async (q) => (await q<{ slug: string; nome: string }>(SQL_FONTES_ORGAOS)).map((o) => ({ slug: String(o.slug), nome: String(o.nome) })));
  try {
    const linhas = await lendo(async (q) => (await q(sqlListaFontes(ordem, true), params)).map(linhaDe));
    return { linhas, orgaos, medidasIndisponiveis: false };
  } catch (e) {
    if (!(e instanceof ErroLeituraBanco)) throw e;
    const linhas = await lendo(async (q) => (await q(sqlListaFontes(ordem, false), params)).map(linhaDe));
    return { linhas, orgaos, medidasIndisponiveis: true };
  }
}

/** Cabeçalho da ficha; null = a fonte não existe. */
export async function fichaDaFonte(slug: string): Promise<FichaFonte | null> {
  await exigirAdmin();
  return lendo(async (q) => {
    const r = (await q(SQL_FONTE_FICHA, [slug]))[0];
    if (!r) return null;
    return {
      ...linhaDe(r),
      formato: texto(r.formato),
      licenca: texto(r.licenca),
      url_padrao: String(r.url_padrao),
      cadencia: texto(r.cadencia),
      exige_chave: texto(r.exige_chave),
      traz: texto(r.traz),
      sla_declarado: num(r.sla_declarado),
      sla_efetivo: num(r.sla_horas_efetivo),
      responsavel: texto(r.responsavel),
      anotacao: texto(r.anotacao),
      estado_em: iso(r.estado_em),
      runs_bloqueado: num(r.runs_bloqueado),
    };
  });
}

const eventoDe = (r: Linha): EventoFonte => ({ id: String(r.id), tipo: String(r.tipo), antes: lerJson(r.antes), depois: lerJson(r.depois), detalhe: texto(r.detalhe), em: iso(r.em) });

/** Histórico da fonte (estado e demais mudanças), do mais recente ao mais antigo. */
export async function eventosDaFonte(slug: string): Promise<EventoFonte[]> {
  await exigirAdmin();
  return lendo(async (q) => (await q(SQL_FONTE_EVENTOS, [slug])).map(eventoDe));
}

/** Última mudança de layout detectada, ou null. */
export async function ultimoLayoutDaFonte(slug: string): Promise<EventoFonte | null> {
  await exigirAdmin();
  return lendo(async (q) => {
    const r = (await q(SQL_FONTE_LAYOUT, [slug]))[0];
    return r ? eventoDe(r) : null;
  });
}

export async function conjuntosDaFonte(slug: string): Promise<ConjuntoFonte[]> {
  await exigirAdmin();
  return lendo(async (q) =>
    (await q(SQL_FONTE_CONJUNTOS, [slug])).map((r) => ({
      dataset: String(r.dataset),
      territorio: String(r.territorio),
      incremental: r.incremental === true,
      tabela_destino: texto(r.tabela_destino),
      politica_ausentes: texto(r.politica_ausentes),
      faixa_volume: lerJson(r.faixa_volume),
      run_id: texto(r.run_id),
      apagadas: num(r.apagadas),
      denominador: num(r.denominador),
      limite: num(r.limite),
      bloqueado: r.bloqueado === null || r.bloqueado === undefined ? null : r.bloqueado === true,
      desfeito: r.desfeito === null || r.desfeito === undefined ? null : r.desfeito === true,
      delta_em: iso(r.delta_em),
    })),
  );
}

export async function contratosDaFonte(slug: string): Promise<ContratoConjunto[]> {
  await exigirAdmin();
  return lendo(async (q) => (await q(SQL_FONTE_CONTRATOS, [slug])).map((r) => ({ dataset: String(r.dataset), contrato: lerJson(r.contrato_entrada) })));
}

const falhaDe = (r: Linha): FalhaDeEtapa | null =>
  texto(r.etapa_falha) === null ? null : { etapa: String(r.etapa_falha), motivo: texto(r.etapa_motivo), regra: texto(r.etapa_regra), medido: num(r.etapa_medido), min: num(r.etapa_min), max: num(r.etapa_max) };

/** Últimos `limite` runs da fonte (1 a 200), com a primeira etapa reprovada de cada um. */
export async function runsDaFonte(slug: string, limite = 50): Promise<RunFonte[]> {
  await exigirAdmin();
  const n = Math.min(200, Math.max(1, Math.trunc(limite)));
  return lendo(async (q) =>
    (await q(SQL_FONTE_RUNS, [slug, n])).map((r) => ({
      id: String(r.id),
      dataset: String(r.dataset),
      conjunto: texto(r.conjunto),
      status: String(r.status),
      started_at: iso(r.started_at),
      finished_at: iso(r.finished_at),
      duration_ms: num(r.duration_ms),
      rows_read: num(r.rows_read),
      rows_upserted: num(r.rows_upserted),
      rows_rejected: num(r.rows_rejected),
      falha: falhaDe(r),
    })),
  );
}

/** Série diária de runs por situação (30 dias, reconstruída dos runs) e os runs bloqueados do período com o motivo do portão. */
export async function qualidadeDaFonte(slug: string): Promise<QualidadeFonte> {
  await exigirAdmin();
  return lendo(async (q) => {
    const serie = (await q(SQL_FONTE_SERIE_DIARIA, [slug])).map((r) => ({
      dia: String(r.dia),
      succeeded: num(r.succeeded) ?? 0,
      skipped_unchanged: num(r.skipped_unchanged) ?? 0,
      partial: num(r.partial) ?? 0,
      failed: num(r.failed) ?? 0,
      bloqueado: num(r.bloqueado) ?? 0,
    }));
    const bloqueados = (await q(SQL_FONTE_BLOQUEADOS, [slug])).map((r) => ({ id: String(r.id), dataset: String(r.dataset), started_at: iso(r.started_at), falha: falhaDe(r) }));
    return { serie, bloqueados };
  });
}
