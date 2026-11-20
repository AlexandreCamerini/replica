"use client";

import { useState, type FormEvent } from "react";
import { startAuthentication, startRegistration, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { Turnstile } from "@/components/account/turnstile";

// Formulários das páginas de entrada da central. Falam SÓ com as rotas de API da própria central (/admin/api/entrar (subcaminhos), JSON, mesma origem, `fetch` relativo): nenhuma server action
// (o Next roteia action pelo id, não pelo caminho) e nenhum provedor de login no navegador (o login é da própria central: D335).
// O widget Turnstile é o mesmo do site (components/account/turnstile.tsx); a CSP da central o libera só nas páginas de entrada, em modo produção.

type Resposta = { proximo?: string; erro?: string; tipo?: "cadastro" | "entrada"; opcoes?: unknown };
type EstadoFator = { erro?: string };

async function postar(url: string, corpo: Record<string, unknown>): Promise<Resposta> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo), credentials: "same-origin", cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as Resposta;
    if (r.ok) return j;
    return { erro: j.erro ?? "Não foi possível concluir agora. Tente de novo." };
  } catch {
    return { erro: "Sem conexão com a central. Tente de novo." };
  }
}
const campo = (f: HTMLFormElement, nome: string): string => String(new FormData(f).get(nome) ?? "");

/** Envio com estado de pendência e erro; em sucesso com `proximo`, navega (navegação completa: os cookies da etapa vão junto). */
function useEnvio(acao: (f: HTMLFormElement) => Promise<Resposta>) {
  const [estado, setEstado] = useState<EstadoFator>({});
  const [pendente, setPendente] = useState(false);
  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget;
    setPendente(true);
    const r = await acao(f);
    if (r.proximo) {
      window.location.assign(r.proximo);
      return;
    }
    setPendente(false);
    setEstado(r);
  };
  return { estado, pendente, enviar };
}

function Alerta({ erro }: { erro?: string }) {
  return (
    <p role="alert" aria-live="assertive" className="adm-ajuda" data-estado={erro ? "erro" : undefined}>
      {erro ?? ""}
    </p>
  );
}

export function FormEmail({ aviso }: { aviso?: string }) {
  const { estado, pendente, enviar } = useEnvio((f) => postar("/admin/api/entrar/codigo", { email: campo(f, "email"), turnstile: campo(f, "cf-turnstile-response") }));
  const [email, setEmail] = useState("");
  return (
    <form onSubmit={enviar} className="adm-form" noValidate>
      <div className="adm-campo">
        <label htmlFor="adm-email">E-mail</label>
        <input id="adm-email" name="email" type="email" inputMode="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={Boolean(estado.erro)} />
      </div>
      {aviso && <p className="adm-ajuda">{aviso}</p>}
      <Turnstile />
      <Alerta erro={estado.erro} />
      <button type="submit" className="adm-botao" disabled={pendente} aria-busy={pendente}>
        {pendente ? "Enviando…" : "Mandar código"}
      </button>
    </form>
  );
}

export function FormCodigo() {
  const { estado, pendente, enviar } = useEnvio((f) => postar("/admin/api/entrar/verificar", { code: campo(f, "code") }));
  return (
    <form onSubmit={enviar} className="adm-form" noValidate>
      <div className="adm-campo">
        <label htmlFor="adm-codigo">Código de 6 números</label>
        <input id="adm-codigo" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus aria-invalid={Boolean(estado.erro)} />
      </div>
      <Alerta erro={estado.erro} />
      <button type="submit" className="adm-botao" disabled={pendente} aria-busy={pendente}>
        {pendente ? "Conferindo…" : "Entrar"}
      </button>
    </form>
  );
}

/**
 * Segundo fator (D337): passkey. Um botão só: pede as opções à central (cadastro, se o e-mail ainda não tem passkey; entrada, se tem), chama o autenticador do aparelho
 * (Touch ID, Face ID, PIN ou chave de segurança) e manda a resposta para conferir. Desafio de uso único: qualquer falha pede opções novas no próximo clique.
 */
export function FormPasskey({ cadastrada }: { cadastrada: boolean }) {
  const [estado, setEstado] = useState<EstadoFator>({});
  const [pendente, setPendente] = useState(false);
  const suporte = typeof window === "undefined" || browserSupportsWebAuthn();
  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPendente(true);
    setEstado({});
    const o = await postar("/admin/api/entrar/fator/opcoes", {});
    if (o.proximo) return window.location.assign(o.proximo);
    if (o.erro || !o.opcoes || (o.tipo !== "cadastro" && o.tipo !== "entrada")) {
      setPendente(false);
      return setEstado({ erro: o.erro ?? "Não foi possível preparar a passkey. Tente de novo." });
    }
    let resposta: unknown;
    try {
      resposta =
        o.tipo === "cadastro"
          ? await startRegistration({ optionsJSON: o.opcoes as Parameters<typeof startRegistration>[0]["optionsJSON"] })
          : await startAuthentication({ optionsJSON: o.opcoes as Parameters<typeof startAuthentication>[0]["optionsJSON"] });
    } catch {
      setPendente(false);
      return setEstado({ erro: "A passkey não foi usada (cancelada ou indisponível neste aparelho). Tente de novo." });
    }
    const r = await postar("/admin/api/entrar/fator/confirmar", { tipo: o.tipo, resposta });
    if (r.proximo) return window.location.assign(r.proximo);
    setPendente(false);
    setEstado(r);
  };
  if (!suporte) return <p className="adm-ajuda" data-estado="erro">Este navegador não aceita passkey. Use um navegador atual (Safari, Chrome, Firefox ou Edge).</p>;
  return (
    <form onSubmit={enviar} className="adm-form">
      <Alerta erro={estado.erro} />
      <button type="submit" className="adm-botao" disabled={pendente} aria-busy={pendente}>
        {pendente ? "Aguardando a passkey…" : cadastrada ? "Entrar com a passkey" : "Cadastrar passkey"}
      </button>
    </form>
  );
}
