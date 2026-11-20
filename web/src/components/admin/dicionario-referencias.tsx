import { dataIsoParaBr, ROTULO_SITUACAO_FILTRO, rotuloRef, situacaoRef, SITUACOES_REF, TABELAS_REF } from "../../lib/admin/dicionario.ts";
import type { AlertaReferencia, DadosReferencias, LinhaReferencia } from "../../lib/admin/consultas-dicionario.ts";
import { dataBrasilia } from "../../lib/admin/tempo.ts";
import { IdCopiavel } from "./id-copiavel.tsx";
import { Status } from "./status.tsx";
import { TabelaConsole } from "./tabela-console.tsx";

// Aba Referências (D338 F5b): dados de `ref_*` (pela vista cad_referencias, migração 0190) e alertas abertos de adm_alertas_referencia. Só leitura.
// A evidência é TEXTO copiável em mono (IdCopiavel), nunca <a href>: o console não linka recurso remoto. Ordem fixa: vencidas, depois por validade.

const CAMINHO = "/admin/dicionario";
type Params = Readonly<Record<string, string | readonly string[] | undefined>>;

const OPCOES_TABELA = TABELAS_REF.map((t) => ({ valor: t, rotulo: rotuloRef(t) }));
const OPCOES_SITUACAO = SITUACOES_REF.map((s) => ({ valor: s, rotulo: ROTULO_SITUACAO_FILTRO[s] }));

function Alertas({ alertas }: { alertas: AlertaReferencia[] }) {
  return (
    <section className="adm-dic__alertas" aria-labelledby="dic-alertas" data-bloco="alertas-referencia" data-total={alertas.length}>
      <h2 id="dic-alertas">Alertas de referência abertos</h2>
      {alertas.length === 0 ? (
        <p>Nenhum alerta aberto: o check não registrou referência vencida.</p>
      ) : (
        <div className="adm-dic__rolagem" role="region" aria-label="Alertas de referência (role para o lado em tela pequena)" tabIndex={0}>
          <table className="adm-dic__tabela">
            <caption>Alertas abertos, do que venceu há mais tempo para o mais recente</caption>
            <thead>
              <tr>
                <th scope="col">Tabela</th>
                <th scope="col">Chave</th>
                <th scope="col">Motivo</th>
                <th scope="col">Válido até</th>
                <th scope="col">Aberto em</th>
              </tr>
            </thead>
            <tbody>
              {alertas.map((a) => (
                <tr key={`${a.tabela}-${a.chave}`} data-alerta={`${a.tabela}:${a.chave}`}>
                  <th scope="row">
                    {rotuloRef(a.tabela)} <code>{a.tabela}</code>
                  </th>
                  <td>
                    <code>{a.chave}</code>
                  </td>
                  <td className="adm-dic__regra">{a.motivo}</td>
                  <td>{dataIsoParaBr(a.validoAte)}</td>
                  <td>{dataBrasilia(a.abertoEm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function DicionarioReferencias({ dados, params }: { dados: DadosReferencias | null; params: Params }) {
  if (dados === null) {
    return (
      <div className="adm-dic__referencias" data-aba="referencias">
        <TabelaConsole<LinhaReferencia> caption="Referências" rotuloRegiao="Referências" caminho={CAMINHO} params={params} colunas={[{ id: "chave", titulo: "Chave", celula: (l) => l.chave }]} linhas={[]} chave={(l) => l.chave} estado="erro_leitura" />
      </div>
    );
  }
  const { resumo, linhas, alertas } = dados;
  return (
    <div className="adm-dic__referencias" data-aba="referencias">
      <p className="adm-dic__resumo-ref" data-vencidas={resumo.vencidas} data-vencem={resumo.vencem}>
        {resumo.vencidas > 0 ? <Status tom="erro">{resumo.vencidas === 1 ? "1 referência vencida" : `${resumo.vencidas} referências vencidas`}</Status> : <Status tom="sucesso">Nenhuma referência vencida</Status>}{" "}
        {resumo.vencem > 0 && <Status tom="alerta">{resumo.vencem === 1 ? "1 vence em até 30 dias" : `${resumo.vencem} vencem em até 30 dias`}</Status>}
      </p>
      <Alertas alertas={alertas} />
      <h2 className="adm-dic__titulo">Referências conferidas</h2>
      <TabelaConsole<LinhaReferencia>
        caption={`Referências, vencidas primeiro e depois pela validade (${linhas.length} ${linhas.length === 1 ? "linha" : "linhas"})`}
        rotuloRegiao="Referências (role para o lado em tela pequena)"
        caminho={CAMINHO}
        params={params}
        chave={(l) => `${l.tabela}|${l.chave}`}
        linhas={linhas}
        vazio={
          resumo.total === 0
            ? { titulo: "Nenhuma referência carregada", texto: "As tabelas de referência (ref_*) estão vazias neste banco. Rode o seed do ETL para carregá-las." }
            : { titulo: "Nenhuma referência neste filtro", texto: "Nenhuma referência atende ao filtro escolhido." }
        }
        estadoLinha={(l) => (l.vencida ? "vencida" : undefined)}
        colunas={[
          {
            id: "tabela",
            titulo: "Tabela",
            filtro: { tipo: "opcoes", opcoes: OPCOES_TABELA },
            celula: (l) => (
              <>
                <span>{rotuloRef(l.tabela)}</span> <code className="adm-dic__mono">{l.tabela}</code>
              </>
            ),
          },
          { id: "chave", titulo: "Chave", rotuloLinha: true, celula: (l) => <code className="adm-dic__mono">{l.chave}</code> },
          { id: "valor", titulo: "Valor", celula: (l) => l.valor },
          { id: "evidencia", titulo: "Evidência", celula: (l) => <IdCopiavel id={l.urlEvidencia} rotulo="endereço da evidência" curto={48} /> },
          { id: "conferido", titulo: "Conferido em", celula: (l) => dataIsoParaBr(l.conferidoEm) },
          { id: "validade", titulo: "Válido até", celula: (l) => dataIsoParaBr(l.validoAte) },
          {
            id: "situacao",
            titulo: "Situação",
            tipo: "status",
            filtro: { tipo: "opcoes", opcoes: OPCOES_SITUACAO },
            celula: (l) => {
              const s = situacaoRef(l.dias);
              return <Status tom={s.tom}>{s.texto}</Status>;
            },
          },
        ]}
      />
    </div>
  );
}
