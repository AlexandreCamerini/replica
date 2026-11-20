-- D338.1/D338.2 (F2 · Cadastro): projeção do cadastro de órgãos, fontes e conjuntos, mais o estado operacional da fonte e o log de eventos.
--
-- A verdade estrutural mora em etl/cadastro/*.toml. `python -m civico_etl.cadastro projetar` (chamado pelo seed) escreve em cad_orgaos, cad_fontes e cad_conjuntos.
-- Estado operacional (cad_fonte_estado) mora aqui e muda por pedido; a projeção só o cria (`on conflict do nothing`) e nunca o sobrescreve.
-- `cad_fontes.slug` liga a `sources.slug` por valor, SEM chave estrangeira: fonte de origem 'job' (alesp, alemg, sapl-ale) só ganha a linha em `sources` na primeira carga.
-- Os nomes de dataset de `cad_conjuntos.dataset` são os de ingest_runs/dataset_stamps (padrões como `camara.votacoes.{ano}`); não mudam.
--
-- É aditiva: cinco tabelas, duas funções, dois gatilhos. Nenhuma tabela, coluna ou migração existente muda. Para desfazer: drop das cinco tabelas e das duas funções.
-- Acesso do admin_central (só select) na 0166. Aplicar em produção é passo do dono: replica/runbook-migracoes-producao.md

create table cad_orgaos (
  slug text primary key check (slug ~ '^[a-z0-9-]+$'),
  nome text not null check (btrim(nome) <> ''),
  nome_completo text not null check (btrim(nome_completo) <> ''),
  esfera text not null check (esfera in ('federal', 'estadual', 'municipal', 'interna')),
  descricao text not null check (btrim(descricao) <> ''),
  atualizado_em timestamptz not null default now()
);
comment on table cad_orgaos is 'Órgão que publica o dado (TSE, Câmara, IBGE...). Projeção de etl/cadastro/orgaos.toml: o ETL escreve, a central só lê. `descricao` alimenta o glossário em tooltip do console.';

create table cad_fontes (
  slug text primary key check (slug ~ '^[a-z0-9-]+$'),
  orgao_slug text not null references cad_orgaos(slug),
  nome text not null check (btrim(nome) <> ''),
  url_padrao text not null check (btrim(url_padrao) <> ''),
  licenca text,
  origem text not null check (origem in ('seed', 'migracao', 'job')),
  acesso text not null check (acesso in ('api', 'arquivo', 'manual', 'ia')),
  formato text,
  nivel_confianca text not null check (nivel_confianca in ('oficial_primaria', 'oficial_secundaria', 'curadoria', 'ia')),
  grupo text,
  sla_horas integer check (sla_horas > 0),
  cada_horas integer check (cada_horas > 0),
  exige_chave text check (exige_chave ~ '^[A-Z][A-Z0-9_]*$'),
  cadencia text,
  traz text,
  atualizado_em timestamptz not null default now()
);
create index cad_fontes_orgao_idx on cad_fontes (orgao_slug);
comment on table cad_fontes is 'Fonte (endpoint ou arquivo) de um órgão. Projeção de etl/cadastro/fontes.toml. `slug` liga a sources.slug por valor (sem FK: fonte de origem job nasce na primeira carga). sla_horas = prazo do site (MAX_AGE_H); cada_horas = cadência da agenda; exige_chave = nome da variável de ambiente (SOURCE_ENV). Só o nome, nunca o valor.';

create table cad_conjuntos (
  dataset text primary key check (btrim(dataset) <> ''),
  fonte_slug text not null references cad_fontes(slug),
  territorio text not null check (territorio in ('pais', 'uf', 'municipio', 'nenhuma')),
  incremental boolean not null default false,
  politica_ausentes text check (politica_ausentes in ('nao_apaga', 'apaga', 'apaga_com_guarda')),
  tabela_destino text,
  denominador_delete text,
  faixa_volume jsonb,
  contrato_entrada jsonb,
  regras_normalizacao jsonb,
  atualizado_em timestamptz not null default now()
);
create index cad_conjuntos_fonte_idx on cad_conjuntos (fonte_slug);
comment on table cad_conjuntos is 'Conjunto = `dataset` de ingest_runs (padrão com {ano}, {ibge}, {uf}). Projeção de etl/cadastro/conjuntos.toml. Campos de portão (politica_ausentes, denominador_delete, faixa_volume, tabela_destino) ficam nulos até a classificação da F1/F4.';

create table cad_fonte_estado (
  fonte_slug text primary key references cad_fontes(slug),
  estado text not null default 'ativa' check (estado in ('ativa', 'degradada', 'suspensa', 'aposentada')),
  responsavel text,
  sla_horas_efetivo integer check (sla_horas_efetivo > 0),
  anotacao text,
  atualizado_em timestamptz not null default now()
);
comment on table cad_fonte_estado is 'Estado operacional da fonte (D338.1). A projeção só insere a linha inicial; quem muda é pedido (adm_pedidos_fonte, F4). Anotação é texto livre e não é nota: a nota é calculada (D338.6). sla_horas_efetivo nulo = sem override: o SLA vigente é coalesce(sla_horas_efetivo, cad_fontes.sla_horas).';

-- ativa <-> degradada (automática ou por pessoa); suspensa e aposentada a partir de qualquer estado; aposentada é final.
-- Suspensa só volta para ativa ou degradada. Quem pode pedir cada uma (só pessoa para suspensa e aposentada) é regra do executor (F4), não do gatilho.
create or replace function cad_fonte_estado_guard() returns trigger language plpgsql as $$
begin
  if new.fonte_slug is distinct from old.fonte_slug then
    raise exception 'cad_fonte_estado: a fonte de uma linha de estado não muda';
  end if;
  if new.estado is distinct from old.estado then
    if old.estado = 'aposentada' then
      raise exception 'cad_fonte_estado: fonte aposentada é final (% -> % não permitida)', old.estado, new.estado;
    elsif old.estado = 'suspensa' and new.estado not in ('ativa', 'degradada', 'aposentada') then
      raise exception 'cad_fonte_estado: transição % -> % não permitida', old.estado, new.estado;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists cad_fonte_estado_guard on cad_fonte_estado;
create trigger cad_fonte_estado_guard before update on cad_fonte_estado for each row execute function cad_fonte_estado_guard();

-- a linha de estado não se apaga (apagar uma fonte aposentada a faria renascer `ativa` na próxima projeção)
create or replace function cad_fonte_estado_sem_apagar() returns trigger language plpgsql as $$
begin
  raise exception 'cad_fonte_estado: a linha de estado não se apaga (% não permitido); aposente a fonte', tg_op;
end $$;
drop trigger if exists cad_fonte_estado_sem_apagar on cad_fonte_estado;
create trigger cad_fonte_estado_sem_apagar before delete on cad_fonte_estado for each row execute function cad_fonte_estado_sem_apagar();
drop trigger if exists cad_fonte_estado_sem_truncar on cad_fonte_estado;
create trigger cad_fonte_estado_sem_truncar before truncate on cad_fonte_estado for each statement execute function cad_fonte_estado_sem_apagar();

create table cad_fonte_eventos (
  id uuid primary key default gen_random_uuid(),
  fonte_slug text not null references cad_fontes(slug),
  tipo text not null check (tipo in ('criada', 'nome', 'url', 'licenca', 'layout', 'estado')),
  antes jsonb,
  depois jsonb,
  detalhe text,
  em timestamptz not null default now()
);
create index cad_fonte_eventos_fonte_idx on cad_fonte_eventos (fonte_slug, em desc);
comment on table cad_fonte_eventos is 'Log só de acréscimo (estado, layout, URL, licença) por fonte. Não se altera nem se apaga.';

create or replace function cad_fonte_eventos_guard() returns trigger language plpgsql as $$
begin
  raise exception 'cad_fonte_eventos: log só de acréscimo (% não permitido)', tg_op;
end $$;
drop trigger if exists cad_fonte_eventos_guard on cad_fonte_eventos;
create trigger cad_fonte_eventos_guard before update or delete on cad_fonte_eventos for each row execute function cad_fonte_eventos_guard();

-- toda mudança de estado deixa evento, seja quem for que atualiza (F4, F5, mão de dono)
create or replace function cad_fonte_estado_evento() returns trigger language plpgsql as $$
begin
  if new.estado is distinct from old.estado then
    insert into cad_fonte_eventos (fonte_slug, tipo, antes, depois, detalhe)
    values (new.fonte_slug, 'estado', jsonb_build_object('estado', old.estado), jsonb_build_object('estado', new.estado), new.anotacao);
  end if;
  return new;
end $$;
drop trigger if exists cad_fonte_estado_evento on cad_fonte_estado;
create trigger cad_fonte_estado_evento after update on cad_fonte_estado for each row execute function cad_fonte_estado_evento();

create or replace function cad_fonte_eventos_truncate_guard() returns trigger language plpgsql as $$
begin
  raise exception 'cad_fonte_eventos: log só de acréscimo (truncate não permitido)';
end $$;
drop trigger if exists cad_fonte_eventos_truncate_guard on cad_fonte_eventos;
create trigger cad_fonte_eventos_truncate_guard before truncate on cad_fonte_eventos for each statement execute function cad_fonte_eventos_truncate_guard();

alter table cad_orgaos enable row level security;
alter table cad_fontes enable row level security;
alter table cad_conjuntos enable row level security;
alter table cad_fonte_estado enable row level security;
alter table cad_fonte_eventos enable row level security;
