"use client";

import { useRef, useState } from "react";

// API (estável): <IdCopiavel id="uuid-ou-texto" rotulo="id da execução" curto={8} />
//   Mostra o id abreviado (8 primeiros caracteres de um UUID; texto que não é UUID, cortado em `curto`) em mono, com o id inteiro no title, e um botão "Copiar" que copia o id INTEIRO.
//   `rotulo` (opcional) entra no aria-label do botão ("Copiar id da execução"). Usa navigator.clipboard; sem ele (contexto sem HTTPS, navegador antigo) cai em execCommand("copy").
//   O resultado ("Copiado" / "Não foi possível copiar") é falado por uma região aria-live pequena. Client Component (use client), mas pode ser usado dentro de Server Components.

async function copiar(texto: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // cai no plano B
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = texto;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function IdCopiavel({ id, rotulo = "id", curto = 8 }: { id: string; rotulo?: string; curto?: number }) {
  const [msg, setMsg] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ehUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const abrev = ehUuid ? id.slice(0, curto) : id.length > curto ? `${id.slice(0, curto)}…` : id;
  const aoCopiar = async () => {
    const ok = await copiar(id);
    setMsg(ok ? "Copiado" : "Não foi possível copiar");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(""), 2500);
  };
  return (
    <span className="adm-id">
      <code className="adm-id__valor" title={id}>
        {abrev}
      </code>
      <button type="button" className="adm-id__copiar" onClick={aoCopiar} aria-label={`Copiar ${rotulo}`}>
        Copiar
      </button>
      <span className="adm-sr" role="status" aria-live="polite">
        {msg}
      </span>
      {msg !== "" && (
        <span className="adm-id__msg" aria-hidden="true">
          {msg}
        </span>
      )}
    </span>
  );
}
