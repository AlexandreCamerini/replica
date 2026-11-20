"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Confirmacao } from "../../lib/admin/confirmacao.ts";
import { classificarFalha } from "../../lib/admin/falhas.ts";
import { criarFilaLote, enviosDaJanela, JANELA_MS, LIMITE_POR_JANELA, minutosDeEnvioDaFila, segundosDeRetryAfter, type EstadoLote, type ItemLote, type RespostaEnvio } from "../../lib/admin/fila-lote.ts";
import { acaoDaDecisao, nomeDaClasse, tipoDaPendencia } from "../../lib/admin/rotulos.ts";
import { ACOES_DO_LOTE, aplicavel, FRASE_SEM_DESFAZER, MAX_JUSTIFICATIVA, MODELOS_JUSTIFICATIVA, ehTextoDeModelo, modeloPadrao, modeloPorId, type AcaoRevisao } from "../../lib/admin/revisao-decisao.ts";
import { idsIguaisA, montarLote, validarSelecaoLote, type MetaPendencia } from "../../lib/admin/revisao-lote.ts";
import { PainelConfirmacao } from "./painel-confirmacao.tsx";
import { useRevisao } from "./revisao-divisao.tsx";
import { useSelecaoLote } from "./tabela-console-selecao.tsx";

// Decisão em LOTE (spec §3.4), na barra de seleção da lista. Só pendências do mesmo tipo de revisão, do mesmo tipo e do mesmo campo: a seleção mista é recusada com o motivo escrito.
// Um pedido por pendência (POST /admin/api/decisoes), com `por` e justificativa replicados. O envio passa pela FILA no cliente (lib/admin/fila-lote.ts): até 20 por janela de 60 s,
// "12 de 45 enviados", espera o Retry-After de um 429, trata "já existe pedido igual" como sucesso e, numa falha, PARA e relata o item (nada concluído é reenviado).
// Ação "Corrigir" não existe em lote (cada pendência pede o próprio valor). "Aplicar" exige a confirmação, que diz que não há desfazer.
// Limpar a seleção (ou sair da página) no meio do envio interrompe a fila: o que já foi enviado fica enviado.

const ESPERA_REAL = (ms: number, sinal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (sinal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    sinal.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });

async function enviarDecisao(item: ItemLote): Promise<RespostaEnvio> {
  try {
    const r = await fetch("/admin/api/decisoes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(item.corpo), cache: "no-store" });
    const j = (await r.json().catch(() => null)) as { id?: unknown; novo?: unknown; erro?: unknown } | null;
    if (r.ok && j && typeof j.id === "string" && typeof j.novo === "boolean") return { ok: true, id: j.id, novo: j.novo };
    const f = classificarFalha({ status: r.status, mensagem: j && typeof j.erro === "string" ? j.erro : null });
    // o cabeçalho Retry-After só se lê aqui (enviar.ts não o repassa)
    return { ok: false, status: r.status, erro: f.mensagem, retryAfterS: r.status === 429 ? segundosDeRetryAfter(r.headers.get("retry-after")) : null };
  } catch {
    return { ok: false, status: null, erro: classificarFalha({ rede: true }).mensagem };
  }
}

async function lerEnviosRecentes(): Promise<number[]> {
  try {
    const r = await fetch("/admin/api/estado", { cache: "no-store" });
    if (!r.ok) return [];
    const j = (await r.json()) as { pedidosRecentes?: { criado_em?: unknown }[]; agora?: unknown };
    return enviosDaJanela(j.pedidosRecentes ?? [], j.agora, Date.now());
  } catch {
    return [];
  }
}

type Props = { meta: Readonly<Record<string, MetaPendencia>>; ordemDaPagina: readonly string[]; operadorNome: string };

export function LoteRevisao({ meta, ordemDaPagina, operadorNome }: Props) {
  const uid = useId();
  const router = useRouter();
  const revisao = useRevisao();
  const { selecionadas, total, limpar } = useSelecaoLote();
  const [acao, setAcao] = useState<AcaoRevisao>("aprovar");
  const [justificativa, setJustificativa] = useState(() => modeloPadrao("aprovar").texto);
  const [aplicar, setAplicar] = useState(false);
  const [etapa, setEtapa] = useState<"editando" | "confirmando" | "enviando">("editando");
  const [estado, setEstado] = useState<EstadoLote | null>(null);
  const [agora, setAgora] = useState(() => Date.now());
  const [aviso, setAviso] = useState<string | null>(null);
  const [fala, setFala] = useState("");
  const fila = useRef<ReturnType<typeof criarFilaLote> | null>(null);

  // a ordem é a da lista (não a da seleção): o lote sai na ordem da fila de revisão
  const ids = useMemo(() => ordemDaPagina.filter((id) => selecionadas.has(id)), [ordemDaPagina, selecionadas]);
  const validacao = useMemo(() => validarSelecaoLote(ids, meta), [ids, meta]);
  const rodando = etapa === "enviando" && estado !== null && (estado.situacao === "enviando" || estado.situacao === "aguardando");

  // interrompe a fila se o componente sai da tela (seleção limpa, página trocada)
  useEffect(() => () => fila.current?.parar(), []);

  // aviso do navegador ao sair com envio em curso
  useEffect(() => {
    if (!rodando) return;
    const f = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [rodando]);

  // contagem regressiva da espera
  useEffect(() => {
    if (!estado?.espera) return;
    const t = setInterval(() => setAgora(Date.now()), 1000);
    setAgora(Date.now());
    return () => clearInterval(t);
  }, [estado?.espera]);

  // fala (aria-live) só nos marcos: começo, a cada 10, espera, falha e fim; nunca a cada item
  const ultimoMarco = useRef("");
  useEffect(() => {
    if (!estado) return;
    let m = "";
    if (estado.situacao === "aguardando") m = estado.espera?.motivo === "janela" ? `Limite de ${LIMITE_POR_JANELA} ações por minuto: aguardando para enviar o resto. ${estado.enviados} de ${estado.total} enviados.` : "O servidor pediu para esperar um pouco; o envio continua sozinho.";
    else if (estado.situacao === "falhou") m = `Envio parado: ${estado.falhas.length} falha${estado.falhas.length === 1 ? "" : "s"}. ${estado.enviados} de ${estado.total} enviados.`;
    else if (estado.situacao === "parado") m = estado.motivoParada ?? `Envio parado. ${estado.enviados} de ${estado.total} enviados.`;
    else if (estado.situacao === "concluido") m = `Lote concluído: ${estado.enviados} de ${estado.total} decisões enviadas.`;
    else if (estado.enviados % 10 === 0) m = `${estado.enviados} de ${estado.total} enviados.`;
    if (m !== "" && m !== ultimoMarco.current) {
      ultimoMarco.current = m;
      setFala(m);
    }
  }, [estado]);

  const aoMudarAcao = (nova: AcaoRevisao) => {
    setAcao(nova);
    if (!aplicavel(nova)) setAplicar(false);
    setJustificativa((t) => (ehTextoDeModelo(t) ? modeloPadrao(nova).texto : t));
  };

  /** Seleciona só as pendências da página iguais à primeira selecionada (mesmo tipo de revisão, tipo e campo), clicando nas caixas da tabela (a seleção é da TabelaConsole). */
  const selecionarIguais = () => {
    if (ids.length === 0) return;
    const alvo = new Set(idsIguaisA(ids[0], ordemDaPagina, meta));
    for (const cx of document.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="sel"]')) if (cx.checked !== alvo.has(cx.value)) cx.click();
  };

  const montagem = useMemo(() => montarLote({ ids, meta, acao, justificativa, aplicar: aplicar && aplicavel(acao), por: operadorNome }), [ids, meta, acao, justificativa, aplicar, operadorNome]);

  const revisar = () => {
    if (!montagem.ok) return setAviso(montagem.erro);
    setAviso(null);
    setEtapa("confirmando");
  };

  const iniciar = async () => {
    if (!montagem.ok) return;
    setEtapa("enviando"); // já fecha o painel de confirmação: um segundo clique não abre outra fila
    // semeia a janela de 60 s com as ações recentes (de qualquer origem) antes do primeiro envio: o limite do servidor é por admin
    const enviosAnteriores = await lerEnviosRecentes();
    const f = criarFilaLote({ itens: montagem.itens, enviar: enviarDecisao, relogio: { agora: () => Date.now(), esperar: ESPERA_REAL }, enviosAnteriores, aoMudar: setEstado });
    fila.current = f;
    void f.iniciar().then((e) => {
      revisao?.marcarDecididas(e.idsConcluidos);
      router.refresh();
    });
  };

  const retomar = (incluirFalhas: boolean) => {
    void fila.current?.retomar(incluirFalhas).then((e) => {
      revisao?.marcarDecididas(e.idsConcluidos);
      router.refresh();
    });
  };

  if (total === 0) return null;

  const v = validacao;
  const conf: Confirmacao | null = montagem.ok && v.ok
    ? {
        titulo: "Confirme o lote de decisões",
        itens: [
          { rotulo: "Ação", valor: acaoDaDecisao(acao) },
          { rotulo: "Pendências", valor: `${v.total}, em um pedido cada` },
          { rotulo: "Tipo de revisão", valor: nomeDaClasse(v.classe) },
          { rotulo: "Tipo de pendência", valor: tipoDaPendencia(v.tipo) },
          { rotulo: "Campo", valor: v.campo },
          { rotulo: "Efeito", valor: aplicar && aplicavel(acao) ? "Cada decisão é registrada e o processador a aplica ao dado." : acao === "aprovar" ? "Cada decisão é registrada, mas NÃO é aplicada ao dado." : "Cada decisão é registrada; nenhum valor muda." },
          { rotulo: "Decidindo como", valor: operadorNome },
          { rotulo: "Justificativa (igual em todas)", valor: justificativa.trim() },
        ],
        botao: `Enviar ${v.total} ${v.total === 1 ? "decisão" : "decisões"}`,
        avisos: [
          ...(aplicar && aplicavel(acao) ? [FRASE_SEM_DESFAZER] : []),
          ...(v.total > LIMITE_POR_JANELA ? [`O limite é de ${LIMITE_POR_JANELA} ações por minuto: o envio leva cerca de ${minutosDeEnvioDaFila(v.total)} min a mais. Mantenha esta aba aberta; ela mostra o progresso.`] : []),
        ],
      }
    : null;

  const restantes = estado?.restantes ?? 0;
  const segEspera = estado?.espera ? Math.max(0, Math.ceil((estado.espera.ate - agora) / 1000)) : 0;

  return (
    <div className="adm-lote" role="group" aria-label="Decisão em lote">
      <p className="adm-sr" role="status" aria-live="polite">
        {fala}
      </p>

      {etapa === "editando" && (
        <>
          {!v.ok && (
            <div role="alert" className="adm-aviso adm-aviso--atencao" data-lote="recusado">
              <p>{v.motivo}</p>
              {v.discordantes.length > 0 && (
                <button type="button" className="adm-botao adm-botao--secundario" onClick={selecionarIguais}>
                  Selecionar só as iguais à primeira
                </button>
              )}
            </div>
          )}
          {v.ok && (
            <div className="adm-lote__resumo">
              <p>
                {v.total} {v.total === 1 ? "pendência" : "pendências"} de <strong>{v.campo}</strong> ({tipoDaPendencia(v.tipo)}, {nomeDaClasse(v.classe)}).{" "}
                <button type="button" className="adm-lote__link" onClick={selecionarIguais}>
                  Selecionar todas as iguais a esta nesta página
                </button>
              </p>
            </div>
          )}
          <div className="adm-lote__campos">
            <div className="adm-campo">
              <label htmlFor={`${uid}-acao`}>Ação do lote</label>
              <select id={`${uid}-acao`} value={acao} onChange={(e) => aoMudarAcao(e.target.value as AcaoRevisao)}>
                {ACOES_DO_LOTE.map((a) => (
                  <option key={a} value={a}>
                    {acaoDaDecisao(a)}
                  </option>
                ))}
              </select>
            </div>
            <div className="adm-campo">
              <label htmlFor={`${uid}-modelo`}>Modelo de justificativa</label>
              <select
                id={`${uid}-modelo`}
                value={MODELOS_JUSTIFICATIVA[acao].find((m) => m.texto === justificativa.trim())?.id ?? ""}
                onChange={(e) => {
                  const m = modeloPorId(acao, e.target.value);
                  if (m) setJustificativa(m.texto);
                }}
              >
                <option value="">Texto próprio</option>
                {MODELOS_JUSTIFICATIVA[acao].map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.rotulo}
                  </option>
                ))}
              </select>
            </div>
            <div className="adm-campo adm-lote__just">
              <label htmlFor={`${uid}-just`}>Justificativa (igual em todas as pendências)</label>
              <textarea id={`${uid}-just`} rows={2} maxLength={MAX_JUSTIFICATIVA} value={justificativa} onChange={(e) => setJustificativa(e.target.value)} required />
            </div>
            <div className="adm-campo adm-campo--linha">
              <input id={`${uid}-ap`} type="checkbox" checked={aplicar && aplicavel(acao)} disabled={!aplicavel(acao)} onChange={(e) => setAplicar(e.target.checked)} />
              <label htmlFor={`${uid}-ap`}>Pedir que o processador aplique (só aprovar; não há desfazer)</label>
            </div>
          </div>
          <button type="button" className="adm-botao" onClick={revisar} disabled={!v.ok}>
            Revisar lote ({v.ok ? v.total : total})
          </button>
          {aviso && (
            <p role="alert" className="adm-aviso adm-aviso--erro">
              {aviso}
            </p>
          )}
        </>
      )}

      {etapa === "confirmando" && conf && <PainelConfirmacao conf={conf} emVoo={false} onConfirmar={() => void iniciar()} onVoltar={() => setEtapa("editando")} />}

      {etapa === "enviando" && estado && (
        <div className="adm-lote__progresso" data-lote-situacao={estado.situacao}>
          <p className="adm-lote__contagem">
            <strong className="adm-num">
              {estado.enviados} de {estado.total}
            </strong>{" "}
            enviados
            {estado.jaExistiam > 0 ? ` (${estado.jaExistiam} já estavam na fila)` : ""}.
          </p>
          <progress value={estado.enviados} max={estado.total} aria-label="Progresso do envio do lote" />
          {estado.situacao === "aguardando" && (
            <p className="adm-ajuda">
              {estado.espera?.motivo === "janela" ? `Limite de ${LIMITE_POR_JANELA} ações por minuto (janela de ${JANELA_MS / 1000} s).` : "O servidor pediu para esperar."} Continua sozinho em {segEspera} s.
            </p>
          )}
          {estado.situacao === "concluido" && (
            <p className="adm-aviso" role="status">
              Lote concluído. O processador registra as decisões na ordem; acompanhe em Atividade.
            </p>
          )}
          {estado.situacao === "parado" && <p className="adm-aviso adm-aviso--atencao">{estado.motivoParada ?? "Envio parado."}</p>}
          {estado.falhas.length > 0 && (
            <div role="alert" className="adm-aviso adm-aviso--erro" data-lote="falha">
              <p>
                O envio parou. {estado.falhas.length === 1 ? "1 pendência falhou" : `${estado.falhas.length} pendências falharam`}; nada do que já foi enviado será reenviado.
              </p>
              <ul>
                {estado.falhas.map((f) => (
                  <li key={f.id}>
                    {f.rotulo}: {f.erro}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="adm-acoes">
            {rodando && (
              <button type="button" className="adm-botao adm-botao--secundario" onClick={() => fila.current?.parar()}>
                Parar o envio
              </button>
            )}
            {!rodando && (estado.falhas.length > 0 || restantes > 0) && (
              <>
                <button type="button" className="adm-botao" onClick={() => retomar(true)}>
                  Tentar de novo ({restantes + estado.falhas.length} {restantes + estado.falhas.length === 1 ? "pendente" : "pendentes"})
                </button>
                {estado.falhas.length > 0 && restantes > 0 && (
                  <button type="button" className="adm-botao adm-botao--secundario" onClick={() => retomar(false)}>
                    Continuar sem as que falharam
                  </button>
                )}
              </>
            )}
            {!rodando && (
              <button
                type="button"
                className="adm-botao adm-botao--secundario"
                onClick={() => {
                  setEtapa("editando");
                  setEstado(null);
                  limpar();
                }}
              >
                Fechar e limpar a seleção
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
