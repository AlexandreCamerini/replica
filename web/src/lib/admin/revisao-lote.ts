// Seleção e montagem do LOTE de decisões (F5a, spec §3.4). Funções puras, sem React, sem Next.
// Regra: o lote só vale para pendências do mesmo tipo de revisão, do mesmo tipo de pendência E do mesmo campo (o campo sem o valor pessoal: `contato_mandato` guarda `<tipo>:<valor>`; só o prefixo compara).
// Pendência com decisão já na fila ou em execução (`pedidoAtivo`) não entra no lote: seria uma segunda decisão sobre a mesma pendência. Misturar é recusado, com o motivo escrito.
// Um pedido por pendência, com autoria (`por`) e justificativa replicadas. A fila de envio (20 por minuto) é de fila-lote.ts.
import { nomeDaClasse, tipoDaPendencia } from "./rotulos.ts";
import { corpoDaDecisao, ACOES_DO_LOTE, aplicavel, type AcaoRevisao } from "./revisao-decisao.ts";
import type { ItemLote } from "./fila-lote.ts";
import { prefixoDoCampo } from "./revisao-url.ts";

export type MetaPendencia = { id: string; classe: string; tipo: string; campo: string; rotulo: string; pedidoAtivo?: boolean };

export type ValidacaoLote =
  | { ok: true; classe: string; tipo: string; campo: string; total: number }
  | { ok: false; motivo: string; discordantes: string[] };

const chaveDe = (m: MetaPendencia): string => `${m.classe}\u0000${m.tipo}\u0000${prefixoDoCampo(m.campo)}`;

/** A seleção é homogênea? A primeira pendência (na ordem em que `ids` vem) é a referência. */
export function validarSelecaoLote(ids: readonly string[], meta: Readonly<Record<string, MetaPendencia>>): ValidacaoLote {
  if (ids.length === 0) return { ok: false, motivo: "Nenhuma pendência selecionada.", discordantes: [] };
  const metas: MetaPendencia[] = [];
  for (const id of ids) {
    const m = meta[id];
    if (!m) return { ok: false, motivo: "Há pendência selecionada que não está mais nesta página. Limpe a seleção e escolha de novo.", discordantes: [id] };
    metas.push(m);
  }
  const comPedido = metas.filter((m) => m.pedidoAtivo === true);
  if (comPedido.length > 0) {
    return {
      ok: false,
      motivo: `${comPedido.length === 1 ? "1 pendência selecionada já tem" : `${comPedido.length} pendências selecionadas já têm`} uma decisão na fila ou em execução e não entra${comPedido.length === 1 ? "" : "m"} no lote. Desmarque ${comPedido.length === 1 ? "essa" : "essas"} e envie de novo.`,
      discordantes: comPedido.map((m) => m.id),
    };
  }
  const base = metas[0];
  const disc = metas.filter((m) => chaveDe(m) !== chaveDe(base));
  if (disc.length === 0) return { ok: true, classe: base.classe, tipo: base.tipo, campo: prefixoDoCampo(base.campo), total: metas.length };
  const difere: string[] = [];
  if (disc.some((m) => m.classe !== base.classe)) difere.push("tipos de revisão");
  if (disc.some((m) => m.tipo !== base.tipo)) difere.push("tipos de pendência");
  if (disc.some((m) => prefixoDoCampo(m.campo) !== prefixoDoCampo(base.campo))) difere.push("campos");
  return {
    ok: false,
    motivo: `A seleção mistura ${difere.join(" e ")} diferentes (${disc.length} de ${metas.length} fogem de "${prefixoDoCampo(base.campo)}", ${tipoDaPendencia(base.tipo)}, ${nomeDaClasse(base.classe)}). O lote vale só para pendências do mesmo tipo e do mesmo campo.`,
    discordantes: disc.map((m) => m.id),
  };
}

/** Ids da página iguais à referência (mesma classe, mesmo tipo e mesmo campo), na ordem da lista. Referência desconhecida: nenhum. */
export function idsIguaisA(refId: string, ordemDaPagina: readonly string[], meta: Readonly<Record<string, MetaPendencia>>): string[] {
  const ref = meta[refId];
  if (!ref) return [];
  return ordemDaPagina.filter((id) => meta[id] !== undefined && meta[id].pedidoAtivo !== true && chaveDe(meta[id]) === chaveDe(ref));
}

export type EntradaLote = { ids: readonly string[]; meta: Readonly<Record<string, MetaPendencia>>; acao: AcaoRevisao; justificativa: string; aplicar: boolean; por: string };

export type MontagemLote = { ok: true; itens: ItemLote[] } | { ok: false; erro: string };

/** Um pedido por pendência, na ordem de `ids`, com `por` e justificativa iguais. Recusa o que o servidor recusaria (ação fora do lote, justificativa vazia, aplicar sem aprovar). */
export function montarLote(e: EntradaLote): MontagemLote {
  if (!ACOES_DO_LOTE.includes(e.acao)) return { ok: false, erro: "Esta ação não está disponível em lote." };
  if (e.justificativa.trim() === "") return { ok: false, erro: "A justificativa é obrigatória." };
  if (e.por.trim() === "") return { ok: false, erro: "Sem identificação do operador." };
  const v = validarSelecaoLote(e.ids, e.meta);
  if (!v.ok) return { ok: false, erro: v.motivo };
  if (e.aplicar && !aplicavel(e.acao)) return { ok: false, erro: "Só aprovar se aplica." };
  return {
    ok: true,
    itens: e.ids.map((id) => ({
      id,
      rotulo: e.meta[id].rotulo,
      corpo: corpoDaDecisao({ pendenciaId: id, acao: e.acao, justificativa: e.justificativa, aplicar: e.aplicar, por: e.por }),
    })),
  };
}
