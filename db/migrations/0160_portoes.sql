-- D338.3 e D338.4 (replica/adr-d338-coletor.md): portões de carga e de publicação, etapas e delta por run.
-- Aditiva, salvo a troca do check de status de ingest_runs (ganha 'bloqueado'), no mesmo padrão da 0131. Nenhuma coluna de tabela
-- existente muda (test_admin_migracao::test_colunas_existentes_nao_mudam): o tamanho do conjunto mora em col_etapas.medido (regra 'volume').
-- Código antigo continua funcionando sem ela: o ETL confere a existência das tabelas antes de gravar (portao.tem_portao).

do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.ingest_runs'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%skipped_unchanged%'
  loop
    execute format('alter table public.ingest_runs drop constraint %I', c);
  end loop;
end $$;
alter table ingest_runs add constraint ingest_runs_status_check
  check (status in ('running', 'succeeded', 'partial', 'failed', 'skipped_unchanged', 'bloqueado'));

comment on column ingest_runs.status is
  'running, succeeded, partial, failed, skipped_unchanged ou bloqueado (D338.3a: portão de carga reprovou; nada foi gravado e o carimbo não anda).';

-- Uma linha por etapa avaliada de um run. Gravada no fechamento do run, inclusive em failed e bloqueado.
create table col_etapas (
  id bigserial primary key,
  run_id uuid not null references ingest_runs(id) on delete cascade,
  etapa text not null check (etapa in ('extrair', 'receber', 'validar_contrato', 'normalizar', 'portao_carga', 'carregar', 'derivar')),
  situacao text not null check (situacao in ('ok', 'reprovada', 'registrada')),
  regra text,                 -- ex.: 'volume', 'proporcao_delete'
  medido bigint,              -- regra volume: tamanho do conjunto na tabela de destino ao fim da carga (base do contrato de volume)
  esperado_min bigint,
  esperado_max bigint,
  motivo text,
  criado_em timestamptz not null default now()
);
create index col_etapas_run_idx on col_etapas (run_id);
create index col_etapas_volume_idx on col_etapas (regra, run_id) where regra = 'volume';
comment on table col_etapas is 'D338.3: etapas do run com contagens e motivo. situacao registrada = medida sem base suficiente para decidir.';

-- O que cada run apagou, por tabela e escopo. As chaves apagadas permitem auditar e reverter o delete, que é o caso arriscado.
create table col_deltas (
  id bigserial primary key,
  run_id uuid not null references ingest_runs(id) on delete cascade,
  tabela text not null,
  escopo text not null,
  apagadas bigint not null,
  denominador bigint not null,
  limite numeric,             -- fração máxima; nulo = só registro (substitui escopo)
  bloqueado boolean not null default false,
  desfeito boolean not null default false,  -- o run terminou failed/bloqueado e o rollback desfez este delete
  forcado_justificativa text, -- --forcar-delete
  chaves_apagadas text[] not null default '{}',  -- até 10.000; `apagadas` traz o total
  criado_em timestamptz not null default now()
);
create index col_deltas_run_idx on col_deltas (run_id);
comment on table col_deltas is 'D338.4: delta de delete por run (trava de proporção do portão de carga).';

-- Cada passo publicar: invariantes globais e se o cache foi invalidado.
create table col_publicacoes (
  id bigserial primary key,
  criado_em timestamptz not null default now(),
  origem text not null,               -- 'run-due' ou 'cli:<job>'
  invariantes_quebradas integer not null,
  revalidou boolean not null,
  motivo text
);
comment on table col_publicacoes is 'D338.3b: portão de publicação. revalidou = false com invariante quebrada: o cache fica até o TTL (contenção de até 1 h, não isolamento).';

-- RLS ligada, como toda tabela que o admin_central lê (0153): leitura só por policy; o ETL é o dono e escreve sem policy.
alter table col_etapas enable row level security;
alter table col_deltas enable row level security;
alter table col_publicacoes enable row level security;
do $$
declare t text;
begin
  if exists (select 1 from pg_roles where rolname = 'admin_central') then
    foreach t in array array['col_etapas', 'col_deltas', 'col_publicacoes'] loop
      execute format('grant select on public.%I to admin_central', t);
      execute format('create policy admin_central_le on public.%I for select to admin_central using (true)', t);
    end loop;
  end if;
end $$;
