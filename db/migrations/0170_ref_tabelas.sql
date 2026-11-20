-- D338.5 / F3a: dado de referência do `check` sai do código (etl/civico_etl/jobs/checks.py) e vira tabela, com evidência e data.
--
-- Sete tabelas `ref_*`. Toda linha tem `url_evidencia` (onde se conferiu), `conferido_em` (quando) e `valido_ate` (até quando vale; padrão
-- conferido_em + 90 dias). Referência vencida não derruba o check: gera linha em `adm_alertas_referencia` (0172).
-- Só o dono (o ETL) lê e escreve: RLS ligada, nenhuma policy, nenhum grant. O console lê o alerta, não a referência.
-- A carga está na 0171. Aditiva: só tabelas novas. Para desfazer: drop table das sete (ordem livre, sem FK).

create table ref_governo_uf (
  uf text primary key check (uf ~ '^[A-Z]{2}$'),
  governador_slug text,   -- null = ninguém do diretório em exercício (interino de outro Poder, vago); o motivo está em ref_governador_excecao
  vice_slug text,
  url_evidencia text not null check (url_evidencia ~ '^https://'),
  conferido_em date not null,
  valido_ate date not null check (valido_ate >= conferido_em)
);
comment on table ref_governo_uf is 'Quem exerce hoje governo e vice em cada UF, conferido em fonte oficial (era GOVERNO_POR_UF). url_evidencia é a fonte do governador.';

create table ref_governador_excecao (
  uf text primary key check (uf ~ '^[A-Z]{2}$'),
  motivo text not null check (btrim(motivo) <> ''),
  url_evidencia text not null check (url_evidencia ~ '^https://'),
  conferido_em date not null,
  valido_ate date not null check (valido_ate >= conferido_em)
);
comment on table ref_governador_excecao is 'UF sem governador titular em exercício, só com motivo conferido (era GOVERNADOR_EXCECOES).';

create table ref_prefeito_excecao (
  ibge_code text primary key check (ibge_code ~ '^[0-9]{7}$'),
  motivo text not null check (btrim(motivo) <> ''),
  url_evidencia text not null check (url_evidencia ~ '^https://'),
  conferido_em date not null,
  valido_ate date not null check (valido_ate >= conferido_em)
);
comment on table ref_prefeito_excecao is 'Município sem prefeito titular em exercício, com motivo conferido (era PREFEITO_EXCECOES, D92). Sai da tabela quando a fonte resolver.';

create table ref_presidente_tse (
  ano integer not null,
  turno integer not null check (turno in (1, 2)),
  votos_validos bigint not null check (votos_validos > 0),
  aptos bigint not null check (aptos > 0),
  url_evidencia text not null check (url_evidencia ~ '^https://'),
  conferido_em date not null,
  valido_ate date not null check (valido_ate >= conferido_em),
  primary key (ano, turno)
);
comment on table ref_presidente_tse is 'Votos válidos e eleitorado apto de presidente por turno, do TSE (era PRESIDENTE_TSE, BUG-019 / D168).';

create table ref_cota_deputado (
  deputado_id text not null,   -- id da Câmara
  ano integer not null,
  centavos bigint not null check (centavos >= 0),
  url_evidencia text not null check (url_evidencia ~ '^https://'),
  conferido_em date not null,
  valido_ate date not null check (valido_ate >= conferido_em),
  primary key (deputado_id, ano)
);
comment on table ref_cota_deputado is 'Total da cota parlamentar de uma amostra fixa de deputados e anos, conferido na página da Câmara (era COTA_REFERENCIA, BUG-020 / D183).';

create table ref_vereador_faixa (
  populacao_ate integer primary key,
  cadeiras integer not null check (cadeiras > 0),
  url_evidencia text not null check (url_evidencia ~ '^https://'),
  conferido_em date not null,
  valido_ate date not null check (valido_ate >= conferido_em)
);
comment on table ref_vereador_faixa is 'Cadeiras máximas de vereador por faixa de população, CF art. 29, IV (era VEREADOR_FAIXAS).';

create table ref_vereador_excecao (
  ibge_code text primary key check (ibge_code ~ '^[0-9]{7}$'),
  cadeiras integer not null check (cadeiras > 0),
  motivo text not null check (btrim(motivo) <> ''),
  url_evidencia text not null check (url_evidencia ~ '^https://'),
  conferido_em date not null,
  valido_ate date not null check (valido_ate >= conferido_em)
);
comment on table ref_vereador_excecao is 'Município com mais vereadores eleitos que o teto da CF pela população de hoje; cadeiras = eleitos do TSE (era VEREADOR_EXCECOES, BUG-049 / D251).';

alter table ref_governo_uf enable row level security;
alter table ref_governador_excecao enable row level security;
alter table ref_prefeito_excecao enable row level security;
alter table ref_presidente_tse enable row level security;
alter table ref_cota_deputado enable row level security;
alter table ref_vereador_faixa enable row level security;
alter table ref_vereador_excecao enable row level security;
