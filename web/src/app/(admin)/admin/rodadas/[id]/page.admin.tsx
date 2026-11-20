import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CascaConsole } from "@/components/admin/casca-console";
import { BlocoErro } from "@/components/admin/blocos";
import { EstadoVazio } from "@/components/admin/estado-vazio";
import { NavAbas } from "@/components/admin/execucao-abas";
import { DeltaDoRun } from "@/components/admin/execucao-delta";
import { LinhaDoTempo } from "@/components/admin/execucao-linha-tempo";
import { AcoesRecoletar } from "@/components/admin/execucao-recoletar";
import { PainelVivo, type EstadoApi, type RelatorioSerial, type RodadaSerial } from "@/components/admin/painel-vivo";
import { Status } from "@/components/admin/status";
import { agregarPais } from "@/lib/admin/agregacao";
import { ErroInvariante, ErroLeituraBanco, ErroNaoEncontrado, estadoDoExecutor, fichas, relatorioDaRodada, rodada } from "@/lib/admin/consultas";
import { runsDaExecucao } from "@/lib/admin/consultas-execucoes";
import { contagensDeAgregado, mostrarValor, serializavel } from "@/lib/admin/estado-tela";
import { ABAS_RODADA, duracaoDeMs, ehUuid, lerAbaRodada, statusDoRun } from "@/lib/admin/execucoes";
import { exigirAdmin } from "@/lib/admin/guarda";
import { nomeDoColetor } from "@/lib/admin/coletar-agora";
import { abreviarId, descreverRecorte, modoDaRodada, statusDoPedido, tipoDoPedido } from "@/lib/admin/rotulos";
import { dataComRelativo } from "@/lib/admin/tempo";

export const dynamic = "force-dynamic";

// Detalhe de uma execução pedida (adm_rodadas): abas ?aba=resumo|etapas|delta (padrão resumo = o painel vivo e as ações ligadas). Etapas e delta vêm dos runs do ETL ligados por `invocation`.
// Id malformado = 404 antes de qualquer leitura. O mapa e o estado do processador só são lidos na aba resumo.
export default async function PaginaRodada({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAdmin();
  const { id } = await params;
  if (!ehUuid(id)) notFound();
  const sp = await searchParams;
  const aba = lerAbaRodada(sp);
  try {
    const r = await rodada(id);
    const agora = new Date();
    // `invocation` vem da própria consulta da execução (SQL_RODADA a seleciona); o tipo de consultas.ts ainda não a declara.
    const invocation = (r as unknown as { invocation?: string | null }).invocation ?? null;
    const nome = nomeDoColetor({ id: String(r.coletor), rotulo: String(r.coletor) });
    const base = `/admin/rodadas/${r.id}`;
    const abas = ABAS_RODADA.map((a) => ({ id: a.id, rotulo: a.rotulo, href: a.id === "resumo" ? base : `${base}?aba=${a.id}` }));

    let corpo: ReactNode;
    if (aba === "resumo") {
      const [executor, todas] = await Promise.all([estadoDoExecutor(), fichas()]);
      let relatorio: RelatorioSerial | null = null;
      let parcial = false;
      try {
        relatorio = serializavel((await relatorioDaRodada(id)) as unknown as RelatorioSerial);
      } catch (e) {
        if (!(e instanceof ErroInvariante)) throw e;
        parcial = true;
      }
      const cabecalho: RodadaSerial = serializavel({ id: r.id, coletor: r.coletor, modo: r.modo, status: r.status, iniciada_em: r.iniciada_em as string | null, finalizada_em: r.finalizada_em as string | null, repete_id: r.repete_id });
      const inicial = serializavel({ ...executor, mapa: contagensDeAgregado(agregarPais(todas)) }) as unknown as EstadoApi;
      corpo = (
        <>
          {parcial && <p className="adm-marca">Os totais desta execução ainda não fecham (execução em andamento). Eles aparecem assim que fecharem.</p>}
          <PainelVivo inicial={inicial} rodada={cabecalho} relatorio={relatorio} mostrarPaineis semRepetir />
          <section className="adm-bloco" aria-labelledby="adm-ped-t">
            <h2 id="adm-ped-t">Ações ligadas a esta execução</h2>
            {r.pedidos.length === 0 && <p>Nenhuma ação ligada.</p>}
            {r.pedidos.length > 0 && (
              <div className="adm-rolagem" tabIndex={0} role="region" aria-label="Ações da execução (role para o lado em tela pequena)">
                <table className="adm-tabela">
                  <caption className="adm-sr">Ações ligadas a esta execução</caption>
                  <thead>
                    <tr>
                      <th scope="col">Ação</th>
                      <th scope="col">Situação</th>
                      <th scope="col">Criado</th>
                      <th scope="col">Andamento ou erro</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(r.pedidos as Record<string, unknown>[]).map((p) => (
                      <tr key={String(p.id)}>
                        <th scope="row">{tipoDoPedido(String(p.tipo))}</th>
                        <td>{statusDoPedido(String(p.status))}</td>
                        <td>{dataComRelativo(p.criado_em, agora)}</td>
                        <td>
                          {p.andamento != null ? `Andamento: ${mostrarValor(p.andamento)}. ` : ""}
                          {p.erro ? `Erro: ${String(p.erro)}.` : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      );
    } else {
      const ligados = await runsDaExecucao(invocation);
      if (ligados.runs.length === 0) {
        corpo = (
          <EstadoVazio
            titulo="Esta execução ainda não ligou a nenhum run do ETL"
            texto={invocation === null ? "Ela não tem invocation: o processador só a grava quando abre o primeiro run. Etapas e delta aparecem aqui assim que o run abrir e fechar." : "O processador ainda não abriu um run com a invocation desta execução. Etapas e delta aparecem aqui quando o run fechar."}
            acao={{ rotulo: "Ver a atividade recente", href: "/admin/atividade" }}
          />
        );
      } else {
        corpo = (
          <>
            {ligados.cortou && <p className="adm-parcial" data-estado="parcial">Esta execução ligou a mais de 50 runs: mostrando os 50 primeiros.</p>}
            {ligados.runs.map((run) => {
              const s = statusDoRun(run.status);
              return (
                <section key={run.id} className="adm-bloco" aria-label={`Run ${run.dataset}`} data-run={run.id}>
                  <h2>
                    <Link href={`/admin/execucoes/run/${run.id}`} className="adm-rev__mono">
                      {run.dataset}
                    </Link>{" "}
                    <Status tom={s.tom}>{s.texto}</Status>
                  </h2>
                  <p className="adm-ajuda">Run do ETL, {run.duration_ms !== null ? `duração ${duracaoDeMs(run.duration_ms)}` : "sem duração registrada"}. Abra o run para ver o log.</p>
                  {aba === "etapas" ? <LinhaDoTempo etapas={ligados.etapas.filter((e) => e.run_id === run.id)} /> : <DeltaDoRun deltas={ligados.deltas.filter((d) => d.run_id === run.id)} />}
                </section>
              );
            })}
          </>
        );
      }
    }

    return (
      <CascaConsole atual="execucoes" migalhas={[{ rotulo: "Execuções", href: "/admin/execucoes" }, { rotulo: `Execução ${nome}` }]}>
        <h1>Execução {nome}</h1>
        <p>
          <Link href="/admin/execucoes" className="chip">
            Todas as execuções
          </Link>
        </p>
        <p className="adm-ajuda">
          {modoDaRodada(String(r.modo))}. Escopo: {descreverRecorte(r.recorte)}.{r.repete_id ? ` Repete outra execução (${abreviarId(String(r.repete_id))}).` : ""} Iniciada em {dataComRelativo(r.iniciada_em, agora)}.
        </p>
        <AcoesRecoletar rodadaId={r.id} />
        <NavAbas rotulo="Abas da execução" itens={abas} atual={aba} />
        {corpo}
      </CascaConsole>
    );
  } catch (e) {
    if (e instanceof ErroNaoEncontrado) notFound();
    if (e instanceof ErroLeituraBanco) {
      return (
        <CascaConsole atual="execucoes" migalhas={[{ rotulo: "Execuções", href: "/admin/execucoes" }, { rotulo: "Execução" }]}>
          <h1>Execução</h1>
          <BlocoErro />
        </CascaConsole>
      );
    }
    throw e;
  }
}
