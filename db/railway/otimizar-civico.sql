-- Otimização do database civico no Railway — parte que NÃO é migração (roles e cluster). Roda o DONO, como o usuário `postgres` do Railway,
-- na janela do corte (passo 4 do §7 do runbook), DEPOIS do railway-copy e do verify. Nada aqui reinicia o Postgres nem muda o cluster inteiro.
--
-- Por quê (medido em 29/11/2026): o Railway tem max_connections = 50 para TODOS os databases do serviço (mydata, casacheia, civico, central) e
-- NÃO tem pooler (o Supabase tem: o site hoje entra pelo Supavisor). O site cria até PG_POOL_MAX = 10 conexões POR instância serverless (web/src/lib/data/pg.ts:85-90).
-- Poucas instâncias simultâneas esgotam as 50 e derrubam também mydata e casacheia (critério E5/C4 do runbook §4c).
-- `connection limit` por role segura o estrago dentro do civico. É reversível na hora. NÃO verificado: quanto mydata e casacheia usam hoje.
--
-- Uso:  psql "<URI do postgres do Railway, sem imprimir>" -v ON_ERROR_STOP=1 -f db/railway/otimizar-civico.sql
-- Para desfazer: alter role web_reader connection limit -1; alter role web_writer connection limit -1; alter role civico_etl connection limit -1;
-- Roda DEPOIS do passo 4 (senhas e login dos roles) e antes do passo 5 (variáveis da Vercel).

\echo === limites ANTES
select rolname, rolconnlimit from pg_roles where rolname in ('web_reader','web_writer','civico_etl','admin_central') order by 1;

-- Orçamento (CONDICIONAL à saída de `reservadas` no fim; supondo 3 reservadas: 47 utilizáveis): civico fica com 20 + 5 + 8 = 33 mais a central (5, definido por
-- central-ensaio.sh:154,164 e NÃO mexido aqui: 2 já causou "too many connections for role admin_central", runbook L144); sobram ~9 para mydata + casacheia (medido em 29/11: pico do cluster 20 com 20 sessões do web_reader, das quais 16 simultâneas; fora do web_reader havia ~4 conexões).
-- Isso é APERTADO: o consumo atual de mydata e casacheia não foi verificado. Meça o pico por role no ensaio (pré-voo 13) e ajuste os números ANTES de rodar.
-- Sintoma ao bater o limite: o site devolve erro 53300 (500 na página) na hora, sem fila. O limite do web_reader tem de cobrir também as Previews da Vercel, o vigia e o MCP local.
-- civico_etl em 8: um run-due sozinho abre 2 a 3 conexões (lock, conexão de trabalho, subprocesso de tarefa) e o backup e a central migrar também usam esse role.
-- Tudo ou nada: se faltar qualquer um dos três roles, aborta SEM aplicar parte (um limite aplicado pela metade esconde o problema).
do $$
declare faltam text;
begin
  select string_agg(r, ', ') into faltam from unnest(array['web_reader','web_writer','civico_etl']) r
    where not exists (select 1 from pg_roles where rolname = r);
  if faltam is not null then raise exception 'roles ausentes: % (rode db/railway/bootstrap.sql antes)', faltam; end if;
  alter role web_reader connection limit 20;
  alter role web_writer connection limit 5;
  alter role civico_etl connection limit 8;
end $$;

\echo === limites DEPOIS (esperado web_reader 20, web_writer 5, civico_etl 8; admin_central fica como está, normalmente 5)
select rolname, rolconnlimit from pg_roles where rolname in ('web_reader','web_writer','civico_etl','admin_central') order by 1;

\echo === orçamento: max_connections, reservadas e uso atual por database
select current_setting('max_connections') as max_connections, current_setting('superuser_reserved_connections') as reservadas;
select datname, count(*) as conexoes from pg_stat_activity where datname is not null group by 1 order by 2 desc;

\echo === configuração do cluster (SÓ LEITURA; o Supabase tem shared_buffers 256MB, work_mem 3500kB, effective_cache_size 768MB, random_page_cost 1.1)
select name, setting, unit, source from pg_settings
 where name in ('shared_buffers','work_mem','maintenance_work_mem','effective_cache_size','random_page_cost','autovacuum_max_workers','max_connections','shared_preload_libraries')
 order by name;
-- Mudar shared_buffers/effective_cache_size é do CLUSTER (reinício, afeta mydata e casacheia): NÃO é feito aqui. Se a leitura acima mostrar o padrão de imagem
-- (128MB), o ganho esperado de subir para ~512MB é real mas fica como decisão do dono; random_page_cost pode ir por database sem reinício:
--   alter database civico set random_page_cost = 1.1;   -- só se o volume for SSD (Railway: não verificado). Desfazer: alter database civico reset random_page_cost;
