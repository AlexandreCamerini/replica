import type { ReactNode } from "react";
import { statusDe, type TipoStatus, type TomStatus } from "../../lib/admin/status-tela.ts";

// API (estável):
//   <Status tom="sucesso" | "alerta" | "erro" | "andamento" | "neutro">Texto curto</Status>
//   <StatusDe tipo="acao" | "execucao" | "fonte" | "revisao" valor="em_execucao" />   (valor = enum do banco; o texto vem de lib/admin/status-tela.ts)
// Cor + ícone + texto, sempre juntos (nunca só cor). O ícone é decorativo (aria-hidden); o texto é o que o leitor de tela lê.
// Server Component compatível. Tokens: --success, --warning, --danger, --adm-ink, --adm-muted (admin.css, classe .adm-st).

const ICONES: Readonly<Record<TomStatus, ReactNode>> = {
  sucesso: <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2" />,
  alerta: (
    <>
      <path d="M8 2 15 14H1Z" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 6.5v3.5M8 11.5v1" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </>
  ),
  erro: <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" strokeWidth="2" />,
  andamento: (
    <>
      <rect x="2" y="2" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M2 2h6v12H2Z" fill="currentColor" />
    </>
  ),
  neutro: <rect x="3" y="3" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.5" />,
};

export function Status({ tom, children }: { tom: TomStatus; children: ReactNode }) {
  return (
    <span className="adm-st" data-tom={tom}>
      <svg className="adm-st__icone" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
        {ICONES[tom]}
      </svg>
      <span>{children}</span>
    </span>
  );
}

export function StatusDe({ tipo, valor }: { tipo: TipoStatus; valor: string | null | undefined }) {
  const s = statusDe(tipo, valor);
  return <Status tom={s.tom}>{s.texto}</Status>;
}
