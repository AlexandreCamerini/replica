import Link from "next/link";
import { BlocoVazio, Selo } from "./blocos.tsx";
import { DialogoColetar } from "./dialogo-coletar.tsx";
import { estadoDaRodada } from "../../lib/admin/estado-tela.ts";
import { modoDaRodada, statusDaRodada } from "../../lib/admin/rotulos.ts";
import { dataComRelativo } from "../../lib/admin/tempo.ts";

// Miolo da lista de execuções (antes em /admin/rodadas; agora só em /admin/execucoes). Server Component. Recebe as linhas de `rodadas()` (consultas.ts) já lidas.
const NOME_ESTADO = { rodada_em_andamento: "Em andamento", rodada_interrompida: "Interrompida", rodada_concluida: "Concluída" } as const;

export function ListaExecucoes({ lista, agora }: { lista: readonly Record<string, unknown>[]; agora: Date }) {
  return (
    <>
      <section className="adm-bloco" aria-labelledby="adm-abrir-t">
        <h2 id="adm-abrir-t">Abrir execução</h2>
        <p className="adm-ajuda">Escolha o coletor do catálogo. A tela só oferece os modos e os escopos que ele suporta e pede confirmação quando o escopo é nacional ou o coletor apaga ausentes.</p>
        <DialogoColetar rotuloBotao="Coletar agora" />
      </section>
      {lista.length === 0 ? (
        <BlocoVazio comFormulario={false} />
      ) : (
        <div className="adm-rolagem" tabIndex={0} role="region" aria-label="Execuções (role para o lado em tela pequena)">
          <table className="adm-tabela">
            <caption className="adm-sr">Execuções de coleta, da mais recente para a mais antiga</caption>
            <thead>
              <tr>
                <th scope="col">Coletor</th>
                <th scope="col">Modo</th>
                <th scope="col">Situação</th>
                <th scope="col">Iniciada</th>
                <th scope="col">Finalizada</th>
                <th scope="col" className="adm-num">
                  Tentativas
                </th>
              </tr>
            </thead>
            <tbody>
              {lista.map((r) => {
                const estado = estadoDaRodada(r.status as string);
                return (
                  <tr key={String(r.id)} data-estado={estado}>
                    <th scope="row">
                      <Link href={`/admin/rodadas/${r.id}`}>{String(r.coletor)}</Link>
                      {r.so_pendencias === true && <span className="adm-ajuda adm-bloco-linha">só pendências</span>}
                    </th>
                    <td>{modoDaRodada(String(r.modo))}</td>
                    <td>
                      <Selo>{NOME_ESTADO[estado]}</Selo> <span className="adm-ajuda">{statusDaRodada(String(r.status))}</span>
                    </td>
                    <td>{dataComRelativo(r.iniciada_em, agora)}</td>
                    <td>{r.finalizada_em ? dataComRelativo(r.finalizada_em, agora) : "ainda não"}</td>
                    <td className="adm-num">{String(r.tentativas)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
