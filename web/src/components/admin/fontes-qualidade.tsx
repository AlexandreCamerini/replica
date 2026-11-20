import { dataBrasilia } from "../../lib/admin/tempo.ts";
import { MEDIDAS, type BloqueioFonte, type DiaDeRuns, type MedidasFonte, type QualidadeFonte } from "../../lib/admin/fontes.ts";
import { EtapaDeFalha, LinkVerORun } from "./fontes-execucoes.tsx";
import { MedidasDaFonte } from "./fontes-medidas.tsx";

// Aba Qualidade. A view de medidas só dá o valor ATUAL (janela de 30 dias); a série é a contagem diária de runs por situação, reconstruída dos runs (nada inventado).
// Runs bloqueados do período aparecem COM o motivo do portão (regra, medido, esperado e motivo), visíveis sem abrir nada.

const dia = (iso: string): string => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const nZero = (n: number): { children: string; "data-zero": "true" | "false" } => ({ children: String(n), "data-zero": n === 0 ? "true" : "false" });

export function QualidadeDaFonte({ medidas, q }: { medidas: MedidasFonte; q: Pick<QualidadeFonte, "serie" | "bloqueados"> }) {
  const serie: readonly DiaDeRuns[] = q.serie;
  const bloqueados: readonly BloqueioFonte[] = q.bloqueados;
  const total = serie.reduce((s, d) => s + d.succeeded + d.skipped_unchanged + d.partial + d.failed + d.bloqueado, 0);
  return (
    <div className="adm-fontes__painel" data-aba-painel="qualidade">
      <section aria-labelledby="adm-fq-med">
        <h2 id="adm-fq-med">As cinco medidas (últimos 30 dias)</h2>
        <MedidasDaFonte medidas={medidas} grande />
        <ul className="adm-lista adm-ajuda" data-bloco="explicacao-medidas">
          {MEDIDAS.map((m) => (
            <li key={m.id}>
              <strong>{m.rotulo}:</strong> {m.explicacao}
            </li>
          ))}
        </ul>
        <p className="adm-ajuda">Não existe nota única: cada medida vale por si e nada é somado. A nota é calculada pelo sistema e nunca é editada.</p>
      </section>

      <section aria-labelledby="adm-fq-bloq">
        <h2 id="adm-fq-bloq">Execuções bloqueadas pelo portão (30 dias)</h2>
        {bloqueados.length === 0 ? (
          <p className="adm-ajuda" data-estado="vazio">
            Nenhuma execução bloqueada nos últimos 30 dias.
          </p>
        ) : (
          <ul className="adm-lista" data-bloco="bloqueados">
            {bloqueados.map((b) => (
              <li key={b.id} className="adm-fontes__bloqueio" data-run={b.id}>
                <p>
                  <strong>
                    <code className="adm-fontes__mono">{b.dataset}</code>
                  </strong>{" "}
                  em {dataBrasilia(b.started_at)}
                </p>
                {b.falha ? <EtapaDeFalha falha={b.falha} /> : <p className="adm-ajuda">O run foi bloqueado, mas nenhuma etapa reprovada foi registrada.</p>}
                <p>
                  <LinkVerORun id={b.id} />
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="adm-fq-serie">
        <h2 id="adm-fq-serie">Execuções por dia, por situação</h2>
        <p className="adm-ajuda">Série diária reconstruída dos runs (a view de medidas só guarda o valor atual). Dia de Brasília; execuções em andamento ficam fora. {total === 0 ? "Nenhuma execução nos últimos 30 dias: a série fica toda em zero e as medidas ficam sem dado." : ""}</p>
        <div className="adm-rolagem" tabIndex={0} role="region" aria-label="Série diária de execuções (role para o lado em tela pequena)">
          <table className="adm-fontes__tabela" data-bloco="serie-diaria">
            <caption className="adm-sr">Execuções por dia e situação, últimos 30 dias</caption>
            <thead>
              <tr>
                <th scope="col">Dia</th>
                <th scope="col" className="adm-fontes__num">
                  Concluídas
                </th>
                <th scope="col" className="adm-fontes__num">
                  Puladas
                </th>
                <th scope="col" className="adm-fontes__num">
                  Parciais
                </th>
                <th scope="col" className="adm-fontes__num">
                  Falharam
                </th>
                <th scope="col" className="adm-fontes__num">
                  Bloqueadas
                </th>
              </tr>
            </thead>
            <tbody>
              {serie.map((d) => (
                <tr key={d.dia}>
                  <th scope="row">{dia(d.dia)}</th>
                  <td className="adm-fontes__num" {...nZero(d.succeeded)} />
                  <td className="adm-fontes__num" {...nZero(d.skipped_unchanged)} />
                  <td className="adm-fontes__num" {...nZero(d.partial)} />
                  <td className="adm-fontes__num" {...nZero(d.failed)} />
                  <td className="adm-fontes__num" {...nZero(d.bloqueado)} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
