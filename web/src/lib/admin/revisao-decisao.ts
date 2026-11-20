// Regras puras da DECISÃO na revisão (F5a, spec §3.4): ações e teclas, modelos de justificativa por motivo, frase de "não há desfazer" e o corpo do pedido.
// Sem React, sem Next. Importável pelos testes. A tela só grava PEDIDO (POST /admin/api/decisoes); o processador valida e aplica (AC-19).

export type AcaoRevisao = "aprovar" | "corrigir" | "descartar" | "pedir_confirmacao";

export const ACOES_REVISAO: readonly { v: AcaoRevisao; rotulo: string; tecla: string }[] = [
  { v: "aprovar", rotulo: "Aprovar", tecla: "A" },
  { v: "corrigir", rotulo: "Corrigir", tecla: "C" },
  { v: "descartar", rotulo: "Descartar", tecla: "D" },
  { v: "pedir_confirmacao", rotulo: "Pedir confirmação", tecla: "P" },
];

/** Só aprovar e corrigir se aplicam (o servidor recusa `aplicar` nas outras). */
export const ACOES_QUE_APLICAM: readonly AcaoRevisao[] = ["aprovar", "corrigir"];
export const aplicavel = (acao: string): boolean => (ACOES_QUE_APLICAM as readonly string[]).includes(acao);

/** Ações disponíveis em LOTE: "corrigir" fica de fora (cada pendência pede o próprio valor; um valor único para várias é erro fácil e sem desfazer). */
export const ACOES_DO_LOTE: readonly AcaoRevisao[] = ["aprovar", "descartar", "pedir_confirmacao"];

export const FRASE_SEM_DESFAZER = "Decisão aplicada não tem desfazer: depois que o processador aplica, o valor só volta a mudar por uma nova decisão.";

export type ModeloJustificativa = { id: string; rotulo: string; texto: string };

/** Modelos por motivo. O primeiro de cada ação é o padrão que a tecla de atalho preenche; o texto é sempre editável. */
export const MODELOS_JUSTIFICATIVA: Readonly<Record<AcaoRevisao, readonly ModeloJustificativa[]>> = {
  aprovar: [
    { id: "evidencia_confere", rotulo: "Evidência confere", texto: "Conferi a evidência na fonte e o valor proposto confere." },
    { id: "fonte_oficial", rotulo: "Fonte oficial confirma", texto: "A fonte oficial citada confirma o valor proposto." },
    { id: "registro_mudou", rotulo: "Registro mudou e a proposta o acompanha", texto: "O registro mudou na origem e a proposta reflete a mudança." },
  ],
  corrigir: [
    { id: "valor_da_fonte", rotulo: "Valor conforme a fonte", texto: "Corrigi o valor conforme a fonte citada na evidência." },
    { id: "formato", rotulo: "Ajuste de formato", texto: "O valor proposto estava certo, mas em formato incorreto; ajustei o formato." },
  ],
  descartar: [
    { id: "sem_base", rotulo: "Evidência não sustenta", texto: "A evidência não sustenta a proposta." },
    { id: "duplicada", rotulo: "Pendência duplicada", texto: "Pendência duplicada de outra já tratada." },
    { id: "fonte_desatualizada", rotulo: "Fonte desatualizada", texto: "A fonte está desatualizada em relação ao valor vigente." },
  ],
  pedir_confirmacao: [
    { id: "fontes_divergem", rotulo: "Fontes divergem", texto: "As fontes divergem; preciso de uma segunda confirmação antes de decidir." },
    { id: "evidencia_fraca", rotulo: "Evidência insuficiente", texto: "A evidência é insuficiente para decidir; peço confirmação em outra fonte." },
  ],
};

export const modeloPadrao = (acao: AcaoRevisao): ModeloJustificativa => MODELOS_JUSTIFICATIVA[acao][0];

export function modeloPorId(acao: AcaoRevisao, id: string): ModeloJustificativa | null {
  return MODELOS_JUSTIFICATIVA[acao].find((m) => m.id === id) ?? null;
}

/** O texto é um dos modelos da ação (sem edição)? Serve para trocar o texto sozinho ao mudar a ação, sem pisar no que a pessoa escreveu. */
export function ehTextoDeModelo(texto: string): boolean {
  const t = texto.trim();
  if (t === "") return true;
  return (Object.values(MODELOS_JUSTIFICATIVA) as (readonly ModeloJustificativa[])[]).some((lista) => lista.some((m) => m.texto === t));
}

export const MAX_JUSTIFICATIVA = 4000;

export type EntradaCorpoDecisao = { pendenciaId: string; acao: AcaoRevisao; justificativa: string; valor?: string; aplicar?: boolean; por?: string };

/** Corpo do POST /admin/api/decisoes. `por` replica a autoria (o servidor usa a sessão e ignora o texto); `aplicar` só vai com aprovar e corrigir. */
export function corpoDaDecisao(e: EntradaCorpoDecisao): Record<string, unknown> {
  const corpo: Record<string, unknown> = { pendencia_id: e.pendenciaId, acao: e.acao, justificativa: e.justificativa.trim() };
  if (e.por !== undefined && e.por.trim() !== "") corpo.por = e.por.trim();
  if (e.valor !== undefined && e.valor.trim() !== "") corpo.valor = e.valor.trim();
  if (e.aplicar === true && aplicavel(e.acao)) corpo.aplicar = true;
  return corpo;
}
