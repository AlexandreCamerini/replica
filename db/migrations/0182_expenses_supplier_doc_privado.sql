-- D338.5 (F3b): `expenses.supplier_doc` deixa de ser legível pelo web_reader.
--
-- Achado do dicionário de dados: a coluna guarda CNPJ ou CPF do fornecedor como a fonte publica, pode ser CPF de pessoa física
-- (dado sensível) e o site não a lê (web/src/lib/data/pg.ts seleciona colunas explícitas de expenses; nenhuma é supplier_doc).
-- A 0001 deu select na tabela inteira; aqui o grant vira por coluna, com todas as colunas atuais menos supplier_doc.
-- Efeito: `select *` ou `select supplier_doc` em expenses como web_reader passa a falhar. Coluna nova de expenses não entra sozinha: precisa de grant próprio.
-- A policy public_read não muda. ETL (dono), service_role e admin_central (sem acesso a expenses) não são afetados.
-- Para desfazer: grant select (supplier_doc) on expenses to web_reader.
-- Aplicar em produção é passo do dono: replica/runbook-migracoes-producao.md
do $$
declare cols text;
begin
  if not exists (select 1 from pg_roles where rolname = 'web_reader') then
    return;
  end if;
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'expenses' and column_name <> 'supplier_doc';
  execute 'revoke select on public.expenses from web_reader';
  execute format('grant select (%s) on public.expenses to web_reader', cols);
end $$;
