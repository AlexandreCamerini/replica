-- D338.4 (complemento na F2): `ingest_run_id` nas quatro tabelas cujo conteúdo o coletor apaga ou regrava por ausência
-- (mandates, mandate_contacts, staff_members, sanctions). Responde "qual run gravou esta linha" sem o custo de uma coluna em ~40 tabelas.
--
-- Coluna nula e sem default: nenhuma linha existente é reescrita (só catálogo) e nenhum job muda nesta migração. O preenchimento (cada upsert dessas tabelas gravar o run)
-- é da F1, dona de db.py e dos jobs. `on delete set null`: purgar um run não apaga dado; o índice parcial serve a esse set null e à consulta por run.
-- Aditiva. Para desfazer: `alter table ... drop column ingest_run_id`.
alter table mandates add column if not exists ingest_run_id uuid references ingest_runs(id) on delete set null;
alter table mandate_contacts add column if not exists ingest_run_id uuid references ingest_runs(id) on delete set null;
alter table staff_members add column if not exists ingest_run_id uuid references ingest_runs(id) on delete set null;
alter table sanctions add column if not exists ingest_run_id uuid references ingest_runs(id) on delete set null;
create index if not exists mandates_ingest_run_idx on mandates (ingest_run_id) where ingest_run_id is not null;
create index if not exists mandate_contacts_ingest_run_idx on mandate_contacts (ingest_run_id) where ingest_run_id is not null;
create index if not exists staff_members_ingest_run_idx on staff_members (ingest_run_id) where ingest_run_id is not null;
create index if not exists sanctions_ingest_run_idx on sanctions (ingest_run_id) where ingest_run_id is not null;
comment on column mandates.ingest_run_id is 'D338.4: run que gravou a linha por último. Nulo até o job passar a preencher (F1).';
comment on column mandate_contacts.ingest_run_id is 'D338.4: run que gravou a linha por último. Nulo até o job passar a preencher (F1).';
comment on column staff_members.ingest_run_id is 'D338.4: run que gravou a linha por último. Nulo até o job passar a preencher (F1).';
comment on column sanctions.ingest_run_id is 'D338.4: run que gravou a linha por último. Nulo até o job passar a preencher (F1).';
