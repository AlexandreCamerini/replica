-- D338 F4 (parte B): o pedido de estado de fonte (replica/adr-d338-coletor.md, D338.6 e D338.7 item 2).
--
-- O que faz:
--   1. Cria `adm_pedidos_fonte`: suspender, reativar, aposentar, trocar responsável, SLA efetivo ou anotação de uma fonte (`cad_fontes`) é um PEDIDO feito por pessoa pela central;
--      o executor da CLI o consome e muda `cad_fonte_estado` (etl/civico_etl/admin/executor.py, `_fonte`). Ninguém além do executor (dono do banco) escreve em `cad_fonte_estado`:
--      o `admin_central` só lê (0165/0166). `acao` fixa o que o pedido faz; `valor` (jsonb) só existe nas três últimas, e a forma dele é checada por ação
--      (suspender, reativar e aposentar: nulo; responsavel e anotacao: nulo ou texto; sla: nulo ou inteiro maior que zero; nulo em sla remove o override).
--      Mesmo ciclo de `adm_pedidos_decisao`: na_fila -> em_execucao -> concluido | falhou | interrompido, `chave_idem` com índice único parcial (dois cliques = um pedido), gatilho de transição.
--      A tabela tem `por_user_id` e `por_email` desde o nascimento (a 0156 os acrescentou às duas tabelas antigas depois).
--   2. Grants e policies do `admin_central`: `select` (policy `admin_central_le`) e `insert` (policy `admin_central_insere`: só pedido na fila, sem andamento, sem erro, sem horário de
--      execução), mais as duas policies RESTRICTIVE de `criado_em` (agora, da 0154; relógio, da 0155). Nada de update, delete, truncate. Os roles do site não têm nada nela.
--   3. Gatilho `before insert` `adm_pedido_fonte_identidade` (função própria, mesma lógica de `adm_pedido_identidade` da 0156, contando nesta tabela): só age quando `current_user = 'admin_central'`;
--      exige `por_email` de um admin ATIVO em `adm_admins`, confere `por_user_id` se o admin tem `user_id`, GRAVA `por_nome` com o nome do admin e recusa o 21º pedido do mesmo e-mail em 60 s.
--      Erros: identidade recusada = 42501; ritmo = 54000; mensagens começam com "pedido recusado:".
--
-- `chave_idem` NÃO inclui `justificativa` nem `por_nome` (duas pessoas pedindo a mesma suspensão = um clique repetido; `por_nome` é sobrescrito pelo gatilho). O executor recalcula a chave e recusa a que não bate.
--
-- É aditiva: uma tabela, índices, duas funções, dois gatilhos, grants e policies. Nenhuma coluna, função, policy ou migração existente muda.
-- Nada disto é aplicado em produção nesta entrega.
-- Para desfazer: `drop table adm_pedidos_fonte; drop function adm_pedidos_fonte_guard(); drop function adm_pedido_fonte_identidade();`.
--
-- Aplicar em produção é passo do dono: replica/runbook-migracoes-producao.md

-- =====================================================================
-- 1. adm_pedidos_fonte
-- =====================================================================
create table adm_pedidos_fonte (
  id uuid primary key default gen_random_uuid(),
  fonte_slug text not null references cad_fontes(slug),
  acao text not null check (acao in ('suspender', 'reativar', 'aposentar', 'responsavel', 'sla', 'anotacao')),
  valor jsonb,
  por_nome text not null check (btrim(por_nome) <> ''),
  por_user_id uuid,
  por_email text,
  justificativa text not null check (btrim(justificativa) <> ''),
  chave_idem text not null check (btrim(chave_idem) <> ''),
  status text not null default 'na_fila' check (status in ('na_fila', 'em_execucao', 'concluido', 'falhou', 'interrompido')),
  erro text,
  criado_em timestamptz not null default now(),
  iniciado_em timestamptz,
  batimento_em timestamptz,
  finalizado_em timestamptz,
  constraint adm_pedidos_fonte_valor_ck check (
    case acao
      when 'sla' then valor is null or (jsonb_typeof(valor) = 'number' and (valor #>> '{}') ~ '^[0-9]+$' and case when (valor #>> '{}') ~ '^[0-9]{1,9}$' then (valor #>> '{}')::integer > 0 else false end)
      when 'responsavel' then valor is null or jsonb_typeof(valor) = 'string'
      when 'anotacao' then valor is null or jsonb_typeof(valor) = 'string'
      else valor is null
    end)
);
-- dois cliques = um pedido: o segundo só entra depois de o primeiro terminar
create unique index adm_pedidos_fonte_idem_uq on adm_pedidos_fonte (chave_idem) where status in ('na_fila', 'em_execucao');
create index adm_pedidos_fonte_ativos_idx on adm_pedidos_fonte (criado_em) where status in ('na_fila', 'em_execucao');
create index adm_pedidos_fonte_fonte_idx on adm_pedidos_fonte (fonte_slug);
create index adm_pedidos_fonte_por_email_idx on adm_pedidos_fonte (por_email, criado_em) where por_email is not null;
alter table adm_pedidos_fonte enable row level security;
comment on table adm_pedidos_fonte is 'Pedido de mudança de estado ou de metadado operacional de uma fonte, feito pela central. O executor valida e muda cad_fonte_estado; suspender e aposentar só existem por pedido de pessoa.';
comment on column adm_pedidos_fonte.valor is 'responsavel e anotacao: texto (ou nulo para limpar); sla: inteiro de horas maior que zero (ou nulo para remover o override); suspender, reativar e aposentar: nulo.';
comment on column adm_pedidos_fonte.por_email is 'E-mail do admin que fez o pedido pela central, como o servidor o afirmou (o gatilho adm_pedido_fonte_identidade o confere em adm_admins). Nulo nos pedidos da CLI.';

-- na_fila -> em_execucao -> concluido | falhou | interrompido; concluido, falhou e interrompido são finais (igual a adm_pedidos_decisao_guard)
create or replace function adm_pedidos_fonte_guard() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status and not (
      (old.status = 'na_fila' and new.status = 'em_execucao')
      or (old.status = 'em_execucao' and new.status in ('concluido', 'falhou', 'interrompido'))) then
    raise exception 'adm_pedidos_fonte: transição % -> % não permitida', old.status, new.status;
  end if;
  return new;
end $$;
drop trigger if exists adm_pedidos_fonte_guard on adm_pedidos_fonte;
create trigger adm_pedidos_fonte_guard before update on adm_pedidos_fonte for each row execute function adm_pedidos_fonte_guard();

-- Mesmo revoke da 0150/0153/0156: a tabela nasce sem grant, mas no Supabase os privilégios padrão do schema podem alcançar anon e authenticated. Só toca em role que existe.
do $$
declare r text;
begin
  foreach r in array array['web_reader', 'web_writer', 'anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on table public.adm_pedidos_fonte from %I', r);
    end if;
  end loop;
end $$;

-- =====================================================================
-- 2. Identidade do admin no pedido (cópia de adm_pedido_identidade, 0156, contando nesta tabela)
-- =====================================================================
create or replace function adm_pedido_fonte_identidade() returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare
  v_admin public.adm_admins%rowtype;
  v_recentes integer;
begin
  if current_user <> 'admin_central' then
    return new;  -- executor, CLI e dono: sem efeito
  end if;
  if new.por_email is null or pg_catalog.btrim(new.por_email) = '' then
    raise exception 'pedido recusado: falta o e-mail do admin (por_email)' using errcode = '42501';
  end if;
  new.por_email := pg_catalog.lower(new.por_email);
  select * into v_admin from public.adm_admins where email = new.por_email;
  if not found then
    raise exception 'pedido recusado: % não consta em adm_admins', new.por_email using errcode = '42501';
  end if;
  if not v_admin.ativo then
    raise exception 'pedido recusado: o admin % está inativo', new.por_email using errcode = '42501';
  end if;
  if v_admin.user_id is not null and new.por_user_id is distinct from v_admin.user_id then
    raise exception 'pedido recusado: por_user_id não confere com o admin %', new.por_email using errcode = '42501';
  end if;
  new.por_nome := v_admin.nome;  -- o nome vem da tabela de admins, nunca do cliente
  select count(*) into v_recentes from public.adm_pedidos_fonte
    where por_email = new.por_email and criado_em > pg_catalog.clock_timestamp() - interval '60 seconds';
  if v_recentes >= 20 then
    raise exception 'pedido recusado: % já fez % pedidos em % nos últimos 60 s (limite: 20)', new.por_email, v_recentes, tg_table_name using errcode = '54000';
  end if;
  return new;
end $$;
drop trigger if exists adm_pedido_fonte_identidade on adm_pedidos_fonte;
create trigger adm_pedido_fonte_identidade before insert on adm_pedidos_fonte for each row execute function adm_pedido_fonte_identidade();

-- =====================================================================
-- 3. Grants e policies do admin_central
-- =====================================================================
grant select, insert on adm_pedidos_fonte to admin_central;
create policy admin_central_le on adm_pedidos_fonte for select to admin_central using (true);
create policy admin_central_insere on adm_pedidos_fonte for insert to admin_central
  with check (status = 'na_fila' and erro is null and iniciado_em is null and batimento_em is null and finalizado_em is null);
create policy admin_central_criado_agora on adm_pedidos_fonte as restrictive for insert to admin_central
  with check (criado_em between now() - interval '5 seconds' and now() + interval '5 seconds');
create policy admin_central_criado_relogio on adm_pedidos_fonte as restrictive for insert to admin_central
  with check (criado_em between clock_timestamp() - interval '5 seconds' and clock_timestamp() + interval '5 seconds');
