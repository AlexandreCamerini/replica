import type { ficha } from "@/lib/admin/consultas";
import { estadoDaFicha, mostrarValor } from "../../lib/admin/estado-tela.ts";
import { destacarTermo, execucaoMaisRecente, hrefDaExecucao, linhaDoTempo, organizarCampos, urlSegura, candidatosDoCampo, type CampoFicha, type Reg } from "../../lib/admin/revisao-painel.ts";
import { motivoDaReabertura, nomeDaClasse, tipoDaPendencia } from "../../lib/admin/rotulos.ts";
import { dataBrasilia, dataComRelativo } from "../../lib/admin/tempo.ts";
import { TEXTO_MOTIVO, type MotivoSemMapa } from "../../lib/admin/tipos.ts";
import Link from "next/link";
import { Selo } from "./blocos.tsx";
import { BotaoPedido } from "./botao-pedido.tsx";
import { DiffValor } from "./diff-valor.tsx";
import { FormDecisao } from "./form-decisao.tsx";
import { IdCopiavel } from "./id-copiavel.tsx";
import { LinkFonte, LinksFontes } from "./link-fonte.tsx";

// Painel do REGISTRO da Revisão (spec §3.4), à direita da lista. Server Component. Recebe o resultado de `ficha()` (consultas.ts) já lido.
// Ordem: cabeçalho do registro; campos COM pendência aberta no topo (o da pendência selecionada primeiro); os demais recolhidos. Por campo: valor vigente | valor proposto com diff,
// evidência (link, trecho com o termo destacado, impressão digital de 8 caracteres copiável, data de leitura), parecer automático (teste) recolhido, histórico em linha do tempo e a decisão.
// Seção vazia não aparece. O foco vai ao <h2 id="adm-rev-titulo"> quando se avança por teclado.

export type RegistroFicha = Awaited<ReturnType<typeof ficha>>;

const texto = (v: unknown): string => (typeof v === "string" && v !== "" ? v : "não informado");

type Props = {
  f: RegistroFicha;
  /** pendência aberta no painel (a que recebe o formulário de decisão); null = só leitura */
  pendenciaSelecionada: string | null;
  /** nome do território já resolvido (município pelo nome), ou null */
  territorio: string | null;
  operadorNome: string;
  agora: Date;
  /** endereço que abre uma pendência (mantém os filtros da lista) */
  hrefDaPendencia: (id: string) => string;
};

function Historico({ c }: { c: CampoFicha }) {
  const eventos = linhaDoTempo(c);
  if (eventos.length === 0) return null;
  return (
    <section aria-label={`Histórico do campo ${c.campo}`} className="adm-rev__secao">
      <h4>Histórico</h4>
      <ol className="adm-rev__tempo">
        {eventos.map((e, i) => (
          <li key={i} data-evento={e.tipo}>
            <time dateTime={e.quando ? e.quando.toISOString() : undefined}>{e.quando ? dataBrasilia(e.quando) : "sem data"}</time> <strong>{e.rotulo}</strong>
            <span className="adm-ajuda"> {e.detalhe}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Evidencias({ c, agora }: { c: CampoFicha; agora: Date }) {
  if (c.propostas.length === 0) return null;
  return (
    <section aria-label={`Propostas do campo ${c.campo}`} className="adm-rev__secao">
      <h4>Proposta e evidência</h4>
      <ul className="adm-lista">
        {c.propostas.map((pr) => {
          const href = urlSegura(pr.url);
          const termo = pr.valor_candidato === null || pr.valor_candidato === undefined ? null : mostrarValor(pr.valor_candidato);
          const execucao = hrefDaExecucao(pr.rodada_id);
          const sha = typeof pr.conteudo_sha256 === "string" && pr.conteudo_sha256 !== "" ? pr.conteudo_sha256 : null;
          return (
            <li key={String(pr.id)} className="adm-item adm-rev__evidencia">
              <DiffValor vigente={mostrarValor(c.valorVigente ?? pr.valor_vigente)} proposto={mostrarValor(pr.valor_candidato)} />
              <p>
                Evidência:{" "}
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {texto(pr.url)}
                  </a>
                ) : (
                  <span>{texto(pr.url)} (endereço sem link seguro)</span>
                )}
              </p>
              {typeof pr.trecho === "string" && pr.trecho !== "" && (
                <blockquote className="adm-rev__trecho">
                  {destacarTermo(pr.trecho, termo).map((t, i) => (t.destaque ? <mark key={i}>{t.texto}</mark> : <span key={i}>{t.texto}</span>))}
                </blockquote>
              )}
              <p className="adm-ajuda">
                {sha && (
                  <>
                    Impressão digital <IdCopiavel id={sha} rotulo="impressão digital da evidência" curto={8} />.{" "}
                  </>
                )}
                Lida em {dataComRelativo(pr.lida_em, agora)}.{pr.fonte_declarada_em ? ` A fonte declarou em ${dataComRelativo(pr.fonte_declarada_em, agora)}.` : ""}
                {typeof pr.fonte_slug === "string" && pr.fonte_slug !== "" && (
                  <>
                    {" "}
                    Fonte: <LinkFonte slug={pr.fonte_slug} />.
                  </>
                )}
                {execucao && (
                  <>
                    {" "}
                    <Link href={execucao}>Ver a execução</Link>.
                  </>
                )}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Pareceres({ c, agora }: { c: CampoFicha; agora: Date }) {
  if (c.pareceres.length === 0) return null;
  return (
    <details className="adm-rev__parecer">
      <summary>Parecer automático (teste) ({c.pareceres.length})</summary>
      <p className="adm-ajuda">O parecer automático (teste) não aplica nada: é só apoio à leitura.</p>
      <ul className="adm-lista">
        {c.pareceres.map((pa) => (
          <li key={String(pa.id)} className="adm-item" data-simulado={pa.simulado === true ? "true" : "false"}>
            {pa.simulado === true && <Selo>Teste</Selo>}{" "}
            <span>
              Parecer {texto(pa.modo)} ({texto(pa.modelo)}), {dataComRelativo(pa.criada_em, agora)}
            </span>
            <pre className="adm-codigo">{mostrarValor(pa.saida)}</pre>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function RevisaoRegistro({ f, pendenciaSelecionada, territorio, operadorNome, agora, hrefDaPendencia }: Props) {
  const campos = f.campos as CampoFicha[];
  const todasPropostas = campos.flatMap((c) => c.propostas as Reg[]);
  const execucaoRecente = execucaoMaisRecente(todasPropostas);
  const semEvidencia = estadoDaFicha(todasPropostas) === "ficha_sem_evidencia";
  const campoSelecionado = campos.find((c) => c.pendencia !== null && c.pendencia.id === pendenciaSelecionada)?.campo ?? null;
  const { comPendencia, demais } = organizarCampos(campos, campoSelecionado);

  return (
    <article className="adm-rev__registro" aria-labelledby="adm-rev-titulo" data-registro={f.chave}>
      <header>
        <h2 id="adm-rev-titulo" tabIndex={-1}>
          {f.rotulo}
        </h2>
        <p className="adm-ajuda">
          {nomeDaClasse(f.classe)}. {territorio ? `Território: ${territorio}.` : `Sem território no mapa: ${f.motivoSemTerritorio ? (TEXTO_MOTIVO[f.motivoSemTerritorio as MotivoSemMapa] ?? f.motivoSemTerritorio) : "não resolvido"}`}
        </p>
        {f.fontes.length > 0 && (
          <p className="adm-ajuda">
            Fontes vinculadas: <LinksFontes slugs={f.fontes} />.
          </p>
        )}
      </header>

      {semEvidencia && (
        <section className="adm-bloco" data-estado="ficha_sem_evidencia" aria-labelledby="adm-se-t">
          <h3 id="adm-se-t">Sem evidência válida</h3>
          <p>Nenhuma proposta deste registro tem URL, trecho e impressão digital juntos. A última falha de leitura e o motivo ficam no relatório da execução que tentou a fonte.{execucaoRecente ? <> <Link href={execucaoRecente}>Ver a execução mais recente</Link>.</> : " Nenhuma execução está ligada às propostas deste registro."}</p>
        </section>
      )}

      {campos.length === 0 && <p>Este registro não tem campos com valor, proposta ou pendência.</p>}

      {comPendencia.map((c, i) => {
        const pend = c.pendencia as Reg;
        const pendId = String(pend.id);
        const selecionada = pendId === pendenciaSelecionada;
        return (
          <section key={c.campo} className="adm-rev__campo" aria-labelledby={`adm-rev-campo-${i}`} data-campo={c.campo} data-selecionada={selecionada ? "true" : "false"}>
            <h3 id={`adm-rev-campo-${i}`}>
              Campo {c.campo}
            </h3>
            <p>
              <strong>Pergunta:</strong> {texto(pend.pergunta)}
            </p>
            <p className="adm-ajuda">
              {tipoDaPendencia(String(pend.tipo))}. Vence em {pend.vence_em ? dataComRelativo(pend.vence_em, agora) : "sem prazo"}.
              {pend.reaberta === true && (
                <>
                  {" "}
                  <Selo>Reaberta</Selo> {motivoDaReabertura(typeof pend.motivo_reabertura === "string" ? pend.motivo_reabertura : null)}
                </>
              )}
            </p>
            {c.propostas.length === 0 && (
              <p>
                Valor vigente: <strong>{mostrarValor(c.valorVigente)}</strong>. Nenhuma proposta para este campo.
              </p>
            )}
            <Evidencias c={c} agora={agora} />
            <Pareceres c={c} agora={agora} />
            <Historico c={c} />
            {selecionada ? (
              <section aria-label={`Decisão sobre o campo ${c.campo}`} className="adm-rev__secao">
                <h4>Decisão</h4>
                <FormDecisao
                  key={pendId}
                  pendenciaId={pendId}
                  operadorNome={operadorNome}
                  contexto={{ campo: c.campo, classe: f.classe, fichaRotulo: f.rotulo, territorio: territorio ?? "sem território no mapa", valorAtual: mostrarValor(c.valorVigente), candidatos: candidatosDoCampo(c.propostas, mostrarValor) }}
                />
                <BotaoPedido
                  rotulo="Pedir parecer"
                  endpoint="/admin/api/pedidos"
                  corpo={{ tipo: "parecer", parametros: { pendencia_id: pendId } }}
                  ajuda="Gera um parecer automático (teste). Não aplica nada."
                />
              </section>
            ) : (
              <p>
                <a className="chip" href={hrefDaPendencia(pendId)}>
                  Abrir esta pendência para decidir
                </a>
              </p>
            )}
          </section>
        );
      })}

      {pendenciaSelecionada !== null && campoSelecionado === null && campos.length > 0 && <p className="adm-ajuda">A pendência escolhida já foi decidida: não há ação aberta neste campo.</p>}

      {demais.length > 0 && (
        <details className="adm-rev__outros">
          <summary>
            Outros campos ({demais.length})
          </summary>
          {demais.map((c) => (
            <section key={c.campo} className="adm-rev__campo adm-rev__campo--recolhido" data-campo={c.campo}>
              <h3>Campo {c.campo}</h3>
              <p>
                Valor vigente: <strong>{mostrarValor(c.valorVigente)}</strong>.{c.pendencia ? " Pendência já decidida." : ""}
              </p>
              <Evidencias c={c} agora={agora} />
              <Pareceres c={c} agora={agora} />
              <Historico c={c} />
            </section>
          ))}
        </details>
      )}
    </article>
  );
}
