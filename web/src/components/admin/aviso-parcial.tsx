import type { ReactNode } from "react";
import { Status } from "./status.tsx";

// API (estável): <AvisoParcial titulo="Dados parciais">O que falta e o que fazer.</AvisoParcial>
//   Estado `parcial` (spec §5): os dados aparecem, com este aviso acima; nunca se escondem. `data-estado="parcial"`, role=status (fala uma vez ao entrar).
//   Cor de atenção + ícone + texto (nunca só cor). Server Component compatível.

export function AvisoParcial({ titulo = "Dados parciais", children }: { titulo?: string; children?: ReactNode }) {
  return (
    <div className="adm-parcial" data-estado="parcial" role="status">
      <p className="adm-parcial__titulo">
        <Status tom="alerta">{titulo}</Status>
      </p>
      {children !== undefined && <div className="adm-parcial__texto">{children}</div>}
    </div>
  );
}
