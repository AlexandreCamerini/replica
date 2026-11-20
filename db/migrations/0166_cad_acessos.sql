-- D338.1 (F2): acessos das tabelas cad_* (0165).
--
-- O ETL (dono) escreve a projeção. O `admin_central` só lê: `select` e a policy `admin_central_le`; nenhum insert, update, delete, truncate, references ou trigger
-- (AC-19: a tela grava pedido, o executor aplica; as tabelas de pedido de fonte são da F4). Os roles do site (web_reader, web_writer, anon, authenticated) não recebem nada:
-- a tabela nasce sem grant (a 0001 só concede às tabelas que existiam), mas no Supabase os privilégios padrão do schema podem alcançar anon e authenticated.
-- Aditiva. Para desfazer: `revoke select on cad_* from admin_central` e drop das policies.
do $$
declare t text;
        r text;
begin
  foreach t in array array['cad_orgaos', 'cad_fontes', 'cad_conjuntos', 'cad_fonte_estado', 'cad_fonte_eventos'] loop
    foreach r in array array['web_reader', 'web_writer', 'anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on table public.%I from %I', t, r);
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'admin_central') then
      execute format('grant select on public.%I to admin_central', t);
      execute format('drop policy if exists admin_central_le on public.%I', t);
      execute format('create policy admin_central_le on public.%I for select to admin_central using (true)', t);
    end if;
  end loop;
end $$;
