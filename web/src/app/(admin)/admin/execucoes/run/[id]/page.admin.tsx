import Link from "next/link";
import { notFound } from "next/navigation";
import { BlocoErro } from "@/components/admin/blocos";
import { AvisoParcial } from "@/components/admin/aviso-parcial";
import { CascaConsole } from "@/components/admin/casca-console";
import { DeltaDoRun } from "@/components/admin/execucao-delta";
import { NavAbas } from "@/components/admin/execucao-abas";
import { BlocoBloqueio } from "@/components/admin/execucao-bloqueio";
import { LinhaDoTempo } from "@/components/admin/execucao-linha-tempo";
import { EstadoVazio } from "@/components/admin/estado-vazio";
import { IdCopiavel } from "@/components/admin/id-copiavel";
import { LinkFonte } from "@/components/admin/link-fonte";
import { Status } from "@/components/admin/status";
import { ErroLeituraBanco, ErroNaoEncontrado } from "@/lib/admin/consultas";
import { detalheDoRun, type DetalheDoRun } from "@/lib/admin/consultas-execucoes";
import { ABAS_RUN, duracaoDeMs, ehUuid, inteiro, lerAbaRun, motivoDoBloqueio, statusDoRun, textoDeDelta, TEXTO_RETENCAO } from "@/lib/admin/execucoes";
import { exigirAdmin } from "@/lib/admin/guarda";
import { dataComRelativo } from "@/lib/admin/tempo";

export const dynamic = "force-dynamic";

// Detalhe de um run do ETL (ingest_runs): /admin/execucoes/run/[id], abas ?aba=etapas|delta|resumo (padrão etapas se há etapas, senão resumo).
// Id malformado = 404 antes do banco. Run bloqueado mostra no topo a regra, o medido e o esperado, sem abrir log.

function resumoDoDelta(d: DetalheDoRun): string {
  const efetivas = d.deltas.filter((x) => !x.desfeito).reduce((s, x) => s + x.apagadas, 0);
  const desfeitas = d.deltas.filter((x) => x.desfeito).reduce((s, x) => s + x.apagadas, 0);
  return textoDeDelta({ n_deltas: d.deltas.length, apagadas_delta: efetivas, desfeitas_delta: desfeitas, rows_deleted: d.run.rows_deleted });
}

function Dados({ d, agora }: { d: DetalheDoRun; agora: Date }) {
  const r = d.run;
  const s = statusDoRun(r.status);
  return (
    <dl className="adm-exec__def" data-dados="run">
      <div>
        <dt>Dataset</dt>
        <dd className="adm-rev__mono">{r.dataset}</dd>
      </div>
      <div>
        <dt>Fonte</dt>
        <dd>
          <LinkFonte slug={r.fonte_slug} /> <span className="adm-ajuda">{r.fonte_nome}</span>
        </dd>
      </div>
      <div>
        <dt>Status</dt>
        <dd>
          <Status tom={s.tom}>{s.texto}</Status>
        </dd>
      </div>
      <div>
        <dt>Início</dt>
        <dd>{dataComRelativo(r.started_at, agora)}</dd>
      </div>
      <div>
        <dt>Fim</dt>
        <dd>{r.finished_at ? dataComRelativo(r.finished_at, agora) : "ainda não terminou"}</dd>
      </div>
      <div>
        <dt>Duração</dt>
        <dd>{r.duration_ms !== null ? duracaoDeMs(r.duration_ms) : r.finished_at ? duracaoDeMs(new Date(r.finished_at).getTime() - new Date(r.started_at).getTime()) : "em curso"}</dd>
      </div>
      <div>
        <dt>Linhas</dt>
        <dd>
          entrada {inteiro(r.rows_read)}; saída {inteiro(r.rows_upserted)}; rejeitadas {inteiro(r.rows_rejected)}
        </dd>
      </div>
      <div>
        <dt>Delta</dt>
        <dd>{resumoDoDelta(d)}</dd>
      </div>
      <div>
        <dt>Versão do código</dt>
        <dd className="adm-rev__mono">{r.code_version ?? "não registrada"}</dd>
      </div>
      <div>
        <dt>Invocation</dt>
        <dd>{r.invocation ? <IdCopiavel id={r.invocation} rotulo="invocation do run" curto={16} /> : "sem invocation (rodado à mão ou por outro fluxo)"}</dd>
      </div>
      <div>
        <dt>Impressão digital</dt>
        <dd>{r.input_checksum ? <IdCopiavel id={r.input_checksum} rotulo="impressão digital do run" curto={8} /> : "não registrada"}</dd>
      </div>
    </dl>
  );
}

export default async function PaginaRun({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAdmin();
  const { id } = await params;
  if (!ehUuid(id)) notFound();
  const sp = await searchParams;
  try {
    const d = await detalheDoRun(id);
    const agora = new Date();
    const r = d.run;
    const aba = lerAbaRun(sp, d.etapas.length > 0);
    const s = statusDoRun(r.status);
    const base = `/admin/execucoes/run/${r.id}`;
    const abas = ABAS_RUN.map((a) => ({ id: a.id, rotulo: a.rotulo, href: `${base}?aba=${a.id}` }));
    const bloqueio = r.status === "bloqueado" ? motivoDoBloqueio(d.etapas, d.deltas) : null;
    const log = r.error || r.traceback ? { error: r.error, traceback: r.traceback } : null;
    // Publicação mais próxima no tempo: a primeira depois do fim do run (col_publicacoes não guarda o run; a ligação é por tempo). Run ainda em curso não tem publicação a ligar.
    const fim = new Date(r.finished_at ?? r.started_at).getTime();
    const publicacao = r.finished_at ? (d.publicacoes.find((p) => new Date(p.criado_em).getTime() >= fim) ?? null) : null;
    return (
      <CascaConsole atual="execucoes" migalhas={[{ rotulo: "Execuções", href: "/admin/execucoes?visao=runs" }, { rotulo: `Run ${r.dataset}` }]}>
        <h1>Run {r.dataset}</h1>
        <p>
          <Link href="/admin/execucoes?visao=runs" className="chip">
            Todos os runs do ETL
          </Link>
          {r.rodada_id && (
            <>
              {" "}
              <Link href={`/admin/rodadas/${r.rodada_id}`} className="chip" data-ligacao="execucao">
                Ver a execução pedida de origem
              </Link>
            </>
          )}
        </p>
        <p className="adm-exec__resumo-curto" data-run-status={r.status}>
          <Status tom={s.tom}>{s.texto}</Status> <LinkFonte slug={r.fonte_slug} /> <span className="adm-ajuda">iniciado {dataComRelativo(r.started_at, agora)}</span>
        </p>
        {r.status === "bloqueado" && <BlocoBloqueio motivo={bloqueio} />}
        {r.status === "running" && <AvisoParcial titulo="Run em andamento">As etapas e o delta só são gravados quando o run fecha: até lá esta tela mostra o que já existe.</AvisoParcial>}
        <NavAbas rotulo="Abas do run" itens={abas} atual={aba} />
        {aba === "etapas" && (
          <section className="adm-bloco" aria-labelledby="adm-run-etapas-t" data-aba-conteudo="etapas">
            <h2 id="adm-run-etapas-t">Etapas</h2>
            <LinhaDoTempo etapas={d.etapas} log={log} publicacao={publicacao} />
            {d.etapas.length > 0 && <p className="adm-ajuda">O passo publicar não é etapa do run: o ETL o grava na tabela de publicações. Quando há uma publicação logo depois do fim do run, ela aparece no fim da linha do tempo.</p>}
          </section>
        )}
        {aba === "delta" && (
          <section className="adm-bloco" aria-labelledby="adm-run-delta-t">
            <h2 id="adm-run-delta-t">Delta</h2>
            <DeltaDoRun deltas={d.deltas} />
          </section>
        )}
        {aba === "resumo" && (
          <section className="adm-bloco" aria-labelledby="adm-run-resumo-t" data-aba-conteudo="resumo">
            <h2 id="adm-run-resumo-t">Resumo</h2>
            <Dados d={d} agora={agora} />
            {r.notes && <p>Nota do run: {r.notes}</p>}
            {r.error && (
              <details className="adm-ids">
                <summary>Erro registrado pelo run</summary>
                <pre className="adm-codigo">{r.error}</pre>
              </details>
            )}
            <h3>Publicações próximas</h3>
            {d.publicacoes.length === 0 ? (
              <EstadoVazio nivel={3} titulo="Nenhuma publicação perto deste run" texto="Não há publicação registrada entre o início do run e uma hora depois do fim dele." />
            ) : (
              <>
                <p className="adm-ajuda">{TEXTO_RETENCAO}</p>
                <ul className="adm-exec__publicacoes">
                  {d.publicacoes.map((p) => (
                    <li key={p.id} data-publicacao-retida={p.revalidou ? undefined : "true"}>
                      {dataComRelativo(p.criado_em, agora)}: origem {p.origem}; {p.invariantes_quebradas} {p.invariantes_quebradas === 1 ? "invariante quebrada" : "invariantes quebradas"}; revalidou {p.revalidou ? "sim" : "não"}
                      {p.motivo ? `; ${p.motivo}` : ""} {p.revalidou ? <Status tom="sucesso">Publicada</Status> : <Status tom="alerta">Publicação retida</Status>}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="adm-ajuda">Este run vem do ETL. Para repetir a coleta, abra a execução pedida de origem (quando houver): o botão Coletar de novo mora lá.</p>
          </section>
        )}
      </CascaConsole>
    );
  } catch (e) {
    if (e instanceof ErroNaoEncontrado) notFound();
    if (e instanceof ErroLeituraBanco) {
      return (
        <CascaConsole atual="execucoes" migalhas={[{ rotulo: "Execuções", href: "/admin/execucoes?visao=runs" }, { rotulo: "Run" }]}>
          <h1>Run</h1>
          <BlocoErro />
        </CascaConsole>
      );
    }
    throw e;
  }
}
