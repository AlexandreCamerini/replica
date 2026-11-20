"use client";

import { useEffect, useId, useRef, useState } from "react";
import { chaveDoRascunho, confirmacaoDeDecisao, lerRascunho, rascunhoVazio, serializarRascunho } from "../../lib/admin/confirmacao.ts";
import { enterConfirma } from "../../lib/admin/revisao-atalhos.ts";
import { ACOES_REVISAO, aplicavel, corpoDaDecisao, ehTextoDeModelo, FRASE_SEM_DESFAZER, MAX_JUSTIFICATIVA, MODELOS_JUSTIFICATIVA, modeloPadrao, modeloPorId, type AcaoRevisao } from "../../lib/admin/revisao-decisao.ts";
import { ROTULO_TIPO_VALOR, TIPOS_VALOR, tipoDoCampo, validarValor, type TipoValor } from "../../lib/admin/validar-valor.ts";
import { PainelConfirmacao } from "./painel-confirmacao.tsx";
import { ResultadoPedido } from "./resultado-pedido.tsx";
import { useRevisao } from "./revisao-divisao.tsx";
import { useAcaoPedido } from "./use-acao-pedido.ts";

export type ContextoDecisao = {
  campo: string;
  classe: string;
  fichaRotulo: string;
  /** o território pelo nome (ex.: "Adamantina (SP)") */
  territorio: string;
  /** valor vigente, já em texto */
  valorAtual: string;
  /** valores candidatos distintos das propostas ligadas à pendência */
  candidatos: string[];
};

const guardar = (chave: string, texto: string | null) => {
  try {
    if (texto === null) sessionStorage.removeItem(chave);
    else sessionStorage.setItem(chave, texto);
  } catch {
    // sessionStorage indisponível (janela privada, dado bloqueado): a tela funciona sem rascunho
  }
};

/**
 * Pedido de decisão sobre UMA pendência (spec §3.4). Grava SÓ o pedido (POST /admin/api/decisoes); quem valida e registra a decisão é o processador. Quem decide é a sessão: a tela mostra
 * "Decidindo como {nome}" e o servidor ignora qualquer nome vindo daqui (o `por` enviado só replica a autoria).
 * Teclado (com o foco fora de campo de texto, ver DivisaoRevisao): A/C/D/P escolhem a ação, preenchem o modelo de justificativa da ação e levam o foco à justificativa;
 * Enter na justificativa abre a confirmação, com o foco no botão; Enter confirma. Uma pendência: A, Enter, Enter (+ a justificativa, se o modelo não servir).
 * "Aplicar" SEMPRE passa pela confirmação, que escreve que não há desfazer. O que foi digitado fica em sessionStorage (rascunho por pendência: o formulário é remontado a cada pendência, `key`).
 * Depois de enviado, o contexto da Revisão abre a próxima pendência sozinho.
 */
export function FormDecisao({ pendenciaId, contexto, operadorNome }: { pendenciaId: string; contexto: ContextoDecisao; operadorNome: string }) {
  const uid = useId();
  const revisao = useRevisao();
  const justRef = useRef<HTMLTextAreaElement | null>(null);
  const [acao, setAcao] = useState<AcaoRevisao>("aprovar");
  const [justificativa, setJustificativa] = useState("");
  const [valor, setValor] = useState("");
  const [tipoValor, setTipoValor] = useState<TipoValor>(() => tipoDoCampo(contexto.campo));
  const [aplicar, setAplicar] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [recuperado, setRecuperado] = useState(false);
  const [pronto, setPronto] = useState(false); // o rascunho só é regravado depois de lido (senão o primeiro render apagaria o guardado)
  const { executar, emVoo, resposta, acomp, refMensagem } = useAcaoPedido();
  const pode = aplicavel(acao);
  const chave = chaveDoRascunho(pendenciaId);
  const ultimoPedido = useRef(revisao?.pedido?.n ?? 0); // um atalho de outra pendência não vale para esta, que acabou de abrir

  useEffect(() => {
    try {
      const r = lerRascunho(sessionStorage.getItem(chave));
      if (r && !rascunhoVazio(r)) {
        setAcao(r.acao as AcaoRevisao);
        setJustificativa(r.justificativa);
        setValor(r.valor);
        setAplicar(r.aplicar);
        setRecuperado(true);
      }
    } catch {
      // sem sessionStorage: segue sem rascunho
    }
    setPronto(true);
  }, [chave]);

  useEffect(() => {
    if (!pronto) return;
    const r = { acao, justificativa, valor, aplicar };
    // só o modelo de justificativa, sem valor nem aplicar, não é rascunho: não vale guardar nem avisar "recuperado"
    guardar(chave, rascunhoVazio(r) || (ehTextoDeModelo(justificativa) && valor.trim() === "" && !aplicar) ? null : serializarRascunho(r));
  }, [pronto, chave, acao, justificativa, valor, aplicar]);

  /** Troca a ação: o texto da justificativa acompanha, a não ser que a pessoa já tenha escrito o dela. O foco vai à justificativa. */
  const escolherAcao = (nova: AcaoRevisao, focar: boolean) => {
    if (confirmando || emVoo) return;
    setAcao(nova);
    if (!aplicavel(nova)) setAplicar(false);
    setJustificativa((atual) => (ehTextoDeModelo(atual) ? modeloPadrao(nova).texto : atual));
    setAviso(null);
    if (focar) queueMicrotask(() => justRef.current?.focus());
  };

  // atalho A/C/D/P vindo da Revisão
  useEffect(() => {
    if (!revisao?.pedido || revisao.pedido.n === ultimoPedido.current) return;
    ultimoPedido.current = revisao.pedido.n;
    if (confirmando || emVoo) {
      revisao.anunciar("Feche a confirmação para trocar de ação.");
      return;
    }
    escolherAcao(revisao.pedido.acao, true);
    revisao.anunciar(`Ação escolhida: ${ACOES_REVISAO.find((a) => a.v === revisao.pedido!.acao)?.rotulo}. Justificativa preenchida com o modelo; edite se precisar e aperte Enter.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revisao?.pedido]);

  const checagemDoValor = acao === "corrigir" ? validarValor(tipoValor, valor) : null;

  const conferir = () => {
    if (justificativa.trim() === "") return setAviso("A justificativa é obrigatória.");
    if (justificativa.length > MAX_JUSTIFICATIVA) return setAviso(`A justificativa passa de ${MAX_JUSTIFICATIVA} caracteres.`);
    if (checagemDoValor && !checagemDoValor.ok) return setAviso(checagemDoValor.erro);
    setAviso(null);
    setConfirmando(true);
  };

  const enviar = () => {
    const corpo = corpoDaDecisao({ pendenciaId, acao, justificativa, valor: checagemDoValor?.ok ? checagemDoValor.valor : undefined, aplicar: pode && aplicar, por: operadorNome });
    void executar("/admin/api/decisoes", corpo, () => {
      // sucesso: formulário limpo e rascunho descartado; a página é atualizada pelo ciclo da ação e a Revisão abre a próxima pendência
      setConfirmando(false);
      setJustificativa("");
      setValor("");
      setAplicar(false);
      setAcao("aprovar");
      setRecuperado(false);
      guardar(chave, null);
      revisao?.avancar(pendenciaId);
    });
  };

  const conf = confirmacaoDeDecisao({
    acao,
    aplicar: pode && aplicar,
    campo: contexto.campo,
    classe: contexto.classe,
    fichaRotulo: contexto.fichaRotulo,
    territorio: contexto.territorio,
    valorAtual: contexto.valorAtual,
    candidatos: contexto.candidatos,
    valorCorrigido: checagemDoValor?.ok ? checagemDoValor.valor : valor,
    justificativa,
    operador: operadorNome,
  });
  if (pode && aplicar) conf.avisos = [FRASE_SEM_DESFAZER, ...conf.avisos];

  const modelos = MODELOS_JUSTIFICATIVA[acao];
  const modeloAtual = modelos.find((m) => m.texto === justificativa.trim())?.id ?? "";

  return (
    <form
      onSubmit={(ev) => {
        ev.preventDefault();
        conferir();
      }}
      className="adm-form adm-rev__decisao"
      aria-label={`Ação de decisão sobre o campo ${contexto.campo}`}
      data-pendencia-form={pendenciaId}
    >
      <p className="adm-decidindo">
        Decidindo como <strong>{operadorNome}</strong>
      </p>
      {recuperado && <p className="adm-aviso">Rascunho recuperado deste navegador: confira antes de enviar.</p>}

      <div className="adm-campo" role="group" aria-labelledby={`${uid}-acao`}>
        <span id={`${uid}-acao`} className="adm-rev__rotulo">
          Ação
        </span>
        <div className="adm-rev__acoes">
          {ACOES_REVISAO.map((a) => (
            <button key={a.v} type="button" className="adm-botao adm-botao--secundario adm-rev__acao" aria-pressed={acao === a.v} aria-keyshortcuts={a.tecla} disabled={confirmando} onClick={() => escolherAcao(a.v, true)}>
              {a.rotulo} <kbd aria-hidden="true">{a.tecla}</kbd>
            </button>
          ))}
        </div>
      </div>

      <div className="adm-campo">
        <label htmlFor={`${uid}-modelo`}>Modelo de justificativa</label>
        <select
          id={`${uid}-modelo`}
          value={modeloAtual}
          disabled={confirmando}
          onChange={(e) => {
            const m = modeloPorId(acao, e.target.value);
            if (m) setJustificativa(m.texto);
          }}
        >
          <option value="">Texto próprio</option>
          {modelos.map((m) => (
            <option key={m.id} value={m.id}>
              {m.rotulo}
            </option>
          ))}
        </select>
      </div>
      <div className="adm-campo">
        <label htmlFor={`${uid}-just`}>Justificativa (obrigatória)</label>
        <textarea
          id={`${uid}-just`}
          ref={justRef}
          value={justificativa}
          onChange={(e) => setJustificativa(e.target.value)}
          onKeyDown={(e) => {
            if (enterConfirma(e.nativeEvent)) {
              e.preventDefault();
              conferir();
            }
          }}
          required
          rows={3}
          maxLength={MAX_JUSTIFICATIVA}
          disabled={confirmando}
          aria-describedby={`${uid}-dica`}
        />
        <span id={`${uid}-dica`} className="adm-ajuda">
          Enter abre a confirmação. Shift+Enter quebra a linha.
        </span>
      </div>

      {acao === "corrigir" && (
        <div className="adm-campo">
          <label htmlFor={`${uid}-valor`}>Valor corrigido (obrigatório)</label>
          <div className="adm-rev__valor">
            <select aria-label="Tipo do valor" value={tipoValor} onChange={(e) => setTipoValor(e.target.value as TipoValor)} disabled={confirmando}>
              {TIPOS_VALOR.map((t) => (
                <option key={t} value={t}>
                  {ROTULO_TIPO_VALOR[t]}
                </option>
              ))}
            </select>
            <input id={`${uid}-valor`} type="text" value={valor} onChange={(e) => setValor(e.target.value)} required autoComplete="off" disabled={confirmando} aria-invalid={valor.trim() !== "" && checagemDoValor?.ok === false} aria-describedby={`${uid}-valor-msg`} />
          </div>
          <span id={`${uid}-valor-msg`} className="adm-ajuda" role="status">
            {valor.trim() === "" ? `Informe o valor (${ROTULO_TIPO_VALOR[tipoValor]}).` : checagemDoValor?.ok ? `Valor aceito: ${checagemDoValor.valor}` : (checagemDoValor?.erro ?? "")}
          </span>
        </div>
      )}

      <div className="adm-campo adm-campo--linha">
        <input id={`${uid}-ap`} type="checkbox" checked={pode && aplicar} disabled={!pode || confirmando} onChange={(e) => setAplicar(e.target.checked)} />
        <label htmlFor={`${uid}-ap`}>Pedir que o processador aplique a decisão (só aprovar e corrigir; não há desfazer)</label>
      </div>
      <p className="adm-ajuda">Esta tela grava uma ação de decisão. A decisão é registrada, e aplicada se pedida, pelo processador.</p>

      {confirmando ? (
        <PainelConfirmacao conf={conf} emVoo={emVoo} onConfirmar={enviar} onVoltar={() => setConfirmando(false)} focoNoBotao />
      ) : (
        <button type="submit" className="adm-botao" disabled={emVoo} aria-busy={emVoo}>
          Pedir decisão
        </button>
      )}
      {aviso && (
        <p role="alert" className="adm-aviso adm-aviso--erro">
          {aviso}
        </p>
      )}
      <ResultadoPedido r={resposta} acomp={acomp} refMensagem={refMensagem} />
    </form>
  );
}
