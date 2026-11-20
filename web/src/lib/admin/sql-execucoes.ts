// Consultas SÓ DE LEITURA da tela Execuções (D338 F5b). Texto puro: sem Next, sem banco (o teste admin-execucoes.test.ts confere que nenhuma escreve).
// Tabelas lidas: adm_rodadas, ingest_runs, sources, col_etapas, col_deltas, col_publicacoes (o admin_central tem select nelas). Relógio do BANCO (now()).
// Desempenho: PAGINA primeiro (CTE `pagina`, limit n+1) e só então agrega as etapas e os deltas das linhas da página, em UMA passada por CTE (sem N+1).
// Índices que existem: ingest_runs_started_idx, ingest_runs(source_id, dataset, started_at), col_etapas_run_idx, col_deltas_run_idx, adm_rodadas_invocation_idx.
// Pendências de índice (NÃO criados aqui; faixa de migração é do orquestrador): ingest_runs (invocation) where invocation is not null (o vínculo execução -> runs e o filtro "bloqueada"
// leem ingest_runs inteira, uma vez por consulta); ingest_runs (status) where status = 'bloqueado'; col_publicacoes (criado_em desc, id desc) quando a tabela crescer.
// O cursor é (instante, id) em texto UTC com microssegundos, como o da Atividade; '' = primeira página (o nullif evita converter '' em uuid/bigint, que o Postgres dobraria em constante e recusaria).

// Ordem canônica das etapas (a mesma de ETAPAS_CANONICAS em execucoes.ts; o teste confere).
const ORDEM_ETAPAS = `array['extrair', 'receber', 'validar_contrato', 'normalizar', 'portao_carga', 'carregar', 'derivar']::text[]`;
const CURSOR_TS = (col: string) => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/**
 * Visão "coletas": execuções pedidas (adm_rodadas) da mais recente para a mais antiga.
 * $1 situação ('' = todas; 'bloqueada' = algum run ligado por invocation está bloqueado), $2 coletor (texto em minúsculas, '' = todos), $3 horas (0 = sem limite),
 * $4 cursor_ts, $5 cursor_id (uuid em texto), $6 limite.
 * Linhas somadas dos runs ligados (rows_read, rows_upserted, rows_rejected); apagadas: col_deltas efetivas (não desfeitas) e desfeitas à parte, mais o contador rows_deleted dos runs.
 * Etapa: a REPROVADA (a do run mais recente e, nele, a mais adiante na ordem canônica); sem reprovada, a última etapa do run mais recente.
 */
export const SQL_EXEC_COLETAS = `with pagina as (
  select r.id, r.coletor, r.modo, r.recorte, r.status, r.so_pendencias, r.invocation, r.iniciada_em, r.finalizada_em,
         extract(epoch from coalesce(r.finalizada_em, now()) - r.iniciada_em)::float8 as duracao_s,
         ${CURSOR_TS("r.iniciada_em")} as cursor_ts
  from adm_rodadas r
  where ($1::text = ''
         or ($1::text = 'bloqueada' and r.invocation is not null and r.invocation in (select b.invocation from ingest_runs b where b.status = 'bloqueado' and b.invocation is not null))
         or ($1::text <> 'bloqueada' and r.status = $1::text))
    and ($2::text = '' or position($2::text in lower(r.coletor)) > 0)
    and ($3::int = 0 or r.iniciada_em >= now() - make_interval(hours => $3::int))
    and ($4::text = '' or (r.iniciada_em, r.id) < (nullif($4::text, '')::timestamptz, nullif($5::text, '')::uuid))
  order by r.iniciada_em desc, r.id desc
  limit $6::int
), runs as (
  select i.id, i.invocation, i.status, i.started_at, i.rows_read, i.rows_upserted, i.rows_rejected, i.rows_deleted
  from ingest_runs i
  where i.invocation in (select invocation from pagina where invocation is not null)
), agg as (
  select invocation, count(*)::int as n_runs, count(*) filter (where status = 'bloqueado')::int as n_bloqueados,
         sum(rows_read) as linhas_entrada, sum(rows_upserted) as linhas_saida, sum(rows_rejected) as linhas_rejeitadas, sum(rows_deleted) as apagadas_run
  from runs group by invocation
), etapa as (
  select distinct on (r.invocation) r.invocation, r.id::text as run_id, e.etapa, e.situacao, e.regra, e.medido, e.esperado_min, e.esperado_max, e.motivo
  from runs r join col_etapas e on e.run_id = r.id
  order by r.invocation, (e.situacao = 'reprovada') desc, r.started_at desc, coalesce(array_position(${ORDEM_ETAPAS}, e.etapa), 99) desc, e.id desc
), delta as (
  select r.invocation, count(*)::int as n_deltas,
         coalesce(sum(d.apagadas) filter (where not d.desfeito), 0) as apagadas_delta,
         coalesce(sum(d.apagadas) filter (where d.desfeito), 0) as desfeitas_delta
  from runs r join col_deltas d on d.run_id = r.id
  group by r.invocation
)
select p.id::text as id, p.coletor, p.modo, p.recorte, p.status, p.so_pendencias, p.invocation, p.iniciada_em, p.finalizada_em, p.duracao_s, p.cursor_ts,
       coalesce(a.n_runs, 0) as n_runs, coalesce(a.n_bloqueados, 0) as n_bloqueados,
       a.linhas_entrada, a.linhas_saida, a.linhas_rejeitadas, a.apagadas_run,
       coalesce(d.n_deltas, 0) as n_deltas, coalesce(d.apagadas_delta, 0) as apagadas_delta, coalesce(d.desfeitas_delta, 0) as desfeitas_delta,
       e.run_id as etapa_run_id, e.etapa, e.situacao as etapa_situacao, e.regra as etapa_regra, e.medido as etapa_medido, e.esperado_min as etapa_esperado_min, e.esperado_max as etapa_esperado_max, e.motivo as etapa_motivo
from pagina p
left join agg a on a.invocation = p.invocation
left join etapa e on e.invocation = p.invocation
left join delta d on d.invocation = p.invocation
order by p.iniciada_em desc, p.id desc
`;

/**
 * Visão "runs": runs do ETL (ingest_runs) dos últimos 30 dias, do mais recente para o mais antigo.
 * $1 status ('' = todos, inclui 'bloqueado'), $2 fonte (texto do slug, minúsculas, '' = todas), $3 dataset (texto, minúsculas, '' = todos), $4 cursor_ts, $5 cursor_id (uuid), $6 limite.
 */
export const SQL_EXEC_RUNS = `with pagina as (
  select i.id, i.dataset, s.slug as fonte_slug, i.status, i.started_at, i.finished_at, i.rows_read, i.rows_upserted, i.rows_rejected, i.rows_deleted, i.invocation,
         coalesce(i.duration_ms::float8, extract(epoch from coalesce(i.finished_at, now()) - i.started_at) * 1000) as duracao_ms,
         ${CURSOR_TS("i.started_at")} as cursor_ts
  from ingest_runs i join sources s on s.id = i.source_id
  where i.started_at >= now() - interval '30 days'
    and ($1::text = '' or i.status = $1::text)
    and ($2::text = '' or position($2::text in lower(s.slug)) > 0)
    and ($3::text = '' or position($3::text in lower(i.dataset)) > 0)
    and ($4::text = '' or (i.started_at, i.id) < (nullif($4::text, '')::timestamptz, nullif($5::text, '')::uuid))
  order by i.started_at desc, i.id desc
  limit $6::int
), etapa as (
  select distinct on (e.run_id) e.run_id, e.etapa, e.situacao, e.regra, e.medido, e.esperado_min, e.esperado_max, e.motivo
  from col_etapas e
  where e.run_id in (select id from pagina)
  order by e.run_id, (e.situacao = 'reprovada') desc, coalesce(array_position(${ORDEM_ETAPAS}, e.etapa), 99) desc, e.id desc
), delta as (
  select d.run_id, count(*)::int as n_deltas,
         coalesce(sum(d.apagadas) filter (where not d.desfeito), 0) as apagadas_delta,
         coalesce(sum(d.apagadas) filter (where d.desfeito), 0) as desfeitas_delta
  from col_deltas d
  where d.run_id in (select id from pagina)
  group by d.run_id
)
select p.id::text as id, p.dataset, p.fonte_slug, p.status, p.started_at, p.finished_at, p.duracao_ms, p.rows_read, p.rows_upserted, p.rows_rejected, p.rows_deleted, p.invocation, p.cursor_ts,
       coalesce(d.n_deltas, 0) as n_deltas, coalesce(d.apagadas_delta, 0) as apagadas_delta, coalesce(d.desfeitas_delta, 0) as desfeitas_delta,
       e.etapa, e.situacao as etapa_situacao, e.regra as etapa_regra, e.medido as etapa_medido, e.esperado_min as etapa_esperado_min, e.esperado_max as etapa_esperado_max, e.motivo as etapa_motivo
from pagina p
left join etapa e on e.run_id = p.id
left join delta d on d.run_id = p.id
order by p.started_at desc, p.id desc
`;

/**
 * Visão "publicações": col_publicacoes (D338.3b), da mais recente para a mais antiga.
 * $1 situação ('' = todas, 'retida' = revalidou false, 'liberada' = revalidou true), $2 cursor_ts, $3 cursor_id (inteiro em texto), $4 limite.
 */
export const SQL_EXEC_PUBLICACOES = `select id::text as id, criado_em, origem, invariantes_quebradas, revalidou, motivo, ${CURSOR_TS("criado_em")} as cursor_ts
from col_publicacoes
where ($1::text = '' or ($1::text = 'retida' and not revalidou) or ($1::text = 'liberada' and revalidou))
  and ($2::text = '' or (criado_em, id) < (nullif($2::text, '')::timestamptz, nullif($3::text, '')::bigint))
order by criado_em desc, id desc
limit $4::int
`;

/** Cabeçalho de um run ($1 uuid). error e traceback só vêm aqui (nunca nas listas); a execução de origem é a mais recente com a mesma invocation. */
export const SQL_EXEC_RUN = `select i.id::text as id, i.dataset, s.slug as fonte_slug, s.name as fonte_nome, i.status, i.started_at, i.finished_at, i.duration_ms, i.input_checksum,
       i.rows_read, i.rows_upserted, i.rows_rejected, i.rows_deleted, i.code_version, i.invocation, i.error, i.notes, left(i.traceback, 20000) as traceback,
       (select r.id::text from adm_rodadas r where i.invocation is not null and r.invocation = i.invocation order by r.iniciada_em desc, r.id desc limit 1) as rodada_id,
       now() as agora
from ingest_runs i join sources s on s.id = i.source_id
where i.id = $1::uuid
`;

/** Etapas de um run ($1 uuid), em ordem de gravação (a tela reordena pela ordem canônica). */
export const SQL_EXEC_RUN_ETAPAS = `select id::text as id, run_id::text as run_id, etapa, situacao, regra, medido, esperado_min, esperado_max, motivo, criado_em
from col_etapas where run_id = $1::uuid order by id
`;

/** Deltas de um run ($1 uuid). As chaves vêm CORTADAS no banco (as primeiras 200 de até 10.000) e o total vem em n_chaves. */
export const SQL_EXEC_RUN_DELTAS = `select id::text as id, run_id::text as run_id, tabela, escopo, apagadas, denominador, limite, bloqueado, desfeito, forcado_justificativa,
       cardinality(chaves_apagadas)::int as n_chaves, chaves_apagadas[1:200] as chaves
from col_deltas where run_id = $1::uuid order by id
`;

/** Publicações próximas de um run: de started_at até finished_at + 1 h ($1 started_at ISO, $2 finished_at ISO ou '' = ainda não terminou -> agora). */
export const SQL_EXEC_RUN_PUBLICACOES = `select id::text as id, criado_em, origem, invariantes_quebradas, revalidou, motivo
from col_publicacoes
where criado_em >= $1::timestamptz and criado_em <= coalesce(nullif($2::text, '')::timestamptz, now()) + interval '1 hour'
order by criado_em, id
limit 20
`;

/** Runs ligados a uma execução por invocation ($1 texto), do mais antigo ao mais recente; busca 51 para saber se cortou em 50. */
export const SQL_EXEC_RODADA_RUNS = `select i.id::text as id, i.dataset, s.slug as fonte_slug, i.status, i.started_at, i.finished_at, i.duration_ms, i.rows_read, i.rows_upserted, i.rows_rejected, i.rows_deleted
from ingest_runs i join sources s on s.id = i.source_id
where i.invocation = $1::text
order by i.started_at, i.id
limit 51
`;

/** Etapas de TODOS os runs ligados a uma execução ($1 invocation): uma consulta só. */
export const SQL_EXEC_RODADA_ETAPAS = `select e.id::text as id, e.run_id::text as run_id, e.etapa, e.situacao, e.regra, e.medido, e.esperado_min, e.esperado_max, e.motivo, e.criado_em
from col_etapas e
where e.run_id in (select i.id from ingest_runs i where i.invocation = $1::text order by i.started_at, i.id limit 50)
order by e.run_id, e.id
`;

/** Deltas de TODOS os runs ligados a uma execução ($1 invocation); chaves cortadas em 200, como no run. */
export const SQL_EXEC_RODADA_DELTAS = `select d.id::text as id, d.run_id::text as run_id, d.tabela, d.escopo, d.apagadas, d.denominador, d.limite, d.bloqueado, d.desfeito, d.forcado_justificativa,
       cardinality(d.chaves_apagadas)::int as n_chaves, d.chaves_apagadas[1:200] as chaves
from col_deltas d
where d.run_id in (select i.id from ingest_runs i where i.invocation = $1::text order by i.started_at, i.id limit 50)
order by d.run_id, d.id
`;

export const CONSULTAS_EXECUCOES: Readonly<Record<string, string>> = {
  SQL_EXEC_COLETAS,
  SQL_EXEC_RUNS,
  SQL_EXEC_PUBLICACOES,
  SQL_EXEC_RUN,
  SQL_EXEC_RUN_ETAPAS,
  SQL_EXEC_RUN_DELTAS,
  SQL_EXEC_RUN_PUBLICACOES,
  SQL_EXEC_RODADA_RUNS,
  SQL_EXEC_RODADA_ETAPAS,
  SQL_EXEC_RODADA_DELTAS,
};

export { ORDEM_ETAPAS };
