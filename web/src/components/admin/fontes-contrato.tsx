import { dataBrasilia } from "../../lib/admin/tempo.ts";
import { camposDoContrato, transicaoDoEvento, type ContratoConjunto, type EventoFonte } from "../../lib/admin/fontes.ts";

// Aba Contrato: campos esperados na entrada de cada conjunto (cad_conjuntos.contrato_entrada) e a última mudança de layout detectada.
// A medida de conformidade está inerte por ora (D338.F4.d): nenhum processo grava ainda a etapa "validar contrato", então ela fica sem dado até a F1b/F3b produzir a etapa.

export function ContratoDaFonte({ contratos, layout }: { contratos: readonly ContratoConjunto[]; layout: EventoFonte | null }) {
  return (
    <div className="adm-fontes__painel" data-aba-painel="contrato">
      <section aria-labelledby="adm-fk-campos">
        <h2 id="adm-fk-campos">Campos esperados na entrada</h2>
        <p className="adm-ajuda">A medida de conformidade está inerte por ora: nada grava ainda a etapa “validar contrato” nas execuções, então ela aparece “sem dado” até essa etapa existir (limite D338.F4.d).</p>
        {contratos.length === 0 ? (
          <p className="adm-ajuda" data-estado="vazio">
            Esta fonte não tem conjunto cadastrado.
          </p>
        ) : (
          <ul className="adm-lista" data-bloco="contratos">
            {contratos.map((c) => {
              const campos = camposDoContrato(c.contrato);
              return (
                <li key={c.dataset} data-conjunto={c.dataset}>
                  <h3>
                    <code className="adm-fontes__mono">{c.dataset}</code>
                  </h3>
                  {campos.length === 0 ? (
                    <p className="adm-ajuda" data-campo="sem-contrato">
                      sem contrato declarado
                    </p>
                  ) : (
                    <table className="adm-fontes__tabela">
                      <caption className="adm-sr">Campos esperados em {c.dataset}</caption>
                      <thead>
                        <tr>
                          <th scope="col">Campo</th>
                          <th scope="col">Esperado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {campos.map((k) => (
                          <tr key={k.nome}>
                            <th scope="row">
                              <code className="adm-fontes__mono">{k.nome}</code>
                            </th>
                            <td>{k.descricao}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="adm-fk-layout">
        <h2 id="adm-fk-layout">Última mudança de layout</h2>
        {layout === null ? (
          <p data-campo="sem-layout">nenhuma mudança de layout detectada</p>
        ) : (
          <p data-campo="layout">
            {dataBrasilia(layout.em)}: {transicaoDoEvento(layout)}
            {layout.detalhe ? `. ${layout.detalhe}` : ""}
          </p>
        )}
      </section>
    </div>
  );
}
