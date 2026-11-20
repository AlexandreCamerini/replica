import Link from "next/link";
import { BotaoTentarDeNovo, AtualizarEnquantoAtiva } from "@/components/admin/atividade-acoes";
import { CascaConsole } from "@/components/admin/casca-console";
import { DialogoColetar } from "@/components/admin/dialogo-coletar";
import { IdCopiavel } from "@/components/admin/id-copiavel";
import { PainelUltimasAcoes } from "@/components/admin/painel-ultimas-acoes";
import { StatusDe } from "@/components/admin/status";
import { TabelaConsole } from "@/components/admin/tabela-console";
import { autorDaAcao, causaLegivel, ESTADOS_ACAO, escopoDaAcao, lerFiltroAtividade, PERIODOS, podeTentarDeNovo, TIPOS_ACAO, type LinhaAtividade } from "@/lib/admin/atividade";
import { ErroLeituraBanco } from "@/lib/admin/consultas";
import { atividade, type PaginaAtividade } from "@/lib/admin/consultas-visao";
import { exigirAdmin } from "@/lib/admin/guarda";
import { statusDoPedido, tipoDoPedido } from "@/lib/admin/rotulos";
import { dataBrasilia } from "@/lib/admin/tempo";
import { lerCursor } from "@/lib/admin/tabela-url";

export const dynamic = "force-dynamic";

// Atividade (spec §3.7): TODAS as ações (adm_pedidos e adm_pedidos_decisao), sem corte em 20. Filtros (tipo, estado, autor, período) e cursor ficam na URL: f_tipo, f_estado, f_autor, f_periodo, cursor.
// A tabela é renderizada no servidor; enquanto houver ação ativa, um cliente pequeno atualiza a página (com pausa em aba oculta).

const OPCOES_TIPO = TIPOS_ACAO.map((t) => ({ valor: t, rotulo: tipoDoPedido(t) }));
const OPCOES_ESTADO = ESTADOS_ACAO.map((s) => ({ valor: s, rotulo: statusDoPedido(s) }));
const OPCOES_PERIODO = PERIODOS.map((p) => ({ valor: p.valor, rotulo: p.rotulo }));

export default async function PaginaAtividade({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAdmin();
  const sp = await searchParams;
  const filtro = lerFiltroAtividade(sp);
  let pagina: PaginaAtividade | null = null;
  let falhaDeLeitura = false;
  try {
    pagina = await atividade(filtro, lerCursor(sp));
  } catch (e) {
    if (e instanceof ErroLeituraBanco) falhaDeLeitura = true;
    else throw e;
  }
  const linhas = pagina?.linhas ?? [];
  const semFiltro = !filtro.tipo && !filtro.estado && !filtro.autor && !filtro.horas && lerCursor(sp) === null && pagina !== null;
  const ativa = linhas.some((l) => l.status === "na_fila" || l.status === "em_execucao");

  return (
    <CascaConsole atual="atividade" migalhas={[{ rotulo: "Atividade" }]}>
      <h1>Atividade</h1>
      <p className="adm-ajuda">Todas as ações gravadas por esta central e pela linha de comando, da mais recente para a mais antiga. O processador consome cada ação; aqui você vê em que ponto ela está.</p>
      <div className="adm-acoes">
        <DialogoColetar rotuloBotao="Coletar agora" />
      </div>
      <div className="adm-com-lateral">
        <div className="adm-com-lateral__principal" data-tela="atividade">
          <AtualizarEnquantoAtiva ativa={ativa} />
          <TabelaConsole<LinhaAtividade>
            caption="Ações, da mais recente para a mais antiga"
            rotuloRegiao="Ações (role para o lado em tela pequena)"
            caminho="/admin/atividade"
            params={sp}
            chave={(l) => `${l.origem}-${l.id}`}
            linhas={linhas}
            estado={falhaDeLeitura ? "erro_leitura" : "ok"}
            vazio={{ titulo: "Nenhuma ação ainda", texto: "Quando alguém pedir uma coleta, uma revisão ou um parecer, a ação aparece aqui. Peça a primeira com o botão Coletar agora, acima." }}
            paginacao={{ cursorAnterior: null, cursorProxima: pagina?.cursorProxima ?? null }}
            estadoLinha={(l) => (l.status === "falhou" ? "acao_falhou" : undefined)}
            colunas={[
              { id: "tipo", titulo: "Ação", rotuloLinha: true, filtro: { tipo: "opcoes", opcoes: OPCOES_TIPO }, celula: (l) => tipoDoPedido(l.tipo) },
              { id: "escopo", titulo: "Escopo", celula: (l) => escopoDaAcao(l) },
              { id: "estado", titulo: "Estado", tipo: "status", filtro: { tipo: "opcoes", opcoes: OPCOES_ESTADO }, celula: (l) => <StatusDe tipo="acao" valor={l.status} /> },
              { id: "autor", titulo: "Autor", filtro: { tipo: "texto" }, celula: (l) => autorDaAcao(l.por_email) },
              { id: "periodo", titulo: "Quando", filtro: { tipo: "opcoes", opcoes: OPCOES_PERIODO }, celula: (l) => dataBrasilia(l.criado_em) },
            ]}
            detalhe={{
              titulo: "Detalhes",
              resumo: "Ver",
              conteudo: (l) => {
                const causa = causaLegivel(l);
                return (
                  <div className="adm-atividade__detalhe">
                    {causa && <p className="adm-atividade__causa">{causa}</p>}
                    <p>
                      Identificador da ação: <IdCopiavel id={l.id} rotulo="identificador da ação" />
                    </p>
                    {l.rodada_id && (
                      <p>
                        <Link href={`/admin/rodadas/${l.rodada_id}`}>Ver a execução</Link>
                      </p>
                    )}
                    {l.erro && (
                      <details className="adm-ids">
                        <summary>Detalhe técnico</summary>
                        <pre className="adm-codigo">{l.erro}</pre>
                      </details>
                    )}
                    {podeTentarDeNovo(l) && <BotaoTentarDeNovo tipo={l.tipo as "rodada" | "recoleta" | "parecer"} parametros={l.parametros as Record<string, unknown>} />}
                    {l.origem === "decisao" && l.status === "falhou" && (
                      <p className="adm-ajuda">
                        Decisão não se repete por aqui: abra o registro na Revisão e decida de novo, se for o caso.
                        {l.pendencia_id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(l.pendencia_id) && (
                          <>
                            {" "}
                            <Link href={`/admin/revisao?pendencia=${l.pendencia_id.toLowerCase()}`}>Abrir a pendência na Revisão</Link>
                          </>
                        )}
                      </p>
                    )}
                  </div>
                );
              },
            }}
          />
        </div>
        <div className="adm-com-lateral__lado">
          <PainelUltimasAcoes abertoInicial inicial={semFiltro ? linhas.slice(0, 5) : null} agora={new Date().toISOString()} />
        </div>
      </div>
    </CascaConsole>
  );
}
