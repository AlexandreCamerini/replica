-- D338.5 (F3b · Dicionário): projeção do dicionário de dados por coluna.
--
-- A verdade mora em etl/cadastro/dicionario/<tabela>.toml. `python -m civico_etl.dicionario projetar` (chamado pelo seed) escreve aqui.
-- `legivel_publico` = o web_reader lê a coluna (privilégio de tabela ou de coluna), medido no momento da projeção; o teste do dicionário
-- garante que uma coluna `sensivel` nunca é legível. Os `comment on` das tabelas e colunas vêm da migração gerada 0181.
--
-- Aditiva: uma tabela nova. Nenhuma tabela, coluna ou migração existente muda. Para desfazer: drop table cad_colunas.
-- Acesso: o ETL (dono) escreve; o admin_central só lê (select e policy, como as demais cad_*); os roles do site não recebem nada.
-- Aplicar em produção é passo do dono: replica/runbook-migracoes-producao.md

create table cad_colunas (
  tabela text not null check (tabela ~ '^[a-z_][a-z0-9_]*$'),
  coluna text not null check (coluna ~ '^[a-z_][a-z0-9_]*$'),
  ordem integer not null check (ordem > 0),
  objeto text not null check (objeto in ('tabela', 'visao')),
  tipo_negocio text not null check (btrim(tipo_negocio) <> ''),
  dominio text[],
  unidade text,
  nulavel boolean not null,
  regra text not null check (btrim(regra) <> ''),
  sensivel boolean not null default false,
  legivel_publico boolean not null default false,
  atualizado_em timestamptz not null default now(),
  primary key (tabela, coluna),
  check (not (sensivel and legivel_publico))
);
comment on table cad_colunas is 'Dicionário de dados por coluna (D338.5). Projeção de etl/cadastro/dicionario/*.toml: o ETL escreve, a central só lê. Uma coluna sensivel nunca é legivel_publico (check e teste).';

alter table cad_colunas enable row level security;

do $$
declare r text;
begin
  foreach r in array array['web_reader', 'web_writer', 'anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on table public.cad_colunas from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'admin_central') then
    grant select on public.cad_colunas to admin_central;
    drop policy if exists admin_central_le on public.cad_colunas;
    create policy admin_central_le on public.cad_colunas for select to admin_central using (true);
  end if;
end $$;
