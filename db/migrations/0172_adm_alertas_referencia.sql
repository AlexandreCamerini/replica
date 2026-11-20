-- D338.5 / D338.7 item 2 / F3a: alerta de referência vencida (`valido_ate` < hoje em qualquer ref_*). Tabela própria, lida pelo console;
-- não é classe de `adm_pendencias`. O `check` (run_checks) abre o alerta quando a referência vence e o fecha (`resolvido_em`) quando
-- ela é reconferida. Um alerta aberto por (tabela, chave).
--
-- Grants: `select` ao `admin_central` + policy de leitura (mesmo padrão da 0153). Nenhum insert/update/delete: quem grava é o dono (ETL).
-- Aditiva. Para desfazer: drop table adm_alertas_referencia.

create table adm_alertas_referencia (
  id bigint generated always as identity primary key,
  tabela text not null check (tabela like 'ref\_%'),
  chave text not null,
  motivo text not null check (btrim(motivo) <> ''),
  url_evidencia text,
  conferido_em date,
  valido_ate date not null,
  aberto_em timestamptz not null default now(),
  resolvido_em timestamptz
);
create unique index adm_alertas_referencia_aberto_uq on adm_alertas_referencia (tabela, chave) where resolvido_em is null;
alter table adm_alertas_referencia enable row level security;
comment on table adm_alertas_referencia is 'Referência (ref_*) com valido_ate vencido. Aberto pelo check, fechado quando a referência é reconferida. Lido pelo console (D338.7).';

grant select on adm_alertas_referencia to admin_central;
create policy admin_central_le on adm_alertas_referencia for select to admin_central using (true);
