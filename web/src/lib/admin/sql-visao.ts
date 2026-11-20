// Consultas SÓ DE LEITURA da Visão geral e da Atividade (F5a). Texto puro: sem Next, sem banco, sem import de sql.ts (o teste admin-visao.test.ts confere que nenhuma escreve).
import { CTE_FONTE_SLA } from "./sql-fonte-sla.ts";
// Também (F5b): cad_fontes/cad_fonte_estado, dataset_stamps, ingest_runs, col_etapas, col_publicacoes e adm_alertas_referencia.
// Tabelas lidas: adm_pedidos, adm_pedidos_decisao, adm_rodadas e adm_pendencias (o admin_central tem select nelas desde a 0153). Relógio do BANCO (now()).

/**
 * Atividade: as duas filas de ação, unidas, da mais recente para a mais antiga, com paginação por cursor (criado_em, id).
 * $1 tipo ('' = todos), $2 estado ('' = todos), $3 autor em minúsculas ('' = todos; 'cli' = sem e-mail, feita pela linha de comando), $4 horas (0 = sem limite),
 * $5 cursor_ts em texto UTC ('' = primeira página; o nullif evita converter '' em data, que o Postgres dobraria em constante e recusaria), $6 cursor_id (texto), $7 limite (inteiro). Os valores já passaram pelas listas fechadas de lib/admin/atividade.ts.
 */
export const SQL_ATIVIDADE = `with a as (
  select 'pedido'::text as origem, id::text as id, tipo, status, criado_em, finalizado_em, por_email, erro, rodada_id::text as rodada_id, parametros, null::text as pendencia_id
    from adm_pedidos
  union all
  select 'decisao'::text, id::text, acao, status, criado_em, finalizado_em, por_email, erro, null::text, null::jsonb, pendencia_id::text
    from adm_pedidos_decisao
  union all
  select 'fonte'::text, id::text, 'fonte_' || acao, status, criado_em, finalizado_em, por_email, erro, null::text,
         jsonb_build_object('fonte_slug', fonte_slug, 'acao', acao, 'valor', valor), null::text
    from adm_pedidos_fonte
)
select origem, id, tipo, status, criado_em, finalizado_em, por_email, erro, rodada_id, parametros, pendencia_id,
       to_char(criado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_ts
from a
where ($1::text = '' or tipo = $1::text)
  and ($2::text = '' or status = $2::text)
  and ($3::text = '' or lower(coalesce(por_email, 'cli')) = $3::text)
  and ($4::int = 0 or criado_em >= now() - make_interval(hours => $4::int))
  and ($5::text = '' or (criado_em, id) < (nullif($5::text, '')::timestamptz, $6::text))
order by criado_em desc, id desc
limit $7::int
`;

/** Alertas da Visão geral: contagens numa linha só. Ações que falharam e pendências vencidas ou que vencem em 24 h. */
export const SQL_VISAO_ALERTAS = `select
  ((select count(*) from adm_pedidos where status = 'falhou' and criado_em >= now() - interval '24 hours')
   + (select count(*) from adm_pedidos_decisao where status = 'falhou' and criado_em >= now() - interval '24 hours')
   + (select count(*) from adm_pedidos_fonte where status = 'falhou' and criado_em >= now() - interval '24 hours'))::int as acoes_com_falha_24h,
  (select count(*) from adm_pendencias where status = 'aberta' and vence_em is not null and vence_em < now())::int as pendencias_vencidas,
  (select count(*) from adm_pendencias where status = 'aberta' and vence_em >= now() and vence_em < now() + interval '24 hours')::int as pendencias_vencem_24h,
  now() as agora
`;

/** Execuções interrompidas ou com falha nas últimas 24 h (as 5 mais recentes). */
export const SQL_VISAO_RODADAS_COM_PROBLEMA = `select id::text as id, coletor, modo, status, iniciada_em, finalizada_em
from adm_rodadas
where status in ('interrompida', 'falhou') and coalesce(finalizada_em, iniciada_em) >= now() - interval '24 hours'
order by coalesce(finalizada_em, iniciada_em) desc, id
limit 5
`;

/** Execuções em curso (aberta, em_andamento) com o andamento (etapa e mensagem) da ação mais recente ligada a elas. */
export const SQL_VISAO_EM_ANDAMENTO = `select r.id::text as id, r.coletor, r.modo, r.status, r.iniciada_em,
       extract(epoch from now() - r.iniciada_em)::float8 as decorrido_s, p.andamento
from adm_rodadas r
left join lateral (select andamento from adm_pedidos where rodada_id = r.id order by criado_em desc, id limit 1) p on true
where r.status in ('aberta', 'em_andamento')
order by r.iniciada_em desc, r.id
limit 20
`;

/** Bloco Coleta: execuções dos últimos 7 dias por situação. */
export const SQL_VISAO_COLETA_POR_SITUACAO = `select status, count(*)::int as total from adm_rodadas where iniciada_em >= now() - interval '7 days' group by status
`;

/** Bloco Coleta: ações de COLETA (rodada, recoleta, parecer) e de FONTE (estado, responsável, SLA, anotação) na fila e em execução. Só adm_pedidos e adm_pedidos_fonte: as decisões de revisão ficam no bloco Revisão (nunca somadas). */
export const SQL_VISAO_COLETA_ACOES = `select count(*) filter (where status = 'na_fila')::int as na_fila, count(*) filter (where status = 'em_execucao')::int as em_execucao
from (select status from adm_pedidos union all select status from adm_pedidos_fonte) p
`;

/** Bloco Revisão: pendências abertas por tipo de revisão, as vencidas e as que vencem nas próximas 24 h (faixas separadas, sem sobreposição: a mesma contagem dos alertas). */
export const SQL_VISAO_REVISAO_POR_CLASSE = `select classe, count(*)::int as total,
       count(*) filter (where vence_em is not null and vence_em < now())::int as vencidas,
       count(*) filter (where vence_em >= now() and vence_em < now() + interval '24 hours')::int as vencem_24h
from adm_pendencias where status = 'aberta' group by classe
`;

/** Bloco Revisão: ações de DECISÃO na fila e em execução (adm_pedidos_decisao). */
export const SQL_VISAO_REVISAO_ACOES = `select count(*) filter (where status = 'na_fila')::int as na_fila, count(*) filter (where status = 'em_execucao')::int as em_execucao from adm_pedidos_decisao
`;

/**
 * Alertas de FONTE (D338 F5b): fonte `degradada` ou `suspensa` pelo estado gravado, e fonte com SLA vencida calculada AGORA (a varredura do ETL só roda quando um run fecha: D338.F4.d).
 * Colunas: fonte_slug, nome, estado, sla_vencida, ultima_boa, sla_horas. A regra da SLA é a de sql-fonte-sla.ts (a mesma de Fontes).
 */
export const SQL_VISAO_FONTES = `with ${CTE_FONTE_SLA}
select s.fonte_slug, f.nome, s.estado, s.sla_vencida, s.ultima_boa, s.sla_horas
from fonte_sla_calc s join cad_fontes f on f.slug = s.fonte_slug
where s.estado in ('degradada', 'suspensa') or s.sla_vencida
order by case s.estado when 'degradada' then 0 when 'suspensa' then 1 else 2 end, s.fonte_slug
limit 20
`;

/** Runs `bloqueado` pelo portão nos últimos 7 dias, sem run posterior bem-sucedido do mesmo conjunto (dataset) que o tenha liberado. As 5 mais recentes. */
export const SQL_VISAO_RUNS_BLOQUEADOS = `select r.id::text as id, r.dataset, r.started_at,
       (select e.regra from col_etapas e where e.run_id = r.id and e.situacao = 'reprovada' order by e.id desc limit 1) as regra
from ingest_runs r
where r.status = 'bloqueado' and r.started_at >= now() - interval '7 days'
  and not exists (select 1 from ingest_runs p where p.dataset = r.dataset and p.started_at > r.started_at and p.status in ('succeeded', 'skipped_unchanged'))
order by r.started_at desc, r.id
limit 5
`;

/** Publicação retida: houve publicação com invariante quebrada (revalidou = false) e nenhuma publicação liberada depois dela. Uma linha, ou nenhuma. */
export const SQL_VISAO_PUBLICACAO_RETIDA = `select criado_em, invariantes_quebradas, origem
from col_publicacoes
where not revalidou and criado_em > coalesce((select max(criado_em) from col_publicacoes where revalidou), '-infinity'::timestamptz)
order by criado_em desc, id desc
limit 1
`;

/** Referências (ref_*) vencidas AGORA, pela view cad_referencias (0190; mesma regra da aba Referências do Dicionário): não depende de o check do ETL ter aberto alerta. Contagem e a mais antiga. */
export const SQL_VISAO_REFERENCIAS_VENCIDAS = `select count(*)::int as total, min(valido_ate) as mais_antiga from cad_referencias where vencida
`;

export const CONSULTAS_VISAO: Readonly<Record<string, string>> = {
  SQL_VISAO_FONTES,
  SQL_VISAO_RUNS_BLOQUEADOS,
  SQL_VISAO_PUBLICACAO_RETIDA,
  SQL_VISAO_REFERENCIAS_VENCIDAS,
  SQL_ATIVIDADE,
  SQL_VISAO_ALERTAS,
  SQL_VISAO_RODADAS_COM_PROBLEMA,
  SQL_VISAO_EM_ANDAMENTO,
  SQL_VISAO_COLETA_POR_SITUACAO,
  SQL_VISAO_COLETA_ACOES,
  SQL_VISAO_REVISAO_POR_CLASSE,
  SQL_VISAO_REVISAO_ACOES,
};
