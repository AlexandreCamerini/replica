-- D338.6 (F4 · parte A): avaliação da fonte. Liga run -> conjunto -> fonte, mede a fonte e deixa o gancho do ETL mudar o estado.
--
-- DESVIO REGISTRADO (D338.x): o ADR descreve `cad_fonte_metricas` como view materializada. Aqui é VIEW COMUM. A janela é relativa a now() (30 dias
-- para trás e janelas de SLA contadas de agora): uma materializada congela o instante do refresh e exigiria um refresh agendado, que a agenda não
-- tem. O volume é pequeno (ingest_runs de 30 dias de 24 coletores) e o índice novo em ingest_runs(started_at desc) serve a janela. A view roda com
-- `security_invoker`: o admin_central lê as tabelas de base pelas policies que já tem (0153, 0166) e só precisa de `select` na view.
--
-- O que a migração faz (aditiva; nenhuma tabela, coluna ou migração existente muda):
--   a) cad_padrao_regex / cad_conjunto_de: o dataset concreto de um run (`camara.votacoes.2025`) -> o padrão de cad_conjuntos (`camara.votacoes.{ano}`);
--   b) cad_fonte_estado_evento (0165) passa a usar a variável de sessão `civico.motivo_estado` como detalhe do evento, quando o ETL a define;
--   c) índice em ingest_runs(started_at desc);
--   d) view cad_fonte_metricas (5 medidas, janela de 30 dias).
-- Para desfazer: drop view cad_fonte_metricas; drop function cad_conjunto_de, cad_padrao_regex; drop index ingest_runs_started_idx; e recriar
-- cad_fonte_estado_evento com `new.anotacao` como detalhe (texto da 0165).

-- a) casamento run -> conjunto ---------------------------------------------------------------------------------------------------------------
-- Placeholders aceitos: {ano} [0-9]{4}, {ibge} [0-9]+, {uf} [A-Za-z]{2}, {YYYYMMDD} [0-9]{8}, {YYYYMM} [0-9]{6}. Regex ancorada; literais escapados um a um.
-- Padrão mal formado ou com placeholder desconhecido vira regex que nunca casa (a view e o gancho não quebram); o teste do repositório reprova.
create or replace function cad_padrao_regex(padrao text) returns text language plpgsql immutable as $$
declare partes text[];
        i int;
        saida text := '^';
begin
  if padrao is null or padrao !~ '^([^{}]*\{[A-Za-z]+\})*[^{}]*$' then
    return '(?!)';
  end if;
  partes := regexp_split_to_array(padrao, '[{}]');
  for i in 1 .. coalesce(array_length(partes, 1), 0) loop
    if i % 2 = 1 then
      saida := saida || regexp_replace(partes[i], '([^A-Za-z0-9_])', '\\\1', 'g');
    else
      saida := saida || case partes[i]
        when 'ano' then '[0-9]{4}'
        when 'ibge' then '[0-9]+'
        when 'uf' then '[A-Za-z]{2}'
        when 'YYYYMMDD' then '[0-9]{8}'
        when 'YYYYMM' then '[0-9]{6}'
        else '(?!)' end;
    end if;
  end loop;
  return saida || '$';
end $$;

-- Vários padrões casando: vence o mais específico (menos placeholders; depois o mais longo). STABLE: lê cad_conjuntos.
create or replace function cad_conjunto_de(ds text) returns text language sql stable as $$
  select c.dataset
  from cad_conjuntos c
  where ds ~ cad_padrao_regex(c.dataset)
  order by length(c.dataset) - length(replace(c.dataset, '{', '')), length(c.dataset) desc, c.dataset
  limit 1
$$;
comment on function cad_conjunto_de(text) is 'D338.6: padrão de cad_conjuntos (ex.: camara.votacoes.{ano}) a que o dataset concreto de um run pertence; nulo se nenhum. Espelho: civico_etl.avaliacao.conjunto_de.';

-- b) detalhe do evento de estado ---------------------------------------------------------------------------------------------------------------
-- Sem a variável `civico.motivo_estado` o detalhe continua sendo a anotação (comportamento da 0165). Com ela, o detalhe é o motivo, seguido da anotação.
create or replace function cad_fonte_estado_evento() returns trigger language plpgsql as $$
declare motivo text := nullif(current_setting('civico.motivo_estado', true), '');
begin
  if new.estado is distinct from old.estado then
    insert into cad_fonte_eventos (fonte_slug, tipo, antes, depois, detalhe)
    values (new.fonte_slug, 'estado', jsonb_build_object('estado', old.estado), jsonb_build_object('estado', new.estado),
            case when motivo is null then new.anotacao else motivo || coalesce(' | ' || new.anotacao, '') end);
  end if;
  return new;
end $$;

-- c) índice da janela ---------------------------------------------------------------------------------------------------------------------------
create index if not exists ingest_runs_started_idx on ingest_runs (started_at desc);

-- d) cad_fonte_metricas -----------------------------------------------------------------------------------------------------------------------
-- Uma linha por fonte de cad_fontes. Janela de 30 dias (started_at) sobre runs finalizados (status <> 'running') cujo dataset casa com um conjunto da fonte.
--   runs, runs_sucesso, runs_pulados (skipped_unchanged), runs_falha (failed), runs_bloqueado, runs_parcial (partial).
--   sucesso         = succeeded / (runs - skipped_unchanged); nulo se o denominador é 0.
--   bloqueios       = runs bloqueado (portões).
--   conformidade    = (runs - runs com col_etapas validar_contrato reprovada) / runs; nula se nenhum conjunto da fonte tem contrato_entrada ou runs = 0.
--   estabilidade    = média, entre datasets com >= 2 medições, do coeficiente de variação (stddev_samp/avg) de col_etapas.medido (regra volume) dos
--                     runs succeeded/partial da janela. MENOR É MELHOR. Fora: conjuntos incrementais e datasets do ano corrente (ainda crescem).
--                     Nula se nenhum dataset qualifica ou se avg = 0.
--   pontualidade    = janelas de SLA cumpridas / janelas contadas. SLA vigente = coalesce(cad_fonte_estado.sla_horas_efetivo, cad_fontes.sla_horas);
--                     nulo ou > 720 h -> nula. Há floor(720 / sla) janelas de `sla` horas para trás de now(); só contam as que terminam depois do primeiro
--                     run carimbante da fonte (qualquer época). Cumprida = há run succeeded/skipped_unchanged/partial com finished_at nela. Nula se 0 contadas.
--   Runs da pontualidade ligam por ingest_runs.source_id -> sources.slug = cad_fontes.slug (como o carimbo), não pelo conjunto.
create or replace view cad_fonte_metricas with (security_invoker = true) as
with rr as (
  select r.id, r.dataset, r.status, c.fonte_slug, c.incremental,
         exists (select 1 from col_etapas e where e.run_id = r.id and e.etapa = 'validar_contrato' and e.situacao = 'reprovada') as contrato_reprovado
  from (select distinct dataset from ingest_runs where status <> 'running' and started_at >= now() - interval '30 days') d
  join lateral (select cad_conjunto_de(d.dataset) as padrao) m on true
  join cad_conjuntos c on c.dataset = m.padrao
  join ingest_runs r on r.dataset = d.dataset and r.status <> 'running' and r.started_at >= now() - interval '30 days'
),
agg as (
  select fonte_slug,
         count(*) as runs,
         count(*) filter (where status = 'succeeded') as runs_sucesso,
         count(*) filter (where status = 'skipped_unchanged') as runs_pulados,
         count(*) filter (where status = 'failed') as runs_falha,
         count(*) filter (where status = 'bloqueado') as runs_bloqueado,
         count(*) filter (where status = 'partial') as runs_parcial,
         count(*) filter (where contrato_reprovado) as runs_contrato
  from rr group by fonte_slug
),
vol as (
  select rr.fonte_slug, rr.dataset,
         (select e.medido from col_etapas e where e.run_id = rr.id and e.regra = 'volume' and e.medido is not null order by e.id desc limit 1) as medido
  from rr
  where rr.status in ('succeeded', 'partial') and not rr.incremental
    and rr.dataset !~ ('\.' || to_char(now(), 'YYYY') || '$')
),
cvd as (
  select fonte_slug, dataset, stddev_samp(medido) / nullif(avg(medido), 0) as cv
  from vol where medido is not null
  group by fonte_slug, dataset having count(*) >= 2
),
est as (select fonte_slug, avg(cv) as estabilidade from cvd where cv is not null group by fonte_slug),
fs as (
  select f.slug as fonte_slug, coalesce(e.sla_horas_efetivo, f.sla_horas) as sla
  from cad_fontes f left join cad_fonte_estado e on e.fonte_slug = f.slug
),
carim as (
  select s.slug as fonte_slug, r.finished_at
  from ingest_runs r join sources s on s.id = r.source_id
  where r.status in ('succeeded', 'skipped_unchanged', 'partial') and r.finished_at is not null and s.slug in (select slug from cad_fontes)
),
prim as (select fonte_slug, min(finished_at) as primeiro from carim group by fonte_slug),
jan as (
  select fs.fonte_slug,
         now() - make_interval(hours => fs.sla * (k + 1)) as ini,
         now() - make_interval(hours => fs.sla * k) as fim
  from fs cross join lateral generate_series(0, floor(720.0 / fs.sla)::int - 1) as k
  where fs.sla is not null and fs.sla <= 720
),
pont as (
  select j.fonte_slug,
         count(*) as contadas,
         count(*) filter (where exists (select 1 from carim c where c.fonte_slug = j.fonte_slug and c.finished_at > j.ini and c.finished_at <= j.fim)) as cumpridas
  from jan j join prim p on p.fonte_slug = j.fonte_slug and j.fim > p.primeiro
  group by j.fonte_slug
)
select f.slug as fonte_slug,
       30 as janela_dias,
       coalesce(a.runs, 0)::int as runs,
       coalesce(a.runs_sucesso, 0)::int as runs_sucesso,
       coalesce(a.runs_pulados, 0)::int as runs_pulados,
       coalesce(a.runs_falha, 0)::int as runs_falha,
       coalesce(a.runs_bloqueado, 0)::int as runs_bloqueado,
       coalesce(a.runs_parcial, 0)::int as runs_parcial,
       case when p.contadas > 0 then round(p.cumpridas::numeric / p.contadas, 4) end as pontualidade,
       case when coalesce(a.runs, 0) - coalesce(a.runs_pulados, 0) > 0
            then round(a.runs_sucesso::numeric / (a.runs - a.runs_pulados), 4) end as sucesso,
       round(es.estabilidade, 4) as estabilidade,
       case when coalesce(a.runs, 0) > 0 and exists (select 1 from cad_conjuntos c where c.fonte_slug = f.slug and c.contrato_entrada is not null)
            then round((a.runs - a.runs_contrato)::numeric / a.runs, 4) end as conformidade,
       coalesce(a.runs_bloqueado, 0)::int as bloqueios
from cad_fontes f
left join agg a on a.fonte_slug = f.slug
left join est es on es.fonte_slug = f.slug
left join pont p on p.fonte_slug = f.slug;

comment on view cad_fonte_metricas is 'D338.6: cinco medidas por fonte numa janela de 30 dias, calculadas de ingest_runs/col_etapas (nunca digitadas). Sem nota agregada e sem nivel_confianca. Estabilidade: menor é melhor. View comum (não materializada) por desvio registrado no topo da migração 0185.';

do $$
declare r text;
begin
  foreach r in array array['web_reader', 'web_writer', 'anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on table public.cad_fonte_metricas from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'admin_central') then
    grant select on public.cad_fonte_metricas to admin_central;
  end if;
end $$;
