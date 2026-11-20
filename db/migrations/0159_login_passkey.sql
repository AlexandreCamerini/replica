-- Central: o segundo fator passa de TOTP para passkey (WebAuthn) (D337, decisão do dono em 20/11/2026). Schema `login` (0143), mesmo padrão da 0157/0158.
--
-- O que faz:
--   1. `login.central_passkeys`: UMA passkey por admin (`unique (email)`): `credential_id` (base64url), `public_key` (COSE), `counter`, `transports`, `criado_em`, `ultimo_uso`.
--      O `admin_central` lê; insere só as colunas do cadastro; atualiza só `counter` e `ultimo_uso`; nunca apaga. Gatilho `central_passkey_protege`: para quem não é
--      o dono da tabela nem superusuário, o contador é MONOTÔNICO (só sobe; 0 -> 0 é aceito, é o que as passkeys sincronizadas mandam) e `ultimo_uso` não vai além do relógio.
--   2. `login.central_passkey_desafios`: o desafio WebAuthn pendente de cada admin (um por e-mail), com o hash do nonce do cookie da etapa, o tipo (cadastro ou entrada)
--      e a validade. Uso único: a aplicação o consome com um `update ... set desafio = ''` condicional ANTES de verificar a resposta.
--   3. `login.central_sessoes`: `sessoes_desde` por e-mail ("sair" e desativação), no lugar de `login.central_fatores.sessoes_desde`. A central só o adianta até o relógio.
--   4. `adm_admins.passkey_reaberta_em`: quando o dono reabre o cadastro (apaga a passkey de alguém), grava aqui; a mudança fica em `adm_admins_log` pelo gatilho da 0156,
--      e as sessões de nível 2 anteriores deixam de valer. `adm_admins.passkey_cadastro_ate`: JANELA de cadastro armada pelo dono (etapas `admin` e `reabrir` de
--      `db/railway/central-ensaio.sh`, 30 min). Fora dela a central não cadastra passkey (gatilho): quem só tem a caixa de e-mail do admin não cadastra a própria.
--   5. `adm_admins_revoga` (0158) passa a gravar também em `login.central_sessoes`.
--   6. TOTP aposentado: o `admin_central` perde INSERT e UPDATE em `login.central_fatores` e `login.central_codigos` fica como está (o código por e-mail continua).
--      As linhas de `central_fatores` ficam (histórico); a aplicação não as lê mais. Um cookie de nível 2 emitido pelo TOTP deixa de valer: o nível 2 exige passkey.
--      E, para um build anterior à D337 (deploy atrasado ou promovido de volta) também não aceitar mais esses cookies, `sessoes_desde` de todo fator vai para agora.
--
-- É aditiva: três tabelas, uma coluna nula, duas funções, gatilhos e grants; os únicos `revoke` reduzem o acesso do `admin_central`.
-- Para desfazer: `drop table login.central_passkeys, login.central_passkey_desafios, login.central_sessoes;`
--   `drop function login.central_passkey_protege(), login.central_sessoes_protege(), login.central_desafio_protege();`
--   `alter table adm_admins drop column passkey_reaberta_em, drop column passkey_cadastro_ate;`, a `adm_admins_revoga` com o corpo da 0158 e `grant insert, update on login.central_fatores to admin_central;`.

create table login.central_passkeys (
  credential_id text primary key check (credential_id ~ '^[A-Za-z0-9_-]+$' and length(credential_id) between 16 and 1366),
  email text not null unique check (lower(email) = email and btrim(email) <> ''),
  public_key bytea not null check (octet_length(public_key) between 16 and 2048),
  counter bigint not null default 0 check (counter >= 0),
  transports text[] not null default '{}',
  criado_em timestamptz not null default now(),
  ultimo_uso timestamptz
);
comment on table login.central_passkeys is 'Passkey (WebAuthn) de cada admin da central, uma por e-mail (D337). Trocar: o dono reabre o cadastro (central-ensaio.sh reabrir).';
comment on column login.central_passkeys.counter is 'Contador de assinatura do autenticador. Só sobe (0 -> 0 aceito: passkeys sincronizadas não contam).';

create table login.central_passkey_desafios (
  email text primary key check (lower(email) = email and btrim(email) <> ''),
  nonce_hash text not null check (nonce_hash <> ''),
  desafio text not null,
  tipo text not null check (tipo in ('cadastro', 'entrada')),
  expira_em timestamptz not null
);
comment on table login.central_passkey_desafios is 'Desafio WebAuthn pendente (uso único, 5 min), amarrado ao nonce do cookie da etapa. desafio = '''' depois de consumido.';

create table login.central_sessoes (
  email text primary key check (lower(email) = email and btrim(email) <> ''),
  sessoes_desde timestamptz not null
);
comment on table login.central_sessoes is 'Sessões de nível 2 da central emitidas antes de sessoes_desde não valem (sair, desativação). A central só adianta até agora.';

alter table adm_admins add column passkey_reaberta_em timestamptz, add column passkey_cadastro_ate timestamptz;
comment on column adm_admins.passkey_cadastro_ate is 'Até quando a central aceita cadastrar a passkey deste admin (janela armada pelo dono). Fora dela, nenhum cadastro.';
comment on column adm_admins.passkey_reaberta_em is 'Quando o dono reabriu o cadastro da passkey (apagou a anterior). Sessões de nível 2 anteriores não valem. Fica em adm_admins_log.';

-- ---------------------------------------------------------------- gatilhos (lista do que pode, como em login.central_fator_protege)
create or replace function login.central_passkey_protege() returns trigger language plpgsql set search_path = pg_catalog as $$
declare
  v_livre boolean;
begin
  select pg_catalog.pg_get_userbyid(c.relowner) = current_user or (select r.rolsuper from pg_catalog.pg_roles r where r.rolname = current_user)
    into v_livre from pg_catalog.pg_class c where c.oid = tg_relid;
  if v_livre then
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- criado_em vem da aplicação (é o início de validade das sessões): só perto de agora, nem no futuro nem antedatado (uma data antiga revalidaria sessões anteriores à reabertura)
    if new.ultimo_uso is not null or new.criado_em > pg_catalog.clock_timestamp() + interval '5 seconds' or new.criado_em < pg_catalog.clock_timestamp() - interval '5 minutes' then
      raise exception 'passkey nasce sem uso e com criado_em perto de agora' using errcode = '42501';
    end if;
    -- só dentro da janela de cadastro armada pelo dono
    if not exists (select 1 from public.adm_admins a where a.email = new.email and a.ativo and a.passkey_cadastro_ate >= pg_catalog.clock_timestamp()) then
      raise exception 'cadastro de passkey fechado: o dono do banco abre a janela (central-ensaio.sh reabrir)' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.credential_id is distinct from old.credential_id or new.email is distinct from old.email or new.public_key is distinct from old.public_key
     or new.criado_em is distinct from old.criado_em or new.transports is distinct from old.transports then
    raise exception 'passkey cadastrada não se altera pela central' using errcode = '42501';
  end if;
  -- sobe sempre, e não salta mais que 2^20 de uma vez (um salto enorme travaria a passkey: negação de serviço com a credencial da central)
  if not ((new.counter > old.counter and new.counter <= old.counter + 1048576) or (new.counter = 0 and old.counter = 0)) then
    raise exception 'contador da passkey não subiu' using errcode = '42501';
  end if;
  if new.ultimo_uso is null or new.ultimo_uso > pg_catalog.clock_timestamp() + interval '5 seconds' then
    raise exception 'ultimo_uso além do relógio' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger central_passkey_protege before insert or update on login.central_passkeys for each row execute function login.central_passkey_protege();

create or replace function login.central_desafio_protege() returns trigger language plpgsql set search_path = pg_catalog as $$
declare
  v_livre boolean;
begin
  select pg_catalog.pg_get_userbyid(c.relowner) = current_user or (select r.rolsuper from pg_catalog.pg_roles r where r.rolname = current_user)
    into v_livre from pg_catalog.pg_class c where c.oid = tg_relid;
  if v_livre then
    return new;
  end if;
  if new.expira_em > pg_catalog.clock_timestamp() + interval '5 minutes 5 seconds' then
    raise exception 'desafio vale no máximo 5 min' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger central_desafio_protege before insert or update on login.central_passkey_desafios for each row execute function login.central_desafio_protege();

create or replace function login.central_sessoes_protege() returns trigger language plpgsql set search_path = pg_catalog as $$
declare
  v_livre boolean;
begin
  select pg_catalog.pg_get_userbyid(c.relowner) = current_user or (select r.rolsuper from pg_catalog.pg_roles r where r.rolname = current_user)
    into v_livre from pg_catalog.pg_class c where c.oid = tg_relid;
  if v_livre then
    return new;
  end if;
  if new.sessoes_desde > pg_catalog.clock_timestamp() + interval '5 seconds'
     or (tg_op = 'UPDATE' and (new.email is distinct from old.email or new.sessoes_desde < old.sessoes_desde)) then
    raise exception 'sessoes_desde só avança até agora pela central' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger central_sessoes_protege before insert or update on login.central_sessoes for each row execute function login.central_sessoes_protege();

-- desativar, apagar ou trocar o e-mail de um admin ativo revoga também na tabela nova (o resto da 0158 continua igual)
create or replace function adm_admins_revoga() returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if tg_op = 'DELETE' or (old.ativo and (not new.ativo or new.email is distinct from old.email)) then
    update login.central_fatores set sessoes_desde = greatest(coalesce(sessoes_desde, '-infinity'::timestamptz), pg_catalog.clock_timestamp())
     where email = old.email;
    insert into login.central_sessoes (email, sessoes_desde) values (old.email, pg_catalog.clock_timestamp())
      on conflict (email) do update set sessoes_desde = greatest(login.central_sessoes.sessoes_desde, excluded.sessoes_desde);
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------- grants: só o admin_central, e só o necessário
revoke all on login.central_passkeys, login.central_passkey_desafios, login.central_sessoes from public;
do $$
declare r text;
begin
  foreach r in array array['web_reader', 'web_writer', 'anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on login.central_passkeys, login.central_passkey_desafios, login.central_sessoes from %I', r);
    end if;
  end loop;
end $$;
grant select on login.central_passkeys to admin_central;
grant insert (credential_id, email, public_key, counter, transports, criado_em) on login.central_passkeys to admin_central;
grant update (counter, ultimo_uso) on login.central_passkeys to admin_central;
grant select on login.central_passkey_desafios to admin_central;
grant insert (email, nonce_hash, desafio, tipo, expira_em) on login.central_passkey_desafios to admin_central;
grant update (nonce_hash, desafio, tipo, expira_em) on login.central_passkey_desafios to admin_central;
grant select on login.central_sessoes to admin_central;
grant insert (email, sessoes_desde) on login.central_sessoes to admin_central;
grant update (sessoes_desde) on login.central_sessoes to admin_central;

-- TOTP aposentado: nenhum caminho da central grava mais o fator antigo, e as sessões de nível 2 emitidas pelo TOTP caem também num build antigo
revoke insert, update on login.central_fatores from admin_central;
update login.central_fatores set sessoes_desde = greatest(coalesce(sessoes_desde, '-infinity'::timestamptz), clock_timestamp());
