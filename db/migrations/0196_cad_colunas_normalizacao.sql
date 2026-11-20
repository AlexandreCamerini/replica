-- D338.5 (F6): regra de normalização declarada por coluna no dicionário (`normalizacao`, nome@versão), projetada em cad_colunas.
-- Aditiva: uma coluna nula nova. Para desfazer: alter table cad_colunas drop column normalizacao.
alter table cad_colunas add column normalizacao text check (normalizacao is null or normalizacao ~ '^[a-z][a-z0-9_]*@[1-9][0-9]*$');
comment on column cad_colunas.normalizacao is 'Regra nomeada e versionada (civico_etl.normalizar) que o job aplica à coluna; nulo = nenhuma declarada.';
