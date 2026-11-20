import Link from "next/link";
import type { ReactNode } from "react";
import { alertasDaVisao, CLASSES_REVISAO, duracaoCurta, percentual, SITUACOES_COLETA, type DadosVisao } from "../../lib/admin/visao-geral.ts";
import { nomeDoColetor } from "../../lib/admin/coletar-agora.ts";
import { nomeDaClasse } from "../../lib/admin/rotulos.ts";
import { Status, StatusDe } from "./status.tsx";

// Blocos da VISÃO GERAL (spec §3.1), todos Server Components, na ordem fixa da tela:
//   1. <AlertasDaVisao>   2. <EmAndamento>   3. <BlocoColeta> e <BlocoRevisao> lado a lado, NUNCA somados   (4. o mapa fica no PainelVivo)
// Cada alerta é uma linha com link para a causa. Fontes degradadas, execuções bloqueadas pelo portão e referências vencidas ainda não têm dado (F2/F1/F3): a linha discreta
// "Fontes e portões: disponível depois da F2" diz isso, sem inventar número.

const LINK_ERRO = { tom: "erro", rotulo: "Tentar de novo" } as const;

/** Erro de leitura de uma PÁGINA: aviso sem detalhe técnico, sem número e com "Tentar de novo" (link para a mesma URL). data-estado="erro_leitura". */
export function ErroLeituraPagina({ href, texto }: { href: string; texto?: string }) {
  return (
    <section className="adm-vg__erro" data-estado="erro_leitura" role="alert" aria-label="Erro de leitura">
      <h2>Não foi possível ler os dados</h2>
      <p>{texto ?? "A central não conseguiu consultar o banco agora. Nenhum número é mostrado até a leitura voltar."}</p>
      <p>
        <Link href={href} className="adm-botao adm-botao--secundario adm-botao--link">
          {LINK_ERRO.rotulo}
        </Link>
      </p>
    </section>
  );
}

export function AlertasDaVisao({ dados, processador }: { dados: DadosVisao; processador: { parado: boolean; motivoParado: string | null } | null }) {
  const alertas = alertasDaVisao({ dados, processador });
  return (
    <section className="adm-vg__alertas" aria-labelledby="adm-vg-alertas" data-bloco="alertas" data-alertas={alertas.length}>
      <h2 id="adm-vg-alertas">Alertas</h2>
      {alertas.length === 0 ? (
        <p>
          <Status tom="sucesso">Nenhum alerta agora</Status>
        </p>
      ) : (
        <ul className="adm-vg__lista">
          {alertas.map((a) => (
            <li key={a.chave} className="adm-vg__alerta" data-tom={a.tom} data-alerta={a.chave}>
              <Status tom={a.tom}>{a.texto}</Status>{" "}
              <Link href={a.href} className="adm-vg__link">
                {a.rotuloLink}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="adm-ajuda adm-vg__nota">Fontes e portões: disponível depois da próxima etapa do coletor (fontes degradadas, execuções bloqueadas e referências vencidas ainda não têm dado).</p>
    </section>
  );
}

export function EmAndamento({ dados, acao }: { dados: DadosVisao; acao?: ReactNode }) {
  return (
    <section className="adm-vg__andamento" aria-labelledby="adm-vg-andamento" data-bloco="em-andamento" data-em-andamento={dados.emAndamento.length}>
      <h2 id="adm-vg-andamento">Em andamento</h2>
      {dados.emAndamento.length === 0 ? (
        <p className="adm-ajuda">
          Nenhuma execução em andamento.
          {acao ? <> {acao}</> : null}
        </p>
      ) : (
        <ul className="adm-vg__lista">
          {dados.emAndamento.map((r) => {
            const pct = percentual(r.feitas, r.total);
            return (
              <li key={r.id} className="adm-vg__execucao" data-execucao={r.id}>
                <p className="adm-vg__linha">
                  <StatusDe tipo="execucao" valor={r.status} /> <strong>{nomeDoColetor({ id: r.coletor, rotulo: r.coletor })}</strong>{nomeDoColetor({ id: r.coletor, rotulo: r.coletor }) === r.coletor ? null : <> <code className="adm-vg__id">{r.coletor}</code></>}
                </p>
                <p className="adm-ajuda">
                  {pct !== null ? `${r.feitas} de ${r.total} etapas, ` : ""}em andamento há {duracaoCurta(r.decorrido_s)}
                  {r.mensagem ? `. Última mensagem: ${r.mensagem}` : "."}
                </p>
                {pct !== null && <progress className="adm-vg__barra" value={r.feitas ?? 0} max={r.total ?? 1} aria-label={`Progresso de ${r.coletor}: ${pct}%`} />}
                <p>
                  <Link href={`/admin/rodadas/${r.id}`} className="adm-vg__link">
                    Ver a execução
                  </Link>
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Bloco COLETA: execuções dos últimos 7 dias por situação e as ações na fila. Não soma com a Revisão. */
export function BlocoColeta({ dados }: { dados: DadosVisao }) {
  const { naFila, emExecucao } = dados.coletaAcoes;
  const presentes = SITUACOES_COLETA.filter((s) => (dados.coletaPorSituacao[s] ?? 0) > 0);
  const outras = Object.keys(dados.coletaPorSituacao).filter((s) => !(SITUACOES_COLETA as readonly string[]).includes(s));
  return (
    <section className="adm-vg__bloco" aria-labelledby="adm-vg-coleta" data-bloco="coleta">
      <h2 id="adm-vg-coleta">Coleta</h2>
      <p className="adm-ajuda">Execuções dos últimos 7 dias, por situação.</p>
      {presentes.length + outras.length === 0 ? (
        <p>Nenhuma execução nos últimos 7 dias.</p>
      ) : (
        <ul className="adm-vg__contagens">
          {[...presentes, ...outras].map((s) => (
            <li key={s}>
              <strong className="adm-num">{dados.coletaPorSituacao[s]}</strong> <StatusDe tipo="execucao" valor={s} />
            </li>
          ))}
        </ul>
      )}
      <p className="adm-ajuda">
        Ações de coleta: {naFila} na fila, {emExecucao} em execução. <Link href="/admin/atividade">Ver Atividade</Link>
      </p>
      <p>
        <Link href="/admin/execucoes">Todas as execuções</Link>
      </p>
    </section>
  );
}

/** Bloco REVISÃO: pendências abertas por tipo de revisão, as vencidas e as que vencem em 24 h (faixas separadas) e as ações de decisão. Não soma com a Coleta. */
export function BlocoRevisao({ dados }: { dados: DadosVisao }) {
  const total = CLASSES_REVISAO.reduce((n, c) => n + (dados.revisaoPorClasse[c]?.total ?? 0), 0);
  const vencidas = CLASSES_REVISAO.reduce((n, c) => n + (dados.revisaoPorClasse[c]?.vencidas ?? 0), 0);
  const vencem = CLASSES_REVISAO.reduce((n, c) => n + (dados.revisaoPorClasse[c]?.vencem24h ?? 0), 0);
  return (
    <section className="adm-vg__bloco adm-pendencias" aria-labelledby="adm-vg-revisao" data-bloco="revisao">
      <h2 id="adm-vg-revisao">
        Revisão: <span className="adm-num">{total}</span> {total === 1 ? "pendência aberta" : "pendências abertas"}
      </h2>
      <ul className="adm-pendencias__lista">
        {CLASSES_REVISAO.map((c) => (
          <li key={c}>
            <Link href={`/admin/revisao?f_classe=${c}`} className="chip">
              <strong className="adm-num">{dados.revisaoPorClasse[c]?.total ?? 0}</strong> {nomeDaClasse(c)}
            </Link>
          </li>
        ))}
      </ul>
      <p className="adm-ajuda">
        Por tipo de revisão.{" "}
        {vencidas > 0 ? (
          <strong>
            <Link href="/admin/revisao?f_vence=vencidas">
              {vencidas} {vencidas === 1 ? "vencida" : "vencidas"}
            </Link>
            .
          </strong>
        ) : (
          "Nenhuma vencida."
        )}{" "}
        {vencem > 0 ? (
          <strong>
            <Link href="/admin/revisao?f_vence=24h">
              {vencem} {vencem === 1 ? "vence" : "vencem"} em 24 h
            </Link>
            .
          </strong>
        ) : (
          "Nenhuma vence em 24 h."
        )}
      </p>
      <p className="adm-ajuda">
        Ações de decisão: {dados.revisaoAcoes.naFila} na fila, {dados.revisaoAcoes.emExecucao} em execução. <Link href="/admin/atividade">Ver Atividade</Link>
      </p>
      <p>
        <Link href="/admin/revisao">Ir para a Revisão</Link>
      </p>
    </section>
  );
}
