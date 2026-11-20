import Link from "next/link";
import { dataBrasilia } from "../../lib/admin/tempo.ts";
import { contagem, duracaoDeMs, rotuloEtapa, statusDoRun, textoDoPortao, type FalhaDeEtapa, type RunFonte } from "../../lib/admin/fontes.ts";
import { EstadoVazio } from "./estado-vazio.tsx";
import { Status } from "./status.tsx";

// Situação de um run do ETL (ingest_runs.status) com cor + ícone + texto, em PT-BR.
export function StatusDoRun({ status }: { status: string }) {
  const s = statusDoRun(status);
  return <Status tom={s.tom}>{s.texto}</Status>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Link "Ver o run" (segundo clique do critério de aceite). Id que não é uuid: nada de link. */
export function LinkVerORun({ id }: { id: string }) {
  if (!UUID.test(id)) return null;
  return (
    <Link href={`/admin/execucoes/run/${id.toLowerCase()}`} data-link="ver-o-run">
      Ver o run
    </Link>
  );
}

/** Etapa de falha inline: etapa, regra do portão, medido contra esperado e motivo; sem abrir log. */
export function EtapaDeFalha({ falha }: { falha: FalhaDeEtapa }) {
  return (
    <span className="adm-fontes__etapa" data-etapa-falha={falha.etapa}>
      <strong>{rotuloEtapa(falha.etapa)}</strong>
      <span>{falha.motivo ?? "sem motivo registrado"}</span>
      {(falha.regra !== null || falha.medido !== null || falha.min !== null || falha.max !== null) && <span className="adm-ajuda">{textoDoPortao(falha)}</span>}
    </span>
  );
}

// Aba Execuções: os últimos runs desta fonte (o dataset de cada run casa um conjunto da fonte, o mesmo caminho das medidas). A etapa de falha já vem na linha:
// do alerta da Visão geral até a causa são dois cliques (a ficha nesta aba, depois "Ver o run").
export function ExecucoesDaFonte({ runs }: { runs: readonly RunFonte[] }) {
  if (runs.length === 0) return <EstadoVazio titulo="Nenhuma execução desta fonte" texto="Nenhum run do ETL casa com os conjuntos desta fonte. Peça a primeira coleta pelo botão Coletar agora, nas ações da ficha." />;
  return (
    <div className="adm-fontes__painel" data-aba-painel="execucoes">
      <section aria-labelledby="adm-fe-t">
        <h2 id="adm-fe-t">Últimas execuções</h2>
        <p className="adm-ajuda">{runs.length === 1 ? "1 execução" : `${runs.length} execuções`}, da mais recente para a mais antiga (no máximo 50).</p>
        <div className="adm-rolagem" tabIndex={0} role="region" aria-label="Execuções da fonte (role para o lado em tela pequena)">
          <table className="adm-fontes__tabela">
            <caption className="adm-sr">Execuções da fonte</caption>
            <thead>
              <tr>
                <th scope="col">Conjunto</th>
                <th scope="col">Situação</th>
                <th scope="col">Início</th>
                <th scope="col">Duração</th>
                <th scope="col" className="adm-fontes__num">
                  Linhas lidas
                </th>
                <th scope="col" className="adm-fontes__num">
                  Gravadas
                </th>
                <th scope="col" className="adm-fontes__num">
                  Rejeitadas
                </th>
                <th scope="col">Etapa de falha</th>
                <th scope="col">Run</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} data-run={r.id} data-situacao={r.status}>
                  <th scope="row">
                    <code className="adm-fontes__mono">{r.dataset}</code>
                    {r.conjunto && r.conjunto !== r.dataset && <span className="adm-ajuda adm-fontes__sub">conjunto {r.conjunto}</span>}
                  </th>
                  <td>
                    <StatusDoRun status={r.status} />
                  </td>
                  <td>{dataBrasilia(r.started_at)}</td>
                  <td>{r.status === "running" ? "em andamento" : duracaoDeMs(r.duration_ms)}</td>
                  <td className="adm-fontes__num">{contagem(r.rows_read)}</td>
                  <td className="adm-fontes__num">{contagem(r.rows_upserted)}</td>
                  <td className="adm-fontes__num">{contagem(r.rows_rejected)}</td>
                  <td data-campo="etapa-falha">{r.falha ? <EtapaDeFalha falha={r.falha} /> : <span className="adm-ajuda">nenhuma etapa reprovada</span>}</td>
                  <td>
                    <LinkVerORun id={r.id} />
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
