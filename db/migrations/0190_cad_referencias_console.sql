-- D338.5 / F5b (Dicionário · aba Referências): vista só leitura das sete tabelas `ref_*` para a central.
--
-- O admin_central NÃO lê as ref_* (a 0173 revogou de propósito: só o dono lê e escreve). A tela Referências precisa de valor, evidência, data de
-- conferência e validade. Em vez de abrir grant nas tabelas, esta vista as une em linhas (tabela, chave, valor legível, evidência, datas, vencida)
-- e o admin_central recebe `select` SÓ nela. `security_invoker = false` é intencional e o contrário do desvio da 0185: a vista roda com o privilégio
-- da dona (a mesma que é dona das ref_*), e é isso que deixa a central ler sem ter grant nem policy nas tabelas de base. A exposição se limita
-- às sete projeções abaixo (sem coluna que não seja referência) e é somente leitura.
--
-- `valor` é um resumo legível, em texto, do que a referência afirma (ex.: governador e vice de uma UF, votos válidos e aptos de um turno).
-- `vencida` = valido_ate < current_date; o relógio é o do banco.
-- Nenhum grant em tabela ref_*; nenhuma policy nova; nenhum insert/update/delete. web_reader, web_writer, anon e authenticated não recebem nada.
-- Aditiva: uma vista nova. Para desfazer: drop view cad_referencias.

create or replace view cad_referencias with (security_invoker = false) as
select 'ref_governo_uf'::text as tabela, uf::text as chave,
       ('governador ' || coalesce(governador_slug, '(nenhum em exercício)') || ' · vice ' || coalesce(vice_slug, '(nenhum)'))::text as valor,
       url_evidencia::text as url_evidencia, conferido_em::date as conferido_em, valido_ate::date as valido_ate,
       (valido_ate < current_date) as vencida
  from ref_governo_uf
union all
select 'ref_governador_excecao', uf::text, motivo::text, url_evidencia::text, conferido_em::date, valido_ate::date, (valido_ate < current_date)
  from ref_governador_excecao
union all
select 'ref_prefeito_excecao', ibge_code::text, motivo::text, url_evidencia::text, conferido_em::date, valido_ate::date, (valido_ate < current_date)
  from ref_prefeito_excecao
union all
select 'ref_presidente_tse', (ano::text || ' · ' || turno::text || 'º turno'), ('votos válidos ' || votos_validos::text || ' · aptos ' || aptos::text),
       url_evidencia::text, conferido_em::date, valido_ate::date, (valido_ate < current_date)
  from ref_presidente_tse
union all
select 'ref_cota_deputado', (deputado_id::text || ' · ' || ano::text), (centavos::text || ' centavos'),
       url_evidencia::text, conferido_em::date, valido_ate::date, (valido_ate < current_date)
  from ref_cota_deputado
union all
select 'ref_vereador_faixa', ('até ' || populacao_ate::text || ' habitantes'), (cadeiras::text || ' cadeiras'),
       url_evidencia::text, conferido_em::date, valido_ate::date, (valido_ate < current_date)
  from ref_vereador_faixa
union all
select 'ref_vereador_excecao', ibge_code::text, (cadeiras::text || ' cadeiras · ' || motivo::text),
       url_evidencia::text, conferido_em::date, valido_ate::date, (valido_ate < current_date)
  from ref_vereador_excecao;

comment on view cad_referencias is 'D338.5/F5b: união somente leitura das ref_* (valor em texto, evidência, conferido_em, valido_ate, vencida) para a tela Referências da central. security_invoker = false de propósito: a central não tem grant nas ref_*.';

do $$
declare r text;
begin
  foreach r in array array['web_reader', 'web_writer', 'anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on table public.cad_referencias from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'admin_central') then
    grant select on public.cad_referencias to admin_central;
  end if;
end $$;
