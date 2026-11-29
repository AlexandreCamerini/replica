import type postgres from "postgres";
import { ENVIOS_POR_HORA, ORIGEM_POR_HORA, type LoginStore } from "./login-core.ts";
import type { Passkey, PasskeyStore, TipoDesafio } from "./passkey-core.ts";

// Persistência do login da central (schema login, migrações 0157, 0159 (origem, M12) e 0161 (passkey)), pelo pool do `admin_central`. Sem server-only: testável com um Postgres local.
// Cada método é uma instrução SQL: os limites (envios por hora, tentativas, passo já usado) são decididos pelo banco, não por ler e depois gravar.
export function loginStore(sql: postgres.Sql): LoginStore {
  return {
    async emitirCodigo(email, hash, nonceHash, agoraMs, origemHash) {
      const agora = new Date(agoraMs);
      // Uma instrução: confere o orçamento da origem, grava/sobrescreve o código só se o e-mail tem folga E a origem tem folga, e registra o envio na origem.
      const linhas = await sql`
        with lim as (
          select count(*) < ${ORIGEM_POR_HORA}::int as ok from login.central_envios_origem
          where origem_hash = ${origemHash}::text and enviado_em > ${agora}::timestamptz - interval '1 hour'
        ),
        emitido as (
          insert into login.central_codigos (email, code_hash, nonce_hash, expires_at, attempts, sent_at)
          select ${email}::text, ${hash}::text, ${nonceHash}::text, ${agora}::timestamptz + interval '10 minutes', 0, array[${agora}::timestamptz]
          where (select ok from lim)
          on conflict (email) do update set
            code_hash = excluded.code_hash, nonce_hash = excluded.nonce_hash, expires_at = excluded.expires_at, attempts = 0,
            sent_at = array(select t from unnest(login.central_codigos.sent_at) t where t > ${agora}::timestamptz - interval '1 hour') || ${agora}::timestamptz
          where (select ok from lim)
            and (select count(*) from unnest(login.central_codigos.sent_at) t where t > ${agora}::timestamptz - interval '1 hour') < ${ENVIOS_POR_HORA}::int
          returning 1
        ),
        registro as (
          insert into login.central_envios_origem (origem_hash, enviado_em) select ${origemHash}::text, ${agora}::timestamptz from emitido
        )
        select count(*)::int as n from emitido`;
      return Number(linhas[0]?.n ?? 0) > 0;
    },
    async tentarCodigo(email, nonceHash) {
      const [r] = await sql`
        update login.central_codigos set attempts = attempts + 1
        where email = ${email} and nonce_hash = ${nonceHash} and nonce_hash <> '' and attempts < 5
        returning code_hash, expires_at`;
      return r ? { hash: String(r.code_hash), expiraMs: new Date(r.expires_at as string).getTime() } : null;
    },
    async consumirCodigo(email, hash, agoraMs) {
      const linhas = await sql`
        update login.central_codigos set code_hash = '', expires_at = ${new Date(agoraMs)}::timestamptz
        where email = ${email} and code_hash = ${hash} and code_hash <> ''
        returning 1`;
      return linhas.length > 0;
    },
  };
}

/** Passkeys da central (0161, D337). Cada método é uma instrução; o uso único do desafio e o contador são decididos pelo SQL (e o contador também pelo gatilho). */
export function passkeyStore(sql: postgres.Sql): PasskeyStore {
  return {
    async passkey(email) {
      const [r] = await sql`select credential_id, public_key, counter, transports from login.central_passkeys where email = ${email}`;
      return r
        ? { credentialId: String(r.credential_id), publicKey: new Uint8Array(r.public_key as Buffer), counter: Number(r.counter), transports: (r.transports as string[]) ?? [] }
        : null;
    },
    async gravarDesafio(email, nonceHash, desafio, tipo: TipoDesafio, expiraMs) {
      await sql`
        insert into login.central_passkey_desafios (email, nonce_hash, desafio, tipo, expira_em)
        values (${email}, ${nonceHash}, ${desafio}, ${tipo}, ${new Date(expiraMs)}::timestamptz)
        on conflict (email) do update set nonce_hash = excluded.nonce_hash, desafio = excluded.desafio, tipo = excluded.tipo, expira_em = excluded.expira_em`;
    },
    async consumirDesafio(email, nonceHash, tipo: TipoDesafio, agoraMs) {
      // consome e devolve o valor anterior numa instrução só (a linha fica travada entre ler e zerar: dois consumos simultâneos, só um recebe o desafio)
      const [r] = await sql`
        with alvo as (
          select email, desafio from login.central_passkey_desafios
          where email = ${email} and nonce_hash = ${nonceHash} and tipo = ${tipo} and desafio <> '' and expira_em > ${new Date(agoraMs)}::timestamptz
          for update)
        update login.central_passkey_desafios d set desafio = '' from alvo where d.email = alvo.email
        returning alvo.desafio`;
      return r ? String(r.desafio) : null;
    },
    async cadastroAberto(email) {
      const [r] = await sql`select passkey_cadastro_ate >= clock_timestamp() as aberto from adm_admins where email = ${email} and ativo`;
      return r?.aberto === true;
    },
    async gravarPasskey(email, p: Passkey, agoraMs) {
      const linhas = await sql`
        insert into login.central_passkeys (credential_id, email, public_key, counter, transports, criado_em)
        values (${p.credentialId}, ${email}, ${Buffer.from(p.publicKey)}, ${p.counter}, ${p.transports}::text[], ${new Date(agoraMs)}::timestamptz)
        on conflict do nothing
        returning 1`.catch((e: { code?: string }) => {
        console.error("[admin] passkey: cadastro recusado pelo banco", e?.code ?? "?");
        return [];
      });
      return linhas.length > 0;
    },
    async usarPasskey(credentialId, contadorLido, contadorNovo, agoraMs) {
      try {
        const linhas = await sql`
          update login.central_passkeys set counter = ${contadorNovo}, ultimo_uso = ${new Date(agoraMs)}::timestamptz
          where credential_id = ${credentialId} and counter = ${contadorLido}
          returning 1`;
        return linhas.length > 0;
      } catch (e) {
        console.error("[admin] passkey: contador recusado pelo banco", (e as { code?: string })?.code ?? "?"); // gatilho (contador, relógio): fecha
        return false;
      }
    },
  };
}

/** Início de validade das sessões de nível 2 do e-mail (D337): o maior entre o cadastro da passkey atual, `sessoes_desde` (sair, desativação) e `passkey_reaberta_em`
 * (o dono reabriu o cadastro), em epoch (s; `sessoes_desde` arredondado PARA CIMA; cadastro e reabertura truncados no segundo, porque a sessão
 * nova sai no mesmo segundo do cadastro, que é sempre posterior à reabertura). `null` = o e-mail não tem passkey: nenhuma sessão de nível 2 vale, nem as do TOTP antigo. */
export async function fatorVerificadoDesde(sql: postgres.Sql, email: string): Promise<number | null> {
  const [r] = await sql`
    select greatest(
      extract(epoch from date_trunc('second', p.criado_em))::bigint,
      coalesce(ceil(extract(epoch from s.sessoes_desde))::bigint, 0),
      coalesce(extract(epoch from date_trunc('second', a.passkey_reaberta_em))::bigint, 0)) as desde
    from login.central_passkeys p
    left join login.central_sessoes s on s.email = p.email
    left join adm_admins a on a.email = p.email
    where p.email = ${email}`;
  return r ? Number(r.desde) : null;
}

/** "Sair": as sessões de nível 2 do e-mail, em qualquer aparelho, deixam de valer a partir de agora (relógio do banco; o gatilho só deixa avançar). */
export async function revogarSessoes(sql: postgres.Sql, email: string): Promise<void> {
  await sql`
    insert into login.central_sessoes (email, sessoes_desde) values (${email}, clock_timestamp())
    on conflict (email) do update set sessoes_desde = greatest(login.central_sessoes.sessoes_desde, excluded.sessoes_desde)`;
}
