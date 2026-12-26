-- SOMENTE LEITURA. Mede, no database de ensaio (civico_p2) ou no civico, as consultas que o Supabase mostrou como mais caras, sob o statement_timeout de 3 s do web_reader.
-- Por quê: no Supabase o web_reader NÃO tem statement_timeout (rolconfig vazio, 29/11/2026) e a consulta de leis por autor teve máximo de 17,8 s e média de 522 ms
-- (pg_stat_statements: 237.664 chamadas, 124.004 s no total, 57,6 milhões de blocos lidos). No Railway o web_reader corta em 3 s: o que passa de 3 s lá vira erro na página.
-- Roda como `web_reader` (herda os 3 s) numa sessão NOVA, de preferência logo após restart do cache (consulta fria). Rode duas vezes: a 1ª é a fria, a 2ª a quente.
-- Uso: psql "<URI do web_reader no civico_p2>" -X -f db/railway/medir-consultas-frias.sql
-- Critério (E4): nenhuma consulta fria >= 3 s. Se alguma bater, a medida é o índice parcial comentado no fim, testado ANTES aqui, nunca direto em produção.

\timing on
show statement_timeout;

\echo === 1. leis por autor (pessoa com mais autorias: 6.978)
explain (analyze, buffers)
select l.number, l.sanctioned_on, l.summary, l.url, pr.type || '/' || pr.number || '/' || pr.year as proposal, pa.role
from proposal_authors pa join proposals pr on pr.id = pa.proposal_id join laws l on l.id = pr.became_law_id
where pa.person_id = '49089787-0773-46ea-b78c-5e0f56593de6'::uuid and pa.role in ('principal','coautor')
order by l.sanctioned_on desc;

\echo === 2. despesas por categoria da mesma pessoa (consulta com 98.339 chamadas e 1,13 milhão de linhas lidas no Supabase)
explain (analyze, buffers)
select category as label, sum(amount_cents)::bigint as cents from expenses
where person_id = '49089787-0773-46ea-b78c-5e0f56593de6'::uuid group by 1 order by 2 desc;

-- Candidato (NÃO aplicado; só se a 1 ou a 2 passar de 3 s a frio). Cada um precisa de migração própria, com "Para desfazer", e do verify vazio:
--   create index concurrently if not exists proposals_com_lei_idx on proposals (id) where became_law_id is not null;   -- 74 linhas de 166.889: ~16 kB; fora de transação
--   create index concurrently if not exists expenses_person_cat_idx on expenses (person_id) include (category, amount_cents);   -- varredura só de índice; custo de espaço: medir antes (a tabela tem 1.041 MB)
