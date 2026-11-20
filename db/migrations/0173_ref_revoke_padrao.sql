-- D338.5 / F3a: fecha o padrão das migrações 0150/0153/0156 também nas tabelas novas (0170, 0172). Num Supabase, `anon` e `authenticated`
-- recebem grant por default privileges; a RLS sem policy já bloqueia as linhas, e isto tira também o privilégio. `admin_central` mantém só
-- o `select` de adm_alertas_referencia (0172). Idempotente; para desfazer não há o que voltar (os roles não usam estas tabelas).
do $$
declare t text; r text;
begin
  foreach t in array array['ref_governo_uf','ref_governador_excecao','ref_prefeito_excecao','ref_presidente_tse','ref_cota_deputado','ref_vereador_faixa','ref_vereador_excecao','adm_alertas_referencia'] loop
    foreach r in array array['anon','authenticated','web_reader','web_writer'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on public.%I from %I', t, r);
      end if;
    end loop;
  end loop;
  revoke all on ref_governo_uf, ref_governador_excecao, ref_prefeito_excecao, ref_presidente_tse, ref_cota_deputado, ref_vereador_faixa, ref_vereador_excecao from admin_central;
end $$;
