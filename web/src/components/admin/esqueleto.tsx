// API (estável): <Esqueleto linhas={5} colunas={4} rotulo="Carregando execuções" />
//   Estado `carregando` (spec §5): barras no lugar do conteúdo, nunca texto solto. `data-estado="carregando"`, role=status e aria-busy; o `rotulo` é o que o leitor de tela fala.
//   Estático (sem animação, então respeita prefers-reduced-motion por construção). Server Component compatível. Uso típico: dentro de <Suspense fallback>, ou via `estado="carregando"` da TabelaConsole.

export function Esqueleto({ linhas = 5, colunas = 4, rotulo = "Carregando" }: { linhas?: number; colunas?: number; rotulo?: string }) {
  const n = Math.max(1, Math.min(linhas, 20));
  const c = Math.max(1, Math.min(colunas, 12));
  return (
    <div className="adm-esq" data-estado="carregando" role="status" aria-busy="true" aria-label={rotulo}>
      <span className="adm-sr">{rotulo}</span>
      {Array.from({ length: n }, (_, i) => (
        <div className="adm-esq__linha" key={i} aria-hidden="true" style={{ gridTemplateColumns: `repeat(${c}, minmax(0, 1fr))` }}>
          {Array.from({ length: c }, (_, j) => (
            <span className="adm-esq__barra" key={j} />
          ))}
        </div>
      ))}
    </div>
  );
}
