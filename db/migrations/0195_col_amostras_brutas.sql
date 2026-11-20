-- D338.5 (F6 · Normalização): amostra do valor bruto ao lado do normalizado, por run, tabela, coluna e regra@versão.
-- O helper de normalização (etl/civico_etl/normalizar.py) grava até 20 amostras por coluna por run, só com ETL_AMOSTRAS_BRUTAS=1.
-- Aditiva: uma tabela nova. Nenhuma tabela, coluna ou migração existente muda. Para desfazer: drop table col_amostras_brutas.
-- Acesso: o ETL (dono) escreve; o admin_central só lê (select e policy, padrão 0160); nenhum role do site recebe nada (revoke, padrão 0173).
-- Aplicar em produção é passo do dono: replica/runbook-migracoes-producao.md

create table col_amostras_brutas (
  id bigserial primary key,
  run_id uuid not null references ingest_runs(id) on delete cascade,
  tabela text not null check (tabela ~ '^[a-z_][a-z0-9_]*$'),
  coluna text not null check (coluna ~ '^[a-z_][a-z0-9_]*$'),
  regra text not null check (regra ~ '^[a-z][a-z0-9_]*@[1-9][0-9]*$'),
  bruto text not null,
  normalizado text not null,
  criado_em timestamptz not null default now()
);
create index col_amostras_brutas_run_idx on col_amostras_brutas (run_id, tabela, coluna);
comment on table col_amostras_brutas is 'D338.5: amostra (até 20 por run, tabela e coluna) do valor bruto e do normalizado, por regra@versão. Colunas sensivel nunca entram.';

alter table col_amostras_brutas enable row level security;

do $$
declare r text;
begin
  foreach r in array array['web_reader', 'web_writer', 'anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on table public.col_amostras_brutas from %I', r);
      execute format('revoke all on sequence public.col_amostras_brutas_id_seq from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'admin_central') then
    grant select on public.col_amostras_brutas to admin_central;
    create policy admin_central_le on public.col_amostras_brutas for select to admin_central using (true);
  end if;
end $$;
