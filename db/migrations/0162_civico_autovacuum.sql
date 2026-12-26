-- Otimização do banco civico (Railway, PG 18, limite de 2 GB): autovacuum mais cedo nas tabelas que mais acumulam linhas mortas.
--
-- Evidência (Supabase de produção, SELECT em pg_stat_user_tables, 29/11/2026, estatísticas nunca zeradas):
--   expenses         338.078 mortas de 1.833.617 vivas (18%); proposal_authors 60.287 de 502.619 (12%); mandates 22.810 de 143.789 (16%);
--   proposals         12.418 de 166.889 (7%); votes 55.977 de 1.049.042 (5%). Com o padrão (20% das linhas), o autovacuum só dispara depois de ~366 mil
--   mortas em expenses. Sintoma medido: o `index only scan` de proposal_authors fez 148.091 `Heap Fetches` (mapa de visibilidade velho), isto é, leitura de heap
--   que um índice só deveria dispensar. Em cache pequeno (2 GB de memória para 2,9 GB de dados) cada leitura de heap a mais é leitura de disco.
--
-- O que faz: baixa para 2% os gatilhos de vacuum e de analyze, por tabela (parâmetro de armazenamento). Não mexe na configuração do cluster
-- (mydata e casacheia não são afetados) e não reescreve nenhuma tabela. Idempotente: repetir não muda nada.
-- Custo: mais passadas curtas do autovacuum nessas 5 tabelas (cada uma toca só as páginas sujas). Risco: baixo.
-- Para desfazer:
--   uma por tabela (expenses, proposal_authors, mandates, proposals, votes):
--   alter table <tabela> reset (autovacuum_vacuum_scale_factor, autovacuum_analyze_scale_factor);

-- Aplicação (ordem importa): ela vai ao SUPABASE ANTES da janela do corte (MIGRATE_PULAR="0161", pois o Supabase do site não recebe a passkey) e chega ao `civico` do Railway
-- pelo dump, já registrada em schema_migrations. Motivo: `db/railway/central-ensaio.sh migrar` só aceita conjuntos exatos de pendentes e aplica no máximo até a 0161
-- (L91-100 e L110); com a 0162 pendente no Railway ele recusa e o passo 4b trava no meio da janela.
set local lock_timeout = '5s';   -- o alter toma SHARE UPDATE EXCLUSIVE: não bloqueia leitura nem escrita, mas espera o autovacuum; melhor falhar do que ficar parado

alter table expenses         set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
alter table proposal_authors set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
alter table mandates         set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
alter table proposals        set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
alter table votes            set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
