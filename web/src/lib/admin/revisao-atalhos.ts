// Atalhos de teclado da revisão (F5a, spec §3.4): J/K navegam, A/C/D/P escolhem a ação, "?" abre a ajuda. Funções puras (sem DOM), testáveis.
// O "Enter confirma" não é global: vale dentro da justificativa (Enter abre a confirmação; Shift+Enter quebra linha) e no botão de confirmar; fora de campo, Enter segue
// o comportamento nativo do elemento focado. Nenhum atalho dispara com Ctrl, Meta ou Alt, nem com o foco em campo de texto, lista ou área de texto.
import type { AcaoRevisao } from "./revisao-decisao.ts";

export type TeclaEntrada = { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean };
export type AlvoEntrada = { tagName?: string | null; type?: string | null; isContentEditable?: boolean | null };

export type Atalho = { tipo: "navegar"; dir: 1 | -1 } | { tipo: "acao"; acao: AcaoRevisao } | { tipo: "ajuda" };

const POR_TECLA: Readonly<Record<string, Atalho>> = {
  j: { tipo: "navegar", dir: 1 },
  k: { tipo: "navegar", dir: -1 },
  a: { tipo: "acao", acao: "aprovar" },
  c: { tipo: "acao", acao: "corrigir" },
  d: { tipo: "acao", acao: "descartar" },
  p: { tipo: "acao", acao: "pedir_confirmacao" },
  "?": { tipo: "ajuda" },
};

const TIPOS_SEM_DIGITACAO = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);

/** O foco está onde a pessoa digita (ou escolhe numa lista)? Aí as letras são dela, não atalho. */
export function alvoEDigitacao(a: AlvoEntrada): boolean {
  if (a.isContentEditable) return true;
  const tag = (a.tagName ?? "").toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !TIPOS_SEM_DIGITACAO.has((a.type ?? "text").toLowerCase());
  return false;
}

/** A tecla é um atalho neste momento? Sem modificador de sistema e fora de campo de digitação. */
export function atalhoDaTecla(t: TeclaEntrada, alvo: AlvoEntrada): Atalho | null {
  if (t.ctrlKey || t.metaKey || t.altKey) return null;
  if (alvoEDigitacao(alvo)) return null;
  return Object.hasOwn(POR_TECLA, t.key.toLowerCase()) ? POR_TECLA[t.key.toLowerCase()] : null;
}

/**
 * Próxima pendência na ordem da lista, a partir da atual, na direção `dir`. `ignorar`: ids que não entram (ex.: já decididos nesta sessão, que seguem "abertos" até o
 * processador aplicar). Sem atual: a primeira (dir 1) ou a última (dir -1) que não esteja ignorada. Sem candidata: null.
 */
export function proximaPendencia(ids: readonly string[], atual: string | null, dir: 1 | -1, ignorar: ReadonlySet<string> = new Set()): string | null {
  const i = atual === null ? -1 : ids.indexOf(atual);
  let k = i === -1 ? (dir === 1 ? 0 : ids.length - 1) : i + dir;
  for (; k >= 0 && k < ids.length; k += dir) if (!ignorar.has(ids[k])) return ids[k];
  return null;
}

/** Enter na justificativa abre a confirmação; Shift+Enter quebra a linha; Enter durante composição (IME) é da composição. */
export function enterConfirma(t: TeclaEntrada & { shiftKey?: boolean; isComposing?: boolean }): boolean {
  return t.key === "Enter" && !t.shiftKey && !t.ctrlKey && !t.metaKey && !t.altKey && !t.isComposing;
}

/**
 * Marca de "decidida" que não pode sobreviver a uma falha: a pendência que a lista mostra SEM ação ativa, depois de ter sido vista COM ação ativa (na fila ou em execução),
 * e que continua na lista (aberta), teve o pedido terminado sem decidir (falhou ou foi interrompido). Sai da marca (`decididas`) e da lista de vistas; devolve os ids retirados.
 * Muta os dois conjuntos recebidos. Pendência que sumiu da lista foi decidida de verdade: nada a fazer.
 */
export function retirarMarcaDeFalha(decididas: Set<string>, vistasAtivas: Set<string>, itens: readonly { id: string; ativo: boolean }[]): string[] {
  const retiradas: string[] = [];
  for (const i of itens) {
    if (i.ativo) {
      if (decididas.has(i.id)) vistasAtivas.add(i.id);
    } else if (decididas.has(i.id) && vistasAtivas.has(i.id)) {
      decididas.delete(i.id);
      vistasAtivas.delete(i.id);
      retiradas.push(i.id);
    }
  }
  return retiradas;
}
