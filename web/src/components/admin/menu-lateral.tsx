"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// Recolhimento da navegação lateral abaixo de 1024 px (parte interativa da CascaConsole). Os links chegam prontos do servidor (`children`); aqui só há o botão.
// Botão com aria-expanded e aria-controls. Em ≥1024 px o botão some e o menu fica sempre aberto (CSS). Sem JS (antes de hidratar) o menu fica aberto: só recolhe depois de montado.
// Escape fecha e devolve o foco ao botão. Sem biblioteca, sem recurso remoto.

export function MenuLateral({ children }: { children: ReactNode }) {
  const [pronto, setPronto] = useState(false);
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement | null>(null);
  const fechar = () => {
    setAberto(false);
    botao.current?.focus();
  };
  useEffect(() => setPronto(true), []);
  return (
    <div className="adm-menu" data-recolhivel={pronto ? "true" : undefined} data-aberto={aberto ? "true" : "false"}>
      <button
        ref={botao}
        type="button"
        className="chip adm-menu__botao"
        aria-expanded={aberto}
        aria-controls="adm-menu-lista"
        onClick={() => setAberto((a) => !a)}
        onKeyDown={(e) => {
          if (e.key === "Escape") fechar();
        }}
      >
        {aberto ? "Fechar menu" : "Abrir menu"}
      </button>
      <div id="adm-menu-lista" className="adm-menu__lista" onKeyDown={(e) => e.key === "Escape" && fechar()}>
        {children}
      </div>
    </div>
  );
}
