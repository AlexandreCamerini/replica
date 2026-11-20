// Visão geral (spec §3.1): tipos e regras puras. Alertas, em andamento, blocos Coleta e Revisão. Sem React, sem Next, sem banco: importável pelos testes.
// COLETA E REVISÃO NUNCA SÃO SOMADAS: nada aqui devolve um total que junte as duas.
import { nomeDoColetor } from "./coletar-agora.ts";
import { abaDoAlerta, hrefDaFicha } from "./fontes.ts";
import { descreverRecorte, nomeDaClasse, statusDaRodada } from "./rotulos.ts";

export type RodadaProblema = { id: string; coletor: string; modo: string; status: string; iniciada_em: string | null; finalizada_em: string | null };
export type RodadaEmAndamento = { id: string; coletor: string; modo: string; status: string; iniciada_em: string | null; decorrido_s: number; mensagem: string | null; feitas: number | null; total: number | null };
export type FonteAlerta = { slug: string; nome: string; estado: string; slaVencida: boolean; slaHoras: number | null; ultimaBoa: string | null };
export type RunBloqueado = { id: string; dataset: string; iniciado_em: string | null; regra: string | null };
export type PublicacaoRetida = { criado_em: string | null; invariantes: number; origem: string };
export type ReferenciasVencidas = { total: number; maisAntiga: string | null };
export type AcoesAtivas = { naFila: number; emExecucao: number };
export type DadosVisao = {
  agora: string | null;
  acoesComFalha24h: number;
  pendenciasVencidas: number;
  pendenciasVencem24h: number;
  rodadasComProblema: RodadaProblema[];
  emAndamento: RodadaEmAndamento[];
  coletaPorSituacao: Record<string, number>;
  revisaoPorClasse: Record<string, { total: number; vencidas: number; vencem24h: number }>;
  /** ações de COLETA (adm_pedidos): bloco Coleta */
  coletaAcoes: AcoesAtivas;
  /** ações de DECISÃO (adm_pedidos_decisao): bloco Revisão */
  revisaoAcoes: AcoesAtivas;
  /** F5b: fontes degradadas, suspensas ou com SLA vencida agora (calculada na hora) */
  fontesAlerta: FonteAlerta[];
  /** F5b: runs bloqueados pelo portão (7 dias, ainda não liberados por um run posterior) */
  runsBloqueados: RunBloqueado[];
  /** F5b: publicação retida (invariante quebrada, sem publicação liberada depois), ou null */
  publicacaoRetida: PublicacaoRetida | null;
  /** F5b: referências (ref_*) vencidas com alerta aberto */
  referenciasVencidas: ReferenciasVencidas;
};

const numero = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

/** Andamento do pedido (jsonb): `mensagem` e, SE o processador gravar, `feitas`/`total` numéricos (aí a tela desenha a barra). Hoje o processador só grava `etapa` e `mensagem`. */
export function lerAndamento(a: unknown): { mensagem: string | null; feitas: number | null; total: number | null } {
  if (a === null || typeof a !== "object" || Array.isArray(a)) return { mensagem: null, feitas: null, total: null };
  const o = a as Record<string, unknown>;
  const feitas = numero(o.feitas);
  const total = numero(o.total);
  const barra = feitas !== null && total !== null && total > 0 && feitas <= total;
  return {
    mensagem: typeof o.mensagem === "string" && o.mensagem.trim() !== "" ? o.mensagem.trim().slice(0, 200) : null,
    feitas: barra ? feitas : null,
    total: barra ? total : null,
  };
}

export type TomAlerta = "erro" | "alerta";
export type Alerta = { chave: string; tom: TomAlerta; texto: string; href: string; rotuloLink: string };

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

/** "há 3 min" / "há 1 h 05 min" a partir de segundos (sem relógio do navegador: vem do banco). */
export function duracaoCurta(s: number): string {
  const t = Math.max(0, Math.round(s));
  if (t < 60) return `${t} s`;
  const m = Math.floor(t / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${String(m % 60).padStart(2, "0")} min`;
}

export type EntradaAlertas = { dados: DadosVisao; processador: { parado: boolean; motivoParado: string | null } | null };

/** Alertas na ordem fixa: processador parado, execuções interrompidas ou com falha, ações com falha, pendências vencendo. Cada um com link para a causa. Sem alerta = lista vazia. */
export function alertasDaVisao({ dados, processador }: EntradaAlertas): Alerta[] {
  const out: Alerta[] = [];
  if (processador?.parado) out.push({ chave: "processador", tom: "erro", texto: `Processador parado${processador.motivoParado ? `: ${processador.motivoParado}` : ""}. As ações esperam na fila.`, href: "/admin/atividade?f_estado=na_fila", rotuloLink: "Ver a fila de ações" });
  for (const f of dados.fontesAlerta) {
    const href = hrefDaFicha(f.slug, abaDoAlerta(f.estado)) ?? "/admin/fontes";
    const estado = f.estado === "degradada" ? "degradada" : f.estado === "suspensa" ? "suspensa" : null;
    const texto = estado ? `Fonte ${f.nome} ${estado}${f.slaVencida ? " e com SLA vencida" : ""}.` : `Fonte ${f.nome} com SLA vencida${f.slaHoras ? ` (prazo de ${f.slaHoras} h)` : ""}.`;
    out.push({ chave: `fonte-${f.slug}`, tom: f.estado === "degradada" ? "erro" : "alerta", texto, href, rotuloLink: f.estado === "degradada" ? "Ver a etapa e o motivo" : "Ver a fonte" });
  }
  for (const b of dados.runsBloqueados) {
    out.push({ chave: `bloqueado-${b.id}`, tom: "erro", texto: `Execução ${b.dataset} bloqueada pelo portão${b.regra ? ` (regra ${b.regra})` : ""}. O dado anterior continua no ar.`, href: `/admin/execucoes/run/${b.id}`, rotuloLink: "Ver a regra, o medido e o esperado" });
  }
  if (dados.publicacaoRetida) {
    out.push({ chave: "publicacao", tom: "erro", texto: `Publicação retida: ${plural(dados.publicacaoRetida.invariantes, "invariante quebrada", "invariantes quebradas")}. O cache só renova no prazo (até 1 h).`, href: "/admin/execucoes?visao=publicacoes", rotuloLink: "Ver as publicações" });
  }
  if (dados.referenciasVencidas.total > 0) {
    out.push({ chave: "referencias", tom: "alerta", texto: `${plural(dados.referenciasVencidas.total, "referência vencida", "referências vencidas")}.`, href: "/admin/dicionario?aba=referencias", rotuloLink: "Ver as referências" });
  }
  for (const r of dados.rodadasComProblema) {
    out.push({
      chave: `rodada-${r.id}`,
      tom: r.status === "falhou" ? "erro" : "alerta",
      texto: `Execução ${nomeDoColetor({ id: r.coletor, rotulo: r.coletor })} ${r.status === "falhou" ? "com falha" : "interrompida"} (${statusDaRodada(r.status)}), nas últimas 24 h.`,
      href: `/admin/rodadas/${r.id}`,
      rotuloLink: "Ver a execução",
    });
  }
  if (dados.acoesComFalha24h > 0) {
    out.push({ chave: "acoes", tom: "erro", texto: `${plural(dados.acoesComFalha24h, "ação falhou", "ações falharam")} nas últimas 24 h.`, href: "/admin/atividade?f_estado=falhou&f_periodo=24h", rotuloLink: "Ver as ações que falharam" });
  }
  if (dados.pendenciasVencidas > 0) {
    out.push({ chave: "vencidas", tom: "erro", texto: `${plural(dados.pendenciasVencidas, "pendência de revisão vencida", "pendências de revisão vencidas")}.`, href: "/admin/revisao?f_vence=vencidas", rotuloLink: "Ver as vencidas" });
  }
  if (dados.pendenciasVencem24h > 0) {
    out.push({ chave: "vencendo", tom: "alerta", texto: `${plural(dados.pendenciasVencem24h, "pendência de revisão vence", "pendências de revisão vencem")} em 24 h.`, href: "/admin/revisao?f_vence=24h", rotuloLink: "Ver as que vencem em 24 h" });
  }
  return out;
}

/** Situações do bloco Coleta, na ordem de leitura. Só as que têm execução entram na tela. */
export const SITUACOES_COLETA = ["em_andamento", "aberta", "concluida", "interrompida", "falhou"] as const;

/** Classes do bloco Revisão, na ordem fixa da central. */
export const CLASSES_REVISAO = ["vinculo_sapl", "cobertura", "contato_mandato", "identidade"] as const;
export const rotuloDaClasse = nomeDaClasse;

/** Percentual da barra (0..100) ou null quando o andamento não traz "X de N". */
export const percentual = (feitas: number | null, total: number | null): number | null => (feitas !== null && total !== null && total > 0 ? Math.round((feitas / total) * 100) : null);

export const escopoDaExecucao = (recorte: unknown): string => descreverRecorte(recorte);
