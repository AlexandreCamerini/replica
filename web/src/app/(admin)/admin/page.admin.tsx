import Link from "next/link";
import { notFound } from "next/navigation";
import { AvisoParcial } from "@/components/admin/aviso-parcial";
import { CascaConsole } from "@/components/admin/casca-console";
import { DialogoColetar } from "@/components/admin/dialogo-coletar";
import { EstadoVazio } from "@/components/admin/estado-vazio";
import { PainelUltimasAcoes, type AcaoRecente } from "@/components/admin/painel-ultimas-acoes";
import { PainelVivo, type EstadoApi, type RelatorioSerial, type RodadaSerial } from "@/components/admin/painel-vivo";
import { AlertasDaVisao, BlocoColeta, BlocoRevisao, EmAndamento, ErroLeituraPagina } from "@/components/admin/visao-blocos";
import { agregarPais } from "@/lib/admin/agregacao";
import { ErroInvariante, ErroLeituraBanco, ErroNaoEncontrado, estadoDoExecutor, fichas, relatorioDaRodada, rodada, rodadas } from "@/lib/admin/consultas";
import { dadosDaVisao } from "@/lib/admin/consultas-visao";
import { contagensDeAgregado, serializavel, visaoDe } from "@/lib/admin/estado-tela";
import { exigirAdmin } from "@/lib/admin/guarda";
import { estadosDoMapa } from "@/lib/admin/mapa-dados";
import type { DadosVisao } from "@/lib/admin/visao-geral";

export const dynamic = "force-dynamic";

// Visão geral (spec §3.1): "o que está quebrado, o que espera por mim". Ordem fixa: Alertas, Em andamento, Coleta | Revisão (nunca somados), Mapa como filtro territorial (clicar abre Registros filtrado).
// Os alertas e o "em andamento" vêm renderizados do servidor, acima do mapa: com um alerta e uma execução em andamento, os dois aparecem acima da dobra em 1366×768.
// O PainelVivo (cliente) continua com a região viva (data-regiao="viva"), o processador, a execução exibida, o mapa e os painéis.

type Busca = { rodada?: string; visao?: string };

export default async function PaginaInicial({ searchParams }: { searchParams: Promise<Busca> }) {
  await exigirAdmin();
  const sp = await searchParams;
  const visao = visaoDe(sp.visao);
  try {
    const [lista, todas, executor, visaoDados] = await Promise.all([
      rodadas(50),
      fichas(),
      estadoDoExecutor(),
      dadosDaVisao().catch((e: unknown): DadosVisao | null => {
        if (e instanceof ErroLeituraBanco) return null; // parcial: o resto da tela segue, com aviso
        throw e;
      }),
    ]);
    const id = typeof sp.rodada === "string" && sp.rodada !== "" ? sp.rodada : (lista[0]?.id as string | undefined);
    let cabecalho: RodadaSerial | null = null;
    let relatorio: RelatorioSerial | null = null;
    let totaisParciais = false;
    if (id) {
      const r = await rodada(id);
      cabecalho = serializavel({ id: r.id, coletor: r.coletor, modo: r.modo, status: r.status, iniciada_em: r.iniciada_em as string | null, finalizada_em: r.finalizada_em as string | null, repete_id: r.repete_id });
      try {
        relatorio = serializavel((await relatorioDaRodada(id)) as unknown as RelatorioSerial);
      } catch (e) {
        if (!(e instanceof ErroInvariante)) throw e;
        totaisParciais = true; // rodada em andamento: as somas ainda não fecham
      }
    }
    const ag = agregarPais(todas);
    const estados = await estadosDoMapa(visao, todas, id ?? null, cabecalho?.status ?? null);
    const estadosPorUf: Record<string, string> = {};
    for (const [k, v] of estados) if (k.startsWith("uf:")) estadosPorUf[k.slice(3)] = v;
    const inicial = serializavel({ ...executor, mapa: contagensDeAgregado(ag) }) as unknown as EstadoApi;
    const q = (v: string) => `/admin?visao=${v}${id ? `&rodada=${id}` : ""}`;

    return (
      <CascaConsole atual="visao" migalhas={[{ rotulo: "Visão geral" }]} processador={executor.executor}>
        <h1>Central de coleta</h1>
        <div className="adm-vg__topo">
          <p className="adm-ajuda">O que está quebrado e o que espera por você. A tela só grava ações; o processador as consome.</p>
          <DialogoColetar rotuloBotao="Coletar agora" />
        </div>
        <div className="adm-com-lateral" data-tela="visao-geral">
          <div className="adm-com-lateral__principal">
            {visaoDados === null ? (
              <AvisoParcial titulo="Alertas e blocos indisponíveis">
                A central não conseguiu ler os alertas, a coleta e a revisão agora. O processador e o mapa abaixo seguem, com a última leitura. <Link href="/admin">Tentar de novo</Link>
              </AvisoParcial>
            ) : (
              <>
                <AlertasDaVisao dados={visaoDados} processador={executor.executor} />
                <EmAndamento dados={visaoDados} />
                <div className="adm-faixa adm-vg__duplo">
                  <BlocoColeta dados={visaoDados} />
                  <BlocoRevisao dados={visaoDados} />
                </div>
              </>
            )}
            {lista.length === 0 && (
              <EstadoVazio titulo="Nenhuma execução ainda" texto="Ainda não há execução de coleta registrada. Peça a primeira com o botão Coletar agora, acima." />
            )}
            {totaisParciais && <p className="adm-marca">Os totais desta execução ainda não fecham (execução em andamento). Eles aparecem assim que fecharem.</p>}
            <PainelVivo
              inicial={inicial}
              rodada={cabecalho}
              relatorio={relatorio}
              mostrarPaineis
              mapaPais={{ visao, estadosPorUf, hrefRegistros: "/admin/registros", hrefColeta: q("coleta"), hrefRevisao: q("revisao") }}
            />
          </div>
          <div className="adm-com-lateral__lado">
            <PainelUltimasAcoes inicial={inicial.pedidosRecentes as AcaoRecente[]} agora={typeof inicial.agora === "string" ? inicial.agora : null} abertoInicial />
          </div>
        </div>
      </CascaConsole>
    );
  } catch (e) {
    if (e instanceof ErroNaoEncontrado) notFound();
    if (e instanceof ErroLeituraBanco) {
      return (
        <CascaConsole atual="visao" migalhas={[{ rotulo: "Visão geral" }]}>
          <h1>Central de coleta</h1>
          <ErroLeituraPagina href="/admin" />
        </CascaConsole>
      );
    }
    throw e;
  }
}
