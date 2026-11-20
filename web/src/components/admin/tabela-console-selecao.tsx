"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

// Seleção em lote da TabelaConsole (parte cliente). Quem usa a tabela com `selecao` não importa este arquivo, exceto para escrever a barra de ações do lote.
// API (estável):
//   <ProvedorSelecao> … </ProvedorSelecao>          (a TabelaConsole já envolve a si mesma; use direto só se precisar de outro arranjo)
//   <CheckLinha chave="id" rotulo="Selecionar execução 1a2b3c4d" idForm="lote-x" />
//   <CheckTodos chaves={["id1","id2"]} rotulo="Selecionar todos desta página" />
//   <BarraLote>{ações}</BarraLote>                    mostra "N selecionados" (aria-live) e "Limpar seleção"; `children` = botões do lote (componentes cliente que chamam useSelecaoLote())
//   useSelecaoLote(): { selecionadas: ReadonlySet<string>; total: number; limpar(): void }
// Cada checkbox leva name="sel", value=chave e form={idForm}: um <form id={idForm}> em qualquer ponto da página envia o lote sem callback entre servidor e cliente.
// A seleção vale só para a página atual (as chaves de outras páginas somem ao navegar), conforme o limite de 20 pedidos por minuto: o envio em lote acima de 20 é da fila no cliente.

type Ctx = { selecionadas: ReadonlySet<string>; alternar(chave: string, marcado: boolean): void; marcarVarias(chaves: readonly string[], marcado: boolean): void; limpar(): void };
const Selecao = createContext<Ctx | null>(null);

export function ProvedorSelecao({ children }: { children: ReactNode }) {
  const [sel, setSel] = useState<ReadonlySet<string>>(new Set());
  const alternar = useCallback((chave: string, marcado: boolean) => setSel((a) => { const n = new Set(a); if (marcado) n.add(chave); else n.delete(chave); return n; }), []);
  const marcarVarias = useCallback((chaves: readonly string[], marcado: boolean) => setSel((a) => { const n = new Set(a); for (const c of chaves) { if (marcado) n.add(c); else n.delete(c); } return n; }), []);
  const limpar = useCallback(() => setSel(new Set()), []);
  const valor = useMemo(() => ({ selecionadas: sel, alternar, marcarVarias, limpar }), [sel, alternar, marcarVarias, limpar]);
  return <Selecao.Provider value={valor}>{children}</Selecao.Provider>;
}

export function useSelecaoLote(): { selecionadas: ReadonlySet<string>; total: number; limpar(): void } {
  const c = useContext(Selecao);
  if (!c) throw new Error("useSelecaoLote fora de <ProvedorSelecao>");
  return { selecionadas: c.selecionadas, total: c.selecionadas.size, limpar: c.limpar };
}

export function CheckLinha({ chave, rotulo, idForm }: { chave: string; rotulo: string; idForm?: string }) {
  const c = useContext(Selecao);
  return <input type="checkbox" name="sel" value={chave} form={idForm} aria-label={rotulo} checked={c?.selecionadas.has(chave) ?? false} onChange={(e) => c?.alternar(chave, e.target.checked)} />;
}

export function CheckTodos({ chaves, rotulo }: { chaves: readonly string[]; rotulo: string }) {
  const c = useContext(Selecao);
  const marcadas = chaves.filter((k) => c?.selecionadas.has(k)).length;
  const todas = chaves.length > 0 && marcadas === chaves.length;
  return (
    <input
      type="checkbox"
      aria-label={rotulo}
      checked={todas}
      ref={(el) => {
        if (el) el.indeterminate = marcadas > 0 && !todas;
      }}
      onChange={(e) => c?.marcarVarias(chaves, e.target.checked)}
    />
  );
}

export function BarraLote({ children }: { children?: ReactNode }) {
  const { total, limpar } = useSelecaoLote();
  const texto = total === 0 ? "Nenhum item selecionado" : total === 1 ? "1 item selecionado" : `${total} itens selecionados`;
  return (
    <div className="adm-tc__lote" data-ativa={total > 0 ? "true" : "false"}>
      <p role="status" aria-live="polite" className="adm-tc__lote-texto">
        {texto}
      </p>
      {total > 0 && (
        <>
          <button type="button" className="adm-botao adm-botao--secundario" onClick={limpar}>
            Limpar seleção
          </button>
          {children}
        </>
      )}
    </div>
  );
}
