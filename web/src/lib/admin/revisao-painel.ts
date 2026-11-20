// Regras puras do PAINEL do registro na revisão (F5a, spec §3.4): ordem dos campos, linha do tempo do histórico, trecho com o termo destacado e link seguro da evidência.
// Sem React, sem Next, sem banco. O dado vem de `ficha()` (consultas.ts); aqui só se organiza.
import { paraData } from "./tempo.ts";
import { acaoDaDecisao, statusDoPedido } from "./rotulos.ts";

export type Reg = Record<string, unknown>;
export type CampoFicha = {
  campo: string;
  valorVigente: unknown;
  pendencia: Reg | null;
  propostas: Reg[];
  decisoes: Reg[];
  pareceres: Reg[];
  pedidosDecisao: Reg[];
};

const texto = (v: unknown): string => (typeof v === "string" && v.trim() !== "" ? v : "não informado");

/** Campo com pendência ABERTA? (decidida não pede nada). */
export const temPendenciaAberta = (c: CampoFicha): boolean => c.pendencia !== null && c.pendencia.status === "aberta";

/**
 * Campos do painel: com pendência aberta no topo (o da pendência selecionada primeiro; os demais na ordem em que `ficha()` os traz, que é a do nome do campo),
 * e o resto recolhido. Um campo sem nada para mostrar (sem proposta, sem pendência, sem decisão, sem parecer e sem ação) continua na lista de recolhidos, só com o valor vigente.
 */
export function organizarCampos(campos: readonly CampoFicha[], selecionado: string | null): { comPendencia: CampoFicha[]; demais: CampoFicha[] } {
  const com = campos.filter(temPendenciaAberta);
  const demais = campos.filter((c) => !temPendenciaAberta(c));
  if (selecionado !== null) com.sort((a, b) => Number(b.campo === selecionado) - Number(a.campo === selecionado));
  return { comPendencia: com, demais };
}

export type EventoHistorico = { quando: Date | null; tipo: "pendencia" | "reaberta" | "evidencia" | "parecer" | "acao" | "decisao" | "aplicada"; rotulo: string; detalhe: string };

/** Histórico do campo em ordem cronológica (do mais antigo ao mais novo). Eventos sem data vão para o fim. Um evento por fato: pendência aberta, evidência lida, parecer, ação de decisão, decisão e aplicação. */
export function linhaDoTempo(c: CampoFicha): EventoHistorico[] {
  const ev: EventoHistorico[] = [];
  if (c.pendencia) {
    ev.push({ quando: paraData(c.pendencia.criada_em), tipo: "pendencia", rotulo: "Pendência aberta", detalhe: texto(c.pendencia.pergunta) });
    if (c.pendencia.reaberta === true) ev.push({ quando: null, tipo: "reaberta", rotulo: "Pendência reaberta", detalhe: c.pendencia.motivo_reabertura === "evidencia_mudou" ? "a evidência mudou" : c.pendencia.motivo_reabertura === "registro_mudou" ? "o registro mudou" : "motivo não registrado" });
  }
  for (const p of c.propostas) ev.push({ quando: paraData(p.lida_em) ?? paraData(p.criada_em), tipo: "evidencia", rotulo: "Evidência lida", detalhe: `fonte ${texto(p.fonte_slug)}` });
  for (const a of c.pareceres) ev.push({ quando: paraData(a.criada_em), tipo: "parecer", rotulo: "Parecer automático (teste)", detalhe: `modo ${texto(a.modo)}` });
  for (const p of c.pedidosDecisao) {
    ev.push({
      quando: paraData(p.criado_em),
      tipo: "acao",
      rotulo: `Ação na fila: ${acaoDaDecisao(String(p.acao))}`,
      detalhe: `por ${texto(p.por_nome)}, ${statusDoPedido(String(p.status))}${p.aplicar === true ? ", com aplicação" : ""}${typeof p.erro === "string" && p.erro !== "" ? `. Erro do processador: ${p.erro}` : ""}`,
    });
  }
  for (const d of c.decisoes) {
    ev.push({ quando: paraData(d.criada_em), tipo: "decisao", rotulo: `Decisão: ${acaoDaDecisao(String(d.acao))}`, detalhe: `por ${texto(d.decidido_por_nome)}. Justificativa: ${texto(d.justificativa)}` });
    if (d.aplicada === true) ev.push({ quando: paraData(d.aplicada_em), tipo: "aplicada", rotulo: "Decisão aplicada ao dado", detalhe: "não há desfazer" });
  }
  const t = (e: EventoHistorico): number => (e.quando ? e.quando.getTime() : Number.POSITIVE_INFINITY);
  return ev.sort((a, b) => (t(a) === t(b) ? 0 : t(a) < t(b) ? -1 : 1));
}

export type TrechoDestacado = { texto: string; destaque: boolean };

/** Trecho da evidência com o termo (o valor proposto) em destaque, sem diferenciar maiúscula de minúscula. Termo curto demais (< 2) ou ausente: sem destaque. */
export function destacarTermo(trecho: string, termo: string | null): TrechoDestacado[] {
  if (trecho === "") return [];
  const t = termo?.trim() ?? "";
  if (t.length < 2) return [{ texto: trecho, destaque: false }];
  const baixo = trecho.toLowerCase();
  const alvo = t.toLowerCase();
  if (baixo.length !== trecho.length) return [{ texto: trecho, destaque: false }]; // maiúscula que muda de tamanho ao baixar: sem destaque, nunca um destaque torto
  const saida: TrechoDestacado[] = [];
  let i = 0;
  for (;;) {
    const j = baixo.indexOf(alvo, i);
    if (j === -1) break;
    if (j > i) saida.push({ texto: trecho.slice(i, j), destaque: false });
    saida.push({ texto: trecho.slice(j, j + alvo.length), destaque: true });
    i = j + alvo.length;
  }
  if (i < trecho.length) saida.push({ texto: trecho.slice(i), destaque: false });
  return saida;
}

/** Endereço da evidência como link só se o protocolo é http ou https (nunca javascript:, data: etc.). */
export function urlSegura(url: unknown): string | null {
  if (typeof url !== "string" || url.trim() === "" || /\s/.test(url.trim())) return null;
  try {
    const u = new URL(url.trim());
    return (u.protocol === "https:" || u.protocol === "http:") && u.hostname !== "" ? u.href : null;
  } catch {
    return null;
  }
}

/** Candidatos distintos (em texto) das propostas do campo, na ordem das propostas. */
export function candidatosDoCampo(propostas: readonly Reg[], mostrar: (v: unknown) => string): string[] {
  return [...new Set(propostas.map((p) => p.valor_candidato).filter((v) => v !== null && v !== undefined).map(mostrar))];
}

const UUID_RODADA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Endereço da execução que gerou a proposta (`rodada_id` do SQL da ficha); sem id válido: null (nunca monta link torto). */
export const hrefDaExecucao = (rodadaId: unknown): string | null => (typeof rodadaId === "string" && UUID_RODADA.test(rodadaId) ? `/admin/rodadas/${rodadaId.toLowerCase()}` : null);

/** A execução mais recente entre as propostas (por leitura, depois por criação; empate: a última da lista). Nenhuma com execução: null. */
export function execucaoMaisRecente(propostas: readonly Reg[]): string | null {
  let melhor: { href: string; t: number; i: number } | null = null;
  propostas.forEach((p, i) => {
    const href = hrefDaExecucao(p.rodada_id);
    if (href === null) return;
    const t = (paraData(p.lida_em) ?? paraData(p.criada_em))?.getTime() ?? Number.NEGATIVE_INFINITY;
    if (melhor === null || t >= melhor.t) melhor = { href, t, i };
  });
  return melhor === null ? null : (melhor as { href: string }).href;
}
