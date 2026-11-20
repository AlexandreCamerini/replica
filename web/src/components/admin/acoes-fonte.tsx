"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { acaoDeEstado, confirmacaoDeEstadoFonte, MAX_ANOTACAO, MAX_JUSTIFICATIVA, MAX_RESPONSAVEL, montarPedidoFonte, pyStrip, textoSla, type AcaoFonte } from "../../lib/admin/fontes.ts";
import { DialogoColetar } from "./dialogo-coletar.tsx";
import { PainelConfirmacao } from "./painel-confirmacao.tsx";
import { ResultadoPedido } from "./resultado-pedido.tsx";
import { useAcaoPedido } from "./use-acao-pedido.ts";

// Ações da ficha da fonte (spec 3.2). TODAS gravam PEDIDO (POST /admin/api/pedidos, { tipo: "fonte", parametros }) pelo ciclo comum (use-acao-pedido: 429 já vira mensagem de operador,
// um envio por vez, acompanhamento até o processador terminar): a tela nunca altera a fonte (AC-19). Justificativa obrigatória em toda ação (a regra do servidor, espelhada em fontes.ts).
// Suspender e Reativar pedem confirmação com o efeito escrito; responsável, SLA e anotação são idempotentes e vão direto. Nenhum botão se chama "Salvar": cada um diz o que pede.

type Props = {
  slug: string;
  nome: string;
  estado: string;
  responsavel: string | null;
  slaEfetivo: number | null;
  slaDeclarado: number | null;
  anotacao: string | null;
  /** coletores do catálogo que usam esta fonte (vazio = fonte manual ou sem adaptador) */
  coletores: readonly { id: string; rotulo: string }[];
};

type Campo = { rotulo: string; tipo: "texto" | "area" | "numero"; inicial: string; ajuda: string; max?: number };

function FormAcao(p: {
  slug: string;
  acao: AcaoFonte;
  titulo: string;
  campo?: Campo;
  botao: string;
  emVoo: boolean;
  confirmacao?: (justificativa: string) => ReturnType<typeof confirmacaoDeEstadoFonte>;
  enviar: (corpo: unknown, aoSucesso: () => void) => void;
}) {
  const uid = useId();
  const [valor, setValor] = useState(p.campo?.inicial ?? "");
  const [justificativa, setJustificativa] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const vazia = pyStrip(justificativa) === "";

  const montar = () => montarPedidoFonte(p.slug, { acao: p.acao, valor: p.campo ? valor : undefined, justificativa });
  const limpar = () => {
    setJustificativa("");
    setConfirmando(false);
    setErro(null);
  };
  const pedir = () => {
    const r = montar();
    if (!r.ok) return setErro(r.erro);
    setErro(null);
    if (p.confirmacao) return setConfirmando(true);
    p.enviar(r.corpo, limpar);
  };
  const confirmar = () => {
    const r = montar();
    if (!r.ok) {
      setConfirmando(false);
      return setErro(r.erro);
    }
    p.enviar(r.corpo, limpar);
  };

  return (
    <form
      className="adm-fontes__acao"
      data-acao-fonte={p.acao}
      aria-labelledby={`${uid}-t`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!vazia && !p.emVoo) pedir();
      }}
    >
      <h3 id={`${uid}-t`}>{p.titulo}</h3>
      {p.campo && (
        <div className="adm-campo">
          <label htmlFor={`${uid}-v`}>{p.campo.rotulo}</label>
          {p.campo.tipo === "area" ? (
            <textarea id={`${uid}-v`} value={valor} onChange={(e) => setValor(e.target.value)} maxLength={p.campo.max} rows={3} aria-describedby={`${uid}-ajuda`} />
          ) : (
            <input id={`${uid}-v`} type="text" inputMode={p.campo.tipo === "numero" ? "numeric" : undefined} value={valor} onChange={(e) => setValor(e.target.value)} maxLength={p.campo.max} aria-describedby={`${uid}-ajuda`} autoComplete="off" />
          )}
          <span id={`${uid}-ajuda`} className="adm-ajuda">
            {p.campo.ajuda}
          </span>
        </div>
      )}
      <div className="adm-campo">
        <label htmlFor={`${uid}-j`}>Justificativa (obrigatória)</label>
        <textarea id={`${uid}-j`} value={justificativa} onChange={(e) => setJustificativa(e.target.value)} maxLength={MAX_JUSTIFICATIVA} rows={3} required aria-required="true" aria-describedby={`${uid}-jajuda`} />
        <span id={`${uid}-jajuda`} className="adm-ajuda">
          Diga por que. O texto fica no histórico da fonte e na Atividade. Até {MAX_JUSTIFICATIVA} caracteres.
        </span>
      </div>
      {erro && (
        <p role="alert" className="adm-fontes__erro">
          {erro}
        </p>
      )}
      {confirmando && p.confirmacao ? (
        <PainelConfirmacao conf={p.confirmacao(justificativa)} emVoo={p.emVoo} onConfirmar={confirmar} onVoltar={() => setConfirmando(false)} />
      ) : (
        <div className="adm-acoes">
          <button type="submit" className="adm-botao" disabled={vazia || p.emVoo} aria-disabled={vazia || p.emVoo} aria-busy={p.emVoo}>
            {p.botao}
          </button>
          {vazia && <span className="adm-ajuda">O botão libera quando a justificativa tiver texto.</span>}
        </div>
      )}
    </form>
  );
}

export function AcoesFonte({ slug, nome, estado, responsavel, slaEfetivo, slaDeclarado, anotacao, coletores }: Props) {
  const { executar, emVoo, resposta, acomp, refMensagem } = useAcaoPedido();
  const acaoEstado = acaoDeEstado(estado);
  const enviar = (corpo: unknown, aoSucesso: () => void) => void executar("/admin/api/pedidos", corpo, aoSucesso);

  return (
    <section className="adm-fontes__acoes" aria-labelledby="adm-fontes-acoes-t" data-bloco="acoes-fonte">
      <h2 id="adm-fontes-acoes-t">Ações sobre a fonte</h2>
      <p className="adm-ajuda">
        Cada ação é um pedido gravado na fila; o processador a aplica e nada muda nesta tela até lá. Acompanhe em <Link href="/admin/atividade">Atividade</Link>. A nota da fonte (as cinco medidas) é calculada pelo sistema e nunca é editada à mão.
      </p>

      <div className="adm-fontes__acao" data-acao-fonte="coletar">
        <h3>Coletar agora</h3>
        {coletores.length > 0 ? (
          <>
            <p className="adm-ajuda">Abre o diálogo de coleta já no escopo desta fonte ({coletores.map((c) => c.rotulo).join("; ")}).</p>
            <DialogoColetar fonte={slug} escopoInicial="fonte" rotuloBotao="Coletar agora" />
          </>
        ) : (
          <p className="adm-ajuda">Esta fonte não tem coletor no catálogo (é manual ou entra por outro caminho): não há o que coletar por esta tela.</p>
        )}
      </div>

      {acaoEstado === "suspender" && (
        <FormAcao
          slug={slug}
          acao="suspender"
          titulo="Suspender a fonte"
          botao="Pedir suspensão"
          emVoo={emVoo}
          confirmacao={(j) => confirmacaoDeEstadoFonte({ acao: "suspender", nome, slug, justificativa: j })}
          enviar={enviar}
        />
      )}
      {acaoEstado === "reativar" && (
        <FormAcao slug={slug} acao="reativar" titulo="Reativar a fonte" botao="Pedir reativação" emVoo={emVoo} confirmacao={(j) => confirmacaoDeEstadoFonte({ acao: "reativar", nome, slug, justificativa: j })} enviar={enviar} />
      )}
      {acaoEstado === null && (
        <div className="adm-fontes__acao" data-acao-fonte="estado-indisponivel">
          <h3>Suspender ou reativar</h3>
          <p className="adm-ajuda">Fonte aposentada: nenhuma ação de estado se aplica por esta tela. Aposentar e desfazer a aposentadoria ficam na linha de comando.</p>
        </div>
      )}

      <FormAcao
        slug={slug}
        acao="responsavel"
        titulo="Definir responsável"
        campo={{ rotulo: "Responsável", tipo: "texto", inicial: responsavel ?? "", ajuda: `Nome de quem responde por esta fonte, até ${MAX_RESPONSAVEL} caracteres. Vazio remove o responsável.`, max: MAX_RESPONSAVEL }}
        botao="Pedir: definir responsável"
        emVoo={emVoo}
        enviar={enviar}
      />
      <FormAcao
        slug={slug}
        acao="sla"
        titulo="Ajustar o SLA"
        campo={{
          rotulo: "SLA em horas",
          tipo: "numero",
          inicial: slaEfetivo !== null && slaEfetivo !== slaDeclarado ? String(slaEfetivo) : "",
          ajuda: `Número inteiro de horas maior que zero. Vazio remove o ajuste e volta ao SLA declarado no cadastro (${textoSla(slaDeclarado)}).`,
          max: 9,
        }}
        botao="Pedir: ajustar o SLA"
        emVoo={emVoo}
        enviar={enviar}
      />
      <FormAcao
        slug={slug}
        acao="anotacao"
        titulo="Registrar anotação"
        campo={{ rotulo: "Anotação", tipo: "area", inicial: anotacao ?? "", ajuda: `Texto livre sobre a fonte, até ${MAX_ANOTACAO} caracteres. Vazio apaga a anotação atual.`, max: MAX_ANOTACAO }}
        botao="Pedir: registrar anotação"
        emVoo={emVoo}
        enviar={enviar}
      />

      <div data-bloco="resultado-pedido-fonte">
        <ResultadoPedido r={resposta} acomp={acomp} refMensagem={refMensagem} />
      </div>
    </section>
  );
}
