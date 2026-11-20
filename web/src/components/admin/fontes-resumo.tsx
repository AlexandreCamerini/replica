import type { ReactNode } from "react";
import { dataBrasilia, dataComRelativo } from "../../lib/admin/tempo.ts";
import { ESTADOS_FONTE, rotuloAcesso, rotuloEvento, rotuloNivel, textoSla, transicaoDoEvento, type EventoFonte, type FichaFonte } from "../../lib/admin/fontes.ts";
import { IdCopiavel } from "./id-copiavel.tsx";
import { Status, StatusDe } from "./status.tsx";

// Aba Resumo da ficha: estado (com SLA vencida calculada na hora), histórico de estado, dados do cadastro e os coletores que usam a fonte.
// A URL aparece como TEXTO (o console não carrega nem linka recurso remoto), copiável.

export function ResumoDaFonte({ f, eventos, coletores, acoes }: { f: FichaFonte; eventos: readonly EventoFonte[]; coletores: readonly { id: string; rotulo: string }[]; acoes?: ReactNode }) {
  const estadoConhecido = (ESTADOS_FONTE as readonly string[]).includes(f.estado);
  return (
    <div className="adm-fontes__painel" data-aba-painel="resumo">
      <section aria-labelledby="adm-fr-estado">
        <h2 id="adm-fr-estado">Estado e prazo</h2>
        <dl className="adm-resumo">
          <div>
            <dt className="lbl">Estado</dt>
            <dd data-campo="estado">
              <span className="adm-fontes__estado">
                <StatusDe tipo="fonte" valor={f.estado} />
                {f.sla_vencida && <Status tom="alerta">SLA vencida</Status>}
              </span>
              {!estadoConhecido && <span className="adm-ajuda"> (estado fora da lista conhecida)</span>}
              {f.estado_em && <span className="adm-ajuda adm-fontes__sub">desde {dataComRelativo(f.estado_em, f.agora)}</span>}
            </dd>
          </div>
          <div>
            <dt className="lbl">Última leitura boa</dt>
            <dd data-campo="ultima-leitura">{f.ultima_boa ? dataComRelativo(f.ultima_boa, f.agora) : "nenhuma leitura boa registrada"}</dd>
          </div>
          <div>
            <dt className="lbl">Próxima prevista</dt>
            <dd data-campo="proxima">{f.proxima_prevista ? dataComRelativo(f.proxima_prevista, f.agora) : f.sla_horas === null ? "sem SLA: não há prazo a medir" : "sem leitura boa: não há prazo a medir"}</dd>
          </div>
          <div>
            <dt className="lbl">SLA vigente</dt>
            <dd data-campo="sla">
              {textoSla(f.sla_horas)}
              {f.sla_efetivo !== null && f.sla_efetivo !== f.sla_declarado && <span className="adm-ajuda adm-fontes__sub">ajustado por pedido; o declarado no cadastro é {textoSla(f.sla_declarado)}</span>}
              {(f.sla_efetivo === null || f.sla_efetivo === f.sla_declarado) && <span className="adm-ajuda adm-fontes__sub">declarado no cadastro</span>}
            </dd>
          </div>
          <div>
            <dt className="lbl">Responsável</dt>
            <dd data-campo="responsavel">{f.responsavel ?? "nenhum responsável definido"}</dd>
          </div>
          <div>
            <dt className="lbl">Anotação</dt>
            <dd data-campo="anotacao">{f.anotacao ?? "nenhuma anotação"}</dd>
          </div>
        </dl>
      </section>

      {acoes}

      <section aria-labelledby="adm-fr-hist">
        <h2 id="adm-fr-hist">Histórico de estado</h2>
        {eventos.length === 0 ? (
          <p className="adm-ajuda" data-estado="vazio">
            Nenhum evento registrado para esta fonte.
          </p>
        ) : (
          <ol className="adm-fontes__linha" aria-label="Eventos da fonte, do mais recente ao mais antigo">
            {eventos.map((e) => (
              <li key={e.id} data-tipo={e.tipo}>
                <strong>{rotuloEvento(e.tipo)}</strong>
                <span>{transicaoDoEvento(e)}</span>
                {e.detalhe && (
                  <span className="adm-fontes__motivo">
                    {e.tipo === "estado" ? "Motivo: " : "Detalhe: "}
                    {e.detalhe}
                  </span>
                )}
                <span className="adm-ajuda">{dataBrasilia(e.em)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="adm-fr-cad">
        <h2 id="adm-fr-cad">Cadastro</h2>
        <dl className="adm-resumo">
          <div>
            <dt className="lbl">Órgão</dt>
            <dd>
              {f.orgao_nome}
              <span className="adm-ajuda adm-fontes__sub">{f.orgao_descricao}</span>
            </dd>
          </div>
          <div>
            <dt className="lbl">Endereço</dt>
            <dd data-campo="url">
              <IdCopiavel id={f.url_padrao} rotulo="endereço da fonte" curto={400} />
              <span className="adm-ajuda adm-fontes__sub">Texto, não link: esta central não abre endereço externo.</span>
            </dd>
          </div>
          <div>
            <dt className="lbl">Licença</dt>
            <dd data-campo="licenca">{f.licenca ?? "licença não registrada"}</dd>
          </div>
          <div>
            <dt className="lbl">Acesso</dt>
            <dd>{rotuloAcesso(f.acesso)}</dd>
          </div>
          <div>
            <dt className="lbl">Formato</dt>
            <dd>{f.formato ?? "não informado"}</dd>
          </div>
          <div>
            <dt className="lbl">Nível de confiança</dt>
            <dd data-campo="nivel">{rotuloNivel(f.nivel_confianca)}</dd>
          </div>
          <div>
            <dt className="lbl">Exige chave</dt>
            <dd data-campo="exige-chave">{f.exige_chave ? <>sim, variável de ambiente <code className="adm-fontes__mono">{f.exige_chave}</code> (só o nome; o valor nunca aparece aqui)</> : "não"}</dd>
          </div>
          <div>
            <dt className="lbl">Cadência</dt>
            <dd>{f.cadencia ?? "não informada"}</dd>
          </div>
          {f.traz && (
            <div>
              <dt className="lbl">O que traz</dt>
              <dd>{f.traz}</dd>
            </div>
          )}
        </dl>
      </section>

      <section aria-labelledby="adm-fr-col">
        <h2 id="adm-fr-col">Coletores que usam esta fonte</h2>
        {coletores.length === 0 ? (
          <p className="adm-ajuda" data-estado="vazio">
            Nenhum coletor do catálogo usa esta fonte: ela é manual ou entra por outro caminho.
          </p>
        ) : (
          <ul className="adm-lista" data-bloco="coletores">
            {coletores.map((c) => (
              <li key={c.id}>
                {c.rotulo} <code className="adm-fontes__mono">{c.id}</code>
              </li>
            ))}
          </ul>
        )}
        <p className="adm-ajuda">A ligação coletor-fonte vem do catálogo de coletores (campo de fontes de cada coletor), não de uma dedução pelo nome do conjunto.</p>
      </section>
    </div>
  );
}
