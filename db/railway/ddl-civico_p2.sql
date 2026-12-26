--
-- PostgreSQL database dump
--

\restrict JS7TNxT2GO97z4OYMBG3OFZgxg4dJkKZhesUC2Yz3esH9UjWAsxK0LFH5fYaxbI

-- Dumped from database version 18.6 (Debian 18.6-1.pgdg13+2)
-- Dumped by pg_dump version 18.7 (Homebrew)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: auth; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA auth;


--
-- Name: extensions; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA extensions;


--
-- Name: login; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA login;


--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

-- *not* creating schema, since initdb creates it


--
-- Name: pt_br; Type: COLLATION; Schema: public; Owner: -
--

CREATE COLLATION public.pt_br (provider = icu, locale = 'pt-BR');


--
-- Name: btree_gist; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;


--
-- Name: pg_trgm; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;


--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;


--
-- Name: unaccent; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;


--
-- Name: uuid-ossp; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;


--
-- Name: uid(); Type: FUNCTION; Schema: auth; Owner: -
--

CREATE FUNCTION auth.uid() RETURNS uuid
    LANGUAGE sql STABLE
    AS $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;


--
-- Name: central_fator_protege(); Type: FUNCTION; Schema: login; Owner: -
--

CREATE FUNCTION login.central_fator_protege() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
declare
  v_livre boolean;
begin
  -- lista do que pode: só o dono da tabela e superusuário passam sem regra (não depende do nome do role da central)
  select pg_catalog.pg_get_userbyid(c.relowner) = current_user or (select r.rolsuper from pg_catalog.pg_roles r where r.rolname = current_user)
    into v_livre from pg_catalog.pg_class c where c.oid = tg_relid;
  if v_livre then
    return new;
  end if;
  if new.ultimo_passo is not null and new.ultimo_passo > pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()) / 30)::bigint + 4 then
    raise exception 'ultimo_passo além do relógio' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if new.verificado_em is not null or new.ultimo_passo is not null or new.sessoes_desde is not null then
      raise exception 'fator nasce não verificado' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.email is distinct from old.email then
    raise exception 'email não muda pela central' using errcode = '42501';
  end if;
  -- "sair": sessoes_desde só anda para a frente, e no máximo até o relógio do banco (com folga de 5 s)
  if new.sessoes_desde is distinct from old.sessoes_desde then
    if new.sessoes_desde is null
       or (old.sessoes_desde is not null and new.sessoes_desde < old.sessoes_desde)
       or new.sessoes_desde > pg_catalog.clock_timestamp() + interval '5 seconds' then
      raise exception 'sessoes_desde só avança até agora pela central' using errcode = '42501';
    end if;
  end if;
  if old.verificado_em is null then
    return new;  -- fator ainda não verificado: o cadastro pode recomeçar ou concluir
  end if;
  if new.segredo_cifrado is distinct from old.segredo_cifrado or new.verificado_em is distinct from old.verificado_em then
    raise exception 'fator verificado não se altera pela central' using errcode = '42501';
  end if;
  if new.ultimo_passo is null or (old.ultimo_passo is not null and new.ultimo_passo < old.ultimo_passo) then
    raise exception 'ultimo_passo não anda para trás' using errcode = '42501';
  end if;
  return new;
end $$;


--
-- Name: adm_admins_log_imutavel(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_admins_log_imutavel() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  raise exception 'adm_admins_log é só de acréscimo: % recusado', tg_op;
end $$;


--
-- Name: adm_admins_registra(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_admins_registra() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  insert into public.adm_admins_log (operacao, antes, depois, por_role)
  values (tg_op, case when tg_op in ('UPDATE', 'DELETE') then pg_catalog.to_jsonb(old) end, case when tg_op in ('INSERT', 'UPDATE') then pg_catalog.to_jsonb(new) end, current_user);
  return null;
end $$;


--
-- Name: adm_admins_revoga(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_admins_revoga() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  if tg_op = 'DELETE' or (old.ativo and (not new.ativo or new.email is distinct from old.email)) then
    -- greatest e coalesce são construções da linguagem, não funções: não levam esquema
    update login.central_fatores set sessoes_desde = greatest(coalesce(sessoes_desde, '-infinity'::timestamptz), pg_catalog.clock_timestamp())
     where email = old.email;
  end if;
  return null;
end $$;


--
-- Name: adm_admins_toca(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_admins_toca() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  new.atualizado_em := pg_catalog.now();
  return new;
end $$;


--
-- Name: adm_decisoes_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_decisoes_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  if tg_op = 'DELETE' then
    raise exception 'adm_decisoes: a decisão é trilha e não se apaga';
  end if;
  if tg_op = 'INSERT' then
    if new.aplicada or new.aplicada_em is not null then
      raise exception 'adm_decisoes: a decisão entra não aplicada; quem aplica marca depois';
    end if;
    return new;
  end if;
  if (to_jsonb(new) - 'aplicada' - 'aplicada_em') is distinct from (to_jsonb(old) - 'aplicada' - 'aplicada_em') then
    raise exception 'adm_decisoes: a decisão não se altera (só aplicada e aplicada_em); registre outra decisão';
  end if;
  if old.aplicada and (not new.aplicada or new.aplicada_em is distinct from old.aplicada_em) then
    raise exception 'adm_decisoes: decisão já aplicada não volta atrás';
  end if;
  if not old.aplicada and new.aplicada then
    if new.decidido_por_tipo = 'agentes' and not exists (
        select 1 from public.pipeline_switches where name = 'admin_coleta_agentes' and value = 'on') then
      raise exception 'adm_decisoes: decisão de agentes só se aplica com public.pipeline_switches.admin_coleta_agentes = on';
    end if;
    new.aplicada_em := coalesce(new.aplicada_em, now());
  elsif not new.aplicada and new.aplicada_em is not null then
    raise exception 'adm_decisoes: aplicada_em só junto com aplicada = true';
  end if;
  return new;
end $$;


--
-- Name: adm_exige_chave_agentes(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_exige_chave_agentes() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  if new.decisao_id is null then
    return new;
  end if;
  -- falha FECHADA: só passa a decisão que se prova de pessoa (se a linha da decisão não for visível ao papel que grava, não passa) ou a linha `on`
  if exists (select 1 from public.adm_decisoes where id = new.decisao_id and decidido_por_tipo = 'pessoa') then
    return new;
  end if;
  if exists (select 1 from public.pipeline_switches where name = 'admin_coleta_agentes' and value = 'on') then
    return new;
  end if;
  raise exception '%: linha de decisão de agentes só entra com public.pipeline_switches.admin_coleta_agentes = on', tg_table_name;
end $$;


--
-- Name: adm_override_data_coverage(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_override_data_coverage() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare o record; v_chave text; v_chegou jsonb; v_visto boolean := false;
begin
  if not exists (select 1 from adm_overrides where vigente and classe = 'cobertura' and not suprimir) then
    return new;
  end if;
  select p.ibge_code || ':' || new.dataset into v_chave from places p where p.id = new.place_id and p.ibge_code is not null;
  if v_chave is null then
    return new;                            -- lugar sem ibge_code não tem chave de override
  end if;
  for o in select id, campo, valor, tentou_valor, tentou_em from adm_overrides
           where vigente and not suprimir and classe = 'cobertura' and registro_chave = v_chave and campo in ('status', 'reason', 'evidence_url')
  loop
    if not v_visto then
      v_visto := true;
      if tg_op = 'INSERT' and exists (select 1 from data_coverage where place_id = new.place_id and dataset = new.dataset) then
        return new;                        -- chave que já existe: o conflito decide (do update -> gatilho de UPDATE; do nothing -> nada). Ver regra 3 no cabeçalho.
      end if;
    end if;
    v_chegou := coalesce(case o.campo when 'status' then to_jsonb(new.status) when 'reason' then to_jsonb(new.reason) else to_jsonb(new.evidence_url) end, 'null'::jsonb);
    if v_chegou is distinct from o.valor then
      if o.tentou_valor is distinct from v_chegou then
        update adm_overrides set tentou_valor = v_chegou, tentou_em = now(), tentou_vezes = tentou_vezes + 1 where id = o.id;
      end if;
    elsif o.tentou_valor is not null and coalesce(o.tentou_em, '-infinity'::timestamptz) < now() then
      update adm_overrides set tentou_valor = null where id = o.id;
    end if;
    if o.campo = 'status' then
      new.status := case when jsonb_typeof(o.valor) = 'null' then null else o.valor #>> '{}' end;
    elsif o.campo = 'reason' then
      new.reason := case when jsonb_typeof(o.valor) = 'null' then null else o.valor #>> '{}' end;
    else
      new.evidence_url := case when jsonb_typeof(o.valor) = 'null' then null else o.valor #>> '{}' end;
    end if;
  end loop;
  return new;
end $$;


--
-- Name: adm_override_mandate_contacts(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_override_mandate_contacts() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if not exists (select 1 from adm_overrides where vigente and classe = 'contato_mandato' and suprimir) then
    return new;
  end if;
  if exists (select 1 from adm_overrides
             where vigente and suprimir and classe = 'contato_mandato'
               and registro_chave = new.mandate_id::text and campo = new.kind || ':' || new.value) then
    return null;                           -- descarta o insert
  end if;
  return new;
end $$;


--
-- Name: adm_override_sapl_houses(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_override_sapl_houses() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare o record; v_chegou jsonb; v_visto boolean := false;
begin
  if not exists (select 1 from adm_overrides where vigente and classe = 'vinculo_sapl' and not suprimir) then
    return new;
  end if;
  if new.id is null then
    return new;                            -- insert sem id: não há override possível para uma linha que ainda não existe
  end if;
  for o in select id, campo, valor, tentou_valor, tentou_em from adm_overrides
           where vigente and not suprimir and classe = 'vinculo_sapl' and registro_chave = new.id::text and campo in ('base_url', 'status')
  loop
    if not v_visto then
      v_visto := true;
      if tg_op = 'INSERT' and exists (select 1 from sapl_houses where place_id = new.place_id) then
        return new;                        -- chave que já existe: o conflito decide (do update -> gatilho de UPDATE; do nothing -> nada). Ver regra 3 no cabeçalho.
      end if;
    end if;
    v_chegou := coalesce(case when o.campo = 'base_url' then to_jsonb(new.base_url) else to_jsonb(new.status) end, 'null'::jsonb);
    if v_chegou is distinct from o.valor then
      if o.tentou_valor is distinct from v_chegou then
        update adm_overrides set tentou_valor = v_chegou, tentou_em = now(), tentou_vezes = tentou_vezes + 1 where id = o.id;
      end if;
    elsif o.tentou_valor is not null and coalesce(o.tentou_em, '-infinity'::timestamptz) < now() then
      update adm_overrides set tentou_valor = null where id = o.id;
    end if;
    if o.campo = 'base_url' then
      new.base_url := case when jsonb_typeof(o.valor) = 'null' then null else o.valor #>> '{}' end;
    else
      new.status := case when jsonb_typeof(o.valor) = 'null' then null else o.valor #>> '{}' end;
    end if;
  end loop;
  return new;
end $$;


--
-- Name: adm_pedido_identidade(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_pedido_identidade() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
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
  if tg_table_name = 'adm_pedidos_decisao' then
    new.por_nome := v_admin.nome;  -- o nome vem da tabela de admins, nunca do cliente
    select count(*) into v_recentes from public.adm_pedidos_decisao
      where por_email = new.por_email and criado_em > pg_catalog.clock_timestamp() - interval '60 seconds';
  else
    select count(*) into v_recentes from public.adm_pedidos
      where por_email = new.por_email and criado_em > pg_catalog.clock_timestamp() - interval '60 seconds';
  end if;
  if v_recentes >= 20 then
    raise exception 'pedido recusado: % já fez % pedidos em % nos últimos 60 s (limite: 20)', new.por_email, v_recentes, tg_table_name using errcode = '54000';
  end if;
  return new;
end $$;


--
-- Name: adm_pedidos_decisao_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_pedidos_decisao_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if new.status is distinct from old.status and not (
      (old.status = 'na_fila' and new.status = 'em_execucao')
      or (old.status = 'em_execucao' and new.status in ('concluido', 'falhou', 'interrompido'))) then
    raise exception 'adm_pedidos_decisao: transição % -> % não permitida', old.status, new.status;
  end if;
  return new;
end $$;


--
-- Name: adm_pedidos_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_pedidos_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if new.status is distinct from old.status and not (
      (old.status = 'na_fila' and new.status = 'em_execucao')
      or (old.status = 'em_execucao' and new.status in ('concluido', 'falhou', 'interrompido'))) then
    raise exception 'adm_pedidos: transição % -> % não permitida', old.status, new.status;
  end if;
  return new;
end $$;


--
-- Name: adm_pendencias_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_pendencias_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if new.status is distinct from old.status then
    if old.status = 'aberta' and new.status = 'decidida' then
      return new;
    elsif old.status = 'decidida' and new.status = 'aberta' then
      if new.reaberta is not true or new.motivo_reabertura is null then
        raise exception 'adm_pendencias: reabrir pendência decidida exige reaberta = true e motivo_reabertura';
      end if;
    else
      raise exception 'adm_pendencias: transição % -> % não permitida', old.status, new.status;
    end if;
  end if;
  return new;
end $$;


--
-- Name: adm_reaponta_override_contato(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_reaponta_override_contato() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare o record;
begin
  if old.mandate_id is not distinct from new.mandate_id then
    return new;                            -- `update of mandate_id` dispara também quando a coluna está na lista e não muda
  end if;
  for o in select id, campo from public.adm_overrides
           where vigente and classe = 'contato_mandato' and registro_chave = old.mandate_id::text
           for update
  loop
    if exists (select 1 from public.adm_overrides
               where vigente and classe = 'contato_mandato' and registro_chave = new.mandate_id::text and campo = o.campo) then
      update public.adm_overrides set vigente = false where id = o.id;        -- o override do mandato de destino prevalece
    else
      update public.adm_overrides set registro_chave = new.mandate_id::text where id = o.id;
    end if;
  end loop;
  return new;
end $$;


--
-- Name: adm_rodadas_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adm_rodadas_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if new.status is distinct from old.status and not (
      (old.status = 'aberta' and new.status = 'em_andamento')
      or (old.status = 'em_andamento' and new.status in ('concluida', 'interrompida', 'falhou'))
      or (old.status = 'interrompida' and new.status = 'em_andamento')) then
    raise exception 'adm_rodadas: transição % -> % não permitida', old.status, new.status;
  end if;
  return new;
end $$;


--
-- Name: answer_drafts_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.answer_drafts_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'rascunho' then
      raise exception 'answer_drafts: nova linha só entra como rascunho (veio %)', new.status;
    end if;
    return new;
  end if;
  -- Depois de sair de 'rascunho', nada do que o público lê ou do que explica a publicação muda:
  -- respostas, avisos, fonte, relatório de verificação, quem conferiu, notas e de quem a linha é correção.
  if old.status <> 'rascunho' and (new.answers is distinct from old.answers or new.checks is distinct from old.checks
      or new.source_url is distinct from old.source_url or new.source_sha256 is distinct from old.source_sha256
      or new.verification is distinct from old.verification or new.verifier_version is distinct from old.verifier_version
      or new.verified_by is distinct from old.verified_by or new.reviewer is distinct from old.reviewer
      or new.reviewed_at is distinct from old.reviewed_at or new.correction_note is distinct from old.correction_note
      or new.review_note is distinct from old.review_note or new.replaces_id is distinct from old.replaces_id) then
    raise exception 'answer_drafts: % não pode ter respostas, notas nem verificação alteradas; publique uma correção', old.status;
  end if;
  -- o motivo da retirada entra junto com a retirada e não muda depois
  if new.withdrawn_note is distinct from old.withdrawn_note and not (old.status = 'publicado' and new.status = 'retirado') then
    raise exception 'answer_drafts: o motivo da retirada só é gravado no ato de retirar';
  end if;
  if new.status is distinct from old.status and not (
      (old.status = 'rascunho' and new.status in ('publicado', 'reprovado', 'barrado'))
      or (old.status = 'publicado' and new.status in ('substituido', 'retirado'))) then
    raise exception 'answer_drafts: transição % -> % não permitida', old.status, new.status;
  end if;
  return new;
end $$;


--
-- Name: f_unaccent(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.f_unaccent(text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $_$ select extensions.unaccent('extensions.unaccent'::regdictionary, $1) $_$;


--
-- Name: follows_limit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.follows_limit() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if (select count(*) from follows where user_id = new.user_id) >= 200 then
    raise exception 'follow_limit_reached' using errcode = 'P0001';
  end if;
  return new;
end $$;


--
-- Name: identity_name_tokens(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.identity_name_tokens(text) RETURNS text[]
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    AS $_$
  select coalesce(array_agg(distinct t order by t), '{}')
  from regexp_split_to_table(lower(coalesce(f_unaccent($1), '')), '[^a-z0-9]+') t
  where length(t) >= 2
    and t <> all (array['de', 'da', 'do', 'das', 'dos', 'e', 'd', 'filho', 'filha', 'neto', 'neta', 'junior', 'jr',
                        'sobrinho', 'segundo', 'terceiro'])
$_$;


--
-- Name: merge_person(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.merge_person(p_from uuid, p_to uuid) RETURNS void
    LANGUAGE plpgsql
    AS $_$
declare
  r record;
  fk record;
begin
  if p_from = p_to then return; end if;
  perform 1 from people where id = p_to for update;
  if not found then raise exception 'merge_person: destino % não existe', p_to; end if;
  perform 1 from people where id = p_from for update;
  if not found then raise exception 'merge_person: origem % não existe', p_from; end if;

  -- 1) mandatos com a mesma chave natural
  for r in
    select f.id as from_id, t.id as to_id
    from mandates f
    join mandates t on t.person_id = p_to and t.office_id = f.office_id and t.place_id = f.place_id and t.started_on = f.started_on
    where f.person_id = p_from
  loop
    update mandates t
       set status = f.status, status_source = f.status_source, role = f.role,
           body_id = coalesce(f.body_id, t.body_id), candidacy_id = coalesce(t.candidacy_id, f.candidacy_id), updated_at = now()
      from mandates f
     where t.id = r.to_id and f.id = r.from_id and f.status_source <> 'tse';
    begin
      update mandate_periods set mandate_id = r.to_id where mandate_id = r.from_id;
    exception when unique_violation or exclusion_violation then
      delete from mandate_periods where mandate_id = r.from_id;
    end;
    update mandate_contacts set mandate_id = r.to_id where mandate_id = r.from_id;
    delete from mandates where id = r.from_id;
  end loop;

  -- 2) todas as FKs para people (menos o redirect, tratado abaixo)
  for fk in
    select c.conrelid::regclass::text as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'f' and c.confrelid = 'people'::regclass and c.conrelid <> 'person_slug_redirects'::regclass
  loop
    begin
      execute format('update %s set %I = $1 where %I = $2', fk.tbl, fk.col, fk.col) using p_to, p_from;
    exception when unique_violation or exclusion_violation then
      for r in execute format('select ctid as t from %s where %I = $1', fk.tbl, fk.col) using p_from loop
        begin
          execute format('update %s set %I = $1 where ctid = $2', fk.tbl, fk.col) using p_to, r.t;
        exception when unique_violation or exclusion_violation then
          execute format('delete from %s where ctid = $1', fk.tbl) using r.t;
        end;
      end loop;
    end;
  end loop;

  -- 3) redirect e campos complementares
  insert into person_slug_redirects (old_slug, person_id)
    select slug, p_to from people where id = p_from
    on conflict (old_slug) do update set person_id = excluded.person_id;
  update person_slug_redirects set person_id = p_to where person_id = p_from;
  update people t
     set civil_name = coalesce(t.civil_name, f.civil_name), birth_date = coalesce(t.birth_date, f.birth_date),
         gender = coalesce(t.gender, f.gender), birthplace_place_id = coalesce(t.birthplace_place_id, f.birthplace_place_id),
         education = coalesce(t.education, f.education), photo_source_url = coalesce(t.photo_source_url, f.photo_source_url),
         photo_license = coalesce(t.photo_license, f.photo_license), photo_path = coalesce(t.photo_path, f.photo_path), updated_at = now()
    from people f where t.id = p_to and f.id = p_from;
  delete from people where id = p_from;
end
$_$;


--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ begin new.updated_at = now(); return new; end $$;


--
-- Name: tse_registration_rank(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tse_registration_rank(text) RETURNS integer
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    AS $_$
  select case when upper(trim($1)) in ('ELEITO', 'ELEITO POR QP', 'ELEITO POR MÉDIA') then 2
              when upper(trim($1)) in ('SUPLENTE', 'NÃO ELEITO', '2º TURNO') then 1
              else 0 end
$_$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: users; Type: TABLE; Schema: auth; Owner: -
--

CREATE TABLE auth.users (
    id uuid NOT NULL,
    email text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: central_codigos; Type: TABLE; Schema: login; Owner: -
--

CREATE TABLE login.central_codigos (
    email text NOT NULL,
    code_hash text NOT NULL,
    nonce_hash text DEFAULT ''::text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    sent_at timestamp with time zone[] DEFAULT '{}'::timestamp with time zone[] NOT NULL,
    CONSTRAINT central_codigos_email_check CHECK (((lower(email) = email) AND (btrim(email) <> ''::text)))
);


--
-- Name: central_envios_origem; Type: TABLE; Schema: login; Owner: -
--

CREATE TABLE login.central_envios_origem (
    origem_hash text NOT NULL,
    enviado_em timestamp with time zone NOT NULL,
    CONSTRAINT central_envios_origem_origem_hash_check CHECK ((origem_hash ~ '^[0-9a-f]{64}$'::text))
);


--
-- Name: central_fatores; Type: TABLE; Schema: login; Owner: -
--

CREATE TABLE login.central_fatores (
    email text NOT NULL,
    segredo_cifrado text NOT NULL,
    verificado_em timestamp with time zone,
    ultimo_passo bigint,
    tentativas integer DEFAULT 0 NOT NULL,
    tentativas_desde timestamp with time zone,
    sessoes_desde timestamp with time zone,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT central_fatores_email_check CHECK (((lower(email) = email) AND (btrim(email) <> ''::text))),
    CONSTRAINT central_fatores_segredo_cifrado_check CHECK ((segredo_cifrado <> ''::text))
);


--
-- Name: codes; Type: TABLE; Schema: login; Owner: -
--

CREATE TABLE login.codes (
    email text NOT NULL,
    code_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    sent_at timestamp with time zone[] DEFAULT '{}'::timestamp with time zone[] NOT NULL,
    nonce_hash text DEFAULT ''::text NOT NULL
);


--
-- Name: sessoes_validas_desde; Type: TABLE; Schema: login; Owner: -
--

CREATE TABLE login.sessoes_validas_desde (
    user_id uuid NOT NULL,
    valido_desde timestamp with time zone NOT NULL
);


--
-- Name: activity_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.activity_events (
    id bigint NOT NULL,
    person_id uuid NOT NULL,
    kind text NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    title text NOT NULL,
    ref_table text NOT NULL,
    ref_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT activity_events_kind_check CHECK ((kind = ANY (ARRAY['voto'::text, 'proposta'::text, 'lei'::text, 'gasto'::text, 'discurso'::text, 'mandato'::text, 'patrimonio'::text, 'partido'::text])))
);


--
-- Name: activity_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.activity_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.activity_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: adm_admins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_admins (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    nome text NOT NULL,
    user_id uuid,
    ativo boolean DEFAULT true NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT adm_admins_email_check CHECK (((lower(email) = email) AND (btrim(email) <> ''::text))),
    CONSTRAINT adm_admins_nome_check CHECK ((btrim(nome) <> ''::text))
);


--
-- Name: adm_admins_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_admins_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    em timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    operacao text NOT NULL,
    antes jsonb,
    depois jsonb,
    por_role text NOT NULL,
    CONSTRAINT adm_admins_log_operacao_check CHECK ((operacao = ANY (ARRAY['INSERT'::text, 'UPDATE'::text, 'DELETE'::text])))
);


--
-- Name: adm_decisoes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_decisoes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pendencia_id uuid NOT NULL,
    acao text NOT NULL,
    decidido_por_tipo text NOT NULL,
    decidido_por_nome text,
    relatorio jsonb,
    versao_verificador integer,
    justificativa text NOT NULL,
    campos_afetados jsonb,
    valor jsonb,
    aplicada boolean DEFAULT false NOT NULL,
    aplicada_em timestamp with time zone,
    criada_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT adm_decisoes_acao_check CHECK ((acao = ANY (ARRAY['aprovar'::text, 'corrigir'::text, 'descartar'::text, 'pedir_confirmacao'::text]))),
    CONSTRAINT adm_decisoes_agentes_check CHECK (((decidido_por_tipo <> 'agentes'::text) OR ((relatorio IS NOT NULL) AND (versao_verificador IS NOT NULL)))),
    CONSTRAINT adm_decisoes_aplicada_check CHECK (((NOT aplicada) OR (aplicada_em IS NOT NULL))),
    CONSTRAINT adm_decisoes_decidido_por_tipo_check CHECK ((decidido_por_tipo = ANY (ARRAY['pessoa'::text, 'agentes'::text]))),
    CONSTRAINT adm_decisoes_justificativa_check CHECK ((btrim(justificativa) <> ''::text)),
    CONSTRAINT adm_decisoes_pessoa_check CHECK (((decidido_por_tipo <> 'pessoa'::text) OR ((decidido_por_nome IS NOT NULL) AND (btrim(decidido_por_nome) <> ''::text))))
);


--
-- Name: adm_evidencias; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_evidencias (
    url_sha text NOT NULL,
    url text NOT NULL,
    conteudo_sha256 text NOT NULL,
    lida_em timestamp with time zone NOT NULL,
    fonte_declarada_em timestamp with time zone,
    rodada_id uuid,
    CONSTRAINT adm_evidencias_conteudo_sha256_check CHECK ((btrim(conteudo_sha256) <> ''::text)),
    CONSTRAINT adm_evidencias_url_check CHECK ((btrim(url) <> ''::text))
);


--
-- Name: adm_overrides; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_overrides (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    classe text NOT NULL,
    registro_chave text NOT NULL,
    campo text NOT NULL,
    valor jsonb,
    suprimir boolean DEFAULT false NOT NULL,
    decisao_id uuid NOT NULL,
    vigente boolean DEFAULT true NOT NULL,
    criada_em timestamp with time zone DEFAULT now() NOT NULL,
    tentou_valor jsonb,
    tentou_em timestamp with time zone,
    tentou_vezes integer DEFAULT 0 NOT NULL,
    CONSTRAINT adm_overrides_campo_check CHECK ((btrim(campo) <> ''::text)),
    CONSTRAINT adm_overrides_classe_check CHECK ((classe = ANY (ARRAY['vinculo_sapl'::text, 'cobertura'::text, 'contato_mandato'::text, 'identidade'::text]))),
    CONSTRAINT adm_overrides_registro_chave_check CHECK ((btrim(registro_chave) <> ''::text)),
    CONSTRAINT adm_overrides_valor_check CHECK ((suprimir OR (valor IS NOT NULL)))
);


--
-- Name: adm_pareceres; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_pareceres (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pendencia_id uuid NOT NULL,
    pedido_id uuid,
    modelo text NOT NULL,
    versao_verificador integer,
    entrada jsonb,
    saida jsonb,
    modo text NOT NULL,
    simulado boolean NOT NULL,
    criada_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT adm_pareceres_modelo_check CHECK ((btrim(modelo) <> ''::text)),
    CONSTRAINT adm_pareceres_modo_check CHECK ((modo = 'ensaio'::text))
);


--
-- Name: adm_pedidos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_pedidos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tipo text NOT NULL,
    parametros jsonb DEFAULT '{}'::jsonb NOT NULL,
    chave_idem text NOT NULL,
    status text DEFAULT 'na_fila'::text NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    iniciado_em timestamp with time zone,
    batimento_em timestamp with time zone,
    finalizado_em timestamp with time zone,
    rodada_id uuid,
    andamento jsonb,
    erro text,
    por_user_id uuid,
    por_email text,
    CONSTRAINT adm_pedidos_chave_idem_check CHECK ((btrim(chave_idem) <> ''::text)),
    CONSTRAINT adm_pedidos_status_check CHECK ((status = ANY (ARRAY['na_fila'::text, 'em_execucao'::text, 'concluido'::text, 'falhou'::text, 'interrompido'::text]))),
    CONSTRAINT adm_pedidos_tipo_check CHECK ((tipo = ANY (ARRAY['rodada'::text, 'recoleta'::text, 'parecer'::text])))
);


--
-- Name: adm_pedidos_decisao; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_pedidos_decisao (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pendencia_id uuid NOT NULL,
    acao text NOT NULL,
    por_nome text NOT NULL,
    justificativa text NOT NULL,
    valor jsonb,
    aplicar boolean DEFAULT false NOT NULL,
    chave_idem text NOT NULL,
    status text DEFAULT 'na_fila'::text NOT NULL,
    decisao_id uuid,
    erro text,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    iniciado_em timestamp with time zone,
    batimento_em timestamp with time zone,
    finalizado_em timestamp with time zone,
    por_user_id uuid,
    por_email text,
    CONSTRAINT adm_pedidos_decisao_acao_check CHECK ((acao = ANY (ARRAY['aprovar'::text, 'corrigir'::text, 'descartar'::text, 'pedir_confirmacao'::text]))),
    CONSTRAINT adm_pedidos_decisao_chave_idem_check CHECK ((btrim(chave_idem) <> ''::text)),
    CONSTRAINT adm_pedidos_decisao_justificativa_check CHECK ((btrim(justificativa) <> ''::text)),
    CONSTRAINT adm_pedidos_decisao_por_nome_check CHECK ((btrim(por_nome) <> ''::text)),
    CONSTRAINT adm_pedidos_decisao_status_check CHECK ((status = ANY (ARRAY['na_fila'::text, 'em_execucao'::text, 'concluido'::text, 'falhou'::text, 'interrompido'::text])))
);


--
-- Name: adm_pendencia_propostas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_pendencia_propostas (
    pendencia_id uuid NOT NULL,
    proposta_id uuid NOT NULL
);


--
-- Name: adm_pendencias; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_pendencias (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    classe text NOT NULL,
    registro_chave text NOT NULL,
    campo text NOT NULL,
    pergunta text NOT NULL,
    tipo text NOT NULL,
    status text DEFAULT 'aberta'::text NOT NULL,
    reaberta boolean DEFAULT false NOT NULL,
    motivo_reabertura text,
    evidencia_sha text,
    vigente_sha text,
    vence_em timestamp with time zone,
    cobertura_recorte numeric,
    criada_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT adm_pendencias_campo_check CHECK ((btrim(campo) <> ''::text)),
    CONSTRAINT adm_pendencias_classe_check CHECK ((classe = ANY (ARRAY['vinculo_sapl'::text, 'cobertura'::text, 'contato_mandato'::text, 'identidade'::text]))),
    CONSTRAINT adm_pendencias_motivo_reabertura_check CHECK ((motivo_reabertura = ANY (ARRAY['evidencia_mudou'::text, 'registro_mudou'::text]))),
    CONSTRAINT adm_pendencias_pergunta_check CHECK ((btrim(pergunta) <> ''::text)),
    CONSTRAINT adm_pendencias_reaberta_check CHECK (((NOT reaberta) OR (motivo_reabertura IS NOT NULL))),
    CONSTRAINT adm_pendencias_registro_chave_check CHECK ((btrim(registro_chave) <> ''::text)),
    CONSTRAINT adm_pendencias_status_check CHECK ((status = ANY (ARRAY['aberta'::text, 'decidida'::text]))),
    CONSTRAINT adm_pendencias_tipo_check CHECK ((tipo = ANY (ARRAY['mudanca'::text, 'divergencia'::text, 'duplicata'::text, 'confirmacao'::text])))
);


--
-- Name: adm_propostas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_propostas (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    classe text NOT NULL,
    registro_chave text NOT NULL,
    campo text NOT NULL,
    valor_vigente jsonb,
    valor_candidato jsonb,
    url text NOT NULL,
    trecho text NOT NULL,
    conteudo_sha256 text NOT NULL,
    lida_em timestamp with time zone,
    fonte_declarada_em timestamp with time zone,
    alcance text DEFAULT 'registro'::text NOT NULL,
    regra_criterio text,
    regra_ids jsonb,
    fonte_slug text,
    bloco text,
    rodada_id uuid,
    chave_idem text NOT NULL,
    criada_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT adm_propostas_alcance_check CHECK ((alcance = ANY (ARRAY['registro'::text, 'regra'::text]))),
    CONSTRAINT adm_propostas_campo_check CHECK ((btrim(campo) <> ''::text)),
    CONSTRAINT adm_propostas_chave_idem_check CHECK ((btrim(chave_idem) <> ''::text)),
    CONSTRAINT adm_propostas_classe_check CHECK ((classe = ANY (ARRAY['vinculo_sapl'::text, 'cobertura'::text, 'contato_mandato'::text, 'identidade'::text]))),
    CONSTRAINT adm_propostas_conteudo_sha256_check CHECK (((btrim(conteudo_sha256) <> ''::text) AND (conteudo_sha256 ~ '^[0-9a-fA-F]{64}$'::text))),
    CONSTRAINT adm_propostas_registro_chave_check CHECK ((btrim(registro_chave) <> ''::text)),
    CONSTRAINT adm_propostas_regra_check CHECK (((alcance <> 'regra'::text) OR ((regra_criterio IS NOT NULL) AND (btrim(regra_criterio) <> ''::text) AND (regra_ids IS NOT NULL)))),
    CONSTRAINT adm_propostas_trecho_check CHECK ((btrim(trecho) <> ''::text)),
    CONSTRAINT adm_propostas_url_check CHECK ((btrim(url) <> ''::text))
);


--
-- Name: adm_rodadas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_rodadas (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    coletor text NOT NULL,
    modo text NOT NULL,
    argv jsonb,
    recorte jsonb,
    previa jsonb,
    repete_id uuid,
    so_pendencias boolean DEFAULT false NOT NULL,
    forcar_urls jsonb,
    status text DEFAULT 'aberta'::text NOT NULL,
    invocation text,
    cache_dir text,
    iniciada_em timestamp with time zone DEFAULT now() NOT NULL,
    finalizada_em timestamp with time zone,
    CONSTRAINT adm_rodadas_coletor_check CHECK ((btrim(coletor) <> ''::text)),
    CONSTRAINT adm_rodadas_modo_check CHECK ((modo = ANY (ARRAY['descobrir'::text, 'recoletar'::text, 'reprocessar'::text]))),
    CONSTRAINT adm_rodadas_status_check CHECK ((status = ANY (ARRAY['aberta'::text, 'em_andamento'::text, 'concluida'::text, 'interrompida'::text, 'falhou'::text])))
);


--
-- Name: adm_tentativas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_tentativas (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    rodada_id uuid NOT NULL,
    url text NOT NULL,
    url_sha text NOT NULL,
    host text,
    tentada_em timestamp with time zone DEFAULT now() NOT NULL,
    resultado text NOT NULL,
    http_status integer,
    motivo text,
    conteudo_sha256 text,
    bytes bigint,
    entrada boolean DEFAULT false NOT NULL,
    CONSTRAINT adm_tentativas_motivo_check CHECK ((motivo = ANY (ARRAY['bloqueio'::text, 'robots'::text, 'expiracao'::text, 'erro'::text, 'sem_conteudo'::text]))),
    CONSTRAINT adm_tentativas_motivo_falha_check CHECK (((resultado = 'falha'::text) = (motivo IS NOT NULL))),
    CONSTRAINT adm_tentativas_resultado_check CHECK ((resultado = ANY (ARRAY['lida'::text, 'reaproveitada'::text, 'falha'::text]))),
    CONSTRAINT adm_tentativas_url_check CHECK ((btrim(url) <> ''::text)),
    CONSTRAINT adm_tentativas_url_sha_check CHECK ((btrim(url_sha) <> ''::text))
);


--
-- Name: adm_vinculos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adm_vinculos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    classe text NOT NULL,
    registro_chave text NOT NULL,
    fonte_slug text,
    url text NOT NULL,
    url_sha text NOT NULL,
    origem text NOT NULL,
    vigente boolean DEFAULT true NOT NULL,
    substitui_id uuid,
    rodada_id uuid,
    decisao_id uuid,
    criada_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT adm_vinculos_classe_check CHECK ((classe = ANY (ARRAY['vinculo_sapl'::text, 'cobertura'::text, 'contato_mandato'::text, 'identidade'::text]))),
    CONSTRAINT adm_vinculos_origem_check CHECK ((origem = ANY (ARRAY['registro_oficial'::text, 'descoberta_automatica'::text, 'correcao_manual'::text]))),
    CONSTRAINT adm_vinculos_registro_chave_check CHECK ((btrim(registro_chave) <> ''::text)),
    CONSTRAINT adm_vinculos_url_check CHECK ((btrim(url) <> ''::text)),
    CONSTRAINT adm_vinculos_url_sha_check CHECK ((btrim(url_sha) <> ''::text))
);


--
-- Name: agenda_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agenda_events (
    id bigint NOT NULL,
    body_id uuid NOT NULL,
    house text NOT NULL,
    source_key text NOT NULL,
    session_id uuid,
    starts_at timestamp with time zone NOT NULL,
    kind text NOT NULL,
    title text,
    status text NOT NULL,
    location text,
    official_url text,
    source_url text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agenda_events_house_check CHECK ((house = ANY (ARRAY['camara'::text, 'senado'::text, 'congresso'::text])))
);


--
-- Name: agenda_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.agenda_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.agenda_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: agenda_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agenda_items (
    id bigint NOT NULL,
    agenda_event_id bigint NOT NULL,
    "position" integer NOT NULL,
    proposal_id uuid,
    proposal_type text,
    proposal_number integer,
    proposal_year smallint,
    source_proposal_id text,
    title text NOT NULL,
    summary text,
    topic text,
    regime text,
    rapporteur text,
    outcome_text text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: agenda_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.agenda_items ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.agenda_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: amendments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amendments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid,
    author_label text NOT NULL,
    year smallint NOT NULL,
    kind text NOT NULL,
    area text,
    budget_action text,
    beneficiary_place_id uuid,
    beneficiary_kind text,
    committed_cents bigint,
    paid_cents bigint,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    liquidated_cents bigint,
    resto_inscrito_cents bigint,
    resto_cancelado_cents bigint,
    resto_pago_cents bigint,
    api_code text,
    number text,
    kind_label text,
    subfunction text,
    locality_label text,
    beneficiary_uf character(2),
    place_note text,
    match_method text,
    match_confidence numeric(4,3),
    match_note text,
    CONSTRAINT amendments_beneficiary_kind_check CHECK ((beneficiary_kind = ANY (ARRAY['prefeitura'::text, 'governo_estadual'::text, 'entidade'::text, 'hospital'::text, 'outro'::text]))),
    CONSTRAINT amendments_kind_check CHECK ((kind = ANY (ARRAY['individual'::text, 'individual_pix'::text, 'bancada'::text, 'comissao'::text, 'relator'::text, 'outro'::text]))),
    CONSTRAINT amendments_match_confidence_check CHECK (((match_confidence >= (0)::numeric) AND (match_confidence <= (1)::numeric))),
    CONSTRAINT amendments_match_method_check CHECK ((match_method = 'nome_parlamentar_mandato'::text))
);


--
-- Name: answer_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.answer_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    body_id uuid NOT NULL,
    prop_type text NOT NULL,
    prop_number integer NOT NULL,
    prop_year smallint NOT NULL,
    source_url text NOT NULL,
    source_sha256 text NOT NULL,
    source_pages integer NOT NULL,
    model text NOT NULL,
    prompt_version integer NOT NULL,
    answers jsonb NOT NULL,
    checks jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'rascunho'::text NOT NULL,
    reviewer text,
    reviewed_at timestamp with time zone,
    review_note text,
    replaces_id uuid,
    correction_note text,
    input_tokens integer,
    output_tokens integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    cache_read_tokens integer,
    cache_creation_tokens integer,
    cost_usd numeric(10,6),
    via_batch boolean DEFAULT false NOT NULL,
    verification jsonb,
    verifier_version integer,
    verified_by text,
    withdrawn_note text,
    CONSTRAINT answer_drafts_agent_report_check CHECK (((verified_by IS DISTINCT FROM 'agentes'::text) OR ((verification IS NOT NULL) AND (verifier_version IS NOT NULL)))),
    CONSTRAINT answer_drafts_check CHECK (((status <> 'publicado'::text) OR ((reviewer IS NOT NULL) AND (reviewed_at IS NOT NULL)))),
    CONSTRAINT answer_drafts_check1 CHECK (((replaces_id IS NULL) OR (correction_note IS NOT NULL))),
    CONSTRAINT answer_drafts_public_verified_check CHECK (((status <> ALL (ARRAY['publicado'::text, 'substituido'::text, 'retirado'::text])) OR (verified_by IS NOT NULL))),
    CONSTRAINT answer_drafts_status_check CHECK ((status = ANY (ARRAY['rascunho'::text, 'publicado'::text, 'reprovado'::text, 'substituido'::text, 'barrado'::text, 'retirado'::text]))),
    CONSTRAINT answer_drafts_verified_by_check CHECK ((verified_by = ANY (ARRAY['agentes'::text, 'pessoa'::text]))),
    CONSTRAINT answer_drafts_withdrawn_note_check CHECK (((status <> 'retirado'::text) OR (withdrawn_note IS NOT NULL)))
);


--
-- Name: asset_declarations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.asset_declarations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid NOT NULL,
    candidacy_id uuid NOT NULL,
    year smallint NOT NULL,
    total_cents bigint NOT NULL,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: asset_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.asset_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    declaration_id uuid NOT NULL,
    kind text NOT NULL,
    description text,
    value_cents bigint NOT NULL,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    "position" smallint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: attendance; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance (
    id bigint NOT NULL,
    session_id uuid NOT NULL,
    person_id uuid NOT NULL,
    status text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT attendance_status_check CHECK ((status = ANY (ARRAY['presente'::text, 'ausente'::text, 'ausencia_justificada'::text, 'fora_do_exercicio'::text])))
);


--
-- Name: attendance_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.attendance ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.attendance_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: bloc_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bloc_members (
    actor_id uuid NOT NULL,
    party_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: campaign_finance_by_origin; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.campaign_finance_by_origin (
    id bigint NOT NULL,
    candidacy_id uuid NOT NULL,
    origin text NOT NULL,
    amount_cents bigint NOT NULL,
    lines integer NOT NULL,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT campaign_finance_by_origin_origin_check CHECK ((origin = ANY (ARRAY['pessoa_fisica'::text, 'partido'::text, 'fefc'::text, 'fundo_partidario'::text, 'financiamento_coletivo'::text, 'recursos_proprios'::text, 'outros'::text])))
);


--
-- Name: campaign_finance_by_origin_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.campaign_finance_by_origin ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.campaign_finance_by_origin_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: campaign_finance_donors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.campaign_finance_donors (
    id bigint NOT NULL,
    candidacy_id uuid NOT NULL,
    origin text NOT NULL,
    donor_kind text NOT NULL,
    donor_name text NOT NULL,
    donor_doc text,
    amount_cents bigint NOT NULL,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT campaign_finance_donors_donor_doc_check CHECK (((donor_doc IS NULL) OR (donor_doc ~ '^[0-9]{14}$'::text))),
    CONSTRAINT campaign_finance_donors_donor_kind_check CHECK ((donor_kind = ANY (ARRAY['partido'::text, 'pessoa_juridica'::text]))),
    CONSTRAINT campaign_finance_donors_origin_check CHECK ((origin = ANY (ARRAY['partido'::text, 'fefc'::text, 'fundo_partidario'::text, 'outros'::text])))
);


--
-- Name: campaign_finance_donors_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.campaign_finance_donors ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.campaign_finance_donors_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: campaign_finance_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.campaign_finance_entries (
    id bigint NOT NULL,
    candidacy_id uuid NOT NULL,
    direction text NOT NULL,
    category text NOT NULL,
    counterpart_name text,
    counterpart_doc text,
    amount_cents bigint NOT NULL,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    occurred_on date,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT campaign_finance_entries_direction_check CHECK ((direction = ANY (ARRAY['receita'::text, 'despesa'::text])))
);


--
-- Name: campaign_finance_entries_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.campaign_finance_entries ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.campaign_finance_entries_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: candidacies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.candidacies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    contest_id uuid NOT NULL,
    election_id uuid NOT NULL,
    person_id uuid NOT NULL,
    party_id uuid,
    tse_sequencial text NOT NULL,
    ballot_name text NOT NULL,
    ballot_number integer,
    coalition_name text,
    result text,
    votes bigint,
    raised_cents bigint,
    spent_cents bigint,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT candidacies_result_check CHECK ((result = ANY (ARRAY['eleito'::text, 'eleito_qp'::text, 'eleito_media'::text, 'suplente'::text, 'nao_eleito'::text, 'segundo_turno'::text, 'indeferido'::text, 'renuncia'::text]))),
    CONSTRAINT candidacies_votes_check CHECK ((votes >= 0))
);


--
-- Name: candidacy_place_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.candidacy_place_votes (
    id bigint NOT NULL,
    candidacy_id uuid NOT NULL,
    place_id uuid NOT NULL,
    votes bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT candidacy_place_votes_votes_check CHECK ((votes >= 0))
);


--
-- Name: candidacy_place_votes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.candidacy_place_votes ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.candidacy_place_votes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: committee_memberships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.committee_memberships (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    committee_id uuid NOT NULL,
    person_id uuid NOT NULL,
    role text NOT NULL,
    from_on date NOT NULL,
    to_on date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: committees; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.committees (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    body_id uuid NOT NULL,
    acronym text,
    name text NOT NULL,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: contests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    election_id uuid NOT NULL,
    office_id uuid NOT NULL,
    place_id uuid NOT NULL,
    seats smallint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: corporate_card_expenses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.corporate_card_expenses (
    id bigint NOT NULL,
    government_term_id uuid,
    occurred_on date NOT NULL,
    category text,
    supplier_name text,
    amount_cents bigint NOT NULL,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: corporate_card_expenses_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.corporate_card_expenses ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.corporate_card_expenses_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: corrections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.corrections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid,
    entity_table text NOT NULL,
    entity_ref text NOT NULL,
    field text NOT NULL,
    before_value text,
    after_value text,
    reason text NOT NULL,
    evidence_url text NOT NULL,
    suggestion_id uuid,
    published_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: data_coverage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_coverage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    place_id uuid NOT NULL,
    dataset text NOT NULL,
    status text NOT NULL,
    reason text NOT NULL,
    evidence_url text,
    checked_on date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT data_coverage_dataset_check CHECK ((dataset = ANY (ARRAY['salario_prefeito'::text, 'salario_vereadores'::text, 'salario_deputados_estaduais'::text, 'presenca'::text, 'votos'::text, 'propostas'::text, 'gastos_gabinete'::text, 'discursos'::text, 'equipe'::text, 'emendas'::text, 'comissoes'::text, 'viagens'::text, 'contato'::text]))),
    CONSTRAINT data_coverage_status_check CHECK ((status = ANY (ARRAY['no_site'::text, 'carregando'::text, 'so_portal'::text, 'nao_publica'::text, 'desconhecido'::text])))
);


--
-- Name: dataset_stamps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dataset_stamps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    dataset text NOT NULL,
    source_id uuid NOT NULL,
    source_updated_at timestamp with time zone,
    refreshed_at timestamp with time zone NOT NULL,
    last_run_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: digest_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.digest_deliveries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    window_start timestamp with time zone NOT NULL,
    window_end timestamp with time zone NOT NULL,
    events_count integer NOT NULL,
    provider_message_id text,
    sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: elections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.elections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    year smallint NOT NULL,
    round smallint NOT NULL,
    kind text NOT NULL,
    held_on date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT elections_kind_check CHECK ((kind = ANY (ARRAY['geral'::text, 'municipal'::text, 'suplementar'::text]))),
    CONSTRAINT elections_round_check CHECK ((round = ANY (ARRAY[1, 2])))
);


--
-- Name: etl_schedule_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.etl_schedule_attempts (
    task text NOT NULL,
    attempted_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone,
    exit_code integer,
    tail text
);


--
-- Name: expenses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.expenses (
    id bigint NOT NULL,
    person_id uuid NOT NULL,
    body_id uuid NOT NULL,
    occurred_on date NOT NULL,
    category text NOT NULL,
    supplier_name text,
    supplier_doc text,
    amount_cents bigint NOT NULL,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    receipt_url text,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: expenses_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.expenses ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.expenses_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: follows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.follows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    person_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: gov_plan_excerpts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_plan_excerpts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    candidacy_id uuid NOT NULL,
    topic_id uuid NOT NULL,
    excerpt text NOT NULL,
    page smallint,
    document_url text NOT NULL,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: government_terms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.government_terms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sphere text NOT NULL,
    place_id uuid NOT NULL,
    person_id uuid NOT NULL,
    party_id uuid,
    role text DEFAULT 'titular'::text NOT NULL,
    started_on date NOT NULL,
    ended_on date,
    interrupted boolean DEFAULT false NOT NULL,
    end_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT government_terms_role_check CHECK ((role = ANY (ARRAY['titular'::text, 'interino'::text, 'em_exercicio'::text]))),
    CONSTRAINT government_terms_sphere_check CHECK ((sphere = ANY (ARRAY['federal'::text, 'estadual'::text, 'municipal'::text])))
);


--
-- Name: identity_match_queue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_match_queue (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    source_id uuid NOT NULL,
    external_id text NOT NULL,
    raw jsonb NOT NULL,
    candidate_person_id uuid,
    confidence numeric(4,3),
    status text DEFAULT 'pendente'::text NOT NULL,
    resolved_by text,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_match_queue_confidence_check CHECK (((confidence >= (0)::numeric) AND (confidence <= (1)::numeric))),
    CONSTRAINT identity_match_queue_status_check CHECK ((status = ANY (ARRAY['pendente'::text, 'aceito'::text, 'rejeitado'::text, 'nova_pessoa'::text])))
);


--
-- Name: identity_repair_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_repair_log (
    id bigint NOT NULL,
    bug text NOT NULL,
    candidacy_id uuid NOT NULL,
    year integer NOT NULL,
    tse_sequencial text NOT NULL,
    action text NOT NULL,
    basis text,
    reason text,
    from_person_id uuid,
    to_person_id uuid,
    mandates_moved integer DEFAULT 0 NOT NULL,
    mandates_removed integer DEFAULT 0 NOT NULL,
    raw jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_repair_log_action_check CHECK ((action = ANY (ARRAY['confirmado'::text, 'religado'::text, 'removido'::text, 'restaurado'::text]))),
    CONSTRAINT identity_repair_log_basis_check CHECK ((basis = ANY (ARRAY['titulo'::text, 'nome_nasc'::text])))
);


--
-- Name: identity_repair_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.identity_repair_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.identity_repair_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: identity_split_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_split_log (
    id bigint NOT NULL,
    bug text NOT NULL,
    source text NOT NULL,
    external_id text NOT NULL,
    person_id uuid NOT NULL,
    table_name text NOT NULL,
    action text NOT NULL,
    row_key text NOT NULL,
    raw jsonb NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_split_log_action_check CHECK ((action = ANY (ARRAY['removido'::text, 'alterado'::text, 'movido'::text, 'criado'::text])))
);


--
-- Name: identity_split_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.identity_split_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.identity_split_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: ingest_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ingest_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    source_id uuid NOT NULL,
    dataset text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    status text DEFAULT 'running'::text NOT NULL,
    input_checksum text,
    rows_upserted bigint DEFAULT 0 NOT NULL,
    rows_rejected bigint DEFAULT 0 NOT NULL,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    raw_uri text,
    raw_expires_at timestamp with time zone,
    raw_purged_at timestamp with time zone,
    raw_bytes bigint,
    rows_read bigint,
    rows_deleted bigint,
    duration_ms bigint,
    code_version text,
    notes text,
    invocation text,
    traceback text,
    CONSTRAINT ingest_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'succeeded'::text, 'partial'::text, 'failed'::text, 'skipped_unchanged'::text])))
);


--
-- Name: laws; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.laws (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sphere text NOT NULL,
    place_id uuid NOT NULL,
    number text NOT NULL,
    sanctioned_on date NOT NULL,
    summary text NOT NULL,
    url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT laws_sphere_check CHECK ((sphere = ANY (ARRAY['federal'::text, 'estadual'::text, 'municipal'::text])))
);


--
-- Name: legislative_bodies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.legislative_bodies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    place_id uuid NOT NULL,
    name text NOT NULL,
    adapter text DEFAULT 'none'::text NOT NULL,
    open_data_url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT legislative_bodies_adapter_check CHECK ((adapter = ANY (ARRAY['camara_api'::text, 'senado_api'::text, 'sapl'::text, 'ale_custom'::text, 'none'::text]))),
    CONSTRAINT legislative_bodies_kind_check CHECK ((kind = ANY (ARRAY['camara_deputados'::text, 'senado'::text, 'assembleia'::text, 'camara_legislativa_df'::text, 'camara_municipal'::text])))
);


--
-- Name: live_count_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.live_count_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    contest_id uuid NOT NULL,
    captured_at timestamp with time zone NOT NULL,
    pct_counted numeric(5,2) NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT live_count_snapshots_pct_counted_check CHECK (((pct_counted >= (0)::numeric) AND (pct_counted <= (100)::numeric)))
);


--
-- Name: mandate_contacts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mandate_contacts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    mandate_id uuid NOT NULL,
    kind text NOT NULL,
    value text NOT NULL,
    source_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mandate_contacts_kind_check CHECK ((kind = ANY (ARRAY['email'::text, 'telefone'::text, 'gabinete'::text, 'site'::text, 'instagram'::text, 'facebook'::text, 'x'::text, 'youtube'::text, 'tiktok'::text, 'outra_rede'::text])))
);


--
-- Name: mandate_periods; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mandate_periods (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    mandate_id uuid NOT NULL,
    status text NOT NULL,
    reason text,
    from_on date NOT NULL,
    to_on date,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mandate_periods_status_check CHECK ((status = ANY (ARRAY['em_exercicio'::text, 'licenciado'::text, 'afastado'::text, 'suspenso'::text]))),
    CONSTRAINT period_order CHECK (((to_on IS NULL) OR (to_on >= from_on)))
);


--
-- Name: mandates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mandates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid NOT NULL,
    office_id uuid NOT NULL,
    place_id uuid NOT NULL,
    body_id uuid,
    party_id uuid,
    candidacy_id uuid,
    role text DEFAULT 'titular'::text NOT NULL,
    status text NOT NULL,
    started_on date NOT NULL,
    ends_on date NOT NULL,
    elected_by text,
    status_source text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    vacancy_note text,
    CONSTRAINT mandate_order CHECK ((ends_on > started_on)),
    CONSTRAINT mandates_role_check CHECK ((role = ANY (ARRAY['titular'::text, 'suplente_em_exercicio'::text]))),
    CONSTRAINT mandates_status_check CHECK ((status = ANY (ARRAY['em_exercicio'::text, 'eleito_aguardando_posse'::text, 'licenciado'::text, 'afastado'::text, 'encerrado'::text, 'cassado'::text, 'renunciou'::text])))
);


--
-- Name: offices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.offices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug text NOT NULL,
    name_m text NOT NULL,
    name_f text NOT NULL,
    level text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT offices_level_check CHECK ((level = ANY (ARRAY['federal'::text, 'estadual'::text, 'municipal'::text]))),
    CONSTRAINT offices_slug_check CHECK ((slug = ANY (ARRAY['presidente'::text, 'vice_presidente'::text, 'senador'::text, 'deputado_federal'::text, 'governador'::text, 'vice_governador'::text, 'deputado_estadual'::text, 'deputado_distrital'::text, 'prefeito'::text, 'vice_prefeito'::text, 'vereador'::text])))
);


--
-- Name: orientation_actors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orientation_actors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    party_id uuid,
    label text NOT NULL,
    body_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT orientation_actors_kind_check CHECK ((kind = ANY (ARRAY['partido'::text, 'bloco'::text, 'governo'::text, 'maioria'::text, 'minoria'::text, 'oposicao'::text]))),
    CONSTRAINT party_actor_has_party CHECK (((kind = 'partido'::text) = (party_id IS NOT NULL)))
);


--
-- Name: page_view_hourly; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.page_view_hourly (
    hour timestamp with time zone NOT NULL,
    entity_kind text NOT NULL,
    entity_key text NOT NULL,
    views integer NOT NULL,
    visitors integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: page_views; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.page_views (
    id bigint NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    path text NOT NULL,
    entity_kind text,
    entity_key text,
    referrer_host text,
    device text,
    uf character(2),
    visitor_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT page_views_device_check CHECK ((device = ANY (ARRAY['mobile'::text, 'desktop'::text, 'tablet'::text]))),
    CONSTRAINT page_views_entity_kind_check CHECK ((entity_kind = ANY (ARRAY['person'::text, 'place'::text, 'party'::text, 'compare'::text, 'section'::text])))
);


--
-- Name: page_views_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.page_views ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.page_views_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: parties; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.parties (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    acronym text NOT NULL,
    name text NOT NULL,
    tse_number smallint,
    valid_from date NOT NULL,
    valid_to date,
    spectrum text,
    spectrum_order smallint,
    spectrum_source_url text,
    president_name text,
    hq_place_id uuid,
    founded_on date,
    extinct_on date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT parties_spectrum_check CHECK ((spectrum = ANY (ARRAY['esquerda'::text, 'centro'::text, 'direita'::text])))
);


--
-- Name: party_aliases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.party_aliases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    alias text NOT NULL,
    party_id uuid NOT NULL,
    valid_from date NOT NULL,
    valid_to date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: party_memberships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.party_memberships (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid NOT NULL,
    party_id uuid NOT NULL,
    from_on date NOT NULL,
    to_on date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT party_membership_order CHECK (((to_on IS NULL) OR (to_on >= from_on)))
);


--
-- Name: party_observations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.party_observations (
    id bigint NOT NULL,
    person_id uuid NOT NULL,
    party_id uuid NOT NULL,
    observed_on date NOT NULL,
    source text NOT NULL,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT party_observations_source_check CHECK ((source = ANY (ARRAY['camara'::text, 'senado'::text])))
);


--
-- Name: party_observations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.party_observations ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.party_observations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: party_orientations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.party_orientations (
    voting_event_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    orientation text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT party_orientations_orientation_check CHECK ((orientation = ANY (ARRAY['sim'::text, 'nao'::text, 'abstencao'::text, 'obstrucao'::text, 'liberado'::text])))
);


--
-- Name: pauta_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pauta_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    read_id uuid NOT NULL,
    body_id uuid NOT NULL,
    proposal_id uuid,
    prop_type text NOT NULL,
    prop_number integer NOT NULL,
    prop_year smallint NOT NULL,
    summary_official text,
    official_themes text[] DEFAULT '{}'::text[] NOT NULL,
    stage text NOT NULL,
    committee text,
    scheduled_for timestamp with time zone NOT NULL,
    regime text,
    rapporteur text,
    event_ref text NOT NULL,
    official_url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    proposal_url text,
    CONSTRAINT pauta_items_stage_check CHECK ((stage = ANY (ARRAY['plenario'::text, 'comissao'::text])))
);


--
-- Name: pauta_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pauta_reads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    body_id uuid NOT NULL,
    run_id uuid,
    read_at timestamp with time zone DEFAULT now() NOT NULL,
    window_start date NOT NULL,
    window_end date NOT NULL,
    events_total integer NOT NULL,
    events_failed integer NOT NULL,
    failed_refs text[] DEFAULT '{}'::text[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: pocket_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pocket_rules (
    version integer NOT NULL,
    topic_slugs text[] NOT NULL,
    terms text[] NOT NULL,
    term_pattern text NOT NULL,
    published_on date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: topics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.topics (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug text NOT NULL,
    name text NOT NULL,
    keywords text[] NOT NULL,
    rule_version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: pauta_current; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.pauta_current WITH (security_invoker='true') AS
 WITH latest AS (
         SELECT DISTINCT ON (pauta_reads.body_id) pauta_reads.id,
            pauta_reads.body_id,
            pauta_reads.read_at,
            pauta_reads.events_failed
           FROM public.pauta_reads
          ORDER BY pauta_reads.body_id, pauta_reads.read_at DESC
        ), rule AS (
         SELECT pocket_rules.version,
            pocket_rules.topic_slugs,
            pocket_rules.terms,
            pocket_rules.term_pattern,
            pocket_rules.published_on,
            pocket_rules.created_at,
            pocket_rules.updated_at
           FROM public.pocket_rules
          ORDER BY pocket_rules.version DESC
         LIMIT 1
        )
 SELECT i.id,
    i.read_id,
    i.body_id,
    i.proposal_id,
    i.prop_type,
    i.prop_number,
    i.prop_year,
    i.summary_official,
    i.official_themes,
    i.stage,
    i.committee,
    i.scheduled_for,
    i.regime,
    i.rapporteur,
    i.event_ref,
    i.official_url,
    i.created_at,
    i.updated_at,
    l.read_at,
    (l.events_failed > 0) AS read_incomplete,
    r.version AS rule_version,
    ( SELECT array_agg(DISTINCT th.th) AS array_agg
           FROM public.topics t,
            unnest(i.official_themes) th(th)
          WHERE ((t.slug = ANY (r.topic_slugs)) AND (th.th = ANY (t.keywords)))) AS matched_themes,
    "substring"(public.f_unaccent(lower(COALESCE(i.summary_official, ''::text))), r.term_pattern) AS matched_term,
    (b.kind = 'camara_deputados'::text) AS is_camara
   FROM (((public.pauta_items i
     JOIN latest l ON ((l.id = i.read_id)))
     JOIN public.legislative_bodies b ON ((b.id = i.body_id)))
     CROSS JOIN rule r);


--
-- Name: pauta_bolso; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.pauta_bolso WITH (security_invoker='true') AS
 SELECT id,
    read_id,
    body_id,
    proposal_id,
    prop_type,
    prop_number,
    prop_year,
    summary_official,
    official_themes,
    stage,
    committee,
    scheduled_for,
    regime,
    rapporteur,
    event_ref,
    official_url,
    created_at,
    updated_at,
    read_at,
    read_incomplete,
    rule_version,
    matched_themes,
    matched_term,
    is_camara
   FROM public.pauta_current
  WHERE ((matched_term IS NOT NULL) AND ((NOT is_camara) OR (matched_themes IS NOT NULL)));


--
-- Name: pauta_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pauta_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    read_id uuid NOT NULL,
    body_id uuid NOT NULL,
    event_ref text NOT NULL,
    state text NOT NULL,
    official_status text,
    pauta_loaded boolean NOT NULL,
    stage text NOT NULL,
    committee text,
    scheduled_for timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pauta_events_stage_check CHECK ((stage = ANY (ARRAY['plenario'::text, 'comissao'::text]))),
    CONSTRAINT pauta_events_state_check CHECK ((state = ANY (ARRAY['marcada'::text, 'em_andamento'::text, 'encerrada'::text, 'cancelada'::text])))
);


--
-- Name: pauta_exits; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.pauta_exits WITH (security_invoker='true') AS
 WITH latest AS (
         SELECT DISTINCT ON (pauta_reads.body_id) pauta_reads.id,
            pauta_reads.body_id,
            pauta_reads.read_at,
            pauta_reads.window_start,
            pauta_reads.failed_refs
           FROM public.pauta_reads
          ORDER BY pauta_reads.body_id, pauta_reads.read_at DESC
        ), seen AS (
         SELECT i.body_id,
            i.prop_type,
            i.prop_number,
            i.prop_year,
            max(r.read_at) AS last_seen_at
           FROM (public.pauta_items i
             JOIN public.pauta_reads r ON ((r.id = i.read_id)))
          WHERE (r.read_at >= (now() - '14 days'::interval))
          GROUP BY i.body_id, i.prop_type, i.prop_number, i.prop_year
        ), gone AS (
         SELECT DISTINCT ON (s.body_id, s.prop_type, s.prop_number, s.prop_year, i.event_ref) i.id,
            i.read_id,
            i.body_id,
            i.proposal_id,
            i.prop_type,
            i.prop_number,
            i.prop_year,
            i.summary_official,
            i.official_themes,
            i.stage,
            i.committee,
            i.scheduled_for,
            i.regime,
            i.rapporteur,
            i.event_ref,
            i.official_url,
            i.created_at,
            i.updated_at,
            s.last_seen_at,
            l.read_at AS latest_read_at,
            l.window_start AS latest_window_start,
            l.failed_refs AS latest_failed_refs,
            l.id AS latest_id
           FROM (((seen s
             JOIN latest l ON (((l.body_id = s.body_id) AND (s.last_seen_at < l.read_at))))
             JOIN public.pauta_reads r ON (((r.body_id = s.body_id) AND (r.read_at = s.last_seen_at))))
             JOIN public.pauta_items i ON (((i.read_id = r.id) AND ((i.prop_type = s.prop_type) AND (i.prop_number = s.prop_number) AND (i.prop_year = s.prop_year)))))
        )
 SELECT g.body_id,
    g.proposal_id,
    g.prop_type,
    g.prop_number,
    g.prop_year,
    g.summary_official,
    g.stage,
    g.committee,
    g.scheduled_for,
    g.event_ref,
    g.official_url,
    g.last_seen_at,
    COALESCE(e.read_at, g.latest_read_at) AS decided_at,
        CASE
            WHEN (e.state = 'encerrada'::text) THEN 'reuniao_encerrada'::text
            WHEN (e.state = 'cancelada'::text) THEN 'reuniao_cancelada'::text
            WHEN (e.state IS NOT NULL) THEN 'saiu_da_pauta'::text
            WHEN ((g.event_ref = ANY (g.latest_failed_refs)) OR ((g.stage = 'comissao'::text) AND ('comissoes'::text = ANY (g.latest_failed_refs))) OR (('plenario:'::text || to_char((g.scheduled_for AT TIME ZONE 'America/Sao_Paulo'::text), 'YYYY-MM'::text)) = ANY (g.latest_failed_refs))) THEN 'sem_leitura'::text
            WHEN (NOT (EXISTS ( SELECT 1
               FROM public.pauta_events x
              WHERE (x.read_id = g.latest_id)))) THEN 'sem_leitura'::text
            WHEN (((g.scheduled_for AT TIME ZONE 'America/Sao_Paulo'::text))::date < g.latest_window_start) THEN 'sem_registro'::text
            ELSE 'saiu_da_pauta'::text
        END AS outcome
   FROM (gone g
     LEFT JOIN LATERAL ( SELECT e_1.state,
            r.read_at
           FROM (public.pauta_events e_1
             JOIN public.pauta_reads r ON ((r.id = e_1.read_id)))
          WHERE ((e_1.body_id = g.body_id) AND (e_1.event_ref = g.event_ref) AND (r.read_at > g.last_seen_at) AND (e_1.pauta_loaded OR (e_1.state = ANY (ARRAY['encerrada'::text, 'cancelada'::text]))))
          ORDER BY r.read_at
         LIMIT 1) e ON (true));


--
-- Name: people; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.people (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug text NOT NULL,
    display_name text NOT NULL COLLATE public.pt_br,
    civil_name text,
    gender text,
    birth_date date,
    birthplace_place_id uuid,
    education text,
    photo_path text,
    photo_source_url text,
    photo_license text,
    deceased_on date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT people_gender_check CHECK ((gender = ANY (ARRAY['f'::text, 'm'::text])))
);


--
-- Name: person_current_party; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.person_current_party WITH (security_invoker='true') AS
 SELECT person_id,
    party_id,
    from_on
   FROM public.party_memberships pm
  WHERE ((from_on <= CURRENT_DATE) AND ((to_on IS NULL) OR (to_on > CURRENT_DATE)));


--
-- Name: person_external_ids; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.person_external_ids (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid NOT NULL,
    source_id uuid NOT NULL,
    external_id text NOT NULL,
    match_method text NOT NULL,
    match_confidence numeric(4,3) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT person_external_ids_match_confidence_check CHECK (((match_confidence >= (0)::numeric) AND (match_confidence <= (1)::numeric))),
    CONSTRAINT person_external_ids_match_method_check CHECK ((match_method = ANY (ARRAY['exact_id'::text, 'name_birth'::text, 'name_birth_place'::text, 'manual'::text])))
);


--
-- Name: person_period_stats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.person_period_stats (
    person_id uuid NOT NULL,
    period text NOT NULL,
    presence_present integer,
    presence_total integer,
    proposals_principal integer,
    proposals_cosigned integer,
    proposals_law_eligible integer,
    laws_from_proposals integer,
    votes_registered integer,
    party_aligned integer,
    party_alignment_total integer,
    speeches integer,
    committees integer,
    expenses_cents bigint,
    amendments_paid_cents bigint,
    salary_received_cents bigint,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    top_topics jsonb DEFAULT '[]'::jsonb NOT NULL,
    missing_datasets text[] DEFAULT '{}'::text[] NOT NULL,
    computed_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT person_period_stats_period_check CHECK ((period ~ '^(career|[0-9]{4})$'::text)),
    CONSTRAINT presence_sane CHECK (((presence_present IS NULL) OR (presence_present <= presence_total)))
);


--
-- Name: person_slug_redirects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.person_slug_redirects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    old_slug text NOT NULL,
    person_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: pipeline_switches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pipeline_switches (
    name text NOT NULL,
    value text NOT NULL,
    note text NOT NULL,
    set_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: places; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.places (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ibge_code text,
    kind text NOT NULL,
    name text NOT NULL COLLATE public.pt_br,
    slug text NOT NULL,
    uf character(2),
    parent_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    population integer,
    population_year smallint,
    CONSTRAINT places_kind_check CHECK ((kind = ANY (ARRAY['pais'::text, 'regiao'::text, 'uf'::text, 'municipio'::text]))),
    CONSTRAINT places_population_check CHECK ((population >= 0)),
    CONSTRAINT uf_required CHECK (((kind = ANY (ARRAY['pais'::text, 'regiao'::text])) OR (uf IS NOT NULL)))
);


--
-- Name: pocket_week_count; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.pocket_week_count WITH (security_invoker='true') AS
 WITH wk AS (
         SELECT (date_trunc('week'::text, (now() AT TIME ZONE 'America/Sao_Paulo'::text)) AT TIME ZONE 'America/Sao_Paulo'::text) AS starts,
            ((date_trunc('week'::text, (now() AT TIME ZONE 'America/Sao_Paulo'::text)) + '7 days'::interval) AT TIME ZONE 'America/Sao_Paulo'::text) AS ends
        )
 SELECT count(DISTINCT ROW(p.body_id, p.prop_type, p.prop_number, p.prop_year)) AS total,
    (bool_or(p.read_incomplete) OR (EXISTS ( SELECT 1
           FROM public.pauta_reads ar
          WHERE ((ar.id IN ( SELECT DISTINCT ON (pauta_reads.body_id) pauta_reads.id
                   FROM public.pauta_reads
                  ORDER BY pauta_reads.body_id, pauta_reads.read_at DESC)) AND (ar.events_failed > 0))))) AS at_least,
    ( SELECT min(x.read_at) AS min
           FROM ( SELECT DISTINCT ON (pauta_reads.body_id) pauta_reads.read_at
                   FROM public.pauta_reads
                  ORDER BY pauta_reads.body_id, pauta_reads.read_at DESC) x) AS read_at,
    ( SELECT wk_1.starts
           FROM wk wk_1) AS week_starts,
    ( SELECT wk_1.ends
           FROM wk wk_1) AS week_ends
   FROM public.pauta_bolso p,
    wk
  WHERE ((p.stage = 'plenario'::text) AND (p.scheduled_for >= wk.starts) AND (p.scheduled_for < wk.ends));


--
-- Name: profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    digest text DEFAULT 'weekly'::text NOT NULL,
    consented_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT profiles_digest_check CHECK ((digest = ANY (ARRAY['daily'::text, 'weekly'::text, 'off'::text])))
);


--
-- Name: proposal_authors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.proposal_authors (
    proposal_id uuid NOT NULL,
    person_id uuid NOT NULL,
    role text NOT NULL,
    sign_order smallint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT proposal_authors_role_check CHECK ((role = ANY (ARRAY['principal'::text, 'coautoria'::text, 'apoio'::text])))
);


--
-- Name: proposal_topics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.proposal_topics (
    proposal_id uuid NOT NULL,
    topic_id uuid NOT NULL,
    rule_version integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: proposals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.proposals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    body_id uuid NOT NULL,
    type text NOT NULL,
    number integer NOT NULL,
    year smallint NOT NULL,
    summary_official text NOT NULL,
    summary_plain text,
    can_become_law boolean NOT NULL,
    status text,
    presented_on date,
    became_law_id uuid,
    url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: rascunho_batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rascunho_batches (
    batch_id text NOT NULL,
    model text NOT NULL,
    prompt_version integer NOT NULL,
    items jsonb NOT NULL,
    status text DEFAULT 'enviado'::text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    CONSTRAINT rascunho_batches_status_check CHECK ((status = ANY (ARRAY['enviado'::text, 'coletado'::text, 'cancelado'::text, 'expirado'::text])))
);


--
-- Name: salaries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.salaries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    office_id uuid NOT NULL,
    place_id uuid,
    valid_from date NOT NULL,
    amount_cents bigint NOT NULL,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    is_ceiling boolean DEFAULT false NOT NULL,
    source_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: sanctions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sanctions (
    id bigint NOT NULL,
    source text NOT NULL,
    source_key text NOT NULL,
    name text NOT NULL,
    uf character(2),
    municipality text,
    process text,
    decision text,
    decided_on date,
    final_on date,
    ends_on date,
    source_url text NOT NULL,
    person_id uuid,
    match_method text,
    match_confidence numeric(4,3),
    match_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    sanction_kind text,
    body text,
    body_sphere text,
    fine_cents bigint,
    CONSTRAINT sanctions_match_confidence_check CHECK (((match_confidence >= (0)::numeric) AND (match_confidence <= (1)::numeric))),
    CONSTRAINT sanctions_match_method_check CHECK ((match_method = 'nome_civil_uf'::text)),
    CONSTRAINT sanctions_source_check CHECK ((source = ANY (ARRAY['tcu_inabilitados'::text, 'cgu_ceis'::text, 'cgu_cnep'::text])))
);


--
-- Name: sanctions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.sanctions ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.sanctions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: sapl_autorias; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sapl_autorias (
    house_id bigint NOT NULL,
    materia_sapl_id integer NOT NULL,
    autor_sapl_id integer NOT NULL,
    autor_nome text,
    parlamentar_sapl_id integer,
    primeiro_autor boolean,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: sapl_cursors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sapl_cursors (
    house_id bigint NOT NULL,
    entity text NOT NULL,
    last_id bigint NOT NULL,
    last_updated timestamp with time zone,
    legislature_number integer,
    full_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sapl_cursors_entity_check CHECK ((entity = ANY (ARRAY['materias'::text, 'autorias'::text, 'presencas'::text, 'votos'::text])))
);


--
-- Name: sapl_houses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sapl_houses (
    id bigint NOT NULL,
    place_id uuid NOT NULL,
    body_id uuid,
    base_url text,
    registry_url text NOT NULL,
    registry_status text,
    status text NOT NULL,
    note text,
    legislature_number integer,
    legislature_start date,
    legislature_end date,
    checked_at timestamp with time zone DEFAULT now() NOT NULL,
    loaded_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_attempt_at timestamp with time zone,
    last_outcome text,
    fail_count integer DEFAULT 0 NOT NULL,
    retry_after timestamp with time zone,
    last_duration_s integer,
    CONSTRAINT sapl_houses_last_outcome_check CHECK ((last_outcome = ANY (ARRAY['carregada'::text, 'sem_legislatura'::text, 'falhou'::text]))),
    CONSTRAINT sapl_houses_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'sem_sapl_no_registro'::text, 'sem_api'::text, 'fora_do_ar'::text, 'robots_bloqueia'::text])))
);


--
-- Name: sapl_houses_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.sapl_houses ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.sapl_houses_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: sapl_mandatos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sapl_mandatos (
    house_id bigint NOT NULL,
    sapl_id integer NOT NULL,
    parlamentar_sapl_id integer NOT NULL,
    legislature_number integer,
    started_on date,
    ended_on date,
    titular boolean,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: sapl_materias; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sapl_materias (
    house_id bigint NOT NULL,
    sapl_id integer NOT NULL,
    type_sigla text NOT NULL,
    type_name text NOT NULL,
    number integer NOT NULL,
    year smallint NOT NULL,
    presented_on date,
    summary text NOT NULL,
    in_progress boolean,
    url text NOT NULL,
    text_url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: sapl_parlamentares; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sapl_parlamentares (
    house_id bigint NOT NULL,
    sapl_id integer NOT NULL,
    nome_parlamentar text NOT NULL,
    nome_completo text,
    sexo character(1),
    ativo boolean,
    foto_url text,
    person_id uuid,
    match_status text DEFAULT 'nao_tentado'::text NOT NULL,
    match_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sapl_parlamentares_match_status_check CHECK ((match_status = ANY (ARRAY['casado'::text, 'ambiguo'::text, 'sem_candidato'::text, 'fora_da_legislatura'::text, 'nao_tentado'::text])))
);


--
-- Name: sapl_presencas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sapl_presencas (
    house_id bigint NOT NULL,
    sessao_sapl_id integer NOT NULL,
    parlamentar_sapl_id integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: sapl_sessoes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sapl_sessoes (
    house_id bigint NOT NULL,
    sapl_id integer NOT NULL,
    starts_on date NOT NULL,
    starts_time text,
    name text NOT NULL,
    type_id integer,
    finished boolean,
    url text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: sapl_votos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sapl_votos (
    house_id bigint NOT NULL,
    sapl_id integer NOT NULL,
    votacao_sapl_id integer NOT NULL,
    parlamentar_sapl_id integer NOT NULL,
    voto text NOT NULL,
    voted_at timestamp with time zone,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    filename text NOT NULL,
    sha256 text NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: session_agenda_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.session_agenda_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    proposal_id uuid,
    "position" smallint NOT NULL,
    title text NOT NULL,
    outcome text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT session_agenda_items_outcome_check CHECK ((outcome = ANY (ARRAY['aprovado'::text, 'rejeitado'::text, 'nao_votado'::text, 'retirado'::text, 'adiado'::text])))
);


--
-- Name: sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    body_id uuid NOT NULL,
    kind text NOT NULL,
    is_deliberative boolean NOT NULL,
    status text NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    video_url text,
    official_url text,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sessions_status_check CHECK ((status = ANY (ARRAY['agendada'::text, 'em_andamento'::text, 'encerrada'::text, 'cancelada'::text])))
);


--
-- Name: sources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug text NOT NULL,
    name text NOT NULL,
    url text NOT NULL,
    license text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: speech_topics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.speech_topics (
    speech_id bigint NOT NULL,
    topic_id uuid NOT NULL,
    rule_version integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: speeches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.speeches (
    id bigint NOT NULL,
    person_id uuid NOT NULL,
    body_id uuid NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    summary text,
    url text,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: speeches_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.speeches ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.speeches_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: staff_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid NOT NULL,
    name text NOT NULL,
    role text,
    monthly_salary_cents bigint,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    as_of date NOT NULL,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: stf_case_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stf_case_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    case_id uuid NOT NULL,
    occurred_on date NOT NULL,
    kind text NOT NULL,
    description text NOT NULL,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT stf_case_events_kind_check CHECK ((kind = ANY (ARRAY['pauta'::text, 'julgamento'::text, 'vista'::text, 'destaque'::text, 'adiamento'::text, 'decisao'::text])))
);


--
-- Name: stf_cases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stf_cases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    class text NOT NULL,
    number text NOT NULL,
    title text NOT NULL,
    rapporteur_id uuid,
    status text NOT NULL,
    last_event_on date,
    url text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT stf_cases_status_check CHECK ((status = ANY (ARRAY['pautado'::text, 'em_julgamento'::text, 'julgado'::text, 'vista'::text, 'destaque'::text, 'adiado'::text, 'sem_data'::text])))
);


--
-- Name: stf_ministers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stf_ministers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL COLLATE public.pt_br,
    appointed_by_term_id uuid,
    took_office_on date NOT NULL,
    left_on date,
    photo_path text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: suggestions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.suggestions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    body text NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    city text,
    person_id uuid,
    page_path text,
    status text DEFAULT 'nova'::text NOT NULL,
    ip_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT suggestions_body_check CHECK (((length(body) >= 5) AND (length(body) <= 5000))),
    CONSTRAINT suggestions_email_check CHECK ((email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'::text)),
    CONSTRAINT suggestions_kind_check CHECK ((kind = ANY (ARRAY['ideia'::text, 'informacao_faltando'::text, 'algo_errado'::text, 'fonte_de_dados'::text, 'outro'::text, 'direito_resposta'::text]))),
    CONSTRAINT suggestions_status_check CHECK ((status = ANY (ARRAY['nova'::text, 'em_analise'::text, 'corrigida'::text, 'recusada'::text, 'spam'::text])))
);


--
-- Name: tax_revenues; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tax_revenues (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    year smallint NOT NULL,
    month smallint NOT NULL,
    uf character(2),
    tax text NOT NULL,
    amount_cents bigint NOT NULL,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tax_revenues_month_check CHECK (((month >= 1) AND (month <= 12)))
);


--
-- Name: trips; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.trips (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid NOT NULL,
    starts_on date NOT NULL,
    ends_on date NOT NULL,
    destination text NOT NULL,
    purpose text,
    cost_cents bigint,
    currency character(3) DEFAULT 'BRL'::bpchar NOT NULL,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT trip_order CHECK ((ends_on >= starts_on))
);


--
-- Name: tse_titulo_candidatura; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tse_titulo_candidatura (
    titulo text NOT NULL,
    year integer NOT NULL,
    ue text NOT NULL,
    tse_sequencial text NOT NULL,
    kind text NOT NULL,
    uf text,
    cargo text,
    result text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    civil_name text,
    birth_date date,
    ballot_number integer,
    CONSTRAINT tse_titulo_candidatura_kind_check CHECK ((kind = ANY (ARRAY['ordinaria'::text, 'suplementar'::text])))
);


--
-- Name: votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.votes (
    id bigint NOT NULL,
    voting_event_id uuid NOT NULL,
    person_id uuid NOT NULL,
    party_id uuid,
    value text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT votes_value_check CHECK ((value = ANY (ARRAY['sim'::text, 'nao'::text, 'abstencao'::text, 'obstrucao'::text, 'art17'::text, 'nao_votou'::text])))
);


--
-- Name: votes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.votes ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.votes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: voting_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.voting_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    body_id uuid NOT NULL,
    session_id uuid,
    proposal_id uuid,
    occurred_at timestamp with time zone NOT NULL,
    kind text NOT NULL,
    is_nominal boolean NOT NULL,
    description text NOT NULL,
    result text,
    yes_count integer,
    no_count integer,
    abstain_count integer,
    source_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_secret boolean,
    CONSTRAINT voting_events_kind_check CHECK ((kind = ANY (ARRAY['texto'::text, 'destaque'::text, 'urgencia'::text, 'requerimento'::text, 'outro'::text]))),
    CONSTRAINT voting_events_result_check CHECK ((result = ANY (ARRAY['aprovado'::text, 'rejeitado'::text])))
);


--
-- Name: w4_tax_revenue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.w4_tax_revenue (
    year smallint NOT NULL,
    month smallint NOT NULL,
    uf character(2) NOT NULL,
    tax text NOT NULL,
    amount_cents bigint NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT w4_tax_revenue_month_check CHECK (((month >= 1) AND (month <= 12)))
);


--
-- Name: w4_yearly_indicators; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.w4_yearly_indicators (
    indicator text NOT NULL,
    year smallint NOT NULL,
    value numeric NOT NULL,
    unit text NOT NULL,
    source_id uuid NOT NULL,
    series_ref text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT w4_yearly_indicators_indicator_check CHECK ((indicator = ANY (ARRAY['pib_variacao'::text, 'ipca_acumulado'::text, 'selic_meta_fim_ano'::text, 'desemprego_media'::text]))),
    CONSTRAINT w4_yearly_indicators_year_check CHECK (((year >= 1900) AND (year <= 2100)))
);


--
-- Name: yearly_indicators; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.yearly_indicators (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    place_id uuid NOT NULL,
    year smallint NOT NULL,
    indicator text NOT NULL,
    value numeric NOT NULL,
    unit text NOT NULL,
    source_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: auth; Owner: -
--

ALTER TABLE ONLY auth.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: auth; Owner: -
--

ALTER TABLE ONLY auth.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: central_codigos central_codigos_pkey; Type: CONSTRAINT; Schema: login; Owner: -
--

ALTER TABLE ONLY login.central_codigos
    ADD CONSTRAINT central_codigos_pkey PRIMARY KEY (email);


--
-- Name: central_fatores central_fatores_pkey; Type: CONSTRAINT; Schema: login; Owner: -
--

ALTER TABLE ONLY login.central_fatores
    ADD CONSTRAINT central_fatores_pkey PRIMARY KEY (email);


--
-- Name: codes codes_pkey; Type: CONSTRAINT; Schema: login; Owner: -
--

ALTER TABLE ONLY login.codes
    ADD CONSTRAINT codes_pkey PRIMARY KEY (email);


--
-- Name: sessoes_validas_desde sessoes_validas_desde_pkey; Type: CONSTRAINT; Schema: login; Owner: -
--

ALTER TABLE ONLY login.sessoes_validas_desde
    ADD CONSTRAINT sessoes_validas_desde_pkey PRIMARY KEY (user_id);


--
-- Name: activity_events activity_events_kind_ref_table_ref_id_person_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.activity_events
    ADD CONSTRAINT activity_events_kind_ref_table_ref_id_person_id_key UNIQUE (kind, ref_table, ref_id, person_id);


--
-- Name: activity_events activity_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.activity_events
    ADD CONSTRAINT activity_events_pkey PRIMARY KEY (id);


--
-- Name: adm_admins adm_admins_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_admins
    ADD CONSTRAINT adm_admins_email_key UNIQUE (email);


--
-- Name: adm_admins_log adm_admins_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_admins_log
    ADD CONSTRAINT adm_admins_log_pkey PRIMARY KEY (id);


--
-- Name: adm_admins adm_admins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_admins
    ADD CONSTRAINT adm_admins_pkey PRIMARY KEY (id);


--
-- Name: adm_admins adm_admins_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_admins
    ADD CONSTRAINT adm_admins_user_id_key UNIQUE (user_id);


--
-- Name: adm_decisoes adm_decisoes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_decisoes
    ADD CONSTRAINT adm_decisoes_pkey PRIMARY KEY (id);


--
-- Name: adm_evidencias adm_evidencias_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_evidencias
    ADD CONSTRAINT adm_evidencias_pkey PRIMARY KEY (url_sha);


--
-- Name: adm_overrides adm_overrides_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_overrides
    ADD CONSTRAINT adm_overrides_pkey PRIMARY KEY (id);


--
-- Name: adm_pareceres adm_pareceres_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pareceres
    ADD CONSTRAINT adm_pareceres_pkey PRIMARY KEY (id);


--
-- Name: adm_pedidos_decisao adm_pedidos_decisao_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pedidos_decisao
    ADD CONSTRAINT adm_pedidos_decisao_pkey PRIMARY KEY (id);


--
-- Name: adm_pedidos adm_pedidos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pedidos
    ADD CONSTRAINT adm_pedidos_pkey PRIMARY KEY (id);


--
-- Name: adm_pendencia_propostas adm_pendencia_propostas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pendencia_propostas
    ADD CONSTRAINT adm_pendencia_propostas_pkey PRIMARY KEY (pendencia_id, proposta_id);


--
-- Name: adm_pendencias adm_pendencias_chave_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pendencias
    ADD CONSTRAINT adm_pendencias_chave_uq UNIQUE (classe, registro_chave, campo);


--
-- Name: adm_pendencias adm_pendencias_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pendencias
    ADD CONSTRAINT adm_pendencias_pkey PRIMARY KEY (id);


--
-- Name: adm_propostas adm_propostas_idem_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_propostas
    ADD CONSTRAINT adm_propostas_idem_uq UNIQUE (chave_idem);


--
-- Name: adm_propostas adm_propostas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_propostas
    ADD CONSTRAINT adm_propostas_pkey PRIMARY KEY (id);


--
-- Name: adm_rodadas adm_rodadas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_rodadas
    ADD CONSTRAINT adm_rodadas_pkey PRIMARY KEY (id);


--
-- Name: adm_tentativas adm_tentativas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_tentativas
    ADD CONSTRAINT adm_tentativas_pkey PRIMARY KEY (id);


--
-- Name: adm_vinculos adm_vinculos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_vinculos
    ADD CONSTRAINT adm_vinculos_pkey PRIMARY KEY (id);


--
-- Name: agenda_events agenda_events_house_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agenda_events
    ADD CONSTRAINT agenda_events_house_source_key_key UNIQUE (house, source_key);


--
-- Name: agenda_events agenda_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agenda_events
    ADD CONSTRAINT agenda_events_pkey PRIMARY KEY (id);


--
-- Name: agenda_items agenda_items_agenda_event_id_position_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agenda_items
    ADD CONSTRAINT agenda_items_agenda_event_id_position_key UNIQUE (agenda_event_id, "position");


--
-- Name: agenda_items agenda_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agenda_items
    ADD CONSTRAINT agenda_items_pkey PRIMARY KEY (id);


--
-- Name: amendments amendments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amendments
    ADD CONSTRAINT amendments_pkey PRIMARY KEY (id);


--
-- Name: amendments amendments_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amendments
    ADD CONSTRAINT amendments_source_key_key UNIQUE (source_key);


--
-- Name: answer_drafts answer_drafts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.answer_drafts
    ADD CONSTRAINT answer_drafts_pkey PRIMARY KEY (id);


--
-- Name: asset_declarations asset_declarations_candidacy_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_declarations
    ADD CONSTRAINT asset_declarations_candidacy_id_key UNIQUE (candidacy_id);


--
-- Name: asset_declarations asset_declarations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_declarations
    ADD CONSTRAINT asset_declarations_pkey PRIMARY KEY (id);


--
-- Name: asset_items asset_items_declaration_id_position_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_items
    ADD CONSTRAINT asset_items_declaration_id_position_key UNIQUE (declaration_id, "position");


--
-- Name: asset_items asset_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_items
    ADD CONSTRAINT asset_items_pkey PRIMARY KEY (id);


--
-- Name: attendance attendance_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_pkey PRIMARY KEY (id);


--
-- Name: attendance attendance_session_id_person_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_session_id_person_id_key UNIQUE (session_id, person_id);


--
-- Name: bloc_members bloc_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bloc_members
    ADD CONSTRAINT bloc_members_pkey PRIMARY KEY (actor_id, party_id);


--
-- Name: campaign_finance_by_origin campaign_finance_by_origin_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_finance_by_origin
    ADD CONSTRAINT campaign_finance_by_origin_pkey PRIMARY KEY (id);


--
-- Name: campaign_finance_by_origin campaign_finance_by_origin_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_finance_by_origin
    ADD CONSTRAINT campaign_finance_by_origin_source_key_key UNIQUE (source_key);


--
-- Name: campaign_finance_donors campaign_finance_donors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_finance_donors
    ADD CONSTRAINT campaign_finance_donors_pkey PRIMARY KEY (id);


--
-- Name: campaign_finance_donors campaign_finance_donors_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_finance_donors
    ADD CONSTRAINT campaign_finance_donors_source_key_key UNIQUE (source_key);


--
-- Name: campaign_finance_entries campaign_finance_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_finance_entries
    ADD CONSTRAINT campaign_finance_entries_pkey PRIMARY KEY (id);


--
-- Name: campaign_finance_entries campaign_finance_entries_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_finance_entries
    ADD CONSTRAINT campaign_finance_entries_source_key_key UNIQUE (source_key);


--
-- Name: candidacies candidacies_contest_id_person_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.candidacies
    ADD CONSTRAINT candidacies_contest_id_person_id_key UNIQUE (contest_id, person_id);


--
-- Name: candidacies candidacies_contest_id_tse_sequencial_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.candidacies
    ADD CONSTRAINT candidacies_contest_id_tse_sequencial_key UNIQUE (contest_id, tse_sequencial);


--
-- Name: candidacies candidacies_person_id_election_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.candidacies
    ADD CONSTRAINT candidacies_person_id_election_id_key UNIQUE (person_id, election_id);


--
-- Name: candidacies candidacies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.candidacies
    ADD CONSTRAINT candidacies_pkey PRIMARY KEY (id);


--
-- Name: candidacy_place_votes candidacy_place_votes_candidacy_id_place_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.candidacy_place_votes
    ADD CONSTRAINT candidacy_place_votes_candidacy_id_place_id_key UNIQUE (candidacy_id, place_id);


--
-- Name: candidacy_place_votes candidacy_place_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.candidacy_place_votes
    ADD CONSTRAINT candidacy_place_votes_pkey PRIMARY KEY (id);


--
-- Name: committee_memberships committee_memberships_committee_id_person_id_role_from_on_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committee_memberships
    ADD CONSTRAINT committee_memberships_committee_id_person_id_role_from_on_key UNIQUE (committee_id, person_id, role, from_on);


--
-- Name: committee_memberships committee_memberships_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committee_memberships
    ADD CONSTRAINT committee_memberships_pkey PRIMARY KEY (id);


--
-- Name: committees committees_body_id_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committees
    ADD CONSTRAINT committees_body_id_source_key_key UNIQUE (body_id, source_key);


--
-- Name: committees committees_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committees
    ADD CONSTRAINT committees_pkey PRIMARY KEY (id);


--
-- Name: contests contests_election_id_office_id_place_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contests
    ADD CONSTRAINT contests_election_id_office_id_place_id_key UNIQUE (election_id, office_id, place_id);


--
-- Name: contests contests_id_election_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contests
    ADD CONSTRAINT contests_id_election_id_key UNIQUE (id, election_id);


--
-- Name: contests contests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contests
    ADD CONSTRAINT contests_pkey PRIMARY KEY (id);


--
-- Name: corporate_card_expenses corporate_card_expenses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corporate_card_expenses
    ADD CONSTRAINT corporate_card_expenses_pkey PRIMARY KEY (id);


--
-- Name: corporate_card_expenses corporate_card_expenses_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corporate_card_expenses
    ADD CONSTRAINT corporate_card_expenses_source_key_key UNIQUE (source_key);


--
-- Name: corrections corrections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corrections
    ADD CONSTRAINT corrections_pkey PRIMARY KEY (id);


--
-- Name: data_coverage data_coverage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.data_coverage
    ADD CONSTRAINT data_coverage_pkey PRIMARY KEY (id);


--
-- Name: data_coverage data_coverage_place_id_dataset_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.data_coverage
    ADD CONSTRAINT data_coverage_place_id_dataset_key UNIQUE (place_id, dataset);


--
-- Name: dataset_stamps dataset_stamps_dataset_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dataset_stamps
    ADD CONSTRAINT dataset_stamps_dataset_key UNIQUE (dataset);


--
-- Name: dataset_stamps dataset_stamps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dataset_stamps
    ADD CONSTRAINT dataset_stamps_pkey PRIMARY KEY (id);


--
-- Name: digest_deliveries digest_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.digest_deliveries
    ADD CONSTRAINT digest_deliveries_pkey PRIMARY KEY (id);


--
-- Name: digest_deliveries digest_deliveries_user_id_window_start_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.digest_deliveries
    ADD CONSTRAINT digest_deliveries_user_id_window_start_key UNIQUE (user_id, window_start);


--
-- Name: elections elections_kind_year_round_held_on_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.elections
    ADD CONSTRAINT elections_kind_year_round_held_on_key UNIQUE (kind, year, round, held_on);


--
-- Name: elections elections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.elections
    ADD CONSTRAINT elections_pkey PRIMARY KEY (id);


--
-- Name: etl_schedule_attempts etl_schedule_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.etl_schedule_attempts
    ADD CONSTRAINT etl_schedule_attempts_pkey PRIMARY KEY (task);


--
-- Name: expenses expenses_body_id_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_body_id_source_key_key UNIQUE (body_id, source_key);


--
-- Name: expenses expenses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_pkey PRIMARY KEY (id);


--
-- Name: follows follows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follows
    ADD CONSTRAINT follows_pkey PRIMARY KEY (id);


--
-- Name: follows follows_user_id_person_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follows
    ADD CONSTRAINT follows_user_id_person_id_key UNIQUE (user_id, person_id);


--
-- Name: gov_plan_excerpts gov_plan_excerpts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_plan_excerpts
    ADD CONSTRAINT gov_plan_excerpts_pkey PRIMARY KEY (id);


--
-- Name: gov_plan_excerpts gov_plan_excerpts_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_plan_excerpts
    ADD CONSTRAINT gov_plan_excerpts_source_key_key UNIQUE (source_key);


--
-- Name: government_terms government_term_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.government_terms
    ADD CONSTRAINT government_term_key UNIQUE (sphere, place_id, person_id, role, started_on);


--
-- Name: government_terms government_terms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.government_terms
    ADD CONSTRAINT government_terms_pkey PRIMARY KEY (id);


--
-- Name: identity_match_queue identity_match_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_match_queue
    ADD CONSTRAINT identity_match_queue_pkey PRIMARY KEY (id);


--
-- Name: identity_match_queue identity_match_queue_source_id_external_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_match_queue
    ADD CONSTRAINT identity_match_queue_source_id_external_id_key UNIQUE (source_id, external_id);


--
-- Name: identity_repair_log identity_repair_log_bug_candidacy_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_repair_log
    ADD CONSTRAINT identity_repair_log_bug_candidacy_id_key UNIQUE (bug, candidacy_id);


--
-- Name: identity_repair_log identity_repair_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_repair_log
    ADD CONSTRAINT identity_repair_log_pkey PRIMARY KEY (id);


--
-- Name: identity_split_log identity_split_log_bug_source_external_id_table_name_row_ke_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_split_log
    ADD CONSTRAINT identity_split_log_bug_source_external_id_table_name_row_ke_key UNIQUE (bug, source, external_id, table_name, row_key);


--
-- Name: identity_split_log identity_split_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_split_log
    ADD CONSTRAINT identity_split_log_pkey PRIMARY KEY (id);


--
-- Name: ingest_runs ingest_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ingest_runs
    ADD CONSTRAINT ingest_runs_pkey PRIMARY KEY (id);


--
-- Name: laws laws_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laws
    ADD CONSTRAINT laws_pkey PRIMARY KEY (id);


--
-- Name: laws laws_sphere_place_id_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laws
    ADD CONSTRAINT laws_sphere_place_id_number_key UNIQUE (sphere, place_id, number);


--
-- Name: legislative_bodies legislative_bodies_kind_place_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legislative_bodies
    ADD CONSTRAINT legislative_bodies_kind_place_id_key UNIQUE (kind, place_id);


--
-- Name: legislative_bodies legislative_bodies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legislative_bodies
    ADD CONSTRAINT legislative_bodies_pkey PRIMARY KEY (id);


--
-- Name: live_count_snapshots live_count_snapshots_contest_id_captured_at_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.live_count_snapshots
    ADD CONSTRAINT live_count_snapshots_contest_id_captured_at_key UNIQUE (contest_id, captured_at);


--
-- Name: live_count_snapshots live_count_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.live_count_snapshots
    ADD CONSTRAINT live_count_snapshots_pkey PRIMARY KEY (id);


--
-- Name: mandate_contacts mandate_contacts_mandate_id_kind_value_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandate_contacts
    ADD CONSTRAINT mandate_contacts_mandate_id_kind_value_key UNIQUE (mandate_id, kind, value);


--
-- Name: mandate_contacts mandate_contacts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandate_contacts
    ADD CONSTRAINT mandate_contacts_pkey PRIMARY KEY (id);


--
-- Name: mandates mandate_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandates
    ADD CONSTRAINT mandate_key UNIQUE (person_id, office_id, place_id, started_on);


--
-- Name: mandate_periods mandate_periods_mandate_id_from_on_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandate_periods
    ADD CONSTRAINT mandate_periods_mandate_id_from_on_key UNIQUE (mandate_id, from_on);


--
-- Name: mandate_periods mandate_periods_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandate_periods
    ADD CONSTRAINT mandate_periods_pkey PRIMARY KEY (id);


--
-- Name: mandates mandates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandates
    ADD CONSTRAINT mandates_pkey PRIMARY KEY (id);


--
-- Name: mandates no_overlapping_mandate; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandates
    ADD CONSTRAINT no_overlapping_mandate EXCLUDE USING gist (person_id WITH =, office_id WITH =, daterange(started_on, ends_on, '[)'::text) WITH &&);


--
-- Name: mandate_periods no_overlapping_period; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandate_periods
    ADD CONSTRAINT no_overlapping_period EXCLUDE USING gist (mandate_id WITH =, daterange(from_on, to_on, '[)'::text) WITH &&);


--
-- Name: offices offices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offices
    ADD CONSTRAINT offices_pkey PRIMARY KEY (id);


--
-- Name: offices offices_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offices
    ADD CONSTRAINT offices_slug_key UNIQUE (slug);


--
-- Name: parties one_acronym_at_a_time; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parties
    ADD CONSTRAINT one_acronym_at_a_time EXCLUDE USING gist (acronym WITH =, daterange(valid_from, valid_to, '[)'::text) WITH &&);


--
-- Name: government_terms one_acting_at_a_time; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.government_terms
    ADD CONSTRAINT one_acting_at_a_time EXCLUDE USING gist (place_id WITH =, sphere WITH =, daterange(started_on, ended_on, '[)'::text) WITH &&) WHERE ((role <> 'titular'::text));


--
-- Name: party_aliases one_alias_target_at_a_time; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_aliases
    ADD CONSTRAINT one_alias_target_at_a_time EXCLUDE USING gist (alias WITH =, daterange(valid_from, valid_to, '[)'::text) WITH &&);


--
-- Name: party_memberships one_party_at_a_time; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_memberships
    ADD CONSTRAINT one_party_at_a_time EXCLUDE USING gist (person_id WITH =, daterange(from_on, to_on, '[)'::text) WITH &&);


--
-- Name: government_terms one_titular_at_a_time; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.government_terms
    ADD CONSTRAINT one_titular_at_a_time EXCLUDE USING gist (place_id WITH =, sphere WITH =, daterange(started_on, ended_on, '[)'::text) WITH &&) WHERE ((role = 'titular'::text));


--
-- Name: orientation_actors orientation_actors_body_id_label_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orientation_actors
    ADD CONSTRAINT orientation_actors_body_id_label_key UNIQUE (body_id, label);


--
-- Name: orientation_actors orientation_actors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orientation_actors
    ADD CONSTRAINT orientation_actors_pkey PRIMARY KEY (id);


--
-- Name: page_view_hourly page_view_hourly_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.page_view_hourly
    ADD CONSTRAINT page_view_hourly_pkey PRIMARY KEY (hour, entity_kind, entity_key);


--
-- Name: page_views page_views_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.page_views
    ADD CONSTRAINT page_views_pkey PRIMARY KEY (id);


--
-- Name: parties parties_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parties
    ADD CONSTRAINT parties_pkey PRIMARY KEY (id);


--
-- Name: party_aliases party_aliases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_aliases
    ADD CONSTRAINT party_aliases_pkey PRIMARY KEY (id);


--
-- Name: party_memberships party_membership_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_memberships
    ADD CONSTRAINT party_membership_key UNIQUE (person_id, from_on);


--
-- Name: party_memberships party_memberships_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_memberships
    ADD CONSTRAINT party_memberships_pkey PRIMARY KEY (id);


--
-- Name: party_observations party_observations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_observations
    ADD CONSTRAINT party_observations_pkey PRIMARY KEY (id);


--
-- Name: party_observations party_observations_source_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_observations
    ADD CONSTRAINT party_observations_source_source_key_key UNIQUE (source, source_key);


--
-- Name: party_orientations party_orientations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_orientations
    ADD CONSTRAINT party_orientations_pkey PRIMARY KEY (voting_event_id, actor_id);


--
-- Name: pauta_events pauta_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pauta_events
    ADD CONSTRAINT pauta_events_pkey PRIMARY KEY (id);


--
-- Name: pauta_events pauta_events_read_id_event_ref_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pauta_events
    ADD CONSTRAINT pauta_events_read_id_event_ref_key UNIQUE (read_id, event_ref);


--
-- Name: pauta_items pauta_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pauta_items
    ADD CONSTRAINT pauta_items_pkey PRIMARY KEY (id);


--
-- Name: pauta_items pauta_items_read_id_prop_type_prop_number_prop_year_event_r_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pauta_items
    ADD CONSTRAINT pauta_items_read_id_prop_type_prop_number_prop_year_event_r_key UNIQUE (read_id, prop_type, prop_number, prop_year, event_ref);


--
-- Name: pauta_reads pauta_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pauta_reads
    ADD CONSTRAINT pauta_reads_pkey PRIMARY KEY (id);


--
-- Name: people people_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.people
    ADD CONSTRAINT people_pkey PRIMARY KEY (id);


--
-- Name: people people_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.people
    ADD CONSTRAINT people_slug_key UNIQUE (slug);


--
-- Name: person_external_ids person_external_ids_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_external_ids
    ADD CONSTRAINT person_external_ids_pkey PRIMARY KEY (id);


--
-- Name: person_external_ids person_external_ids_source_id_external_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_external_ids
    ADD CONSTRAINT person_external_ids_source_id_external_id_key UNIQUE (source_id, external_id);


--
-- Name: person_period_stats person_period_stats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_period_stats
    ADD CONSTRAINT person_period_stats_pkey PRIMARY KEY (person_id, period);


--
-- Name: person_slug_redirects person_slug_redirects_old_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_slug_redirects
    ADD CONSTRAINT person_slug_redirects_old_slug_key UNIQUE (old_slug);


--
-- Name: person_slug_redirects person_slug_redirects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_slug_redirects
    ADD CONSTRAINT person_slug_redirects_pkey PRIMARY KEY (id);


--
-- Name: pipeline_switches pipeline_switches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pipeline_switches
    ADD CONSTRAINT pipeline_switches_pkey PRIMARY KEY (name);


--
-- Name: places places_ibge_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.places
    ADD CONSTRAINT places_ibge_code_key UNIQUE (ibge_code);


--
-- Name: places places_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.places
    ADD CONSTRAINT places_pkey PRIMARY KEY (id);


--
-- Name: places places_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.places
    ADD CONSTRAINT places_slug_key UNIQUE (slug);


--
-- Name: pocket_rules pocket_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pocket_rules
    ADD CONSTRAINT pocket_rules_pkey PRIMARY KEY (version);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);


--
-- Name: proposal_authors proposal_authors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.proposal_authors
    ADD CONSTRAINT proposal_authors_pkey PRIMARY KEY (proposal_id, person_id);


--
-- Name: proposal_topics proposal_topics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.proposal_topics
    ADD CONSTRAINT proposal_topics_pkey PRIMARY KEY (proposal_id, topic_id);


--
-- Name: proposals proposals_body_id_type_number_year_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.proposals
    ADD CONSTRAINT proposals_body_id_type_number_year_key UNIQUE (body_id, type, number, year);


--
-- Name: proposals proposals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.proposals
    ADD CONSTRAINT proposals_pkey PRIMARY KEY (id);


--
-- Name: rascunho_batches rascunho_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rascunho_batches
    ADD CONSTRAINT rascunho_batches_pkey PRIMARY KEY (batch_id);


--
-- Name: salaries salaries_office_id_place_id_valid_from_is_ceiling_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salaries
    ADD CONSTRAINT salaries_office_id_place_id_valid_from_is_ceiling_key UNIQUE NULLS NOT DISTINCT (office_id, place_id, valid_from, is_ceiling);


--
-- Name: salaries salaries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salaries
    ADD CONSTRAINT salaries_pkey PRIMARY KEY (id);


--
-- Name: sanctions sanctions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanctions
    ADD CONSTRAINT sanctions_pkey PRIMARY KEY (id);


--
-- Name: sanctions sanctions_source_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanctions
    ADD CONSTRAINT sanctions_source_source_key_key UNIQUE (source, source_key);


--
-- Name: sapl_autorias sapl_autorias_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_autorias
    ADD CONSTRAINT sapl_autorias_pkey PRIMARY KEY (house_id, materia_sapl_id, autor_sapl_id);


--
-- Name: sapl_cursors sapl_cursors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_cursors
    ADD CONSTRAINT sapl_cursors_pkey PRIMARY KEY (house_id, entity);


--
-- Name: sapl_houses sapl_houses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_houses
    ADD CONSTRAINT sapl_houses_pkey PRIMARY KEY (id);


--
-- Name: sapl_houses sapl_houses_place_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_houses
    ADD CONSTRAINT sapl_houses_place_id_key UNIQUE (place_id);


--
-- Name: sapl_mandatos sapl_mandatos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_mandatos
    ADD CONSTRAINT sapl_mandatos_pkey PRIMARY KEY (house_id, sapl_id);


--
-- Name: sapl_materias sapl_materias_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_materias
    ADD CONSTRAINT sapl_materias_pkey PRIMARY KEY (house_id, sapl_id);


--
-- Name: sapl_parlamentares sapl_parlamentares_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_parlamentares
    ADD CONSTRAINT sapl_parlamentares_pkey PRIMARY KEY (house_id, sapl_id);


--
-- Name: sapl_presencas sapl_presencas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_presencas
    ADD CONSTRAINT sapl_presencas_pkey PRIMARY KEY (house_id, sessao_sapl_id, parlamentar_sapl_id);


--
-- Name: sapl_sessoes sapl_sessoes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_sessoes
    ADD CONSTRAINT sapl_sessoes_pkey PRIMARY KEY (house_id, sapl_id);


--
-- Name: sapl_votos sapl_votos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_votos
    ADD CONSTRAINT sapl_votos_pkey PRIMARY KEY (house_id, sapl_id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (filename);


--
-- Name: session_agenda_items session_agenda_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_agenda_items
    ADD CONSTRAINT session_agenda_items_pkey PRIMARY KEY (id);


--
-- Name: session_agenda_items session_agenda_items_session_id_position_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_agenda_items
    ADD CONSTRAINT session_agenda_items_session_id_position_key UNIQUE (session_id, "position");


--
-- Name: sessions sessions_body_id_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_body_id_source_key_key UNIQUE (body_id, source_key);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);


--
-- Name: sources sources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sources
    ADD CONSTRAINT sources_pkey PRIMARY KEY (id);


--
-- Name: sources sources_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sources
    ADD CONSTRAINT sources_slug_key UNIQUE (slug);


--
-- Name: speech_topics speech_topics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.speech_topics
    ADD CONSTRAINT speech_topics_pkey PRIMARY KEY (speech_id, topic_id);


--
-- Name: speeches speeches_body_id_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.speeches
    ADD CONSTRAINT speeches_body_id_source_key_key UNIQUE (body_id, source_key);


--
-- Name: speeches speeches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.speeches
    ADD CONSTRAINT speeches_pkey PRIMARY KEY (id);


--
-- Name: staff_members staff_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_members
    ADD CONSTRAINT staff_members_pkey PRIMARY KEY (id);


--
-- Name: staff_members staff_members_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_members
    ADD CONSTRAINT staff_members_source_key_key UNIQUE (source_key);


--
-- Name: stf_case_events stf_case_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stf_case_events
    ADD CONSTRAINT stf_case_events_pkey PRIMARY KEY (id);


--
-- Name: stf_case_events stf_case_events_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stf_case_events
    ADD CONSTRAINT stf_case_events_source_key_key UNIQUE (source_key);


--
-- Name: stf_cases stf_cases_class_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stf_cases
    ADD CONSTRAINT stf_cases_class_number_key UNIQUE (class, number);


--
-- Name: stf_cases stf_cases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stf_cases
    ADD CONSTRAINT stf_cases_pkey PRIMARY KEY (id);


--
-- Name: stf_ministers stf_ministers_name_took_office_on_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stf_ministers
    ADD CONSTRAINT stf_ministers_name_took_office_on_key UNIQUE (name, took_office_on);


--
-- Name: stf_ministers stf_ministers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stf_ministers
    ADD CONSTRAINT stf_ministers_pkey PRIMARY KEY (id);


--
-- Name: suggestions suggestions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suggestions
    ADD CONSTRAINT suggestions_pkey PRIMARY KEY (id);


--
-- Name: tax_revenues tax_revenues_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_revenues
    ADD CONSTRAINT tax_revenues_pkey PRIMARY KEY (id);


--
-- Name: tax_revenues tax_revenues_year_month_uf_tax_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_revenues
    ADD CONSTRAINT tax_revenues_year_month_uf_tax_key UNIQUE NULLS NOT DISTINCT (year, month, uf, tax);


--
-- Name: topics topics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.topics
    ADD CONSTRAINT topics_pkey PRIMARY KEY (id);


--
-- Name: topics topics_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.topics
    ADD CONSTRAINT topics_slug_key UNIQUE (slug);


--
-- Name: trips trips_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trips
    ADD CONSTRAINT trips_pkey PRIMARY KEY (id);


--
-- Name: trips trips_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trips
    ADD CONSTRAINT trips_source_key_key UNIQUE (source_key);


--
-- Name: tse_titulo_candidatura tse_titulo_candidatura_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tse_titulo_candidatura
    ADD CONSTRAINT tse_titulo_candidatura_pkey PRIMARY KEY (titulo, year, ue, tse_sequencial);


--
-- Name: votes votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.votes
    ADD CONSTRAINT votes_pkey PRIMARY KEY (id);


--
-- Name: votes votes_voting_event_id_person_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.votes
    ADD CONSTRAINT votes_voting_event_id_person_id_key UNIQUE (voting_event_id, person_id);


--
-- Name: voting_events voting_events_body_id_source_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.voting_events
    ADD CONSTRAINT voting_events_body_id_source_key_key UNIQUE (body_id, source_key);


--
-- Name: voting_events voting_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.voting_events
    ADD CONSTRAINT voting_events_pkey PRIMARY KEY (id);


--
-- Name: w4_tax_revenue w4_tax_revenue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.w4_tax_revenue
    ADD CONSTRAINT w4_tax_revenue_pkey PRIMARY KEY (year, month, uf, tax);


--
-- Name: w4_yearly_indicators w4_yearly_indicators_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.w4_yearly_indicators
    ADD CONSTRAINT w4_yearly_indicators_pkey PRIMARY KEY (indicator, year);


--
-- Name: yearly_indicators yearly_indicators_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yearly_indicators
    ADD CONSTRAINT yearly_indicators_pkey PRIMARY KEY (id);


--
-- Name: yearly_indicators yearly_indicators_place_id_indicator_year_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yearly_indicators
    ADD CONSTRAINT yearly_indicators_place_id_indicator_year_key UNIQUE (place_id, indicator, year);


--
-- Name: central_envios_origem_idx; Type: INDEX; Schema: login; Owner: -
--

CREATE INDEX central_envios_origem_idx ON login.central_envios_origem USING btree (origem_hash, enviado_em DESC);


--
-- Name: activity_events_person_id_occurred_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX activity_events_person_id_occurred_at_idx ON public.activity_events USING btree (person_id, occurred_at DESC);


--
-- Name: adm_decisoes_nao_aplicadas_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_decisoes_nao_aplicadas_idx ON public.adm_decisoes USING btree (criada_em) WHERE (NOT aplicada);


--
-- Name: adm_decisoes_pendencia_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_decisoes_pendencia_idx ON public.adm_decisoes USING btree (pendencia_id, criada_em DESC);


--
-- Name: adm_overrides_decisao_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_overrides_decisao_idx ON public.adm_overrides USING btree (decisao_id);


--
-- Name: adm_overrides_vigente_classe_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_overrides_vigente_classe_idx ON public.adm_overrides USING btree (classe, suprimir) WHERE vigente;


--
-- Name: adm_overrides_vigente_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX adm_overrides_vigente_uq ON public.adm_overrides USING btree (classe, registro_chave, campo) WHERE vigente;


--
-- Name: adm_pareceres_pendencia_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_pareceres_pendencia_idx ON public.adm_pareceres USING btree (pendencia_id);


--
-- Name: adm_pedidos_ativos_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_pedidos_ativos_idx ON public.adm_pedidos USING btree (criado_em) WHERE (status = ANY (ARRAY['na_fila'::text, 'em_execucao'::text]));


--
-- Name: adm_pedidos_decisao_ativos_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_pedidos_decisao_ativos_idx ON public.adm_pedidos_decisao USING btree (criado_em) WHERE (status = ANY (ARRAY['na_fila'::text, 'em_execucao'::text]));


--
-- Name: adm_pedidos_decisao_decisao_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_pedidos_decisao_decisao_idx ON public.adm_pedidos_decisao USING btree (decisao_id) WHERE (decisao_id IS NOT NULL);


--
-- Name: adm_pedidos_decisao_idem_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX adm_pedidos_decisao_idem_uq ON public.adm_pedidos_decisao USING btree (chave_idem) WHERE (status = ANY (ARRAY['na_fila'::text, 'em_execucao'::text]));


--
-- Name: adm_pedidos_decisao_pendencia_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_pedidos_decisao_pendencia_idx ON public.adm_pedidos_decisao USING btree (pendencia_id);


--
-- Name: adm_pedidos_decisao_por_email_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_pedidos_decisao_por_email_idx ON public.adm_pedidos_decisao USING btree (por_email, criado_em) WHERE (por_email IS NOT NULL);


--
-- Name: adm_pedidos_idem_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX adm_pedidos_idem_uq ON public.adm_pedidos USING btree (chave_idem) WHERE (status = ANY (ARRAY['na_fila'::text, 'em_execucao'::text]));


--
-- Name: adm_pedidos_por_email_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_pedidos_por_email_idx ON public.adm_pedidos USING btree (por_email, criado_em) WHERE (por_email IS NOT NULL);


--
-- Name: adm_pedidos_rodada_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_pedidos_rodada_idx ON public.adm_pedidos USING btree (rodada_id) WHERE (rodada_id IS NOT NULL);


--
-- Name: adm_pendencia_propostas_proposta_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_pendencia_propostas_proposta_idx ON public.adm_pendencia_propostas USING btree (proposta_id);


--
-- Name: adm_pendencias_fila_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_pendencias_fila_idx ON public.adm_pendencias USING btree (classe, tipo, vence_em, cobertura_recorte, id) WHERE (status = 'aberta'::text);


--
-- Name: adm_propostas_registro_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_propostas_registro_idx ON public.adm_propostas USING btree (classe, registro_chave, campo);


--
-- Name: adm_propostas_rodada_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_propostas_rodada_idx ON public.adm_propostas USING btree (rodada_id) WHERE (rodada_id IS NOT NULL);


--
-- Name: adm_rodadas_invocation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_rodadas_invocation_idx ON public.adm_rodadas USING btree (invocation) WHERE (invocation IS NOT NULL);


--
-- Name: adm_rodadas_repete_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_rodadas_repete_idx ON public.adm_rodadas USING btree (repete_id) WHERE (repete_id IS NOT NULL);


--
-- Name: adm_tentativas_rodada_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_tentativas_rodada_idx ON public.adm_tentativas USING btree (rodada_id);


--
-- Name: adm_tentativas_url_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adm_tentativas_url_idx ON public.adm_tentativas USING btree (url_sha, tentada_em DESC);


--
-- Name: adm_vinculos_vigente_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX adm_vinculos_vigente_uq ON public.adm_vinculos USING btree (classe, registro_chave, url_sha) WHERE vigente;


--
-- Name: agenda_events_body_id_starts_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX agenda_events_body_id_starts_at_idx ON public.agenda_events USING btree (body_id, starts_at DESC);


--
-- Name: agenda_events_starts_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX agenda_events_starts_at_idx ON public.agenda_events USING btree (starts_at);


--
-- Name: agenda_items_proposal_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX agenda_items_proposal_id_idx ON public.agenda_items USING btree (proposal_id);


--
-- Name: amendments_api_code_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX amendments_api_code_idx ON public.amendments USING btree (api_code);


--
-- Name: amendments_beneficiary_place_id_year_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX amendments_beneficiary_place_id_year_idx ON public.amendments USING btree (beneficiary_place_id, year);


--
-- Name: amendments_person_id_year_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX amendments_person_id_year_idx ON public.amendments USING btree (person_id, year);


--
-- Name: answer_drafts_body_id_prop_type_prop_number_prop_year_creat_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX answer_drafts_body_id_prop_type_prop_number_prop_year_creat_idx ON public.answer_drafts USING btree (body_id, prop_type, prop_number, prop_year, created_at DESC);


--
-- Name: answer_drafts_one_published; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX answer_drafts_one_published ON public.answer_drafts USING btree (body_id, prop_type, prop_number, prop_year) WHERE (status = 'publicado'::text);


--
-- Name: answer_drafts_verif_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX answer_drafts_verif_idx ON public.answer_drafts USING btree (status, verifier_version);


--
-- Name: asset_declarations_person_id_year_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX asset_declarations_person_id_year_idx ON public.asset_declarations USING btree (person_id, year);


--
-- Name: attendance_person_id_session_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attendance_person_id_session_id_idx ON public.attendance USING btree (person_id, session_id);


--
-- Name: bloc_members_party_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bloc_members_party_id_idx ON public.bloc_members USING btree (party_id);


--
-- Name: campaign_finance_by_origin_candidacy_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX campaign_finance_by_origin_candidacy_id_idx ON public.campaign_finance_by_origin USING btree (candidacy_id);


--
-- Name: campaign_finance_donors_candidacy_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX campaign_finance_donors_candidacy_id_idx ON public.campaign_finance_donors USING btree (candidacy_id);


--
-- Name: campaign_finance_entries_candidacy_id_direction_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX campaign_finance_entries_candidacy_id_direction_idx ON public.campaign_finance_entries USING btree (candidacy_id, direction);


--
-- Name: candidacies_contest_election_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX candidacies_contest_election_idx ON public.candidacies USING btree (contest_id, election_id);


--
-- Name: candidacies_contest_id_votes_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX candidacies_contest_id_votes_idx ON public.candidacies USING btree (contest_id, votes DESC);


--
-- Name: candidacies_party_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX candidacies_party_id_idx ON public.candidacies USING btree (party_id);


--
-- Name: candidacies_person_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX candidacies_person_id_idx ON public.candidacies USING btree (person_id);


--
-- Name: candidacy_place_votes_place_id_votes_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX candidacy_place_votes_place_id_votes_idx ON public.candidacy_place_votes USING btree (place_id, votes DESC);


--
-- Name: committee_memberships_person_id_from_on_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX committee_memberships_person_id_from_on_idx ON public.committee_memberships USING btree (person_id, from_on DESC);


--
-- Name: contests_office_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contests_office_id_idx ON public.contests USING btree (office_id);


--
-- Name: contests_place_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contests_place_id_idx ON public.contests USING btree (place_id);


--
-- Name: corporate_card_expenses_government_term_id_occurred_on_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX corporate_card_expenses_government_term_id_occurred_on_idx ON public.corporate_card_expenses USING btree (government_term_id, occurred_on);


--
-- Name: corrections_person_id_published_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX corrections_person_id_published_at_idx ON public.corrections USING btree (person_id, published_at DESC);


--
-- Name: corrections_suggestion_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX corrections_suggestion_id_idx ON public.corrections USING btree (suggestion_id);


--
-- Name: data_coverage_dataset_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX data_coverage_dataset_status_idx ON public.data_coverage USING btree (dataset, status);


--
-- Name: dataset_stamps_last_run_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dataset_stamps_last_run_id_idx ON public.dataset_stamps USING btree (last_run_id);


--
-- Name: dataset_stamps_source_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dataset_stamps_source_id_idx ON public.dataset_stamps USING btree (source_id);


--
-- Name: expenses_person_id_occurred_on_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX expenses_person_id_occurred_on_idx ON public.expenses USING btree (person_id, occurred_on DESC);


--
-- Name: follows_person_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX follows_person_id_idx ON public.follows USING btree (person_id);


--
-- Name: gov_plan_excerpts_candidacy_id_topic_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_plan_excerpts_candidacy_id_topic_id_idx ON public.gov_plan_excerpts USING btree (candidacy_id, topic_id);


--
-- Name: gov_plan_excerpts_topic_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_plan_excerpts_topic_id_idx ON public.gov_plan_excerpts USING btree (topic_id);


--
-- Name: government_terms_party_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX government_terms_party_id_idx ON public.government_terms USING btree (party_id);


--
-- Name: government_terms_person_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX government_terms_person_id_idx ON public.government_terms USING btree (person_id);


--
-- Name: identity_match_queue_candidate_person_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_match_queue_candidate_person_id_idx ON public.identity_match_queue USING btree (candidate_person_id);


--
-- Name: identity_match_queue_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_match_queue_status_created_at_idx ON public.identity_match_queue USING btree (status, created_at);


--
-- Name: identity_repair_log_year_sq_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX identity_repair_log_year_sq_idx ON public.identity_repair_log USING btree (year, tse_sequencial);


--
-- Name: ingest_runs_raw_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ingest_runs_raw_expiry_idx ON public.ingest_runs USING btree (raw_expires_at) WHERE ((raw_uri IS NOT NULL) AND (raw_purged_at IS NULL));


--
-- Name: ingest_runs_source_id_dataset_started_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ingest_runs_source_id_dataset_started_at_idx ON public.ingest_runs USING btree (source_id, dataset, started_at DESC);


--
-- Name: laws_sanctioned_on_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX laws_sanctioned_on_idx ON public.laws USING btree (sanctioned_on DESC);


--
-- Name: legislative_bodies_place_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX legislative_bodies_place_id_idx ON public.legislative_bodies USING btree (place_id);


--
-- Name: mandate_contacts_source_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mandate_contacts_source_id_idx ON public.mandate_contacts USING btree (source_id);


--
-- Name: mandate_periods_from_on_to_on_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mandate_periods_from_on_to_on_idx ON public.mandate_periods USING btree (from_on, to_on);


--
-- Name: mandates_body_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mandates_body_id_idx ON public.mandates USING btree (body_id);


--
-- Name: mandates_candidacy_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mandates_candidacy_id_idx ON public.mandates USING btree (candidacy_id);


--
-- Name: mandates_office_id_place_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mandates_office_id_place_id_status_idx ON public.mandates USING btree (office_id, place_id, status);


--
-- Name: mandates_party_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mandates_party_id_idx ON public.mandates USING btree (party_id);


--
-- Name: mandates_person_id_started_on_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mandates_person_id_started_on_idx ON public.mandates USING btree (person_id, started_on DESC);


--
-- Name: mandates_place_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mandates_place_id_status_idx ON public.mandates USING btree (place_id, status);


--
-- Name: orientation_actors_party_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orientation_actors_party_id_idx ON public.orientation_actors USING btree (party_id);


--
-- Name: page_view_hourly_entity_kind_entity_key_hour_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX page_view_hourly_entity_kind_entity_key_hour_idx ON public.page_view_hourly USING btree (entity_kind, entity_key, hour DESC);


--
-- Name: page_views_entity_kind_entity_key_occurred_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX page_views_entity_kind_entity_key_occurred_at_idx ON public.page_views USING btree (entity_kind, entity_key, occurred_at);


--
-- Name: page_views_occurred_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX page_views_occurred_at_idx ON public.page_views USING btree (occurred_at);


--
-- Name: parties_acronym_period; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX parties_acronym_period ON public.parties USING btree (acronym, valid_from);


--
-- Name: parties_hq_place_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX parties_hq_place_id_idx ON public.parties USING btree (hq_place_id);


--
-- Name: party_aliases_party_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX party_aliases_party_id_idx ON public.party_aliases USING btree (party_id);


--
-- Name: party_memberships_party_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX party_memberships_party_id_idx ON public.party_memberships USING btree (party_id);


--
-- Name: party_observations_party_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX party_observations_party_id_idx ON public.party_observations USING btree (party_id);


--
-- Name: party_observations_person_id_observed_on_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX party_observations_person_id_observed_on_idx ON public.party_observations USING btree (person_id, observed_on);


--
-- Name: party_orientations_actor_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX party_orientations_actor_id_idx ON public.party_orientations USING btree (actor_id);


--
-- Name: pauta_events_body_id_event_ref_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pauta_events_body_id_event_ref_idx ON public.pauta_events USING btree (body_id, event_ref);


--
-- Name: pauta_items_body_id_prop_type_prop_number_prop_year_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pauta_items_body_id_prop_type_prop_number_prop_year_idx ON public.pauta_items USING btree (body_id, prop_type, prop_number, prop_year);


--
-- Name: pauta_items_proposal_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pauta_items_proposal_id_idx ON public.pauta_items USING btree (proposal_id);


--
-- Name: pauta_reads_body_id_read_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pauta_reads_body_id_read_at_idx ON public.pauta_reads USING btree (body_id, read_at DESC);


--
-- Name: people_birthplace_place_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX people_birthplace_place_id_idx ON public.people USING btree (birthplace_place_id);


--
-- Name: people_display_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX people_display_name_idx ON public.people USING btree (display_name);


--
-- Name: people_name_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX people_name_trgm ON public.people USING gin (public.f_unaccent(lower(display_name)) extensions.gin_trgm_ops);


--
-- Name: person_external_ids_person_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX person_external_ids_person_id_idx ON public.person_external_ids USING btree (person_id);


--
-- Name: person_slug_redirects_person_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX person_slug_redirects_person_id_idx ON public.person_slug_redirects USING btree (person_id);


--
-- Name: places_kind_uf_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX places_kind_uf_idx ON public.places USING btree (kind, uf);


--
-- Name: places_name_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX places_name_trgm ON public.places USING gin (public.f_unaccent(lower(name)) extensions.gin_trgm_ops);


--
-- Name: places_parent_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX places_parent_id_idx ON public.places USING btree (parent_id);


--
-- Name: proposal_authors_person_id_role_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX proposal_authors_person_id_role_idx ON public.proposal_authors USING btree (person_id, role);


--
-- Name: proposal_topics_topic_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX proposal_topics_topic_id_idx ON public.proposal_topics USING btree (topic_id);


--
-- Name: proposals_became_law_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX proposals_became_law_id_idx ON public.proposals USING btree (became_law_id);


--
-- Name: proposals_summary_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX proposals_summary_trgm ON public.proposals USING gin (public.f_unaccent(lower(summary_official)) extensions.gin_trgm_ops);


--
-- Name: proposals_year_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX proposals_year_idx ON public.proposals USING btree (year);


--
-- Name: rascunho_batches_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX rascunho_batches_status_created_at_idx ON public.rascunho_batches USING btree (status, created_at);


--
-- Name: salaries_place_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX salaries_place_id_idx ON public.salaries USING btree (place_id);


--
-- Name: salaries_source_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX salaries_source_id_idx ON public.salaries USING btree (source_id);


--
-- Name: sanctions_person_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sanctions_person_id_idx ON public.sanctions USING btree (person_id);


--
-- Name: sapl_autorias_house_id_parlamentar_sapl_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sapl_autorias_house_id_parlamentar_sapl_id_idx ON public.sapl_autorias USING btree (house_id, parlamentar_sapl_id);


--
-- Name: sapl_houses_fila; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sapl_houses_fila ON public.sapl_houses USING btree (status, retry_after) WHERE (status = 'ok'::text);


--
-- Name: sapl_materias_house_id_year_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sapl_materias_house_id_year_idx ON public.sapl_materias USING btree (house_id, year);


--
-- Name: sapl_parlamentares_person_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sapl_parlamentares_person_id_idx ON public.sapl_parlamentares USING btree (person_id);


--
-- Name: sapl_votos_house_id_parlamentar_sapl_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sapl_votos_house_id_parlamentar_sapl_id_idx ON public.sapl_votos USING btree (house_id, parlamentar_sapl_id);


--
-- Name: session_agenda_items_proposal_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX session_agenda_items_proposal_id_idx ON public.session_agenda_items USING btree (proposal_id);


--
-- Name: sessions_body_id_starts_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sessions_body_id_starts_at_idx ON public.sessions USING btree (body_id, starts_at DESC);


--
-- Name: speech_topics_topic_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX speech_topics_topic_id_idx ON public.speech_topics USING btree (topic_id);


--
-- Name: speeches_person_id_occurred_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX speeches_person_id_occurred_at_idx ON public.speeches USING btree (person_id, occurred_at DESC);


--
-- Name: staff_members_person_id_as_of_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX staff_members_person_id_as_of_idx ON public.staff_members USING btree (person_id, as_of DESC);


--
-- Name: stf_case_events_case_id_occurred_on_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stf_case_events_case_id_occurred_on_idx ON public.stf_case_events USING btree (case_id, occurred_on DESC);


--
-- Name: stf_case_events_occurred_on_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stf_case_events_occurred_on_idx ON public.stf_case_events USING btree (occurred_on);


--
-- Name: stf_cases_rapporteur_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stf_cases_rapporteur_id_idx ON public.stf_cases USING btree (rapporteur_id);


--
-- Name: stf_cases_status_last_event_on_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stf_cases_status_last_event_on_idx ON public.stf_cases USING btree (status, last_event_on DESC);


--
-- Name: stf_ministers_appointed_by_term_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stf_ministers_appointed_by_term_id_idx ON public.stf_ministers USING btree (appointed_by_term_id);


--
-- Name: suggestions_person_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX suggestions_person_id_idx ON public.suggestions USING btree (person_id);


--
-- Name: suggestions_resposta_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX suggestions_resposta_idx ON public.suggestions USING btree (person_id, created_at DESC) WHERE (kind = 'direito_resposta'::text);


--
-- Name: suggestions_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX suggestions_status_created_at_idx ON public.suggestions USING btree (status, created_at DESC);


--
-- Name: trips_person_id_starts_on_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX trips_person_id_starts_on_idx ON public.trips USING btree (person_id, starts_on DESC);


--
-- Name: tse_titulo_candidatura_year_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tse_titulo_candidatura_year_idx ON public.tse_titulo_candidatura USING btree (year, titulo);


--
-- Name: votes_party_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX votes_party_id_idx ON public.votes USING btree (party_id);


--
-- Name: votes_person_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX votes_person_recent ON public.votes USING btree (person_id, voting_event_id);


--
-- Name: voting_events_body_id_occurred_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX voting_events_body_id_occurred_at_idx ON public.voting_events USING btree (body_id, occurred_at DESC);


--
-- Name: voting_events_proposal_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX voting_events_proposal_id_idx ON public.voting_events USING btree (proposal_id);


--
-- Name: voting_events_session_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX voting_events_session_id_idx ON public.voting_events USING btree (session_id);


--
-- Name: w4_yearly_indicators_source_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX w4_yearly_indicators_source_id_idx ON public.w4_yearly_indicators USING btree (source_id);


--
-- Name: yearly_indicators_source_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX yearly_indicators_source_id_idx ON public.yearly_indicators USING btree (source_id);


--
-- Name: central_fatores central_fator_protege; Type: TRIGGER; Schema: login; Owner: -
--

CREATE TRIGGER central_fator_protege BEFORE INSERT OR UPDATE ON login.central_fatores FOR EACH ROW EXECUTE FUNCTION login.central_fator_protege();


--
-- Name: adm_admins_log adm_admins_log_imutavel; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_admins_log_imutavel BEFORE DELETE OR UPDATE ON public.adm_admins_log FOR EACH ROW EXECUTE FUNCTION public.adm_admins_log_imutavel();


--
-- Name: adm_admins adm_admins_registra; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_admins_registra AFTER INSERT OR DELETE OR UPDATE ON public.adm_admins FOR EACH ROW EXECUTE FUNCTION public.adm_admins_registra();


--
-- Name: adm_admins adm_admins_revoga; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_admins_revoga AFTER DELETE OR UPDATE OF ativo, email ON public.adm_admins FOR EACH ROW EXECUTE FUNCTION public.adm_admins_revoga();


--
-- Name: adm_admins adm_admins_toca; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_admins_toca BEFORE UPDATE ON public.adm_admins FOR EACH ROW EXECUTE FUNCTION public.adm_admins_toca();


--
-- Name: adm_decisoes adm_decisoes_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_decisoes_guard BEFORE INSERT OR DELETE OR UPDATE ON public.adm_decisoes FOR EACH ROW EXECUTE FUNCTION public.adm_decisoes_guard();


--
-- Name: adm_overrides adm_exige_chave_agentes; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_exige_chave_agentes BEFORE INSERT OR UPDATE OF decisao_id ON public.adm_overrides FOR EACH ROW EXECUTE FUNCTION public.adm_exige_chave_agentes();


--
-- Name: adm_vinculos adm_exige_chave_agentes; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_exige_chave_agentes BEFORE INSERT OR UPDATE OF decisao_id ON public.adm_vinculos FOR EACH ROW EXECUTE FUNCTION public.adm_exige_chave_agentes();


--
-- Name: data_coverage adm_override; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_override BEFORE INSERT OR UPDATE OF status, reason, evidence_url ON public.data_coverage FOR EACH ROW EXECUTE FUNCTION public.adm_override_data_coverage();


--
-- Name: mandate_contacts adm_override; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_override BEFORE INSERT ON public.mandate_contacts FOR EACH ROW EXECUTE FUNCTION public.adm_override_mandate_contacts();


--
-- Name: sapl_houses adm_override; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_override BEFORE INSERT OR UPDATE OF base_url, status ON public.sapl_houses FOR EACH ROW EXECUTE FUNCTION public.adm_override_sapl_houses();


--
-- Name: adm_pedidos adm_pedido_identidade; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_pedido_identidade BEFORE INSERT ON public.adm_pedidos FOR EACH ROW EXECUTE FUNCTION public.adm_pedido_identidade();


--
-- Name: adm_pedidos_decisao adm_pedido_identidade; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_pedido_identidade BEFORE INSERT ON public.adm_pedidos_decisao FOR EACH ROW EXECUTE FUNCTION public.adm_pedido_identidade();


--
-- Name: adm_pedidos_decisao adm_pedidos_decisao_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_pedidos_decisao_guard BEFORE UPDATE ON public.adm_pedidos_decisao FOR EACH ROW EXECUTE FUNCTION public.adm_pedidos_decisao_guard();


--
-- Name: adm_pedidos adm_pedidos_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_pedidos_guard BEFORE UPDATE ON public.adm_pedidos FOR EACH ROW EXECUTE FUNCTION public.adm_pedidos_guard();


--
-- Name: adm_pendencias adm_pendencias_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_pendencias_guard BEFORE UPDATE ON public.adm_pendencias FOR EACH ROW EXECUTE FUNCTION public.adm_pendencias_guard();


--
-- Name: mandate_contacts adm_reaponta_override; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_reaponta_override AFTER UPDATE OF mandate_id ON public.mandate_contacts FOR EACH ROW EXECUTE FUNCTION public.adm_reaponta_override_contato();


--
-- Name: adm_rodadas adm_rodadas_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER adm_rodadas_guard BEFORE UPDATE ON public.adm_rodadas FOR EACH ROW EXECUTE FUNCTION public.adm_rodadas_guard();


--
-- Name: answer_drafts answer_drafts_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER answer_drafts_guard BEFORE INSERT OR UPDATE ON public.answer_drafts FOR EACH ROW EXECUTE FUNCTION public.answer_drafts_guard();


--
-- Name: follows follows_limit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER follows_limit BEFORE INSERT ON public.follows FOR EACH ROW EXECUTE FUNCTION public.follows_limit();


--
-- Name: activity_events set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.activity_events FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: agenda_events set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.agenda_events FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: agenda_items set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.agenda_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: amendments set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.amendments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: answer_drafts set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.answer_drafts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: asset_declarations set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.asset_declarations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: asset_items set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.asset_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: attendance set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.attendance FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: bloc_members set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.bloc_members FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: campaign_finance_by_origin set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.campaign_finance_by_origin FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: campaign_finance_donors set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.campaign_finance_donors FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: campaign_finance_entries set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.campaign_finance_entries FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: candidacies set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.candidacies FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: candidacy_place_votes set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.candidacy_place_votes FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: committee_memberships set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.committee_memberships FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: committees set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.committees FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: contests set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.contests FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: corporate_card_expenses set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.corporate_card_expenses FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: corrections set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.corrections FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: data_coverage set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.data_coverage FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: dataset_stamps set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.dataset_stamps FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: digest_deliveries set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.digest_deliveries FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: elections set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.elections FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: expenses set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: follows set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.follows FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: gov_plan_excerpts set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.gov_plan_excerpts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: government_terms set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.government_terms FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: identity_match_queue set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.identity_match_queue FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: ingest_runs set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.ingest_runs FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: laws set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.laws FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: legislative_bodies set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.legislative_bodies FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: live_count_snapshots set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.live_count_snapshots FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: mandate_contacts set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.mandate_contacts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: mandate_periods set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.mandate_periods FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: mandates set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.mandates FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: offices set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.offices FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: orientation_actors set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.orientation_actors FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: page_view_hourly set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.page_view_hourly FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: page_views set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.page_views FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: parties set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.parties FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: party_aliases set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.party_aliases FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: party_memberships set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.party_memberships FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: party_orientations set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.party_orientations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: people set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.people FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: person_external_ids set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.person_external_ids FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: person_period_stats set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.person_period_stats FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: person_slug_redirects set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.person_slug_redirects FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: places set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.places FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: profiles set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: proposal_authors set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.proposal_authors FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: proposal_topics set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.proposal_topics FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: proposals set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.proposals FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: salaries set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.salaries FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: sanctions set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sanctions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: sapl_autorias set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sapl_autorias FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: sapl_cursors set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sapl_cursors FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: sapl_houses set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sapl_houses FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: sapl_mandatos set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sapl_mandatos FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: sapl_materias set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sapl_materias FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: sapl_parlamentares set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sapl_parlamentares FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: sapl_presencas set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sapl_presencas FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: sapl_sessoes set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sapl_sessoes FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: sapl_votos set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sapl_votos FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: session_agenda_items set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.session_agenda_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: sessions set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sessions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: sources set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sources FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: speech_topics set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.speech_topics FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: speeches set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.speeches FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: staff_members set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.staff_members FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: stf_case_events set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.stf_case_events FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: stf_cases set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.stf_cases FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: stf_ministers set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.stf_ministers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: suggestions set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.suggestions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: tax_revenues set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.tax_revenues FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: topics set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.topics FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: trips set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.trips FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: votes set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.votes FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: voting_events set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.voting_events FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: yearly_indicators set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.yearly_indicators FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: activity_events activity_events_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.activity_events
    ADD CONSTRAINT activity_events_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE CASCADE;


--
-- Name: adm_decisoes adm_decisoes_pendencia_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_decisoes
    ADD CONSTRAINT adm_decisoes_pendencia_id_fkey FOREIGN KEY (pendencia_id) REFERENCES public.adm_pendencias(id) ON DELETE RESTRICT;


--
-- Name: adm_evidencias adm_evidencias_rodada_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_evidencias
    ADD CONSTRAINT adm_evidencias_rodada_id_fkey FOREIGN KEY (rodada_id) REFERENCES public.adm_rodadas(id) ON DELETE SET NULL;


--
-- Name: adm_overrides adm_overrides_decisao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_overrides
    ADD CONSTRAINT adm_overrides_decisao_id_fkey FOREIGN KEY (decisao_id) REFERENCES public.adm_decisoes(id) ON DELETE RESTRICT;


--
-- Name: adm_pareceres adm_pareceres_pedido_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pareceres
    ADD CONSTRAINT adm_pareceres_pedido_id_fkey FOREIGN KEY (pedido_id) REFERENCES public.adm_pedidos(id) ON DELETE SET NULL;


--
-- Name: adm_pareceres adm_pareceres_pendencia_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pareceres
    ADD CONSTRAINT adm_pareceres_pendencia_id_fkey FOREIGN KEY (pendencia_id) REFERENCES public.adm_pendencias(id) ON DELETE CASCADE;


--
-- Name: adm_pedidos_decisao adm_pedidos_decisao_decisao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pedidos_decisao
    ADD CONSTRAINT adm_pedidos_decisao_decisao_id_fkey FOREIGN KEY (decisao_id) REFERENCES public.adm_decisoes(id);


--
-- Name: adm_pedidos_decisao adm_pedidos_decisao_pendencia_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pedidos_decisao
    ADD CONSTRAINT adm_pedidos_decisao_pendencia_id_fkey FOREIGN KEY (pendencia_id) REFERENCES public.adm_pendencias(id);


--
-- Name: adm_pedidos adm_pedidos_rodada_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pedidos
    ADD CONSTRAINT adm_pedidos_rodada_id_fkey FOREIGN KEY (rodada_id) REFERENCES public.adm_rodadas(id) ON DELETE SET NULL;


--
-- Name: adm_pendencia_propostas adm_pendencia_propostas_pendencia_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pendencia_propostas
    ADD CONSTRAINT adm_pendencia_propostas_pendencia_id_fkey FOREIGN KEY (pendencia_id) REFERENCES public.adm_pendencias(id) ON DELETE CASCADE;


--
-- Name: adm_pendencia_propostas adm_pendencia_propostas_proposta_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_pendencia_propostas
    ADD CONSTRAINT adm_pendencia_propostas_proposta_id_fkey FOREIGN KEY (proposta_id) REFERENCES public.adm_propostas(id) ON DELETE CASCADE;


--
-- Name: adm_propostas adm_propostas_rodada_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_propostas
    ADD CONSTRAINT adm_propostas_rodada_id_fkey FOREIGN KEY (rodada_id) REFERENCES public.adm_rodadas(id) ON DELETE SET NULL;


--
-- Name: adm_rodadas adm_rodadas_repete_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_rodadas
    ADD CONSTRAINT adm_rodadas_repete_id_fkey FOREIGN KEY (repete_id) REFERENCES public.adm_rodadas(id) ON DELETE SET NULL;


--
-- Name: adm_tentativas adm_tentativas_rodada_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_tentativas
    ADD CONSTRAINT adm_tentativas_rodada_id_fkey FOREIGN KEY (rodada_id) REFERENCES public.adm_rodadas(id) ON DELETE CASCADE;


--
-- Name: adm_vinculos adm_vinculos_decisao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_vinculos
    ADD CONSTRAINT adm_vinculos_decisao_id_fkey FOREIGN KEY (decisao_id) REFERENCES public.adm_decisoes(id) ON DELETE RESTRICT;


--
-- Name: adm_vinculos adm_vinculos_rodada_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_vinculos
    ADD CONSTRAINT adm_vinculos_rodada_id_fkey FOREIGN KEY (rodada_id) REFERENCES public.adm_rodadas(id) ON DELETE SET NULL;


--
-- Name: adm_vinculos adm_vinculos_substitui_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adm_vinculos
    ADD CONSTRAINT adm_vinculos_substitui_id_fkey FOREIGN KEY (substitui_id) REFERENCES public.adm_vinculos(id) ON DELETE SET NULL;


--
-- Name: agenda_events agenda_events_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agenda_events
    ADD CONSTRAINT agenda_events_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE RESTRICT;


--
-- Name: agenda_events agenda_events_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agenda_events
    ADD CONSTRAINT agenda_events_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE SET NULL;


--
-- Name: agenda_items agenda_items_agenda_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agenda_items
    ADD CONSTRAINT agenda_items_agenda_event_id_fkey FOREIGN KEY (agenda_event_id) REFERENCES public.agenda_events(id) ON DELETE CASCADE;


--
-- Name: agenda_items agenda_items_proposal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agenda_items
    ADD CONSTRAINT agenda_items_proposal_id_fkey FOREIGN KEY (proposal_id) REFERENCES public.proposals(id) ON DELETE SET NULL;


--
-- Name: amendments amendments_beneficiary_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amendments
    ADD CONSTRAINT amendments_beneficiary_place_id_fkey FOREIGN KEY (beneficiary_place_id) REFERENCES public.places(id) ON DELETE SET NULL;


--
-- Name: amendments amendments_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amendments
    ADD CONSTRAINT amendments_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: answer_drafts answer_drafts_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.answer_drafts
    ADD CONSTRAINT answer_drafts_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE RESTRICT;


--
-- Name: answer_drafts answer_drafts_replaces_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.answer_drafts
    ADD CONSTRAINT answer_drafts_replaces_id_fkey FOREIGN KEY (replaces_id) REFERENCES public.answer_drafts(id) ON DELETE RESTRICT;


--
-- Name: asset_declarations asset_declarations_candidacy_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_declarations
    ADD CONSTRAINT asset_declarations_candidacy_id_fkey FOREIGN KEY (candidacy_id) REFERENCES public.candidacies(id) ON DELETE CASCADE;


--
-- Name: asset_declarations asset_declarations_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_declarations
    ADD CONSTRAINT asset_declarations_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: asset_items asset_items_declaration_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_items
    ADD CONSTRAINT asset_items_declaration_id_fkey FOREIGN KEY (declaration_id) REFERENCES public.asset_declarations(id) ON DELETE CASCADE;


--
-- Name: attendance attendance_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: attendance attendance_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;


--
-- Name: bloc_members bloc_members_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bloc_members
    ADD CONSTRAINT bloc_members_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.orientation_actors(id) ON DELETE CASCADE;


--
-- Name: bloc_members bloc_members_party_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bloc_members
    ADD CONSTRAINT bloc_members_party_id_fkey FOREIGN KEY (party_id) REFERENCES public.parties(id) ON DELETE RESTRICT;


--
-- Name: campaign_finance_by_origin campaign_finance_by_origin_candidacy_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_finance_by_origin
    ADD CONSTRAINT campaign_finance_by_origin_candidacy_id_fkey FOREIGN KEY (candidacy_id) REFERENCES public.candidacies(id) ON DELETE CASCADE;


--
-- Name: campaign_finance_donors campaign_finance_donors_candidacy_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_finance_donors
    ADD CONSTRAINT campaign_finance_donors_candidacy_id_fkey FOREIGN KEY (candidacy_id) REFERENCES public.candidacies(id) ON DELETE CASCADE;


--
-- Name: campaign_finance_entries campaign_finance_entries_candidacy_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_finance_entries
    ADD CONSTRAINT campaign_finance_entries_candidacy_id_fkey FOREIGN KEY (candidacy_id) REFERENCES public.candidacies(id) ON DELETE CASCADE;


--
-- Name: candidacies candidacies_contest_id_election_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.candidacies
    ADD CONSTRAINT candidacies_contest_id_election_id_fkey FOREIGN KEY (contest_id, election_id) REFERENCES public.contests(id, election_id) ON DELETE CASCADE;


--
-- Name: candidacies candidacies_party_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.candidacies
    ADD CONSTRAINT candidacies_party_id_fkey FOREIGN KEY (party_id) REFERENCES public.parties(id) ON DELETE RESTRICT;


--
-- Name: candidacies candidacies_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.candidacies
    ADD CONSTRAINT candidacies_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: candidacy_place_votes candidacy_place_votes_candidacy_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.candidacy_place_votes
    ADD CONSTRAINT candidacy_place_votes_candidacy_id_fkey FOREIGN KEY (candidacy_id) REFERENCES public.candidacies(id) ON DELETE CASCADE;


--
-- Name: candidacy_place_votes candidacy_place_votes_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.candidacy_place_votes
    ADD CONSTRAINT candidacy_place_votes_place_id_fkey FOREIGN KEY (place_id) REFERENCES public.places(id) ON DELETE RESTRICT;


--
-- Name: committee_memberships committee_memberships_committee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committee_memberships
    ADD CONSTRAINT committee_memberships_committee_id_fkey FOREIGN KEY (committee_id) REFERENCES public.committees(id) ON DELETE CASCADE;


--
-- Name: committee_memberships committee_memberships_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committee_memberships
    ADD CONSTRAINT committee_memberships_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: committees committees_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committees
    ADD CONSTRAINT committees_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE CASCADE;


--
-- Name: contests contests_election_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contests
    ADD CONSTRAINT contests_election_id_fkey FOREIGN KEY (election_id) REFERENCES public.elections(id) ON DELETE CASCADE;


--
-- Name: contests contests_office_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contests
    ADD CONSTRAINT contests_office_id_fkey FOREIGN KEY (office_id) REFERENCES public.offices(id) ON DELETE RESTRICT;


--
-- Name: contests contests_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contests
    ADD CONSTRAINT contests_place_id_fkey FOREIGN KEY (place_id) REFERENCES public.places(id) ON DELETE RESTRICT;


--
-- Name: corporate_card_expenses corporate_card_expenses_government_term_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corporate_card_expenses
    ADD CONSTRAINT corporate_card_expenses_government_term_id_fkey FOREIGN KEY (government_term_id) REFERENCES public.government_terms(id) ON DELETE SET NULL;


--
-- Name: corrections corrections_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corrections
    ADD CONSTRAINT corrections_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE SET NULL;


--
-- Name: corrections corrections_suggestion_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corrections
    ADD CONSTRAINT corrections_suggestion_id_fkey FOREIGN KEY (suggestion_id) REFERENCES public.suggestions(id) ON DELETE SET NULL;


--
-- Name: data_coverage data_coverage_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.data_coverage
    ADD CONSTRAINT data_coverage_place_id_fkey FOREIGN KEY (place_id) REFERENCES public.places(id) ON DELETE CASCADE;


--
-- Name: dataset_stamps dataset_stamps_last_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dataset_stamps
    ADD CONSTRAINT dataset_stamps_last_run_id_fkey FOREIGN KEY (last_run_id) REFERENCES public.ingest_runs(id) ON DELETE SET NULL;


--
-- Name: dataset_stamps dataset_stamps_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dataset_stamps
    ADD CONSTRAINT dataset_stamps_source_id_fkey FOREIGN KEY (source_id) REFERENCES public.sources(id) ON DELETE RESTRICT;


--
-- Name: digest_deliveries digest_deliveries_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.digest_deliveries
    ADD CONSTRAINT digest_deliveries_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: expenses expenses_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE RESTRICT;


--
-- Name: expenses expenses_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: follows follows_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follows
    ADD CONSTRAINT follows_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE CASCADE;


--
-- Name: follows follows_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follows
    ADD CONSTRAINT follows_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: gov_plan_excerpts gov_plan_excerpts_candidacy_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_plan_excerpts
    ADD CONSTRAINT gov_plan_excerpts_candidacy_id_fkey FOREIGN KEY (candidacy_id) REFERENCES public.candidacies(id) ON DELETE CASCADE;


--
-- Name: gov_plan_excerpts gov_plan_excerpts_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_plan_excerpts
    ADD CONSTRAINT gov_plan_excerpts_topic_id_fkey FOREIGN KEY (topic_id) REFERENCES public.topics(id) ON DELETE RESTRICT;


--
-- Name: government_terms government_terms_party_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.government_terms
    ADD CONSTRAINT government_terms_party_id_fkey FOREIGN KEY (party_id) REFERENCES public.parties(id) ON DELETE RESTRICT;


--
-- Name: government_terms government_terms_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.government_terms
    ADD CONSTRAINT government_terms_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: government_terms government_terms_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.government_terms
    ADD CONSTRAINT government_terms_place_id_fkey FOREIGN KEY (place_id) REFERENCES public.places(id) ON DELETE RESTRICT;


--
-- Name: identity_match_queue identity_match_queue_candidate_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_match_queue
    ADD CONSTRAINT identity_match_queue_candidate_person_id_fkey FOREIGN KEY (candidate_person_id) REFERENCES public.people(id) ON DELETE SET NULL;


--
-- Name: identity_match_queue identity_match_queue_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_match_queue
    ADD CONSTRAINT identity_match_queue_source_id_fkey FOREIGN KEY (source_id) REFERENCES public.sources(id) ON DELETE RESTRICT;


--
-- Name: ingest_runs ingest_runs_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ingest_runs
    ADD CONSTRAINT ingest_runs_source_id_fkey FOREIGN KEY (source_id) REFERENCES public.sources(id) ON DELETE CASCADE;


--
-- Name: laws laws_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laws
    ADD CONSTRAINT laws_place_id_fkey FOREIGN KEY (place_id) REFERENCES public.places(id) ON DELETE RESTRICT;


--
-- Name: legislative_bodies legislative_bodies_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legislative_bodies
    ADD CONSTRAINT legislative_bodies_place_id_fkey FOREIGN KEY (place_id) REFERENCES public.places(id) ON DELETE RESTRICT;


--
-- Name: live_count_snapshots live_count_snapshots_contest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.live_count_snapshots
    ADD CONSTRAINT live_count_snapshots_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES public.contests(id) ON DELETE CASCADE;


--
-- Name: mandate_contacts mandate_contacts_mandate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandate_contacts
    ADD CONSTRAINT mandate_contacts_mandate_id_fkey FOREIGN KEY (mandate_id) REFERENCES public.mandates(id) ON DELETE CASCADE;


--
-- Name: mandate_contacts mandate_contacts_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandate_contacts
    ADD CONSTRAINT mandate_contacts_source_id_fkey FOREIGN KEY (source_id) REFERENCES public.sources(id) ON DELETE RESTRICT;


--
-- Name: mandate_periods mandate_periods_mandate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandate_periods
    ADD CONSTRAINT mandate_periods_mandate_id_fkey FOREIGN KEY (mandate_id) REFERENCES public.mandates(id) ON DELETE CASCADE;


--
-- Name: mandates mandates_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandates
    ADD CONSTRAINT mandates_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE RESTRICT;


--
-- Name: mandates mandates_candidacy_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandates
    ADD CONSTRAINT mandates_candidacy_id_fkey FOREIGN KEY (candidacy_id) REFERENCES public.candidacies(id) ON DELETE SET NULL;


--
-- Name: mandates mandates_office_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandates
    ADD CONSTRAINT mandates_office_id_fkey FOREIGN KEY (office_id) REFERENCES public.offices(id) ON DELETE RESTRICT;


--
-- Name: mandates mandates_party_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandates
    ADD CONSTRAINT mandates_party_id_fkey FOREIGN KEY (party_id) REFERENCES public.parties(id) ON DELETE RESTRICT;


--
-- Name: mandates mandates_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandates
    ADD CONSTRAINT mandates_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: mandates mandates_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mandates
    ADD CONSTRAINT mandates_place_id_fkey FOREIGN KEY (place_id) REFERENCES public.places(id) ON DELETE RESTRICT;


--
-- Name: orientation_actors orientation_actors_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orientation_actors
    ADD CONSTRAINT orientation_actors_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE RESTRICT;


--
-- Name: orientation_actors orientation_actors_party_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orientation_actors
    ADD CONSTRAINT orientation_actors_party_id_fkey FOREIGN KEY (party_id) REFERENCES public.parties(id) ON DELETE RESTRICT;


--
-- Name: parties parties_hq_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parties
    ADD CONSTRAINT parties_hq_place_id_fkey FOREIGN KEY (hq_place_id) REFERENCES public.places(id) ON DELETE SET NULL;


--
-- Name: party_aliases party_aliases_party_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_aliases
    ADD CONSTRAINT party_aliases_party_id_fkey FOREIGN KEY (party_id) REFERENCES public.parties(id) ON DELETE CASCADE;


--
-- Name: party_memberships party_memberships_party_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_memberships
    ADD CONSTRAINT party_memberships_party_id_fkey FOREIGN KEY (party_id) REFERENCES public.parties(id) ON DELETE RESTRICT;


--
-- Name: party_memberships party_memberships_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_memberships
    ADD CONSTRAINT party_memberships_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: party_observations party_observations_party_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_observations
    ADD CONSTRAINT party_observations_party_id_fkey FOREIGN KEY (party_id) REFERENCES public.parties(id) ON DELETE RESTRICT;


--
-- Name: party_observations party_observations_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_observations
    ADD CONSTRAINT party_observations_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE CASCADE;


--
-- Name: party_orientations party_orientations_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_orientations
    ADD CONSTRAINT party_orientations_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.orientation_actors(id) ON DELETE RESTRICT;


--
-- Name: party_orientations party_orientations_voting_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party_orientations
    ADD CONSTRAINT party_orientations_voting_event_id_fkey FOREIGN KEY (voting_event_id) REFERENCES public.voting_events(id) ON DELETE CASCADE;


--
-- Name: pauta_events pauta_events_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pauta_events
    ADD CONSTRAINT pauta_events_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE RESTRICT;


--
-- Name: pauta_events pauta_events_read_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pauta_events
    ADD CONSTRAINT pauta_events_read_id_fkey FOREIGN KEY (read_id) REFERENCES public.pauta_reads(id) ON DELETE CASCADE;


--
-- Name: pauta_items pauta_items_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pauta_items
    ADD CONSTRAINT pauta_items_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE RESTRICT;


--
-- Name: pauta_items pauta_items_proposal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pauta_items
    ADD CONSTRAINT pauta_items_proposal_id_fkey FOREIGN KEY (proposal_id) REFERENCES public.proposals(id) ON DELETE SET NULL;


--
-- Name: pauta_items pauta_items_read_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pauta_items
    ADD CONSTRAINT pauta_items_read_id_fkey FOREIGN KEY (read_id) REFERENCES public.pauta_reads(id) ON DELETE CASCADE;


--
-- Name: pauta_reads pauta_reads_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pauta_reads
    ADD CONSTRAINT pauta_reads_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE RESTRICT;


--
-- Name: pauta_reads pauta_reads_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pauta_reads
    ADD CONSTRAINT pauta_reads_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.ingest_runs(id) ON DELETE SET NULL;


--
-- Name: people people_birthplace_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.people
    ADD CONSTRAINT people_birthplace_place_id_fkey FOREIGN KEY (birthplace_place_id) REFERENCES public.places(id) ON DELETE SET NULL;


--
-- Name: person_external_ids person_external_ids_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_external_ids
    ADD CONSTRAINT person_external_ids_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE CASCADE;


--
-- Name: person_external_ids person_external_ids_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_external_ids
    ADD CONSTRAINT person_external_ids_source_id_fkey FOREIGN KEY (source_id) REFERENCES public.sources(id) ON DELETE RESTRICT;


--
-- Name: person_period_stats person_period_stats_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_period_stats
    ADD CONSTRAINT person_period_stats_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE CASCADE;


--
-- Name: person_slug_redirects person_slug_redirects_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_slug_redirects
    ADD CONSTRAINT person_slug_redirects_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE CASCADE;


--
-- Name: places places_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.places
    ADD CONSTRAINT places_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.places(id) ON DELETE RESTRICT;


--
-- Name: profiles profiles_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: proposal_authors proposal_authors_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.proposal_authors
    ADD CONSTRAINT proposal_authors_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: proposal_authors proposal_authors_proposal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.proposal_authors
    ADD CONSTRAINT proposal_authors_proposal_id_fkey FOREIGN KEY (proposal_id) REFERENCES public.proposals(id) ON DELETE CASCADE;


--
-- Name: proposal_topics proposal_topics_proposal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.proposal_topics
    ADD CONSTRAINT proposal_topics_proposal_id_fkey FOREIGN KEY (proposal_id) REFERENCES public.proposals(id) ON DELETE CASCADE;


--
-- Name: proposal_topics proposal_topics_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.proposal_topics
    ADD CONSTRAINT proposal_topics_topic_id_fkey FOREIGN KEY (topic_id) REFERENCES public.topics(id) ON DELETE RESTRICT;


--
-- Name: proposals proposals_became_law_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.proposals
    ADD CONSTRAINT proposals_became_law_id_fkey FOREIGN KEY (became_law_id) REFERENCES public.laws(id) ON DELETE SET NULL;


--
-- Name: proposals proposals_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.proposals
    ADD CONSTRAINT proposals_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE RESTRICT;


--
-- Name: salaries salaries_office_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salaries
    ADD CONSTRAINT salaries_office_id_fkey FOREIGN KEY (office_id) REFERENCES public.offices(id) ON DELETE RESTRICT;


--
-- Name: salaries salaries_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salaries
    ADD CONSTRAINT salaries_place_id_fkey FOREIGN KEY (place_id) REFERENCES public.places(id) ON DELETE RESTRICT;


--
-- Name: salaries salaries_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salaries
    ADD CONSTRAINT salaries_source_id_fkey FOREIGN KEY (source_id) REFERENCES public.sources(id) ON DELETE RESTRICT;


--
-- Name: sanctions sanctions_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanctions
    ADD CONSTRAINT sanctions_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE SET NULL;


--
-- Name: sapl_autorias sapl_autorias_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_autorias
    ADD CONSTRAINT sapl_autorias_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.sapl_houses(id) ON DELETE CASCADE;


--
-- Name: sapl_cursors sapl_cursors_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_cursors
    ADD CONSTRAINT sapl_cursors_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.sapl_houses(id) ON DELETE CASCADE;


--
-- Name: sapl_houses sapl_houses_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_houses
    ADD CONSTRAINT sapl_houses_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE SET NULL;


--
-- Name: sapl_houses sapl_houses_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_houses
    ADD CONSTRAINT sapl_houses_place_id_fkey FOREIGN KEY (place_id) REFERENCES public.places(id) ON DELETE RESTRICT;


--
-- Name: sapl_mandatos sapl_mandatos_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_mandatos
    ADD CONSTRAINT sapl_mandatos_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.sapl_houses(id) ON DELETE CASCADE;


--
-- Name: sapl_materias sapl_materias_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_materias
    ADD CONSTRAINT sapl_materias_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.sapl_houses(id) ON DELETE CASCADE;


--
-- Name: sapl_parlamentares sapl_parlamentares_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_parlamentares
    ADD CONSTRAINT sapl_parlamentares_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.sapl_houses(id) ON DELETE CASCADE;


--
-- Name: sapl_parlamentares sapl_parlamentares_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_parlamentares
    ADD CONSTRAINT sapl_parlamentares_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE SET NULL;


--
-- Name: sapl_presencas sapl_presencas_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_presencas
    ADD CONSTRAINT sapl_presencas_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.sapl_houses(id) ON DELETE CASCADE;


--
-- Name: sapl_sessoes sapl_sessoes_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_sessoes
    ADD CONSTRAINT sapl_sessoes_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.sapl_houses(id) ON DELETE CASCADE;


--
-- Name: sapl_votos sapl_votos_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sapl_votos
    ADD CONSTRAINT sapl_votos_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.sapl_houses(id) ON DELETE CASCADE;


--
-- Name: session_agenda_items session_agenda_items_proposal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_agenda_items
    ADD CONSTRAINT session_agenda_items_proposal_id_fkey FOREIGN KEY (proposal_id) REFERENCES public.proposals(id) ON DELETE SET NULL;


--
-- Name: session_agenda_items session_agenda_items_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_agenda_items
    ADD CONSTRAINT session_agenda_items_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;


--
-- Name: sessions sessions_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE RESTRICT;


--
-- Name: speech_topics speech_topics_speech_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.speech_topics
    ADD CONSTRAINT speech_topics_speech_id_fkey FOREIGN KEY (speech_id) REFERENCES public.speeches(id) ON DELETE CASCADE;


--
-- Name: speech_topics speech_topics_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.speech_topics
    ADD CONSTRAINT speech_topics_topic_id_fkey FOREIGN KEY (topic_id) REFERENCES public.topics(id) ON DELETE RESTRICT;


--
-- Name: speeches speeches_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.speeches
    ADD CONSTRAINT speeches_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE RESTRICT;


--
-- Name: speeches speeches_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.speeches
    ADD CONSTRAINT speeches_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: staff_members staff_members_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_members
    ADD CONSTRAINT staff_members_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: stf_case_events stf_case_events_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stf_case_events
    ADD CONSTRAINT stf_case_events_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.stf_cases(id) ON DELETE CASCADE;


--
-- Name: stf_cases stf_cases_rapporteur_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stf_cases
    ADD CONSTRAINT stf_cases_rapporteur_id_fkey FOREIGN KEY (rapporteur_id) REFERENCES public.stf_ministers(id) ON DELETE SET NULL;


--
-- Name: stf_ministers stf_ministers_appointed_by_term_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stf_ministers
    ADD CONSTRAINT stf_ministers_appointed_by_term_id_fkey FOREIGN KEY (appointed_by_term_id) REFERENCES public.government_terms(id) ON DELETE SET NULL;


--
-- Name: suggestions suggestions_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suggestions
    ADD CONSTRAINT suggestions_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE SET NULL;


--
-- Name: trips trips_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trips
    ADD CONSTRAINT trips_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: votes votes_party_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.votes
    ADD CONSTRAINT votes_party_id_fkey FOREIGN KEY (party_id) REFERENCES public.parties(id) ON DELETE RESTRICT;


--
-- Name: votes votes_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.votes
    ADD CONSTRAINT votes_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE RESTRICT;


--
-- Name: votes votes_voting_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.votes
    ADD CONSTRAINT votes_voting_event_id_fkey FOREIGN KEY (voting_event_id) REFERENCES public.voting_events(id) ON DELETE CASCADE;


--
-- Name: voting_events voting_events_body_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.voting_events
    ADD CONSTRAINT voting_events_body_id_fkey FOREIGN KEY (body_id) REFERENCES public.legislative_bodies(id) ON DELETE RESTRICT;


--
-- Name: voting_events voting_events_proposal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.voting_events
    ADD CONSTRAINT voting_events_proposal_id_fkey FOREIGN KEY (proposal_id) REFERENCES public.proposals(id) ON DELETE SET NULL;


--
-- Name: voting_events voting_events_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.voting_events
    ADD CONSTRAINT voting_events_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE SET NULL;


--
-- Name: w4_yearly_indicators w4_yearly_indicators_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.w4_yearly_indicators
    ADD CONSTRAINT w4_yearly_indicators_source_id_fkey FOREIGN KEY (source_id) REFERENCES public.sources(id) ON DELETE RESTRICT;


--
-- Name: yearly_indicators yearly_indicators_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yearly_indicators
    ADD CONSTRAINT yearly_indicators_place_id_fkey FOREIGN KEY (place_id) REFERENCES public.places(id) ON DELETE CASCADE;


--
-- Name: yearly_indicators yearly_indicators_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yearly_indicators
    ADD CONSTRAINT yearly_indicators_source_id_fkey FOREIGN KEY (source_id) REFERENCES public.sources(id) ON DELETE RESTRICT;


--
-- Name: activity_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.activity_events ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_admins; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_admins ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_admins_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_admins_log ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_decisoes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_decisoes ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_evidencias; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_evidencias ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_overrides; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_overrides ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_pareceres; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_pareceres ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_pedidos; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_pedidos ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_pedidos_decisao; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_pedidos_decisao ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_pendencia_propostas; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_pendencia_propostas ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_pendencias; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_pendencias ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_propostas; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_propostas ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_rodadas; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_rodadas ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_tentativas; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_tentativas ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_vinculos; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adm_vinculos ENABLE ROW LEVEL SECURITY;

--
-- Name: adm_pedidos admin_central_criado_agora; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_criado_agora ON public.adm_pedidos AS RESTRICTIVE FOR INSERT TO admin_central WITH CHECK (((criado_em >= (now() - '00:00:05'::interval)) AND (criado_em <= (now() + '00:00:05'::interval))));


--
-- Name: adm_pedidos_decisao admin_central_criado_agora; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_criado_agora ON public.adm_pedidos_decisao AS RESTRICTIVE FOR INSERT TO admin_central WITH CHECK (((criado_em >= (now() - '00:00:05'::interval)) AND (criado_em <= (now() + '00:00:05'::interval))));


--
-- Name: adm_pedidos admin_central_criado_relogio; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_criado_relogio ON public.adm_pedidos AS RESTRICTIVE FOR INSERT TO admin_central WITH CHECK (((criado_em >= (clock_timestamp() - '00:00:05'::interval)) AND (criado_em <= (clock_timestamp() + '00:00:05'::interval))));


--
-- Name: adm_pedidos_decisao admin_central_criado_relogio; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_criado_relogio ON public.adm_pedidos_decisao AS RESTRICTIVE FOR INSERT TO admin_central WITH CHECK (((criado_em >= (clock_timestamp() - '00:00:05'::interval)) AND (criado_em <= (clock_timestamp() + '00:00:05'::interval))));


--
-- Name: adm_pedidos admin_central_insere; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_insere ON public.adm_pedidos FOR INSERT TO admin_central WITH CHECK (((status = 'na_fila'::text) AND (iniciado_em IS NULL) AND (batimento_em IS NULL) AND (finalizado_em IS NULL) AND (rodada_id IS NULL) AND (andamento IS NULL) AND (erro IS NULL)));


--
-- Name: adm_pedidos_decisao admin_central_insere; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_insere ON public.adm_pedidos_decisao FOR INSERT TO admin_central WITH CHECK (((status = 'na_fila'::text) AND (decisao_id IS NULL) AND (erro IS NULL) AND (iniciado_em IS NULL) AND (batimento_em IS NULL) AND (finalizado_em IS NULL)));


--
-- Name: adm_admins admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_admins FOR SELECT TO admin_central USING (true);


--
-- Name: adm_decisoes admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_decisoes FOR SELECT TO admin_central USING (true);


--
-- Name: adm_evidencias admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_evidencias FOR SELECT TO admin_central USING (true);


--
-- Name: adm_overrides admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_overrides FOR SELECT TO admin_central USING (true);


--
-- Name: adm_pareceres admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_pareceres FOR SELECT TO admin_central USING (true);


--
-- Name: adm_pedidos admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_pedidos FOR SELECT TO admin_central USING (true);


--
-- Name: adm_pedidos_decisao admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_pedidos_decisao FOR SELECT TO admin_central USING (true);


--
-- Name: adm_pendencia_propostas admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_pendencia_propostas FOR SELECT TO admin_central USING (true);


--
-- Name: adm_pendencias admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_pendencias FOR SELECT TO admin_central USING (true);


--
-- Name: adm_propostas admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_propostas FOR SELECT TO admin_central USING (true);


--
-- Name: adm_rodadas admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_rodadas FOR SELECT TO admin_central USING (true);


--
-- Name: adm_tentativas admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_tentativas FOR SELECT TO admin_central USING (true);


--
-- Name: adm_vinculos admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.adm_vinculos FOR SELECT TO admin_central USING (true);


--
-- Name: data_coverage admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.data_coverage FOR SELECT TO admin_central USING (true);


--
-- Name: dataset_stamps admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.dataset_stamps FOR SELECT TO admin_central USING (true);


--
-- Name: etl_schedule_attempts admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.etl_schedule_attempts FOR SELECT TO admin_central USING (true);


--
-- Name: identity_match_queue admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.identity_match_queue FOR SELECT TO admin_central USING (true);


--
-- Name: ingest_runs admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.ingest_runs FOR SELECT TO admin_central USING (true);


--
-- Name: legislative_bodies admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.legislative_bodies FOR SELECT TO admin_central USING (true);


--
-- Name: mandate_contacts admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.mandate_contacts FOR SELECT TO admin_central USING (true);


--
-- Name: mandates admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.mandates FOR SELECT TO admin_central USING (true);


--
-- Name: offices admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.offices FOR SELECT TO admin_central USING (true);


--
-- Name: places admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.places FOR SELECT TO admin_central USING (true);


--
-- Name: sapl_houses admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.sapl_houses FOR SELECT TO admin_central USING (true);


--
-- Name: sources admin_central_le; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_central_le ON public.sources FOR SELECT TO admin_central USING (true);


--
-- Name: agenda_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.agenda_events ENABLE ROW LEVEL SECURITY;

--
-- Name: agenda_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.agenda_items ENABLE ROW LEVEL SECURITY;

--
-- Name: amendments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.amendments ENABLE ROW LEVEL SECURITY;

--
-- Name: answer_drafts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.answer_drafts ENABLE ROW LEVEL SECURITY;

--
-- Name: asset_declarations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.asset_declarations ENABLE ROW LEVEL SECURITY;

--
-- Name: asset_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.asset_items ENABLE ROW LEVEL SECURITY;

--
-- Name: attendance; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;

--
-- Name: bloc_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bloc_members ENABLE ROW LEVEL SECURITY;

--
-- Name: campaign_finance_by_origin; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.campaign_finance_by_origin ENABLE ROW LEVEL SECURITY;

--
-- Name: campaign_finance_donors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.campaign_finance_donors ENABLE ROW LEVEL SECURITY;

--
-- Name: campaign_finance_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.campaign_finance_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: candidacies; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.candidacies ENABLE ROW LEVEL SECURITY;

--
-- Name: candidacy_place_votes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.candidacy_place_votes ENABLE ROW LEVEL SECURITY;

--
-- Name: committee_memberships; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.committee_memberships ENABLE ROW LEVEL SECURITY;

--
-- Name: committees; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.committees ENABLE ROW LEVEL SECURITY;

--
-- Name: contests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.contests ENABLE ROW LEVEL SECURITY;

--
-- Name: corporate_card_expenses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.corporate_card_expenses ENABLE ROW LEVEL SECURITY;

--
-- Name: corrections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.corrections ENABLE ROW LEVEL SECURITY;

--
-- Name: data_coverage; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.data_coverage ENABLE ROW LEVEL SECURITY;

--
-- Name: dataset_stamps; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dataset_stamps ENABLE ROW LEVEL SECURITY;

--
-- Name: digest_deliveries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.digest_deliveries ENABLE ROW LEVEL SECURITY;

--
-- Name: elections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.elections ENABLE ROW LEVEL SECURITY;

--
-- Name: etl_schedule_attempts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.etl_schedule_attempts ENABLE ROW LEVEL SECURITY;

--
-- Name: expenses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

--
-- Name: follows; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.follows ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_plan_excerpts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_plan_excerpts ENABLE ROW LEVEL SECURITY;

--
-- Name: government_terms; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.government_terms ENABLE ROW LEVEL SECURITY;

--
-- Name: identity_match_queue; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_match_queue ENABLE ROW LEVEL SECURITY;

--
-- Name: identity_repair_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_repair_log ENABLE ROW LEVEL SECURITY;

--
-- Name: identity_split_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.identity_split_log ENABLE ROW LEVEL SECURITY;

--
-- Name: ingest_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ingest_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: laws; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.laws ENABLE ROW LEVEL SECURITY;

--
-- Name: legislative_bodies; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.legislative_bodies ENABLE ROW LEVEL SECURITY;

--
-- Name: live_count_snapshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.live_count_snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: mandate_contacts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mandate_contacts ENABLE ROW LEVEL SECURITY;

--
-- Name: mandate_periods; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mandate_periods ENABLE ROW LEVEL SECURITY;

--
-- Name: mandates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mandates ENABLE ROW LEVEL SECURITY;

--
-- Name: offices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.offices ENABLE ROW LEVEL SECURITY;

--
-- Name: orientation_actors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.orientation_actors ENABLE ROW LEVEL SECURITY;

--
-- Name: follows own_follows_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY own_follows_delete ON public.follows FOR DELETE TO authenticated USING ((user_id = auth.uid()));


--
-- Name: follows own_follows_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY own_follows_insert ON public.follows FOR INSERT TO authenticated WITH CHECK ((user_id = auth.uid()));


--
-- Name: follows own_follows_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY own_follows_select ON public.follows FOR SELECT TO authenticated USING ((user_id = auth.uid()));


--
-- Name: profiles own_profile_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY own_profile_delete ON public.profiles FOR DELETE TO authenticated USING ((id = auth.uid()));


--
-- Name: profiles own_profile_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY own_profile_insert ON public.profiles FOR INSERT TO authenticated WITH CHECK ((id = auth.uid()));


--
-- Name: profiles own_profile_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY own_profile_select ON public.profiles FOR SELECT TO authenticated USING ((id = auth.uid()));


--
-- Name: profiles own_profile_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY own_profile_update ON public.profiles FOR UPDATE TO authenticated USING ((id = auth.uid())) WITH CHECK ((id = auth.uid()));


--
-- Name: page_view_hourly; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.page_view_hourly ENABLE ROW LEVEL SECURITY;

--
-- Name: page_views; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.page_views ENABLE ROW LEVEL SECURITY;

--
-- Name: parties; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.parties ENABLE ROW LEVEL SECURITY;

--
-- Name: party_aliases; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.party_aliases ENABLE ROW LEVEL SECURITY;

--
-- Name: party_memberships; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.party_memberships ENABLE ROW LEVEL SECURITY;

--
-- Name: party_observations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.party_observations ENABLE ROW LEVEL SECURITY;

--
-- Name: party_orientations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.party_orientations ENABLE ROW LEVEL SECURITY;

--
-- Name: pauta_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pauta_events ENABLE ROW LEVEL SECURITY;

--
-- Name: pauta_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pauta_items ENABLE ROW LEVEL SECURITY;

--
-- Name: pauta_reads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pauta_reads ENABLE ROW LEVEL SECURITY;

--
-- Name: people; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.people ENABLE ROW LEVEL SECURITY;

--
-- Name: person_external_ids; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.person_external_ids ENABLE ROW LEVEL SECURITY;

--
-- Name: person_period_stats; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.person_period_stats ENABLE ROW LEVEL SECURITY;

--
-- Name: person_slug_redirects; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.person_slug_redirects ENABLE ROW LEVEL SECURITY;

--
-- Name: pipeline_switches; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pipeline_switches ENABLE ROW LEVEL SECURITY;

--
-- Name: places; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.places ENABLE ROW LEVEL SECURITY;

--
-- Name: pocket_rules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pocket_rules ENABLE ROW LEVEL SECURITY;

--
-- Name: profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: proposal_authors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.proposal_authors ENABLE ROW LEVEL SECURITY;

--
-- Name: proposal_topics; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.proposal_topics ENABLE ROW LEVEL SECURITY;

--
-- Name: proposals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.proposals ENABLE ROW LEVEL SECURITY;

--
-- Name: activity_events public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.activity_events FOR SELECT TO web_reader USING (true);


--
-- Name: agenda_events public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.agenda_events FOR SELECT TO web_reader USING (true);


--
-- Name: agenda_items public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.agenda_items FOR SELECT TO web_reader USING (true);


--
-- Name: amendments public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.amendments FOR SELECT TO web_reader USING (true);


--
-- Name: answer_drafts public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.answer_drafts FOR SELECT TO web_reader USING ((status = ANY (ARRAY['publicado'::text, 'substituido'::text, 'retirado'::text])));


--
-- Name: asset_declarations public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.asset_declarations FOR SELECT TO web_reader USING (true);


--
-- Name: asset_items public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.asset_items FOR SELECT TO web_reader USING (true);


--
-- Name: attendance public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.attendance FOR SELECT TO web_reader USING (true);


--
-- Name: bloc_members public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.bloc_members FOR SELECT TO web_reader USING (true);


--
-- Name: campaign_finance_by_origin public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.campaign_finance_by_origin FOR SELECT TO web_reader USING (true);


--
-- Name: campaign_finance_donors public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.campaign_finance_donors FOR SELECT TO web_reader USING (true);


--
-- Name: campaign_finance_entries public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.campaign_finance_entries FOR SELECT TO web_reader USING (true);


--
-- Name: candidacies public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.candidacies FOR SELECT TO web_reader USING (true);


--
-- Name: candidacy_place_votes public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.candidacy_place_votes FOR SELECT TO web_reader USING (true);


--
-- Name: committee_memberships public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.committee_memberships FOR SELECT TO web_reader USING (true);


--
-- Name: committees public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.committees FOR SELECT TO web_reader USING (true);


--
-- Name: contests public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.contests FOR SELECT TO web_reader USING (true);


--
-- Name: corporate_card_expenses public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.corporate_card_expenses FOR SELECT TO web_reader USING (true);


--
-- Name: corrections public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.corrections FOR SELECT TO web_reader USING (true);


--
-- Name: data_coverage public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.data_coverage FOR SELECT TO web_reader USING (true);


--
-- Name: dataset_stamps public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.dataset_stamps FOR SELECT TO web_reader USING (true);


--
-- Name: elections public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.elections FOR SELECT TO web_reader USING (true);


--
-- Name: expenses public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.expenses FOR SELECT TO web_reader USING (true);


--
-- Name: gov_plan_excerpts public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.gov_plan_excerpts FOR SELECT TO web_reader USING (true);


--
-- Name: government_terms public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.government_terms FOR SELECT TO web_reader USING (true);


--
-- Name: laws public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.laws FOR SELECT TO web_reader USING (true);


--
-- Name: legislative_bodies public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.legislative_bodies FOR SELECT TO web_reader USING (true);


--
-- Name: live_count_snapshots public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.live_count_snapshots FOR SELECT TO web_reader USING (true);


--
-- Name: mandate_contacts public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.mandate_contacts FOR SELECT TO web_reader USING (true);


--
-- Name: mandate_periods public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.mandate_periods FOR SELECT TO web_reader USING (true);


--
-- Name: mandates public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.mandates FOR SELECT TO web_reader USING (true);


--
-- Name: offices public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.offices FOR SELECT TO web_reader USING (true);


--
-- Name: orientation_actors public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.orientation_actors FOR SELECT TO web_reader USING (true);


--
-- Name: page_view_hourly public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.page_view_hourly FOR SELECT TO web_reader USING (true);


--
-- Name: parties public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.parties FOR SELECT TO web_reader USING (true);


--
-- Name: party_aliases public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.party_aliases FOR SELECT TO web_reader USING (true);


--
-- Name: party_memberships public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.party_memberships FOR SELECT TO web_reader USING (true);


--
-- Name: party_orientations public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.party_orientations FOR SELECT TO web_reader USING (true);


--
-- Name: pauta_events public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.pauta_events FOR SELECT TO web_reader USING (true);


--
-- Name: pauta_items public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.pauta_items FOR SELECT TO web_reader USING (true);


--
-- Name: pauta_reads public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.pauta_reads FOR SELECT TO web_reader USING (true);


--
-- Name: people public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.people FOR SELECT TO web_reader USING (true);


--
-- Name: person_period_stats public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.person_period_stats FOR SELECT TO web_reader USING (true);


--
-- Name: person_slug_redirects public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.person_slug_redirects FOR SELECT TO web_reader USING (true);


--
-- Name: places public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.places FOR SELECT TO web_reader USING (true);


--
-- Name: pocket_rules public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.pocket_rules FOR SELECT TO web_reader USING (true);


--
-- Name: proposal_authors public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.proposal_authors FOR SELECT TO web_reader USING (true);


--
-- Name: proposal_topics public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.proposal_topics FOR SELECT TO web_reader USING (true);


--
-- Name: proposals public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.proposals FOR SELECT TO web_reader USING (true);


--
-- Name: salaries public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.salaries FOR SELECT TO web_reader USING (true);


--
-- Name: sanctions public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.sanctions FOR SELECT TO web_reader USING (true);


--
-- Name: sapl_autorias public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.sapl_autorias FOR SELECT TO web_reader USING (true);


--
-- Name: sapl_houses public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.sapl_houses FOR SELECT TO web_reader USING (true);


--
-- Name: sapl_mandatos public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.sapl_mandatos FOR SELECT TO web_reader USING (true);


--
-- Name: sapl_materias public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.sapl_materias FOR SELECT TO web_reader USING (true);


--
-- Name: sapl_parlamentares public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.sapl_parlamentares FOR SELECT TO web_reader USING (true);


--
-- Name: sapl_presencas public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.sapl_presencas FOR SELECT TO web_reader USING (true);


--
-- Name: sapl_sessoes public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.sapl_sessoes FOR SELECT TO web_reader USING (true);


--
-- Name: sapl_votos public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.sapl_votos FOR SELECT TO web_reader USING (true);


--
-- Name: schema_migrations public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.schema_migrations FOR SELECT TO web_reader USING (true);


--
-- Name: session_agenda_items public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.session_agenda_items FOR SELECT TO web_reader USING (true);


--
-- Name: sessions public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.sessions FOR SELECT TO web_reader USING (true);


--
-- Name: sources public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.sources FOR SELECT TO web_reader USING (true);


--
-- Name: speech_topics public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.speech_topics FOR SELECT TO web_reader USING (true);


--
-- Name: speeches public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.speeches FOR SELECT TO web_reader USING (true);


--
-- Name: staff_members public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.staff_members FOR SELECT TO web_reader USING (true);


--
-- Name: stf_case_events public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.stf_case_events FOR SELECT TO web_reader USING (true);


--
-- Name: stf_cases public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.stf_cases FOR SELECT TO web_reader USING (true);


--
-- Name: stf_ministers public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.stf_ministers FOR SELECT TO web_reader USING (true);


--
-- Name: tax_revenues public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.tax_revenues FOR SELECT TO web_reader USING (true);


--
-- Name: topics public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.topics FOR SELECT TO web_reader USING (true);


--
-- Name: trips public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.trips FOR SELECT TO web_reader USING (true);


--
-- Name: votes public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.votes FOR SELECT TO web_reader USING (true);


--
-- Name: voting_events public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.voting_events FOR SELECT TO web_reader USING (true);


--
-- Name: w4_tax_revenue public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.w4_tax_revenue FOR SELECT TO web_reader USING (true);


--
-- Name: w4_yearly_indicators public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.w4_yearly_indicators FOR SELECT TO web_reader USING (true);


--
-- Name: yearly_indicators public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read ON public.yearly_indicators FOR SELECT TO web_reader USING (true);


--
-- Name: people public_read_auth; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read_auth ON public.people FOR SELECT TO authenticated USING (true);


--
-- Name: rascunho_batches; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.rascunho_batches ENABLE ROW LEVEL SECURITY;

--
-- Name: salaries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.salaries ENABLE ROW LEVEL SECURITY;

--
-- Name: sanctions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sanctions ENABLE ROW LEVEL SECURITY;

--
-- Name: sapl_autorias; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sapl_autorias ENABLE ROW LEVEL SECURITY;

--
-- Name: sapl_cursors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sapl_cursors ENABLE ROW LEVEL SECURITY;

--
-- Name: sapl_houses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sapl_houses ENABLE ROW LEVEL SECURITY;

--
-- Name: sapl_mandatos; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sapl_mandatos ENABLE ROW LEVEL SECURITY;

--
-- Name: sapl_materias; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sapl_materias ENABLE ROW LEVEL SECURITY;

--
-- Name: sapl_parlamentares; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sapl_parlamentares ENABLE ROW LEVEL SECURITY;

--
-- Name: sapl_presencas; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sapl_presencas ENABLE ROW LEVEL SECURITY;

--
-- Name: sapl_sessoes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sapl_sessoes ENABLE ROW LEVEL SECURITY;

--
-- Name: sapl_votos; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sapl_votos ENABLE ROW LEVEL SECURITY;

--
-- Name: schema_migrations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;

--
-- Name: digest_deliveries server_digest; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY server_digest ON public.digest_deliveries TO web_writer USING (true) WITH CHECK (true);


--
-- Name: suggestions server_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY server_insert ON public.suggestions FOR INSERT TO web_writer WITH CHECK ((status = 'nova'::text));


--
-- Name: profiles server_profile_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY server_profile_read ON public.profiles FOR SELECT TO web_writer USING (true);


--
-- Name: suggestions server_rate; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY server_rate ON public.suggestions FOR SELECT TO web_writer USING ((created_at > (now() - '1 day'::interval)));


--
-- Name: profiles server_unsubscribe; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY server_unsubscribe ON public.profiles FOR UPDATE TO web_writer USING (true) WITH CHECK ((digest = ANY (ARRAY['daily'::text, 'weekly'::text, 'off'::text])));


--
-- Name: session_agenda_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.session_agenda_items ENABLE ROW LEVEL SECURITY;

--
-- Name: sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: sources; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sources ENABLE ROW LEVEL SECURITY;

--
-- Name: speech_topics; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.speech_topics ENABLE ROW LEVEL SECURITY;

--
-- Name: speeches; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.speeches ENABLE ROW LEVEL SECURITY;

--
-- Name: staff_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.staff_members ENABLE ROW LEVEL SECURITY;

--
-- Name: stf_case_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.stf_case_events ENABLE ROW LEVEL SECURITY;

--
-- Name: stf_cases; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.stf_cases ENABLE ROW LEVEL SECURITY;

--
-- Name: stf_ministers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.stf_ministers ENABLE ROW LEVEL SECURITY;

--
-- Name: suggestions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.suggestions ENABLE ROW LEVEL SECURITY;

--
-- Name: tax_revenues; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tax_revenues ENABLE ROW LEVEL SECURITY;

--
-- Name: topics; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.topics ENABLE ROW LEVEL SECURITY;

--
-- Name: trips; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;

--
-- Name: tse_titulo_candidatura; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tse_titulo_candidatura ENABLE ROW LEVEL SECURITY;

--
-- Name: votes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.votes ENABLE ROW LEVEL SECURITY;

--
-- Name: voting_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.voting_events ENABLE ROW LEVEL SECURITY;

--
-- Name: w4_tax_revenue; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.w4_tax_revenue ENABLE ROW LEVEL SECURITY;

--
-- Name: w4_yearly_indicators; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.w4_yearly_indicators ENABLE ROW LEVEL SECURITY;

--
-- Name: yearly_indicators; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.yearly_indicators ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA auth; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT USAGE ON SCHEMA auth TO anon;
GRANT USAGE ON SCHEMA auth TO web_writer;


--
-- Name: SCHEMA extensions; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA extensions TO anon;
GRANT USAGE ON SCHEMA extensions TO authenticated;
GRANT USAGE ON SCHEMA extensions TO service_role;
GRANT USAGE ON SCHEMA extensions TO web_reader;
GRANT USAGE ON SCHEMA extensions TO web_writer;
GRANT USAGE ON SCHEMA extensions TO admin_central;
GRANT USAGE ON SCHEMA extensions TO civico_etl;


--
-- Name: SCHEMA login; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA login TO web_writer;
GRANT USAGE ON SCHEMA login TO admin_central;


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

REVOKE USAGE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;
GRANT USAGE ON SCHEMA public TO web_reader;
GRANT USAGE ON SCHEMA public TO web_writer;
GRANT USAGE ON SCHEMA public TO admin_central;


--
-- Name: FUNCTION adm_admins_log_imutavel(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_admins_log_imutavel() TO anon;
GRANT ALL ON FUNCTION public.adm_admins_log_imutavel() TO authenticated;
GRANT ALL ON FUNCTION public.adm_admins_log_imutavel() TO service_role;


--
-- Name: FUNCTION adm_admins_registra(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_admins_registra() TO anon;
GRANT ALL ON FUNCTION public.adm_admins_registra() TO authenticated;
GRANT ALL ON FUNCTION public.adm_admins_registra() TO service_role;


--
-- Name: FUNCTION adm_admins_revoga(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_admins_revoga() TO anon;
GRANT ALL ON FUNCTION public.adm_admins_revoga() TO authenticated;
GRANT ALL ON FUNCTION public.adm_admins_revoga() TO service_role;


--
-- Name: FUNCTION adm_admins_toca(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_admins_toca() TO anon;
GRANT ALL ON FUNCTION public.adm_admins_toca() TO authenticated;
GRANT ALL ON FUNCTION public.adm_admins_toca() TO service_role;


--
-- Name: FUNCTION adm_decisoes_guard(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_decisoes_guard() TO anon;
GRANT ALL ON FUNCTION public.adm_decisoes_guard() TO authenticated;
GRANT ALL ON FUNCTION public.adm_decisoes_guard() TO service_role;


--
-- Name: FUNCTION adm_exige_chave_agentes(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_exige_chave_agentes() TO anon;
GRANT ALL ON FUNCTION public.adm_exige_chave_agentes() TO authenticated;
GRANT ALL ON FUNCTION public.adm_exige_chave_agentes() TO service_role;


--
-- Name: FUNCTION adm_override_data_coverage(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_override_data_coverage() TO anon;
GRANT ALL ON FUNCTION public.adm_override_data_coverage() TO authenticated;
GRANT ALL ON FUNCTION public.adm_override_data_coverage() TO service_role;


--
-- Name: FUNCTION adm_override_mandate_contacts(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_override_mandate_contacts() TO anon;
GRANT ALL ON FUNCTION public.adm_override_mandate_contacts() TO authenticated;
GRANT ALL ON FUNCTION public.adm_override_mandate_contacts() TO service_role;


--
-- Name: FUNCTION adm_override_sapl_houses(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_override_sapl_houses() TO anon;
GRANT ALL ON FUNCTION public.adm_override_sapl_houses() TO authenticated;
GRANT ALL ON FUNCTION public.adm_override_sapl_houses() TO service_role;


--
-- Name: FUNCTION adm_pedido_identidade(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_pedido_identidade() TO anon;
GRANT ALL ON FUNCTION public.adm_pedido_identidade() TO authenticated;
GRANT ALL ON FUNCTION public.adm_pedido_identidade() TO service_role;


--
-- Name: FUNCTION adm_pedidos_decisao_guard(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_pedidos_decisao_guard() TO anon;
GRANT ALL ON FUNCTION public.adm_pedidos_decisao_guard() TO authenticated;
GRANT ALL ON FUNCTION public.adm_pedidos_decisao_guard() TO service_role;


--
-- Name: FUNCTION adm_pedidos_guard(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_pedidos_guard() TO anon;
GRANT ALL ON FUNCTION public.adm_pedidos_guard() TO authenticated;
GRANT ALL ON FUNCTION public.adm_pedidos_guard() TO service_role;


--
-- Name: FUNCTION adm_pendencias_guard(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_pendencias_guard() TO anon;
GRANT ALL ON FUNCTION public.adm_pendencias_guard() TO authenticated;
GRANT ALL ON FUNCTION public.adm_pendencias_guard() TO service_role;


--
-- Name: FUNCTION adm_reaponta_override_contato(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_reaponta_override_contato() TO anon;
GRANT ALL ON FUNCTION public.adm_reaponta_override_contato() TO authenticated;
GRANT ALL ON FUNCTION public.adm_reaponta_override_contato() TO service_role;


--
-- Name: FUNCTION adm_rodadas_guard(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.adm_rodadas_guard() TO anon;
GRANT ALL ON FUNCTION public.adm_rodadas_guard() TO authenticated;
GRANT ALL ON FUNCTION public.adm_rodadas_guard() TO service_role;


--
-- Name: FUNCTION answer_drafts_guard(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.answer_drafts_guard() TO anon;
GRANT ALL ON FUNCTION public.answer_drafts_guard() TO authenticated;
GRANT ALL ON FUNCTION public.answer_drafts_guard() TO service_role;


--
-- Name: FUNCTION f_unaccent(text); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.f_unaccent(text) TO anon;
GRANT ALL ON FUNCTION public.f_unaccent(text) TO authenticated;
GRANT ALL ON FUNCTION public.f_unaccent(text) TO service_role;


--
-- Name: FUNCTION follows_limit(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.follows_limit() TO anon;
GRANT ALL ON FUNCTION public.follows_limit() TO authenticated;
GRANT ALL ON FUNCTION public.follows_limit() TO service_role;


--
-- Name: FUNCTION identity_name_tokens(text); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.identity_name_tokens(text) TO anon;
GRANT ALL ON FUNCTION public.identity_name_tokens(text) TO authenticated;
GRANT ALL ON FUNCTION public.identity_name_tokens(text) TO service_role;


--
-- Name: FUNCTION merge_person(p_from uuid, p_to uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.merge_person(p_from uuid, p_to uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.merge_person(p_from uuid, p_to uuid) TO anon;
GRANT ALL ON FUNCTION public.merge_person(p_from uuid, p_to uuid) TO authenticated;
GRANT ALL ON FUNCTION public.merge_person(p_from uuid, p_to uuid) TO service_role;


--
-- Name: FUNCTION set_updated_at(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.set_updated_at() TO anon;
GRANT ALL ON FUNCTION public.set_updated_at() TO authenticated;
GRANT ALL ON FUNCTION public.set_updated_at() TO service_role;


--
-- Name: FUNCTION tse_registration_rank(text); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.tse_registration_rank(text) TO anon;
GRANT ALL ON FUNCTION public.tse_registration_rank(text) TO authenticated;
GRANT ALL ON FUNCTION public.tse_registration_rank(text) TO service_role;


--
-- Name: TABLE users; Type: ACL; Schema: auth; Owner: -
--

GRANT SELECT,INSERT,DELETE ON TABLE auth.users TO web_writer;


--
-- Name: COLUMN users.email; Type: ACL; Schema: auth; Owner: -
--

GRANT UPDATE(email) ON TABLE auth.users TO web_writer;


--
-- Name: TABLE central_codigos; Type: ACL; Schema: login; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE login.central_codigos TO admin_central;


--
-- Name: TABLE central_envios_origem; Type: ACL; Schema: login; Owner: -
--

GRANT SELECT,INSERT ON TABLE login.central_envios_origem TO admin_central;


--
-- Name: TABLE central_fatores; Type: ACL; Schema: login; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE login.central_fatores TO admin_central;


--
-- Name: TABLE codes; Type: ACL; Schema: login; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE login.codes TO web_writer;


--
-- Name: TABLE sessoes_validas_desde; Type: ACL; Schema: login; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE login.sessoes_validas_desde TO web_writer;


--
-- Name: TABLE activity_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.activity_events TO anon;
GRANT ALL ON TABLE public.activity_events TO authenticated;
GRANT ALL ON TABLE public.activity_events TO service_role;
GRANT SELECT ON TABLE public.activity_events TO web_reader;


--
-- Name: SEQUENCE activity_events_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.activity_events_id_seq TO anon;
GRANT ALL ON SEQUENCE public.activity_events_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.activity_events_id_seq TO service_role;


--
-- Name: TABLE adm_admins; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_admins TO service_role;
GRANT SELECT ON TABLE public.adm_admins TO admin_central;


--
-- Name: TABLE adm_admins_log; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_admins_log TO service_role;


--
-- Name: TABLE adm_decisoes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_decisoes TO service_role;
GRANT SELECT ON TABLE public.adm_decisoes TO admin_central;


--
-- Name: TABLE adm_evidencias; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_evidencias TO service_role;
GRANT SELECT ON TABLE public.adm_evidencias TO admin_central;


--
-- Name: TABLE adm_overrides; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_overrides TO service_role;
GRANT SELECT ON TABLE public.adm_overrides TO admin_central;


--
-- Name: TABLE adm_pareceres; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_pareceres TO service_role;
GRANT SELECT ON TABLE public.adm_pareceres TO admin_central;


--
-- Name: TABLE adm_pedidos; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_pedidos TO service_role;
GRANT SELECT,INSERT ON TABLE public.adm_pedidos TO admin_central;


--
-- Name: TABLE adm_pedidos_decisao; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_pedidos_decisao TO service_role;
GRANT SELECT,INSERT ON TABLE public.adm_pedidos_decisao TO admin_central;


--
-- Name: TABLE adm_pendencia_propostas; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_pendencia_propostas TO service_role;
GRANT SELECT ON TABLE public.adm_pendencia_propostas TO admin_central;


--
-- Name: TABLE adm_pendencias; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_pendencias TO service_role;
GRANT SELECT ON TABLE public.adm_pendencias TO admin_central;


--
-- Name: TABLE adm_propostas; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_propostas TO service_role;
GRANT SELECT ON TABLE public.adm_propostas TO admin_central;


--
-- Name: TABLE adm_rodadas; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_rodadas TO service_role;
GRANT SELECT ON TABLE public.adm_rodadas TO admin_central;


--
-- Name: TABLE adm_tentativas; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_tentativas TO service_role;
GRANT SELECT ON TABLE public.adm_tentativas TO admin_central;


--
-- Name: TABLE adm_vinculos; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.adm_vinculos TO service_role;
GRANT SELECT ON TABLE public.adm_vinculos TO admin_central;


--
-- Name: TABLE agenda_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.agenda_events TO anon;
GRANT ALL ON TABLE public.agenda_events TO authenticated;
GRANT ALL ON TABLE public.agenda_events TO service_role;
GRANT SELECT ON TABLE public.agenda_events TO web_reader;


--
-- Name: SEQUENCE agenda_events_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.agenda_events_id_seq TO anon;
GRANT ALL ON SEQUENCE public.agenda_events_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.agenda_events_id_seq TO service_role;


--
-- Name: TABLE agenda_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.agenda_items TO anon;
GRANT ALL ON TABLE public.agenda_items TO authenticated;
GRANT ALL ON TABLE public.agenda_items TO service_role;
GRANT SELECT ON TABLE public.agenda_items TO web_reader;


--
-- Name: SEQUENCE agenda_items_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.agenda_items_id_seq TO anon;
GRANT ALL ON SEQUENCE public.agenda_items_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.agenda_items_id_seq TO service_role;


--
-- Name: TABLE amendments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.amendments TO anon;
GRANT ALL ON TABLE public.amendments TO authenticated;
GRANT ALL ON TABLE public.amendments TO service_role;
GRANT SELECT ON TABLE public.amendments TO web_reader;


--
-- Name: TABLE answer_drafts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.answer_drafts TO anon;
GRANT ALL ON TABLE public.answer_drafts TO authenticated;
GRANT ALL ON TABLE public.answer_drafts TO service_role;


--
-- Name: COLUMN answer_drafts.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.body_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(body_id) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.prop_type; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(prop_type) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.prop_number; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(prop_number) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.prop_year; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(prop_year) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.source_url; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_url) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.answers; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(answers) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.status; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(status) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.reviewed_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(reviewed_at) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.replaces_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(replaces_id) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.correction_note; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(correction_note) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(updated_at) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.verified_by; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(verified_by) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: COLUMN answer_drafts.withdrawn_note; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(withdrawn_note) ON TABLE public.answer_drafts TO web_reader;


--
-- Name: TABLE asset_declarations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.asset_declarations TO anon;
GRANT ALL ON TABLE public.asset_declarations TO authenticated;
GRANT ALL ON TABLE public.asset_declarations TO service_role;
GRANT SELECT ON TABLE public.asset_declarations TO web_reader;


--
-- Name: TABLE asset_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.asset_items TO anon;
GRANT ALL ON TABLE public.asset_items TO authenticated;
GRANT ALL ON TABLE public.asset_items TO service_role;
GRANT SELECT ON TABLE public.asset_items TO web_reader;


--
-- Name: TABLE attendance; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.attendance TO anon;
GRANT ALL ON TABLE public.attendance TO authenticated;
GRANT ALL ON TABLE public.attendance TO service_role;
GRANT SELECT ON TABLE public.attendance TO web_reader;


--
-- Name: SEQUENCE attendance_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.attendance_id_seq TO anon;
GRANT ALL ON SEQUENCE public.attendance_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.attendance_id_seq TO service_role;


--
-- Name: TABLE bloc_members; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.bloc_members TO anon;
GRANT ALL ON TABLE public.bloc_members TO authenticated;
GRANT ALL ON TABLE public.bloc_members TO service_role;
GRANT SELECT ON TABLE public.bloc_members TO web_reader;


--
-- Name: TABLE campaign_finance_by_origin; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.campaign_finance_by_origin TO anon;
GRANT ALL ON TABLE public.campaign_finance_by_origin TO authenticated;
GRANT ALL ON TABLE public.campaign_finance_by_origin TO service_role;
GRANT SELECT ON TABLE public.campaign_finance_by_origin TO web_reader;


--
-- Name: SEQUENCE campaign_finance_by_origin_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.campaign_finance_by_origin_id_seq TO anon;
GRANT ALL ON SEQUENCE public.campaign_finance_by_origin_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.campaign_finance_by_origin_id_seq TO service_role;


--
-- Name: TABLE campaign_finance_donors; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.campaign_finance_donors TO anon;
GRANT ALL ON TABLE public.campaign_finance_donors TO authenticated;
GRANT ALL ON TABLE public.campaign_finance_donors TO service_role;
GRANT SELECT ON TABLE public.campaign_finance_donors TO web_reader;


--
-- Name: SEQUENCE campaign_finance_donors_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.campaign_finance_donors_id_seq TO anon;
GRANT ALL ON SEQUENCE public.campaign_finance_donors_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.campaign_finance_donors_id_seq TO service_role;


--
-- Name: TABLE campaign_finance_entries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.campaign_finance_entries TO anon;
GRANT ALL ON TABLE public.campaign_finance_entries TO authenticated;
GRANT ALL ON TABLE public.campaign_finance_entries TO service_role;
GRANT SELECT ON TABLE public.campaign_finance_entries TO web_reader;


--
-- Name: SEQUENCE campaign_finance_entries_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.campaign_finance_entries_id_seq TO anon;
GRANT ALL ON SEQUENCE public.campaign_finance_entries_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.campaign_finance_entries_id_seq TO service_role;


--
-- Name: TABLE candidacies; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.candidacies TO anon;
GRANT ALL ON TABLE public.candidacies TO authenticated;
GRANT ALL ON TABLE public.candidacies TO service_role;
GRANT SELECT ON TABLE public.candidacies TO web_reader;


--
-- Name: TABLE candidacy_place_votes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.candidacy_place_votes TO anon;
GRANT ALL ON TABLE public.candidacy_place_votes TO authenticated;
GRANT ALL ON TABLE public.candidacy_place_votes TO service_role;
GRANT SELECT ON TABLE public.candidacy_place_votes TO web_reader;


--
-- Name: SEQUENCE candidacy_place_votes_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.candidacy_place_votes_id_seq TO anon;
GRANT ALL ON SEQUENCE public.candidacy_place_votes_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.candidacy_place_votes_id_seq TO service_role;


--
-- Name: TABLE committee_memberships; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.committee_memberships TO anon;
GRANT ALL ON TABLE public.committee_memberships TO authenticated;
GRANT ALL ON TABLE public.committee_memberships TO service_role;
GRANT SELECT ON TABLE public.committee_memberships TO web_reader;


--
-- Name: TABLE committees; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.committees TO anon;
GRANT ALL ON TABLE public.committees TO authenticated;
GRANT ALL ON TABLE public.committees TO service_role;
GRANT SELECT ON TABLE public.committees TO web_reader;


--
-- Name: TABLE contests; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.contests TO anon;
GRANT ALL ON TABLE public.contests TO authenticated;
GRANT ALL ON TABLE public.contests TO service_role;
GRANT SELECT ON TABLE public.contests TO web_reader;


--
-- Name: TABLE corporate_card_expenses; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.corporate_card_expenses TO anon;
GRANT ALL ON TABLE public.corporate_card_expenses TO authenticated;
GRANT ALL ON TABLE public.corporate_card_expenses TO service_role;
GRANT SELECT ON TABLE public.corporate_card_expenses TO web_reader;


--
-- Name: SEQUENCE corporate_card_expenses_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.corporate_card_expenses_id_seq TO anon;
GRANT ALL ON SEQUENCE public.corporate_card_expenses_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.corporate_card_expenses_id_seq TO service_role;


--
-- Name: TABLE corrections; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.corrections TO anon;
GRANT ALL ON TABLE public.corrections TO authenticated;
GRANT ALL ON TABLE public.corrections TO service_role;
GRANT SELECT ON TABLE public.corrections TO web_reader;


--
-- Name: TABLE data_coverage; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.data_coverage TO anon;
GRANT ALL ON TABLE public.data_coverage TO authenticated;
GRANT ALL ON TABLE public.data_coverage TO service_role;
GRANT SELECT ON TABLE public.data_coverage TO web_reader;
GRANT SELECT ON TABLE public.data_coverage TO admin_central;


--
-- Name: TABLE dataset_stamps; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.dataset_stamps TO anon;
GRANT ALL ON TABLE public.dataset_stamps TO authenticated;
GRANT ALL ON TABLE public.dataset_stamps TO service_role;
GRANT SELECT ON TABLE public.dataset_stamps TO web_reader;
GRANT SELECT ON TABLE public.dataset_stamps TO admin_central;


--
-- Name: TABLE digest_deliveries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.digest_deliveries TO anon;
GRANT ALL ON TABLE public.digest_deliveries TO authenticated;
GRANT ALL ON TABLE public.digest_deliveries TO service_role;
GRANT SELECT,INSERT,UPDATE ON TABLE public.digest_deliveries TO web_writer;


--
-- Name: TABLE elections; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.elections TO anon;
GRANT ALL ON TABLE public.elections TO authenticated;
GRANT ALL ON TABLE public.elections TO service_role;
GRANT SELECT ON TABLE public.elections TO web_reader;


--
-- Name: TABLE etl_schedule_attempts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.etl_schedule_attempts TO anon;
GRANT ALL ON TABLE public.etl_schedule_attempts TO authenticated;
GRANT ALL ON TABLE public.etl_schedule_attempts TO service_role;
GRANT SELECT ON TABLE public.etl_schedule_attempts TO admin_central;


--
-- Name: TABLE expenses; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.expenses TO anon;
GRANT ALL ON TABLE public.expenses TO authenticated;
GRANT ALL ON TABLE public.expenses TO service_role;
GRANT SELECT ON TABLE public.expenses TO web_reader;


--
-- Name: SEQUENCE expenses_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.expenses_id_seq TO anon;
GRANT ALL ON SEQUENCE public.expenses_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.expenses_id_seq TO service_role;


--
-- Name: TABLE follows; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.follows TO anon;
GRANT ALL ON TABLE public.follows TO authenticated;
GRANT ALL ON TABLE public.follows TO service_role;


--
-- Name: TABLE gov_plan_excerpts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.gov_plan_excerpts TO anon;
GRANT ALL ON TABLE public.gov_plan_excerpts TO authenticated;
GRANT ALL ON TABLE public.gov_plan_excerpts TO service_role;
GRANT SELECT ON TABLE public.gov_plan_excerpts TO web_reader;


--
-- Name: TABLE government_terms; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.government_terms TO anon;
GRANT ALL ON TABLE public.government_terms TO authenticated;
GRANT ALL ON TABLE public.government_terms TO service_role;
GRANT SELECT ON TABLE public.government_terms TO web_reader;


--
-- Name: TABLE identity_match_queue; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.identity_match_queue TO anon;
GRANT ALL ON TABLE public.identity_match_queue TO authenticated;
GRANT ALL ON TABLE public.identity_match_queue TO service_role;


--
-- Name: COLUMN identity_match_queue.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.identity_match_queue TO admin_central;


--
-- Name: COLUMN identity_match_queue.source_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_id) ON TABLE public.identity_match_queue TO admin_central;


--
-- Name: COLUMN identity_match_queue.external_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(external_id) ON TABLE public.identity_match_queue TO admin_central;


--
-- Name: COLUMN identity_match_queue.candidate_person_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(candidate_person_id) ON TABLE public.identity_match_queue TO admin_central;


--
-- Name: COLUMN identity_match_queue.confidence; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(confidence) ON TABLE public.identity_match_queue TO admin_central;


--
-- Name: COLUMN identity_match_queue.status; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(status) ON TABLE public.identity_match_queue TO admin_central;


--
-- Name: COLUMN identity_match_queue.resolved_by; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(resolved_by) ON TABLE public.identity_match_queue TO admin_central;


--
-- Name: COLUMN identity_match_queue.resolved_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(resolved_at) ON TABLE public.identity_match_queue TO admin_central;


--
-- Name: COLUMN identity_match_queue.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.identity_match_queue TO admin_central;


--
-- Name: COLUMN identity_match_queue.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(updated_at) ON TABLE public.identity_match_queue TO admin_central;


--
-- Name: TABLE identity_repair_log; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.identity_repair_log TO anon;
GRANT ALL ON TABLE public.identity_repair_log TO authenticated;
GRANT ALL ON TABLE public.identity_repair_log TO service_role;


--
-- Name: SEQUENCE identity_repair_log_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.identity_repair_log_id_seq TO anon;
GRANT ALL ON SEQUENCE public.identity_repair_log_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.identity_repair_log_id_seq TO service_role;


--
-- Name: TABLE identity_split_log; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.identity_split_log TO anon;
GRANT ALL ON TABLE public.identity_split_log TO authenticated;
GRANT ALL ON TABLE public.identity_split_log TO service_role;


--
-- Name: SEQUENCE identity_split_log_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.identity_split_log_id_seq TO anon;
GRANT ALL ON SEQUENCE public.identity_split_log_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.identity_split_log_id_seq TO service_role;


--
-- Name: TABLE ingest_runs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ingest_runs TO anon;
GRANT ALL ON TABLE public.ingest_runs TO authenticated;
GRANT ALL ON TABLE public.ingest_runs TO service_role;
GRANT SELECT ON TABLE public.ingest_runs TO admin_central;


--
-- Name: TABLE laws; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.laws TO anon;
GRANT ALL ON TABLE public.laws TO authenticated;
GRANT ALL ON TABLE public.laws TO service_role;
GRANT SELECT ON TABLE public.laws TO web_reader;


--
-- Name: TABLE legislative_bodies; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.legislative_bodies TO anon;
GRANT ALL ON TABLE public.legislative_bodies TO authenticated;
GRANT ALL ON TABLE public.legislative_bodies TO service_role;
GRANT SELECT ON TABLE public.legislative_bodies TO web_reader;
GRANT SELECT ON TABLE public.legislative_bodies TO admin_central;


--
-- Name: TABLE live_count_snapshots; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.live_count_snapshots TO anon;
GRANT ALL ON TABLE public.live_count_snapshots TO authenticated;
GRANT ALL ON TABLE public.live_count_snapshots TO service_role;
GRANT SELECT ON TABLE public.live_count_snapshots TO web_reader;


--
-- Name: TABLE mandate_contacts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.mandate_contacts TO anon;
GRANT ALL ON TABLE public.mandate_contacts TO authenticated;
GRANT ALL ON TABLE public.mandate_contacts TO service_role;
GRANT SELECT ON TABLE public.mandate_contacts TO web_reader;
GRANT SELECT ON TABLE public.mandate_contacts TO admin_central;


--
-- Name: TABLE mandate_periods; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.mandate_periods TO anon;
GRANT ALL ON TABLE public.mandate_periods TO authenticated;
GRANT ALL ON TABLE public.mandate_periods TO service_role;
GRANT SELECT ON TABLE public.mandate_periods TO web_reader;


--
-- Name: TABLE mandates; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.mandates TO anon;
GRANT ALL ON TABLE public.mandates TO authenticated;
GRANT ALL ON TABLE public.mandates TO service_role;
GRANT SELECT ON TABLE public.mandates TO web_reader;
GRANT SELECT ON TABLE public.mandates TO admin_central;


--
-- Name: TABLE offices; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.offices TO anon;
GRANT ALL ON TABLE public.offices TO authenticated;
GRANT ALL ON TABLE public.offices TO service_role;
GRANT SELECT ON TABLE public.offices TO web_reader;
GRANT SELECT ON TABLE public.offices TO admin_central;


--
-- Name: TABLE orientation_actors; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.orientation_actors TO anon;
GRANT ALL ON TABLE public.orientation_actors TO authenticated;
GRANT ALL ON TABLE public.orientation_actors TO service_role;
GRANT SELECT ON TABLE public.orientation_actors TO web_reader;


--
-- Name: TABLE page_view_hourly; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.page_view_hourly TO anon;
GRANT ALL ON TABLE public.page_view_hourly TO authenticated;
GRANT ALL ON TABLE public.page_view_hourly TO service_role;
GRANT SELECT ON TABLE public.page_view_hourly TO web_reader;


--
-- Name: TABLE page_views; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.page_views TO anon;
GRANT ALL ON TABLE public.page_views TO authenticated;
GRANT ALL ON TABLE public.page_views TO service_role;


--
-- Name: SEQUENCE page_views_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.page_views_id_seq TO anon;
GRANT ALL ON SEQUENCE public.page_views_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.page_views_id_seq TO service_role;


--
-- Name: TABLE parties; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.parties TO anon;
GRANT ALL ON TABLE public.parties TO authenticated;
GRANT ALL ON TABLE public.parties TO service_role;
GRANT SELECT ON TABLE public.parties TO web_reader;


--
-- Name: TABLE party_aliases; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.party_aliases TO anon;
GRANT ALL ON TABLE public.party_aliases TO authenticated;
GRANT ALL ON TABLE public.party_aliases TO service_role;
GRANT SELECT ON TABLE public.party_aliases TO web_reader;


--
-- Name: TABLE party_memberships; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.party_memberships TO anon;
GRANT ALL ON TABLE public.party_memberships TO authenticated;
GRANT ALL ON TABLE public.party_memberships TO service_role;
GRANT SELECT ON TABLE public.party_memberships TO web_reader;


--
-- Name: TABLE party_observations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.party_observations TO anon;
GRANT ALL ON TABLE public.party_observations TO authenticated;
GRANT ALL ON TABLE public.party_observations TO service_role;


--
-- Name: SEQUENCE party_observations_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.party_observations_id_seq TO anon;
GRANT ALL ON SEQUENCE public.party_observations_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.party_observations_id_seq TO service_role;


--
-- Name: TABLE party_orientations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.party_orientations TO anon;
GRANT ALL ON TABLE public.party_orientations TO authenticated;
GRANT ALL ON TABLE public.party_orientations TO service_role;
GRANT SELECT ON TABLE public.party_orientations TO web_reader;


--
-- Name: TABLE pauta_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pauta_items TO anon;
GRANT ALL ON TABLE public.pauta_items TO authenticated;
GRANT ALL ON TABLE public.pauta_items TO service_role;
GRANT SELECT ON TABLE public.pauta_items TO web_reader;


--
-- Name: TABLE pauta_reads; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pauta_reads TO anon;
GRANT ALL ON TABLE public.pauta_reads TO authenticated;
GRANT ALL ON TABLE public.pauta_reads TO service_role;
GRANT SELECT ON TABLE public.pauta_reads TO web_reader;


--
-- Name: TABLE pocket_rules; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pocket_rules TO anon;
GRANT ALL ON TABLE public.pocket_rules TO authenticated;
GRANT ALL ON TABLE public.pocket_rules TO service_role;
GRANT SELECT ON TABLE public.pocket_rules TO web_reader;


--
-- Name: TABLE topics; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.topics TO anon;
GRANT ALL ON TABLE public.topics TO authenticated;
GRANT ALL ON TABLE public.topics TO service_role;
GRANT SELECT ON TABLE public.topics TO web_reader;


--
-- Name: TABLE pauta_current; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pauta_current TO anon;
GRANT ALL ON TABLE public.pauta_current TO authenticated;
GRANT ALL ON TABLE public.pauta_current TO service_role;
GRANT SELECT ON TABLE public.pauta_current TO web_reader;


--
-- Name: TABLE pauta_bolso; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pauta_bolso TO anon;
GRANT ALL ON TABLE public.pauta_bolso TO authenticated;
GRANT ALL ON TABLE public.pauta_bolso TO service_role;
GRANT SELECT ON TABLE public.pauta_bolso TO web_reader;


--
-- Name: TABLE pauta_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pauta_events TO anon;
GRANT ALL ON TABLE public.pauta_events TO authenticated;
GRANT ALL ON TABLE public.pauta_events TO service_role;
GRANT SELECT ON TABLE public.pauta_events TO web_reader;


--
-- Name: TABLE pauta_exits; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pauta_exits TO anon;
GRANT ALL ON TABLE public.pauta_exits TO authenticated;
GRANT ALL ON TABLE public.pauta_exits TO service_role;
GRANT SELECT ON TABLE public.pauta_exits TO web_reader;


--
-- Name: TABLE people; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.people TO anon;
GRANT ALL ON TABLE public.people TO authenticated;
GRANT ALL ON TABLE public.people TO service_role;
GRANT SELECT ON TABLE public.people TO web_reader;


--
-- Name: TABLE person_current_party; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.person_current_party TO anon;
GRANT ALL ON TABLE public.person_current_party TO authenticated;
GRANT ALL ON TABLE public.person_current_party TO service_role;
GRANT SELECT ON TABLE public.person_current_party TO web_reader;


--
-- Name: TABLE person_external_ids; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.person_external_ids TO anon;
GRANT ALL ON TABLE public.person_external_ids TO authenticated;
GRANT ALL ON TABLE public.person_external_ids TO service_role;


--
-- Name: TABLE person_period_stats; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.person_period_stats TO anon;
GRANT ALL ON TABLE public.person_period_stats TO authenticated;
GRANT ALL ON TABLE public.person_period_stats TO service_role;
GRANT SELECT ON TABLE public.person_period_stats TO web_reader;


--
-- Name: TABLE person_slug_redirects; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.person_slug_redirects TO anon;
GRANT ALL ON TABLE public.person_slug_redirects TO authenticated;
GRANT ALL ON TABLE public.person_slug_redirects TO service_role;
GRANT SELECT ON TABLE public.person_slug_redirects TO web_reader;


--
-- Name: TABLE pipeline_switches; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pipeline_switches TO anon;
GRANT ALL ON TABLE public.pipeline_switches TO authenticated;
GRANT ALL ON TABLE public.pipeline_switches TO service_role;


--
-- Name: TABLE places; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.places TO anon;
GRANT ALL ON TABLE public.places TO authenticated;
GRANT ALL ON TABLE public.places TO service_role;
GRANT SELECT ON TABLE public.places TO web_reader;
GRANT SELECT ON TABLE public.places TO admin_central;


--
-- Name: TABLE pocket_week_count; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pocket_week_count TO anon;
GRANT ALL ON TABLE public.pocket_week_count TO authenticated;
GRANT ALL ON TABLE public.pocket_week_count TO service_role;
GRANT SELECT ON TABLE public.pocket_week_count TO web_reader;


--
-- Name: TABLE profiles; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.profiles TO anon;
GRANT ALL ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.profiles TO service_role;


--
-- Name: COLUMN profiles.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.profiles TO web_writer;


--
-- Name: COLUMN profiles.digest; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(digest),UPDATE(digest) ON TABLE public.profiles TO web_writer;


--
-- Name: COLUMN profiles.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(updated_at) ON TABLE public.profiles TO web_writer;


--
-- Name: TABLE proposal_authors; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.proposal_authors TO anon;
GRANT ALL ON TABLE public.proposal_authors TO authenticated;
GRANT ALL ON TABLE public.proposal_authors TO service_role;
GRANT SELECT ON TABLE public.proposal_authors TO web_reader;


--
-- Name: TABLE proposal_topics; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.proposal_topics TO anon;
GRANT ALL ON TABLE public.proposal_topics TO authenticated;
GRANT ALL ON TABLE public.proposal_topics TO service_role;
GRANT SELECT ON TABLE public.proposal_topics TO web_reader;


--
-- Name: TABLE proposals; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.proposals TO anon;
GRANT ALL ON TABLE public.proposals TO authenticated;
GRANT ALL ON TABLE public.proposals TO service_role;
GRANT SELECT ON TABLE public.proposals TO web_reader;


--
-- Name: TABLE rascunho_batches; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.rascunho_batches TO anon;
GRANT ALL ON TABLE public.rascunho_batches TO authenticated;
GRANT ALL ON TABLE public.rascunho_batches TO service_role;


--
-- Name: TABLE salaries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.salaries TO anon;
GRANT ALL ON TABLE public.salaries TO authenticated;
GRANT ALL ON TABLE public.salaries TO service_role;
GRANT SELECT ON TABLE public.salaries TO web_reader;


--
-- Name: TABLE sanctions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sanctions TO anon;
GRANT ALL ON TABLE public.sanctions TO authenticated;
GRANT ALL ON TABLE public.sanctions TO service_role;
GRANT SELECT ON TABLE public.sanctions TO web_reader;


--
-- Name: SEQUENCE sanctions_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.sanctions_id_seq TO anon;
GRANT ALL ON SEQUENCE public.sanctions_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.sanctions_id_seq TO service_role;


--
-- Name: TABLE sapl_autorias; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sapl_autorias TO anon;
GRANT ALL ON TABLE public.sapl_autorias TO authenticated;
GRANT ALL ON TABLE public.sapl_autorias TO service_role;
GRANT SELECT ON TABLE public.sapl_autorias TO web_reader;


--
-- Name: TABLE sapl_cursors; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sapl_cursors TO anon;
GRANT ALL ON TABLE public.sapl_cursors TO authenticated;
GRANT ALL ON TABLE public.sapl_cursors TO service_role;


--
-- Name: TABLE sapl_houses; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sapl_houses TO anon;
GRANT ALL ON TABLE public.sapl_houses TO authenticated;
GRANT ALL ON TABLE public.sapl_houses TO service_role;
GRANT SELECT ON TABLE public.sapl_houses TO web_reader;
GRANT SELECT ON TABLE public.sapl_houses TO admin_central;


--
-- Name: SEQUENCE sapl_houses_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.sapl_houses_id_seq TO anon;
GRANT ALL ON SEQUENCE public.sapl_houses_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.sapl_houses_id_seq TO service_role;


--
-- Name: TABLE sapl_mandatos; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sapl_mandatos TO anon;
GRANT ALL ON TABLE public.sapl_mandatos TO authenticated;
GRANT ALL ON TABLE public.sapl_mandatos TO service_role;
GRANT SELECT ON TABLE public.sapl_mandatos TO web_reader;


--
-- Name: TABLE sapl_materias; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sapl_materias TO anon;
GRANT ALL ON TABLE public.sapl_materias TO authenticated;
GRANT ALL ON TABLE public.sapl_materias TO service_role;
GRANT SELECT ON TABLE public.sapl_materias TO web_reader;


--
-- Name: TABLE sapl_parlamentares; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sapl_parlamentares TO anon;
GRANT ALL ON TABLE public.sapl_parlamentares TO authenticated;
GRANT ALL ON TABLE public.sapl_parlamentares TO service_role;
GRANT SELECT ON TABLE public.sapl_parlamentares TO web_reader;


--
-- Name: TABLE sapl_presencas; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sapl_presencas TO anon;
GRANT ALL ON TABLE public.sapl_presencas TO authenticated;
GRANT ALL ON TABLE public.sapl_presencas TO service_role;
GRANT SELECT ON TABLE public.sapl_presencas TO web_reader;


--
-- Name: TABLE sapl_sessoes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sapl_sessoes TO anon;
GRANT ALL ON TABLE public.sapl_sessoes TO authenticated;
GRANT ALL ON TABLE public.sapl_sessoes TO service_role;
GRANT SELECT ON TABLE public.sapl_sessoes TO web_reader;


--
-- Name: TABLE sapl_votos; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sapl_votos TO anon;
GRANT ALL ON TABLE public.sapl_votos TO authenticated;
GRANT ALL ON TABLE public.sapl_votos TO service_role;
GRANT SELECT ON TABLE public.sapl_votos TO web_reader;


--
-- Name: TABLE schema_migrations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.schema_migrations TO anon;
GRANT ALL ON TABLE public.schema_migrations TO authenticated;
GRANT ALL ON TABLE public.schema_migrations TO service_role;
GRANT SELECT ON TABLE public.schema_migrations TO web_reader;


--
-- Name: TABLE session_agenda_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.session_agenda_items TO anon;
GRANT ALL ON TABLE public.session_agenda_items TO authenticated;
GRANT ALL ON TABLE public.session_agenda_items TO service_role;
GRANT SELECT ON TABLE public.session_agenda_items TO web_reader;


--
-- Name: TABLE sessions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sessions TO anon;
GRANT ALL ON TABLE public.sessions TO authenticated;
GRANT ALL ON TABLE public.sessions TO service_role;
GRANT SELECT ON TABLE public.sessions TO web_reader;


--
-- Name: TABLE sources; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sources TO anon;
GRANT ALL ON TABLE public.sources TO authenticated;
GRANT ALL ON TABLE public.sources TO service_role;
GRANT SELECT ON TABLE public.sources TO web_reader;
GRANT SELECT ON TABLE public.sources TO admin_central;


--
-- Name: TABLE speech_topics; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.speech_topics TO anon;
GRANT ALL ON TABLE public.speech_topics TO authenticated;
GRANT ALL ON TABLE public.speech_topics TO service_role;
GRANT SELECT ON TABLE public.speech_topics TO web_reader;


--
-- Name: TABLE speeches; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.speeches TO anon;
GRANT ALL ON TABLE public.speeches TO authenticated;
GRANT ALL ON TABLE public.speeches TO service_role;
GRANT SELECT ON TABLE public.speeches TO web_reader;


--
-- Name: SEQUENCE speeches_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.speeches_id_seq TO anon;
GRANT ALL ON SEQUENCE public.speeches_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.speeches_id_seq TO service_role;


--
-- Name: TABLE staff_members; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.staff_members TO anon;
GRANT ALL ON TABLE public.staff_members TO authenticated;
GRANT ALL ON TABLE public.staff_members TO service_role;
GRANT SELECT ON TABLE public.staff_members TO web_reader;


--
-- Name: TABLE stf_case_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.stf_case_events TO anon;
GRANT ALL ON TABLE public.stf_case_events TO authenticated;
GRANT ALL ON TABLE public.stf_case_events TO service_role;
GRANT SELECT ON TABLE public.stf_case_events TO web_reader;


--
-- Name: TABLE stf_cases; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.stf_cases TO anon;
GRANT ALL ON TABLE public.stf_cases TO authenticated;
GRANT ALL ON TABLE public.stf_cases TO service_role;
GRANT SELECT ON TABLE public.stf_cases TO web_reader;


--
-- Name: TABLE stf_ministers; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.stf_ministers TO anon;
GRANT ALL ON TABLE public.stf_ministers TO authenticated;
GRANT ALL ON TABLE public.stf_ministers TO service_role;
GRANT SELECT ON TABLE public.stf_ministers TO web_reader;


--
-- Name: TABLE suggestions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.suggestions TO anon;
GRANT ALL ON TABLE public.suggestions TO authenticated;
GRANT ALL ON TABLE public.suggestions TO service_role;
GRANT INSERT ON TABLE public.suggestions TO web_writer;


--
-- Name: COLUMN suggestions.ip_hash; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(ip_hash) ON TABLE public.suggestions TO web_writer;


--
-- Name: COLUMN suggestions.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.suggestions TO web_writer;


--
-- Name: TABLE tax_revenues; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tax_revenues TO anon;
GRANT ALL ON TABLE public.tax_revenues TO authenticated;
GRANT ALL ON TABLE public.tax_revenues TO service_role;
GRANT SELECT ON TABLE public.tax_revenues TO web_reader;


--
-- Name: TABLE trips; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.trips TO anon;
GRANT ALL ON TABLE public.trips TO authenticated;
GRANT ALL ON TABLE public.trips TO service_role;
GRANT SELECT ON TABLE public.trips TO web_reader;


--
-- Name: TABLE tse_titulo_candidatura; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tse_titulo_candidatura TO anon;
GRANT ALL ON TABLE public.tse_titulo_candidatura TO authenticated;
GRANT ALL ON TABLE public.tse_titulo_candidatura TO service_role;


--
-- Name: TABLE votes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.votes TO anon;
GRANT ALL ON TABLE public.votes TO authenticated;
GRANT ALL ON TABLE public.votes TO service_role;
GRANT SELECT ON TABLE public.votes TO web_reader;


--
-- Name: SEQUENCE votes_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.votes_id_seq TO anon;
GRANT ALL ON SEQUENCE public.votes_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.votes_id_seq TO service_role;


--
-- Name: TABLE voting_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.voting_events TO anon;
GRANT ALL ON TABLE public.voting_events TO authenticated;
GRANT ALL ON TABLE public.voting_events TO service_role;
GRANT SELECT ON TABLE public.voting_events TO web_reader;


--
-- Name: TABLE w4_tax_revenue; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.w4_tax_revenue TO anon;
GRANT ALL ON TABLE public.w4_tax_revenue TO authenticated;
GRANT ALL ON TABLE public.w4_tax_revenue TO service_role;
GRANT SELECT ON TABLE public.w4_tax_revenue TO web_reader;


--
-- Name: TABLE w4_yearly_indicators; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.w4_yearly_indicators TO anon;
GRANT ALL ON TABLE public.w4_yearly_indicators TO authenticated;
GRANT ALL ON TABLE public.w4_yearly_indicators TO service_role;
GRANT SELECT ON TABLE public.w4_yearly_indicators TO web_reader;


--
-- Name: TABLE yearly_indicators; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.yearly_indicators TO anon;
GRANT ALL ON TABLE public.yearly_indicators TO authenticated;
GRANT ALL ON TABLE public.yearly_indicators TO service_role;
GRANT SELECT ON TABLE public.yearly_indicators TO web_reader;


--
-- PostgreSQL database dump complete
--

\unrestrict JS7TNxT2GO97z4OYMBG3OFZgxg4dJkKZhesUC2Yz3esH9UjWAsxK0LFH5fYaxbI

