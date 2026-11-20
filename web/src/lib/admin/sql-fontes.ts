// Consultas SÓ DE LEITURA das Fontes (F5b). Texto puro: sem Next, sem banco (o teste admin-fontes.test.ts confere que nenhuma escreve nem lê dado de pessoa).
// Tabelas lidas: cad_orgaos, cad_fontes, cad_fonte_estado, cad_fonte_eventos, cad_conjuntos, cad_fonte_metricas, ingest_runs, col_etapas, col_deltas, dataset_stamps, sources.
// O relógio é o do BANCO (now()). Run -> conjunto -> fonte pelo MESMO caminho da view cad_fonte_metricas: cad_conjunto_de(dataset), calculado uma vez por dataset distinto.
import { CTE_FONTE_SLA } from "./sql-fonte-sla.ts";
import type { ColunaOrdemFonte } from "./fontes.ts";
import type { Direcao } from "./tabela-url.ts";

/** Ordenação da lista: mapa FECHADO id -> expressão SQL. Nada que vem da URL entra no texto da consulta além de uma destas chaves e de asc/desc. */
export const ORDEM_SQL_FONTES: Readonly<Record<ColunaOrdemFonte, string>> = {
  fonte: "lower(f.nome)",
  orgao: "lower(o.nome)",
  estado: "case c.estado when 'degradada' then 0 when 'suspensa' then 1 when 'ativa' then 2 else 3 end",
  ultima_leitura: "c.ultima_boa",
  falhas: "m.runs_falha",
};
const ORDEM_PADRAO = "case c.estado when 'degradada' then 0 when 'suspensa' then 1 when 'ativa' then 2 else 3 end asc, lower(o.nome) asc, lower(f.nome) asc";

/**
 * Lista de fontes. $1 órgão ('' = todos), $2 estado, $3 nível, $4 acesso, $5 slug da fonte (todos já validados por lerFiltrosFontes).
 * `comMetricas` false: sem a view de medidas (leitura parcial; a ordenação por falhas some).
 */
export function sqlListaFontes(ordem: { coluna: ColunaOrdemFonte; dir: Direcao } | null, comMetricas: boolean): string {
  const coluna = ordem && (comMetricas || ordem.coluna !== "falhas") ? ordem : null;
  const dir = coluna?.dir === "desc" ? "desc" : "asc";
  const orderBy = coluna ? `${ORDEM_SQL_FONTES[coluna.coluna]} ${dir} nulls last, lower(f.nome) asc, f.slug asc` : `${ORDEM_PADRAO}, f.slug asc`;
  const metricas = comMetricas
    ? `m.runs, m.runs_falha, m.runs_bloqueado, m.sucesso, m.estabilidade, m.conformidade, m.pontualidade, m.bloqueios`
    : `null::int as runs, null::int as runs_falha, null::int as runs_bloqueado, null::numeric as sucesso, null::numeric as estabilidade, null::numeric as conformidade, null::numeric as pontualidade, null::int as bloqueios`;
  return `with ${CTE_FONTE_SLA}
select f.slug as fonte_slug, f.nome as fonte_nome, o.slug as orgao_slug, o.nome as orgao_nome, o.descricao as orgao_descricao,
       f.nivel_confianca, f.acesso, c.estado, c.sla_horas, c.ultima_boa, c.proxima_prevista, c.sla_vencida, now() as agora,
       ${metricas}
from cad_fontes f
join cad_orgaos o on o.slug = f.orgao_slug
join fonte_sla_calc c on c.fonte_slug = f.slug
${comMetricas ? "left join cad_fonte_metricas m on m.fonte_slug = f.slug" : ""}
where ($1::text = '' or o.slug = $1::text)
  and ($2::text = '' or c.estado = $2::text)
  and ($3::text = '' or f.nivel_confianca = $3::text)
  and ($4::text = '' or f.acesso = $4::text)
  and ($5::text = '' or f.slug = $5::text)
order by ${orderBy}
`;
}

/** Órgãos que têm fonte, para o filtro. Sem parâmetros. */
export const SQL_FONTES_ORGAOS = `select o.slug, o.nome from cad_orgaos o where exists (select 1 from cad_fontes f where f.orgao_slug = o.slug) order by lower(o.nome), o.slug
`;

/** Cabeçalho da ficha. $1 slug. Uma linha ou nenhuma. */
export const SQL_FONTE_FICHA = `with ${CTE_FONTE_SLA}
select f.slug as fonte_slug, f.nome as fonte_nome, o.slug as orgao_slug, o.nome as orgao_nome, o.descricao as orgao_descricao,
       f.nivel_confianca, f.acesso, f.formato, f.licenca, f.url_padrao, f.cadencia, f.exige_chave, f.traz, f.sla_horas as sla_declarado,
       c.estado, c.sla_horas, c.ultima_boa, c.proxima_prevista, c.sla_vencida, now() as agora,
       e.responsavel, e.anotacao, e.sla_horas_efetivo, e.atualizado_em as estado_em,
       m.runs, m.runs_falha, m.runs_bloqueado, m.sucesso, m.estabilidade, m.conformidade, m.pontualidade, m.bloqueios
from cad_fontes f
join cad_orgaos o on o.slug = f.orgao_slug
join fonte_sla_calc c on c.fonte_slug = f.slug
left join cad_fonte_estado e on e.fonte_slug = f.slug
left join cad_fonte_metricas m on m.fonte_slug = f.slug
where f.slug = $1::text
`;

/** Histórico de estado e demais eventos da fonte, do mais recente ao mais antigo. $1 slug. antes e depois voltam em texto (o jsonb é lido na tela). */
export const SQL_FONTE_EVENTOS = `select id::text as id, tipo, antes::text as antes, depois::text as depois, detalhe, em
from cad_fonte_eventos
where fonte_slug = $1::text
order by em desc, id desc
limit 100
`;

/** Última mudança de layout detectada. $1 slug. */
export const SQL_FONTE_LAYOUT = `select id::text as id, tipo, antes::text as antes, depois::text as depois, detalhe, em
from cad_fonte_eventos
where fonte_slug = $1::text and tipo = 'layout'
order by em desc, id desc
limit 1
`;

/** Conjuntos da fonte, com o último delta (col_deltas do run mais recente que tenha delta, casado pelo conjunto). $1 slug. */
export const SQL_FONTE_CONJUNTOS = `select c.dataset, c.territorio, c.incremental, c.tabela_destino, c.politica_ausentes, c.faixa_volume::text as faixa_volume, c.denominador_delete,
       ud.run_id, ud.apagadas, ud.denominador, ud.limite, ud.bloqueado, ud.desfeito, ud.criado_em as delta_em
from cad_conjuntos c
left join lateral (
  select r.id::text as run_id, d.apagadas, d.denominador, d.limite, d.bloqueado, d.desfeito, d.criado_em
  from col_deltas d
  join ingest_runs r on r.id = d.run_id
  where r.dataset ~ cad_padrao_regex(c.dataset) and cad_conjunto_de(r.dataset) = c.dataset
  order by d.criado_em desc, d.id desc
  limit 1
) ud on true
where c.fonte_slug = $1::text
order by c.dataset
`;

/** Contrato de entrada de cada conjunto da fonte. $1 slug. */
export const SQL_FONTE_CONTRATOS = `select c.dataset, c.contrato_entrada::text as contrato_entrada
from cad_conjuntos c
where c.fonte_slug = $1::text
order by c.dataset
`;

/** Runs da fonte: o dataset de cada run casa um conjunto da fonte (mesmo caminho da view de medidas). Etapa de falha = primeira etapa reprovada. $1 slug, $2 limite. */
export const SQL_FONTE_RUNS = `with cand as (
  select distinct r.dataset
  from ingest_runs r
  where exists (select 1 from cad_conjuntos c where c.fonte_slug = $1::text and r.dataset ~ cad_padrao_regex(c.dataset))
), mapa as (
  select cand.dataset, cad_conjunto_de(cand.dataset) as conjunto from cand
)
select r.id::text as id, r.dataset, mapa.conjunto, r.status, r.started_at, r.finished_at,
       coalesce(r.duration_ms, (extract(epoch from (r.finished_at - r.started_at)) * 1000)::bigint) as duration_ms,
       r.rows_read, r.rows_upserted, r.rows_rejected,
       fe.etapa as etapa_falha, fe.motivo as etapa_motivo, fe.regra as etapa_regra, fe.medido as etapa_medido, fe.esperado_min as etapa_min, fe.esperado_max as etapa_max
from ingest_runs r
join mapa on mapa.dataset = r.dataset
join cad_conjuntos c on c.dataset = mapa.conjunto and c.fonte_slug = $1::text
left join lateral (
  select e.etapa, e.motivo, e.regra, e.medido, e.esperado_min, e.esperado_max
  from col_etapas e
  where e.run_id = r.id and e.situacao = 'reprovada'
  order by e.id
  limit 1
) fe on true
order by r.started_at desc, r.id desc
limit $2::int
`;

/** Série diária reconstruída dos runs: os 30 últimos dias (dia de Brasília) com a contagem por situação. Runs em andamento ficam fora (como na view de medidas). $1 slug. */
export const SQL_FONTE_SERIE_DIARIA = `with dias as (
  select ((now() at time zone 'America/Sao_Paulo')::date - g) as dia from generate_series(0, 29) as g
), cand as (
  select distinct r.dataset
  from ingest_runs r
  where r.started_at >= now() - interval '31 days'
    and exists (select 1 from cad_conjuntos c where c.fonte_slug = $1::text and r.dataset ~ cad_padrao_regex(c.dataset))
), mapa as (
  select cand.dataset, cad_conjunto_de(cand.dataset) as conjunto from cand
), rr as (
  select r.status, ((r.started_at at time zone 'America/Sao_Paulo')::date) as dia
  from ingest_runs r
  join mapa on mapa.dataset = r.dataset
  join cad_conjuntos c on c.dataset = mapa.conjunto and c.fonte_slug = $1::text
  where r.started_at >= now() - interval '31 days' and r.status <> 'running'
)
select to_char(d.dia, 'YYYY-MM-DD') as dia,
       count(rr.status) filter (where rr.status = 'succeeded')::int as succeeded,
       count(rr.status) filter (where rr.status = 'skipped_unchanged')::int as skipped_unchanged,
       count(rr.status) filter (where rr.status = 'partial')::int as partial,
       count(rr.status) filter (where rr.status = 'failed')::int as failed,
       count(rr.status) filter (where rr.status = 'bloqueado')::int as bloqueado
from dias d
left join rr on rr.dia = d.dia
group by d.dia
order by d.dia desc
`;

/** Runs bloqueados dos últimos 30 dias com o motivo do portão (etapa reprovada: regra, medido, esperado). $1 slug. */
export const SQL_FONTE_BLOQUEADOS = `with cand as (
  select distinct r.dataset
  from ingest_runs r
  where r.started_at >= now() - interval '30 days' and r.status = 'bloqueado'
    and exists (select 1 from cad_conjuntos c where c.fonte_slug = $1::text and r.dataset ~ cad_padrao_regex(c.dataset))
), mapa as (
  select cand.dataset, cad_conjunto_de(cand.dataset) as conjunto from cand
)
select r.id::text as id, r.dataset, r.started_at,
       fe.etapa as etapa_falha, fe.motivo as etapa_motivo, fe.regra as etapa_regra, fe.medido as etapa_medido, fe.esperado_min as etapa_min, fe.esperado_max as etapa_max
from ingest_runs r
join mapa on mapa.dataset = r.dataset
join cad_conjuntos c on c.dataset = mapa.conjunto and c.fonte_slug = $1::text
left join lateral (
  select e.etapa, e.motivo, e.regra, e.medido, e.esperado_min, e.esperado_max
  from col_etapas e
  where e.run_id = r.id and e.situacao = 'reprovada'
  order by (e.etapa = 'portao_carga') desc, e.id
  limit 1
) fe on true
where r.started_at >= now() - interval '30 days' and r.status = 'bloqueado'
order by r.started_at desc, r.id desc
limit 50
`;

export const CONSULTAS_FONTES = { SQL_FONTES_ORGAOS, SQL_FONTE_FICHA, SQL_FONTE_EVENTOS, SQL_FONTE_LAYOUT, SQL_FONTE_CONJUNTOS, SQL_FONTE_CONTRATOS, SQL_FONTE_RUNS, SQL_FONTE_SERIE_DIARIA, SQL_FONTE_BLOQUEADOS } as const;
