import { barrasDaFonte, MEDIDAS, type MedidasFonte } from "../../lib/admin/fontes.ts";

// As cinco medidas de uma fonte em mini barras (spec 3.2 "nota"): cada uma por si, sem nota única e sem soma. A barra é desenho (aria-hidden); o dado é o TEXTO ao lado
// ("sucesso 98%"). Medida nula: "sem dado" (barra tracejada e vazia), nunca zero inventado. Estabilidade e bloqueios: menor é melhor, escrito no rótulo.
// Server Component. Sem recurso remoto: CSS puro (admin-fontes.css).

export function MedidasDaFonte({ medidas, grande = false, indisponiveis = false }: { medidas: MedidasFonte; grande?: boolean; indisponiveis?: boolean }) {
  if (indisponiveis) return <span className="adm-fm__dica">medidas indisponíveis agora</span>;
  return (
    <ul className={grande ? "adm-fm adm-fm--grande" : "adm-fm"} aria-label="Medidas dos últimos 30 dias, cada uma separada">
      {barrasDaFonte(medidas).map((b) => (
        <li key={b.id} className="adm-fm__item" data-medida={b.id} data-sem-dado={b.pct === null ? "true" : "false"} title={b.texto}>
          <span className="adm-fm__rot">
            {b.rotulo}
            {b.menorMelhor && <span className="adm-fm__dica"> (menor é melhor)</span>}
          </span>
          <span className="adm-fm__barra" aria-hidden="true">
            {b.pct !== null && <i style={{ width: `${b.pct}%` }} />}
          </span>
          <span className="adm-fm__val">{b.valor}</span>
        </li>
      ))}
    </ul>
  );
}

/** Legenda única da lista: o que cada medida diz e que não há nota única. */
export function LegendaDasMedidas() {
  return (
    <details className="adm-fontes__legenda adm-ajuda">
      <summary>Como ler as medidas</summary>
      <p>As cinco medidas cobrem os últimos 30 dias e valem cada uma por si: não existe nota única, e nenhuma é somada às outras. Medida sem dado aparece como “sem dado” (nunca como zero).</p>
      <ul>
        {MEDIDAS.map((m) => (
          <li key={m.id}>
            <strong>{m.rotulo}:</strong> {m.explicacao}
          </li>
        ))}
      </ul>
    </details>
  );
}
