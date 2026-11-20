import Link from "next/link";
import { AtualizarEnquantoAtiva } from "./atividade-acoes.tsx";
import { NavAbas } from "./execucao-abas.tsx";
import { DialogoColetar } from "./dialogo-coletar.tsx";
import { IdCopiavel } from "./id-copiavel.tsx";
import { LinkFonte } from "./link-fonte.tsx";
import { Status, StatusDe } from "./status.tsx";
import { TabelaConsole } from "./tabela-console.tsx";
import { nomeDoColetor } from "../../lib/admin/coletar-agora.ts";
import { estadoDaRodada } from "../../lib/admin/estado-tela.ts";
import { PERIODOS } from "../../lib/admin/atividade.ts";
import {
  duracaoDeMs,
  esperadoParaAtributo,
  inteiro,
  publicacaoRetida,
  resumoDaEtapa,
  ROTULO_SITUACAO_COLETA,
  ROTULO_STATUS_RUN,
  SITUACOES_COLETA,
  SITUACOES_PUBLICACAO,
  statusDaEtapa,
  statusDoRun,
  STATUS_RUN,
  textoDeDelta,
  TEXTO_RETENCAO,
  VISOES,
  type EtapaChave,
  type LinhaColeta,
  type LinhaPublicacao,
  type LinhaRun,
  type PaginaDe,
  type VisaoExecucoes,
} from "../../lib/admin/execucoes.ts";
import { descreverRecorte } from "../../lib/admin/rotulos.ts";
import { dataBrasilia } from "../../lib/admin/tempo.ts";
import type { ParamsUrl } from "../../lib/admin/tabela-url.ts";

// Miolo da tela Execuções (spec §3.3): botão "Coletar agora", três visões por ?visao= e a tabela da visão escolhida. Server Component. Recebe as páginas já lidas (consultas-execucoes.ts).
// Em cada visão a coluna "Etapa atual ou de falha" já traz a regra e o medido contra o esperado, com data-etapa, data-regra, data-medido e data-esperado (estáveis para as specs).

const OPCOES_SITUACAO_COLETA = SITUACOES_COLETA.map((s) => ({ valor: s, rotulo: ROTULO_SITUACAO_COLETA[s] }));
const OPCOES_STATUS_RUN = STATUS_RUN.map((s) => ({ valor: s, rotulo: ROTULO_STATUS_RUN[s] }));
const OPCOES_PUBLICACAO = SITUACOES_PUBLICACAO.map((s) => ({ valor: s, rotulo: s === "retida" ? "Retida" : "Liberada" }));
const OPCOES_PERIODO = PERIODOS.map((p) => ({ valor: p.valor, rotulo: p.rotulo }));

export type DadosDaLista =
  | { visao: "coletas"; pagina: PaginaDe<LinhaColeta> | null }
  | { visao: "runs"; pagina: PaginaDe<LinhaRun> | null }
  | { visao: "publicacoes"; pagina: PaginaDe<LinhaPublicacao> | null };

export function EtapaCurta({ e }: { e: EtapaChave | null }) {
  const r = resumoDaEtapa(e);
  if (!e || !r) return <span className="adm-ajuda">sem etapas registradas</span>;
  const st = statusDaEtapa(e.situacao);
  return (
    <span className="adm-exec__etapa-curta" data-etapa={e.etapa} data-situacao={e.situacao} data-regra={e.regra ?? ""} data-medido={e.medido ?? ""} data-esperado={esperadoParaAtributo(e.esperado_min, e.esperado_max)}>
      <Status tom={st.tom}>{r.titulo}</Status>
      {r.detalhe && <span className="adm-exec__regra-curta">{r.detalhe}</span>}
    </span>
  );
}

function Linhas({ entrada, saida, rejeitadas }: { entrada: number | null; saida: number | null; rejeitadas: number | null }) {
  return (
    <span className="adm-exec__linhas">
      <span>entrada {inteiro(entrada)}</span>
      <span>saída {inteiro(saida)}</span>
      <span>rejeitadas {inteiro(rejeitadas)}</span>
    </span>
  );
}

const hrefVisao = (v: VisaoExecucoes): string => (v === "coletas" ? "/admin/execucoes" : `/admin/execucoes?visao=${v}`);

export function ListaExecucoes({ dados, params }: { dados: DadosDaLista; params: ParamsUrl }) {
  const erro = dados.pagina === null;
  const caminho = "/admin/execucoes";
  const abas = VISOES.map((v) => ({ id: v.id, rotulo: v.rotulo, href: hrefVisao(v.id) }));
  const ativa = dados.visao === "coletas" && (dados.pagina?.linhas.some((l) => l.status === "aberta" || l.status === "em_andamento") ?? false);

  return (
    <>
      <section className="adm-bloco" aria-labelledby="adm-abrir-t">
        <h2 id="adm-abrir-t">Abrir execução</h2>
        <p className="adm-ajuda">Escolha o coletor do catálogo. A tela só oferece os modos e os escopos que ele suporta e pede confirmação quando o escopo é nacional ou o coletor apaga ausentes.</p>
        <DialogoColetar rotuloBotao="Coletar agora" />
      </section>
      <NavAbas rotulo="Visões das execuções" itens={abas} atual={dados.visao} />
      {dados.visao === "coletas" && (
        <div data-visao="coletas">
          <AtualizarEnquantoAtiva ativa={ativa} />
          <p className="adm-ajuda">Cada linha é uma execução pedida por esta central ou pela linha de comando. As contagens e a etapa vêm dos runs do ETL ligados a ela; execução em andamento só mostra etapa e contagens quando o run fecha.</p>
          <TabelaConsole<LinhaColeta>
            caption="Execuções pedidas, da mais recente para a mais antiga"
            rotuloRegiao="Execuções (role para o lado em tela pequena)"
            caminho={caminho}
            params={params}
            chave={(l) => l.id}
            linhas={dados.pagina?.linhas ?? []}
            estado={erro ? "erro_leitura" : "ok"}
            vazio={{ titulo: "Nenhuma execução ainda", texto: "Quando alguém pedir uma coleta, a execução aparece aqui. Peça a primeira com o botão Coletar agora, acima.", acao: { rotulo: "Ver a atividade recente", href: "/admin/atividade" } }}
            paginacao={{ cursorAnterior: null, cursorProxima: dados.pagina?.cursorProxima ?? null }}
            estadoLinha={(l) => (l.n_bloqueados > 0 ? "execucao_bloqueada" : estadoDaRodada(l.status))}
            colunas={[
              {
                id: "coletor",
                titulo: "Coletor",
                rotuloLinha: true,
                filtro: { tipo: "texto" },
                celula: (l) => (
                  <>
                    <Link href={`/admin/rodadas/${l.id}`}>{nomeDoColetor({ id: l.coletor, rotulo: l.coletor })}</Link>
                    <span className="adm-bloco-linha">
                      <IdCopiavel id={l.coletor} rotulo="id do coletor" curto={40} />
                    </span>
                  </>
                ),
              },
              { id: "escopo", titulo: "Escopo", celula: (l) => `${descreverRecorte(l.recorte)}${l.so_pendencias ? " (só pendências)" : ""}` },
              {
                id: "situacao",
                titulo: "Situação",
                tipo: "status",
                filtro: { tipo: "opcoes", opcoes: OPCOES_SITUACAO_COLETA },
                celula: (l) => (
                  <span className="adm-exec__situacoes">
                    <StatusDe tipo="execucao" valor={l.status} />
                    {l.n_bloqueados > 0 && <Status tom="erro">Bloqueada pelo portão</Status>}
                  </span>
                ),
              },
              { id: "etapa", titulo: "Etapa atual ou de falha", celula: (l) => (l.n_runs === 0 ? <span className="adm-ajuda">sem run ligado</span> : <EtapaCurta e={l.etapa} />) },
              { id: "linhas", titulo: "Linhas", celula: (l) => (l.n_runs === 0 ? <span className="adm-ajuda">sem run ligado</span> : <Linhas entrada={l.linhas_entrada} saida={l.linhas_saida} rejeitadas={l.linhas_rejeitadas} />) },
              { id: "delta", titulo: "Delta", celula: (l) => (l.n_runs === 0 ? "sem delta registrado" : textoDeDelta({ n_deltas: l.n_deltas, apagadas_delta: l.apagadas_delta, desfeitas_delta: l.desfeitas_delta, rows_deleted: l.apagadas_run })) },
              { id: "periodo", titulo: "Início", filtro: { tipo: "opcoes", opcoes: OPCOES_PERIODO }, celula: (l) => dataBrasilia(l.iniciada_em) },
              { id: "duracao", titulo: "Duração", tipo: "num", celula: (l) => `${duracaoDeMs(l.duracao_s === null ? null : l.duracao_s * 1000)}${l.finalizada_em === null ? " (em curso)" : ""}` },
            ]}
          />
        </div>
      )}
      {dados.visao === "runs" && (
        <div data-visao="runs">
          <p className="adm-ajuda">Cada linha é um run do ETL dos últimos 30 dias, venha da agenda, da linha de comando ou do processador desta central. É aqui que aparece o status bloqueado.</p>
          <TabelaConsole<LinhaRun>
            caption="Runs do ETL nos últimos 30 dias, do mais recente para o mais antigo"
            rotuloRegiao="Runs do ETL (role para o lado em tela pequena)"
            caminho={caminho}
            params={params}
            chave={(l) => l.id}
            linhas={dados.pagina?.linhas ?? []}
            estado={erro ? "erro_leitura" : "ok"}
            vazio={{ titulo: "Nenhum run nos últimos 30 dias", texto: "Quando o ETL rodar um conjunto, o run aparece aqui com as etapas e o delta.", acao: { rotulo: "Ver as execuções pedidas", href: hrefVisao("coletas") } }}
            paginacao={{ cursorAnterior: null, cursorProxima: dados.pagina?.cursorProxima ?? null }}
            estadoLinha={(l) => (l.status === "bloqueado" ? "run_bloqueado" : l.status === "failed" ? "run_falhou" : undefined)}
            colunas={[
              {
                id: "dataset",
                titulo: "Dataset",
                rotuloLinha: true,
                filtro: { tipo: "texto" },
                celula: (l) => (
                  <Link href={`/admin/execucoes/run/${l.id}`} className="adm-rev__mono">
                    {l.dataset}
                  </Link>
                ),
              },
              { id: "fonte", titulo: "Fonte", filtro: { tipo: "texto" }, celula: (l) => <LinkFonte slug={l.fonte_slug} /> },
              {
                id: "status",
                titulo: "Status",
                tipo: "status",
                filtro: { tipo: "opcoes", opcoes: OPCOES_STATUS_RUN },
                celula: (l) => {
                  const s = statusDoRun(l.status);
                  return <Status tom={s.tom}>{s.texto}</Status>;
                },
              },
              { id: "etapa", titulo: "Etapa atual ou de falha", celula: (l) => <EtapaCurta e={l.etapa} /> },
              { id: "linhas", titulo: "Linhas", celula: (l) => <Linhas entrada={l.rows_read} saida={l.rows_upserted} rejeitadas={l.rows_rejected} /> },
              { id: "apagadas", titulo: "Apagadas", celula: (l) => textoDeDelta({ n_deltas: l.n_deltas, apagadas_delta: l.apagadas_delta, desfeitas_delta: l.desfeitas_delta, rows_deleted: l.rows_deleted }) },
              { id: "inicio", titulo: "Início", celula: (l) => dataBrasilia(l.started_at) },
              { id: "duracao", titulo: "Duração", tipo: "num", celula: (l) => `${duracaoDeMs(l.duracao_ms)}${l.finished_at === null ? " (em curso)" : ""}` },
            ]}
          />
        </div>
      )}
      {dados.visao === "publicacoes" && (
        <div data-visao="publicacoes">
          <p className="adm-ajuda">Cada linha é um passo publicar do ETL (portão de publicação). {TEXTO_RETENCAO}</p>
          <TabelaConsole<LinhaPublicacao>
            caption="Publicações do ETL, da mais recente para a mais antiga"
            rotuloRegiao="Publicações (role para o lado em tela pequena)"
            caminho={caminho}
            params={params}
            chave={(l) => l.id}
            linhas={dados.pagina?.linhas ?? []}
            estado={erro ? "erro_leitura" : "ok"}
            vazio={{ titulo: "Nenhuma publicação registrada", texto: "O passo publicar grava uma linha a cada vez que o ETL tenta publicar. Ainda não há nenhuma.", acao: { rotulo: "Ver os runs do ETL", href: hrefVisao("runs") } }}
            paginacao={{ cursorAnterior: null, cursorProxima: dados.pagina?.cursorProxima ?? null }}
            estadoLinha={(l) => (publicacaoRetida(l) ? "publicacao_retida" : undefined)}
            colunas={[
              { id: "data", titulo: "Data", rotuloLinha: true, celula: (l) => dataBrasilia(l.criado_em) },
              { id: "origem", titulo: "Origem", celula: (l) => <span className="adm-rev__mono">{l.origem}</span> },
              {
                id: "situacao",
                titulo: "Situação",
                tipo: "status",
                filtro: { tipo: "opcoes", opcoes: OPCOES_PUBLICACAO },
                celula: (l) =>
                  publicacaoRetida(l) ? (
                    <span data-publicacao-retida="true">
                      <Status tom="alerta">Publicação retida</Status>
                    </span>
                  ) : (
                    <Status tom="sucesso">Publicada</Status>
                  ),
              },
              { id: "invariantes", titulo: "Invariantes quebradas", tipo: "num", celula: (l) => inteiro(l.invariantes_quebradas) },
              { id: "revalidou", titulo: "Revalidou", celula: (l) => (l.revalidou ? "sim" : "não") },
              { id: "motivo", titulo: "Motivo", celula: (l) => l.motivo ?? "—" },
            ]}
          />
        </div>
      )}
    </>
  );
}
