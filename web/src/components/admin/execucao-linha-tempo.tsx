import { esperadoParaAtributo, medidoContraEsperado, ordenarEtapas, primeirasLinhas, rotuloEtapa, rotuloRegra, statusDaEtapa, type EtapaRun, type LinhaPublicacao } from "../../lib/admin/execucoes.ts";
import { dataBrasilia, horaBrasilia } from "../../lib/admin/tempo.ts";
import { Status } from "./status.tsx";

/** Log do run (só no detalhe do run, nunca nas listas): `error` e as primeiras ~20 linhas do traceback. */
export type LogDoRun = { error: string | null; traceback: string | null };

function TrechoDeLog({ log }: { log: LogDoRun }) {
  const tb = primeirasLinhas(log.traceback, 20);
  if (!log.error && !tb.trecho) return null;
  return (
    <details className="adm-ids adm-exec__log" data-log="run">
      <summary>Ver o trecho de log</summary>
      {log.error && <pre className="adm-codigo">{log.error}</pre>}
      {tb.trecho && (
        <>
          <pre className="adm-codigo">{tb.trecho}</pre>
          {tb.cortou && <p className="adm-ajuda">Mostrando as primeiras 20 linhas do traceback.</p>}
        </>
      )}
    </details>
  );
}

function Contagens({ e }: { e: EtapaRun }) {
  const temMedida = e.medido !== null || e.esperado_min !== null || e.esperado_max !== null;
  if (!temMedida) return null;
  return <p className="adm-exec__contagem">{medidoContraEsperado(e.medido, e.esperado_min, e.esperado_max)}</p>;
}

function Etapa({ e, log }: { e: EtapaRun; log: LogDoRun | null }) {
  const st = statusDaEtapa(e.situacao);
  const reprovada = e.situacao === "reprovada";
  const atributos = {
    "data-etapa": e.etapa,
    "data-situacao": e.situacao,
    "data-regra": e.regra ?? "",
    "data-medido": e.medido ?? "",
    "data-esperado": esperadoParaAtributo(e.esperado_min, e.esperado_max),
  };
  const cabecalho = (
    <>
      <span className="adm-exec__etapa-nome">{rotuloEtapa(e.etapa)}</span> <Status tom={st.tom}>{st.texto}</Status>
      <span className="adm-ajuda adm-exec__hora"> às {horaBrasilia(e.criado_em)}</span>
    </>
  );
  const miolo = (
    <>
      {e.regra && (
        <p className="adm-exec__regra">
          Regra: <strong>{rotuloRegra(e.regra)}</strong>
        </p>
      )}
      <Contagens e={e} />
      {e.motivo && <p>{e.motivo}</p>}
    </>
  );
  return (
    <li className="adm-exec__etapa" {...atributos}>
      {reprovada ? (
        <details open className="adm-exec__etapa-det">
          <summary>{cabecalho}</summary>
          <div className="adm-exec__etapa-corpo">
            {miolo}
            {log && <TrechoDeLog log={log} />}
          </div>
        </details>
      ) : (
        <div className="adm-exec__etapa-linha">
          <p className="adm-exec__etapa-cab">{cabecalho}</p>
          {(e.regra || e.motivo || e.medido !== null) && <div className="adm-exec__etapa-corpo">{miolo}</div>}
        </div>
      )}
    </li>
  );
}

/**
 * Linha do tempo das etapas de um run (col_etapas), na ordem canônica: extrair, receber, validar contrato, normalizar, portão de carga, carregar, derivar.
 * Etapa REPROVADA abre expandida (<details open>) com a regra, o medido contra o esperado e, se `log` vier, o trecho de log (fechado). Sem etapas: texto honesto.
 * `publicacao` (opcional): a publicação mais próxima no tempo, mostrada como o passo final "publicar". Ela NÃO é etapa do run (vem de col_publicacoes, que não guarda o run): a ligação é por tempo.
 */
export function LinhaDoTempo({ etapas, log = null, publicacao = null }: { etapas: readonly EtapaRun[]; log?: LogDoRun | null; publicacao?: LinhaPublicacao | null }) {
  if (etapas.length === 0) {
    return (
      <p className="adm-exec__sem-etapas" data-estado="sem_etapas">
        Este run não registrou etapas (anterior ao portão). O resultado dele está no Resumo.
      </p>
    );
  }
  const ordenadas = ordenarEtapas(etapas);
  const temReprovada = ordenadas.some((e) => e.situacao === "reprovada");
  return (
    <>
      <ol className="adm-exec__tempo" aria-label="Etapas do run, na ordem em que acontecem">
        {ordenadas.map((e) => (
          <Etapa key={e.id} e={e} log={e.situacao === "reprovada" ? log : null} />
        ))}
        {publicacao && (
          <li className="adm-exec__etapa" data-etapa="publicar" data-situacao={publicacao.revalidou ? "ok" : "reprovada"}>
            <div className="adm-exec__etapa-linha">
              <p className="adm-exec__etapa-cab">
                <span className="adm-exec__etapa-nome">{rotuloEtapa("publicar")}</span> <Status tom={publicacao.revalidou ? "sucesso" : "alerta"}>{publicacao.revalidou ? "publicada" : "publicação retida"}</Status>
                <span className="adm-ajuda adm-exec__hora"> em {dataBrasilia(publicacao.criado_em)}</span>
              </p>
              <div className="adm-exec__etapa-corpo">
                <p>
                  {publicacao.invariantes_quebradas === 0 ? "Nenhuma invariante quebrada." : `${publicacao.invariantes_quebradas} ${publicacao.invariantes_quebradas === 1 ? "invariante quebrada" : "invariantes quebradas"}.`} Origem: {publicacao.origem}.
                </p>
                <p className="adm-ajuda">Ligada a este run pela proximidade no tempo: a tabela de publicações não guarda o run.</p>
              </div>
            </div>
          </li>
        )}
      </ol>
      {!temReprovada && log && (log.error || log.traceback) && <TrechoDeLog log={log} />}
    </>
  );
}
