import Link from "next/link";
import { dataComRelativo } from "../../lib/admin/tempo.ts";
import { NAO_CLASSIFICADO, ROTULO_TERRITORIO, textoDoDelta, textoFaixaVolume, textoPolitica, textoTabela, type ConjuntoFonte } from "../../lib/admin/fontes.ts";
import { EstadoVazio } from "./estado-vazio.tsx";

// Aba Conjuntos: o que a fonte alimenta. tabela de destino, política de ausentes e faixa de volume ainda não foram classificados em todos os conjuntos (cadastro, D338.F1/F4):
// campo nulo aparece como "não classificado" (texto), nunca vazio nem zero. O último delta vem de col_deltas, pelo run mais recente do conjunto.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ConjuntosDaFonte({ conjuntos, agora }: { conjuntos: readonly ConjuntoFonte[]; agora: string | null }) {
  if (conjuntos.length === 0) return <EstadoVazio titulo="Nenhum conjunto cadastrado" texto="Esta fonte ainda não alimenta nenhum conjunto no cadastro (etl/cadastro/conjuntos.toml)." />;
  const faltam = conjuntos.filter((c) => c.tabela_destino === null || c.politica_ausentes === null || c.faixa_volume === null).length;
  return (
    <div className="adm-fontes__painel" data-aba-painel="conjuntos">
      <section aria-labelledby="adm-fc-t">
        <h2 id="adm-fc-t">Conjuntos que a fonte alimenta</h2>
        {faltam > 0 && (
          <p className="adm-ajuda" data-aviso="nao-classificado">
            {faltam === 1 ? "1 conjunto tem" : `${faltam} conjuntos têm`} campo “{NAO_CLASSIFICADO}”: a classificação (tabela de destino, política de ausentes e faixa de volume) ainda não foi feita no cadastro.
          </p>
        )}
        <div className="adm-rolagem" tabIndex={0} role="region" aria-label="Conjuntos da fonte (role para o lado em tela pequena)">
          <table className="adm-fontes__tabela">
            <caption className="adm-sr">Conjuntos da fonte</caption>
            <thead>
              <tr>
                <th scope="col">Conjunto (padrão do dataset)</th>
                <th scope="col">Território</th>
                <th scope="col">Incremental</th>
                <th scope="col">Tabela de destino</th>
                <th scope="col">Política de ausentes</th>
                <th scope="col">Faixa de volume</th>
                <th scope="col">Último delta</th>
              </tr>
            </thead>
            <tbody>
              {conjuntos.map((c) => (
                <tr key={c.dataset} data-conjunto={c.dataset}>
                  <th scope="row">
                    <code className="adm-fontes__mono">{c.dataset}</code>
                  </th>
                  <td>{ROTULO_TERRITORIO[c.territorio] ?? c.territorio}</td>
                  <td>{c.incremental ? "sim" : "não"}</td>
                  <td data-campo="tabela-destino">{textoTabela(c.tabela_destino) === NAO_CLASSIFICADO ? <span className="adm-ajuda">{NAO_CLASSIFICADO}</span> : <code className="adm-fontes__mono">{c.tabela_destino}</code>}</td>
                  <td data-campo="politica-ausentes">{c.politica_ausentes === null ? <span className="adm-ajuda">{NAO_CLASSIFICADO}</span> : textoPolitica(c.politica_ausentes)}</td>
                  <td data-campo="faixa-volume">{c.faixa_volume === null ? <span className="adm-ajuda">{NAO_CLASSIFICADO}</span> : textoFaixaVolume(c.faixa_volume)}</td>
                  <td data-campo="ultimo-delta">
                    {c.apagadas === null ? (
                      <span className="adm-ajuda">sem delta registrado</span>
                    ) : (
                      <>
                        {textoDoDelta(c)}
                        <span className="adm-ajuda adm-fontes__sub">{dataComRelativo(c.delta_em, agora)}</span>
                        {c.run_id && UUID.test(c.run_id) && <Link href={`/admin/execucoes/run/${c.run_id.toLowerCase()}?aba=delta`}>Ver o delta do run</Link>}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
