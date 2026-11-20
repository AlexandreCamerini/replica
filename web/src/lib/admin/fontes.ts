// Fontes do console de coleta (D338 F5b, spec 3.2): lógica PURA (sem React, sem Next, sem banco), importável pelos testes e pelos componentes.
// Contém: rótulos de operador, filtros e ordem da URL (só de listas fechadas), as 5 medidas em barras, formatação, o validador do pedido de fonte espelhando o servidor
// (sql.ts `validarPedidoFonte`; copiado, não importado, para não levar sql.ts ao cliente) e os textos de confirmação.
import { colunaProibida, lerFiltros, lerOrdem, type Direcao, type ParamsUrl } from "./tabela-url.ts";
import type { TomStatus } from "./status-tela.ts";

// ------------------------------------------------------------------------------------------------------------------------ vocabulário

export const ESTADOS_FONTE = ["ativa", "degradada", "suspensa", "aposentada"] as const;
export type EstadoFonte = (typeof ESTADOS_FONTE)[number];

export const NIVEIS_CONFIANCA = [
  { valor: "oficial_primaria", rotulo: "Oficial, primária" },
  { valor: "oficial_secundaria", rotulo: "Oficial, secundária" },
  { valor: "curadoria", rotulo: "Curadoria" },
  { valor: "ia", rotulo: "Inteligência artificial" },
] as const;

export const ACESSOS = [
  { valor: "api", rotulo: "API" },
  { valor: "arquivo", rotulo: "Arquivo" },
  { valor: "manual", rotulo: "Manual" },
  { valor: "ia", rotulo: "Inteligência artificial" },
] as const;

export const rotuloNivel = (v: string | null | undefined): string => NIVEIS_CONFIANCA.find((n) => n.valor === v)?.rotulo ?? (v ? v.replaceAll("_", " ") : "sem nível");
export const rotuloAcesso = (v: string | null | undefined): string => ACESSOS.find((a) => a.valor === v)?.rotulo ?? (v ? v : "sem acesso");

export const ABAS = [
  { valor: "resumo", rotulo: "Resumo" },
  { valor: "conjuntos", rotulo: "Conjuntos" },
  { valor: "execucoes", rotulo: "Execuções" },
  { valor: "qualidade", rotulo: "Qualidade" },
  { valor: "contrato", rotulo: "Contrato" },
] as const;
export type AbaFonte = (typeof ABAS)[number]["valor"];

const primeiro = (v: string | readonly string[] | undefined): string => (typeof v === "string" ? v : v && v.length > 0 ? v[0] : "");

/** Aba da URL (`?aba=`); desconhecida ou ausente = resumo (nunca erro). */
export const lerAba = (params: ParamsUrl): AbaFonte => {
  const v = primeiro(params.aba).trim();
  return ABAS.find((a) => a.valor === v)?.valor ?? "resumo";
};

/** Slug de fonte do cadastro (cad_fontes e pedido de fonte): minúsculas, números e hífen. */
export const SLUG_FONTE_CADASTRO = /^[a-z0-9-]{1,100}$/;
export const slugDoCadastroValido = (v: unknown): v is string => typeof v === "string" && SLUG_FONTE_CADASTRO.test(v);

/** Endereço da ficha da fonte (aba opcional); slug fora da regra do cadastro: null (o chamador mostra texto). */
export function hrefDaFicha(slug: unknown, aba?: AbaFonte): string | null {
  if (!slugDoCadastroValido(slug)) return null;
  const base = `/admin/fontes/${encodeURIComponent(slug)}`;
  return aba && aba !== "resumo" ? `${base}?aba=${aba}` : base;
}

/** Aba de destino de um alerta da Visão geral: fonte degradada abre Execuções (etapa e motivo da falha); suspensa abre o Resumo (histórico e responsável). Critério de aceite: 2 cliques até o run. */
export const abaDoAlerta = (estado: string): AbaFonte => (estado === "suspensa" ? "resumo" : estado === "degradada" ? "execucoes" : "resumo");

// ------------------------------------------------------------------------------------------------------------------------ filtros e ordem da lista

export type FiltrosFontes = { orgao: string; estado: string; nivel: string; acesso: string; fonte: string };

const SLUG_ORGAO = /^[a-z0-9-]{1,60}$/;

/** Filtros da URL (f_orgao, f_estado, f_nivel, f_acesso, f_fonte), validados contra listas fechadas ou regex ANTES de virar parâmetro. Valor inválido = sem filtro. */
export function lerFiltrosFontes(params: ParamsUrl): FiltrosFontes {
  const f = lerFiltros(params, ["orgao", "estado", "nivel", "acesso", "fonte"]);
  return {
    orgao: SLUG_ORGAO.test(f.orgao ?? "") ? f.orgao : "",
    estado: (ESTADOS_FONTE as readonly string[]).includes(f.estado ?? "") ? f.estado : "",
    nivel: NIVEIS_CONFIANCA.some((n) => n.valor === f.nivel) ? f.nivel : "",
    acesso: ACESSOS.some((a) => a.valor === f.acesso) ? f.acesso : "",
    fonte: SLUG_FONTE_CADASTRO.test(f.fonte ?? "") ? f.fonte : "",
  };
}

/** Colunas que aceitam ordenação (a lista é curta; ordenar por medida ou por SLA não ajuda a decidir). */
export const COLUNAS_ORDENAVEIS_FONTES = ["fonte", "orgao", "estado", "ultima_leitura", "falhas"] as const;
export type ColunaOrdemFonte = (typeof COLUNAS_ORDENAVEIS_FONTES)[number];

export const lerOrdemFontes = (params: ParamsUrl): { coluna: ColunaOrdemFonte; dir: Direcao } | null => {
  const o = lerOrdem(params, COLUNAS_ORDENAVEIS_FONTES);
  return o ? { coluna: o.coluna as ColunaOrdemFonte, dir: o.dir } : null;
};

/** Nenhuma coluna da lista de fontes é de pessoa, partido ou popularidade (restrição 7). */
export const COLUNAS_DA_LISTA = ["orgao", "fonte", "nivel", "estado", "medidas", "ultima_leitura", "proxima", "sla", "falhas", "acesso"] as const;
export const listaSemColunaProibida = (): boolean => COLUNAS_DA_LISTA.every((c) => !colunaProibida(c));

// ------------------------------------------------------------------------------------------------------------------------ número, tempo, texto

const nfPct = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const nfInt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

/** 0.9834 -> "98,3%"; nulo ou inválido -> null (nunca "0%" inventado). */
export function percentual(v: number | null | undefined): string | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  return `${nfPct.format(Math.round(v * 1000) / 10)}%`;
}

export const inteiro = (v: number | null | undefined): string => (v === null || v === undefined || !Number.isFinite(v) ? "sem dado" : nfInt.format(v));

/** SLA em horas: "36 h", "1.440 h (60 dias)"; sem SLA: "sem SLA". */
export function textoSla(horas: number | null | undefined): string {
  if (horas === null || horas === undefined || !Number.isFinite(horas) || horas <= 0) return "sem SLA";
  const h = `${nfInt.format(horas)} h`;
  if (horas < 48) return h;
  const dias = horas / 24;
  return `${h} (${nfPct.format(Math.round(dias * 10) / 10)} ${dias === 1 ? "dia" : "dias"})`;
}

/** duration_ms -> "850 ms", "12 s", "3 min 20 s", "2 h 05 min". Nulo: "sem duração". */
export function duracaoDeMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "sem duração";
  if (ms < 1000) return `${nfInt.format(ms)} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, "0")} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

export const contagem = (v: number | null | undefined): string => (v === null || v === undefined || !Number.isFinite(v) ? "sem dado" : nfInt.format(v));

// ------------------------------------------------------------------------------------------------------------------------ as 5 medidas

export type MedidasFonte = {
  runs: number | null;
  sucesso: number | null;
  bloqueios: number | null;
  conformidade: number | null;
  estabilidade: number | null;
  pontualidade: number | null;
};

export type IdMedida = "sucesso" | "bloqueios" | "conformidade" | "estabilidade" | "pontualidade";

/** As cinco medidas, cada uma por si: não há nota única e nada se soma. `menorMelhor`: o rótulo diz. */
export const MEDIDAS: readonly { id: IdMedida; rotulo: string; menorMelhor: boolean; explicacao: string }[] = [
  { id: "sucesso", rotulo: "sucesso", menorMelhor: false, explicacao: "Parcela das execuções dos últimos 30 dias que terminaram bem (as puladas por não haver mudança ficam fora da conta)." },
  { id: "bloqueios", rotulo: "bloqueios", menorMelhor: true, explicacao: "Execuções dos últimos 30 dias barradas pelo portão de carga. Menor é melhor; zero é o ideal." },
  { id: "conformidade", rotulo: "conformidade", menorMelhor: false, explicacao: "Parcela das execuções cujo arquivo de entrada obedeceu ao contrato declarado. Sem contrato declarado ou sem execução, fica sem dado." },
  { id: "estabilidade", rotulo: "estabilidade", menorMelhor: true, explicacao: "Variação do volume lido entre execuções do mesmo conjunto (coeficiente de variação). Menor é melhor: volume que oscila muito é sinal de mudança na fonte." },
  { id: "pontualidade", rotulo: "pontualidade", menorMelhor: false, explicacao: "Parcela das janelas de SLA dos últimos 30 dias em que houve leitura boa. Sem SLA, ou com SLA acima de 720 h, fica sem dado." },
];

export type BarraMedida = {
  id: IdMedida;
  rotulo: string;
  /** texto visível e acessível: "sucesso 98%", "estabilidade 12% (menor é melhor)", "sucesso sem dado" */
  texto: string;
  /** valor curto do lado da barra */
  valor: string;
  /** 0..100, para a largura; null = sem dado (barra tracejada, vazia) */
  pct: number | null;
  menorMelhor: boolean;
};

const limitar = (n: number): number => Math.min(100, Math.max(0, n));

/** Uma medida em barra. Nula = "sem dado". Bloqueios sem nenhuma execução também é "sem dado" (a view devolve 0, mas 0 aqui seria inventado). Estabilidade é limitada a 100% no desenho; o texto traz o valor real. */
export function barraDaMedida(id: IdMedida, m: MedidasFonte): BarraMedida {
  const def = MEDIDAS.find((x) => x.id === id)!;
  const semDado = (): BarraMedida => ({ id, rotulo: def.rotulo, texto: `${def.rotulo} sem dado`, valor: "sem dado", pct: null, menorMelhor: def.menorMelhor });
  if (id === "bloqueios") {
    if (m.bloqueios === null || m.runs === null || m.runs <= 0) return semDado();
    const valor = `${nfInt.format(m.bloqueios)} de ${nfInt.format(m.runs)}`;
    return { id, rotulo: def.rotulo, texto: `${def.rotulo} ${valor} execuções (menor é melhor)`, valor, pct: limitar((m.bloqueios / m.runs) * 100), menorMelhor: true };
  }
  const v = m[id];
  const p = percentual(v);
  if (v === null || p === null) return semDado();
  return { id, rotulo: def.rotulo, texto: def.menorMelhor ? `${def.rotulo} ${p} (menor é melhor)` : `${def.rotulo} ${p}`, valor: p, pct: limitar(v * 100), menorMelhor: def.menorMelhor };
}

export const barrasDaFonte = (m: MedidasFonte): BarraMedida[] => MEDIDAS.map((d) => barraDaMedida(d.id, m));

// ------------------------------------------------------------------------------------------------------------------------ situação de run (ingest_runs.status)

/** ingest_runs.status em PT-BR, com tom (status-tela.ts `execucao` não tem estes valores; a tela os traduz aqui). */
export function statusDoRun(status: string | null | undefined): { tom: TomStatus; texto: string } {
  switch (status) {
    case "succeeded":
      return { tom: "sucesso", texto: "Concluída" };
    case "skipped_unchanged":
      return { tom: "neutro", texto: "Pulada: sem mudança" };
    case "partial":
      return { tom: "alerta", texto: "Parcial" };
    case "failed":
      return { tom: "erro", texto: "Falhou" };
    case "bloqueado":
      return { tom: "erro", texto: "Bloqueada" };
    case "running":
      return { tom: "andamento", texto: "Em andamento" };
    default:
      return { tom: "neutro", texto: status ? status.replaceAll("_", " ") : "Sem situação" };
  }
}

export const SITUACOES_RUN = ["succeeded", "skipped_unchanged", "partial", "failed", "bloqueado"] as const;

/** Etapas do ETL, em ordem, em PT-BR. */
export const ROTULO_ETAPA: Readonly<Record<string, string>> = {
  extrair: "Extrair",
  receber: "Receber",
  validar_contrato: "Validar contrato",
  normalizar: "Normalizar",
  portao_carga: "Portão de carga",
  carregar: "Carregar",
  derivar: "Derivar",
};
export const rotuloEtapa = (e: string | null | undefined): string => (e ? (ROTULO_ETAPA[e] ?? e.replaceAll("_", " ")) : "sem etapa");

export type PortaoMedido = { regra: string | null; medido: number | null; min: number | null; max: number | null; motivo: string | null };

/** "regra volume: medido 120, esperado de 500 a 900". Faltando dado, diz o que falta (nunca zero). */
export function textoDoPortao(p: PortaoMedido): string {
  const partes: string[] = [];
  partes.push(p.regra ? `regra ${p.regra.replaceAll("_", " ")}` : "regra não informada");
  partes.push(p.medido === null ? "medido: sem dado" : `medido ${nfInt.format(p.medido)}`);
  if (p.min !== null && p.max !== null) partes.push(`esperado de ${nfInt.format(p.min)} a ${nfInt.format(p.max)}`);
  else if (p.min !== null) partes.push(`esperado no mínimo ${nfInt.format(p.min)}`);
  else if (p.max !== null) partes.push(`esperado no máximo ${nfInt.format(p.max)}`);
  else partes.push("esperado: sem faixa registrada");
  return partes.join(", ");
}

// ------------------------------------------------------------------------------------------------------------------------ conjuntos e contrato

export const ROTULO_TERRITORIO: Readonly<Record<string, string>> = { pais: "país inteiro", uf: "por estado", municipio: "por município", nenhuma: "sem escopo territorial" };
export const ROTULO_POLITICA: Readonly<Record<string, string>> = { nao_apaga: "não apaga ausentes", apaga: "apaga ausentes", apaga_com_guarda: "apaga ausentes, com guarda de proporção" };
export const NAO_CLASSIFICADO = "não classificado";

export const textoPolitica = (v: string | null | undefined): string => (v ? (ROTULO_POLITICA[v] ?? v.replaceAll("_", " ")) : NAO_CLASSIFICADO);
export const textoTabela = (v: string | null | undefined): string => (v && v.trim() !== "" ? v : NAO_CLASSIFICADO);

/** Valor JSON (texto) -> objeto simples; defeito = null. */
export function lerJson(texto: unknown): unknown {
  if (texto === null || texto === undefined) return null;
  if (typeof texto !== "string") return texto;
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

const ehObjeto = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function umaLinha(v: unknown): string {
  if (v === null || v === undefined) return "sem valor";
  if (typeof v === "string") return v;
  if (typeof v === "number") return nfInt.format(v);
  if (typeof v === "boolean") return v ? "sim" : "não";
  if (Array.isArray(v)) return v.map(umaLinha).join(", ");
  if (ehObjeto(v)) return Object.entries(v).map(([k, x]) => `${k}: ${umaLinha(x)}`).join("; ");
  return String(v);
}

/** Faixa de volume (jsonb): { min, max } vira "de 500 a 900 linhas"; outra forma vira lista chave: valor; nula: "não classificado". */
export function textoFaixaVolume(v: unknown): string {
  if (v === null || v === undefined) return NAO_CLASSIFICADO;
  if (ehObjeto(v)) {
    const min = typeof v.min === "number" ? v.min : null;
    const max = typeof v.max === "number" ? v.max : null;
    if (min !== null && max !== null) return `de ${nfInt.format(min)} a ${nfInt.format(max)} linhas`;
    if (Object.keys(v).length === 0) return NAO_CLASSIFICADO;
  }
  return umaLinha(v);
}

export type CampoContrato = { nome: string; descricao: string };

/**
 * Contrato de entrada (jsonb) em lista legível. Aceita { colunas: [..] | {nome: tipo} } / { campos: ... } ou um objeto plano (cada chave é um campo).
 * Nulo, vazio ou de forma desconhecida: lista vazia (a tela diz "sem contrato declarado").
 */
export function camposDoContrato(v: unknown): CampoContrato[] {
  if (!ehObjeto(v) || Object.keys(v).length === 0) return [];
  const fonte: unknown = v.colunas ?? v.campos ?? v;
  if (Array.isArray(fonte)) return fonte.map((x) => (ehObjeto(x) ? { nome: String(x.nome ?? x.coluna ?? x.campo ?? "campo"), descricao: umaLinha(Object.fromEntries(Object.entries(x).filter(([k]) => !["nome", "coluna", "campo"].includes(k)))) || "sem detalhe" } : { nome: String(x), descricao: "esperado" }));
  if (ehObjeto(fonte)) return Object.entries(fonte).map(([nome, d]) => ({ nome, descricao: d === null || d === undefined || d === "" ? "esperado" : umaLinha(d) }));
  return [];
}

// ------------------------------------------------------------------------------------------------------------------------ histórico de estado

export type EventoFonte = { id: string; tipo: string; antes: unknown; depois: unknown; detalhe: string | null; em: string | null };

export const ROTULO_EVENTO: Readonly<Record<string, string>> = { criada: "Fonte criada", nome: "Nome alterado", url: "Endereço alterado", licenca: "Licença alterada", layout: "Mudança de layout", estado: "Mudança de estado" };
export const rotuloEvento = (t: string): string => ROTULO_EVENTO[t] ?? t.replaceAll("_", " ");

/** "Ativa -> Degradada" para eventos de estado; para os demais, antes e depois em uma linha. */
export function transicaoDoEvento(e: Pick<EventoFonte, "tipo" | "antes" | "depois">): string {
  const nomeEstado = (v: unknown): string => {
    const s = ehObjeto(v) && typeof v.estado === "string" ? v.estado : null;
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : "sem estado";
  };
  if (e.tipo === "estado") return `${nomeEstado(e.antes)} para ${nomeEstado(e.depois)}`;
  const a = e.antes === null || e.antes === undefined ? null : umaLinha(e.antes);
  const d = e.depois === null || e.depois === undefined ? null : umaLinha(e.depois);
  if (a === null && d === null) return "sem detalhe de valor";
  return a === null ? `passa a ser: ${d}` : d === null ? `era: ${a}` : `de ${a} para ${d}`;
}

// ------------------------------------------------------------------------------------------------------------------------ pedido de fonte (cliente)

export type AcaoFonte = "suspender" | "reativar" | "responsavel" | "sla" | "anotacao";
export const MAX_JUSTIFICATIVA = 4000;
export const MAX_RESPONSAVEL = 120;
export const MAX_ANOTACAO = 2000;
const SLA_MAXIMO = 999_999_999;

/** `str.strip()` do Python (igual ao pyStrip de sql.ts: o servidor valida com ele, então o cliente espelha exatamente). */
export const pyStrip = (s: string): string => s.replace(/^[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/g, "");
const pontos = (s: string): number => [...s].length;

export type EntradaAcaoFonte = { acao: AcaoFonte; valor?: string; justificativa: string };
export type PedidoFontePronto = { fonte_slug: string; acao: AcaoFonte; valor?: string | number | null; justificativa: string };
export type ResultadoAcaoFonte = { ok: true; corpo: { tipo: "fonte"; parametros: PedidoFontePronto } } | { ok: false; erro: string };

/** Validação do cliente, espelho de `validarPedidoFonte`: justificativa obrigatória (até 4000), responsável até 120, anotação até 2000, SLA inteiro > 0 (vazio remove). O servidor valida de novo. */
export function montarPedidoFonte(slug: string, e: EntradaAcaoFonte): ResultadoAcaoFonte {
  if (!/^[a-z0-9-]+$/.test(slug)) return { ok: false, erro: "Fonte inválida." };
  const justificativa = pyStrip(e.justificativa);
  if (justificativa === "") return { ok: false, erro: "A justificativa é obrigatória: toda ação sobre uma fonte diz por quê." };
  if (pontos(justificativa) > MAX_JUSTIFICATIVA) return { ok: false, erro: `A justificativa tem ${pontos(justificativa)} caracteres (máximo ${MAX_JUSTIFICATIVA}).` };
  if (justificativa.includes("\u0000")) return { ok: false, erro: "A justificativa tem caractere inválido." };
  const base = { fonte_slug: slug, acao: e.acao, justificativa };
  if (e.acao === "suspender" || e.acao === "reativar") return { ok: true, corpo: { tipo: "fonte", parametros: base } };
  const bruto = pyStrip(e.valor ?? "");
  if (e.acao === "responsavel" || e.acao === "anotacao") {
    const max = e.acao === "responsavel" ? MAX_RESPONSAVEL : MAX_ANOTACAO;
    const nome = e.acao === "responsavel" ? "O responsável" : "A anotação";
    if (pontos(bruto) > max) return { ok: false, erro: `${nome} tem ${pontos(bruto)} caracteres (máximo ${max}).` };
    if (bruto.includes("\u0000")) return { ok: false, erro: `${nome} tem caractere inválido.` };
    return { ok: true, corpo: { tipo: "fonte", parametros: { ...base, valor: bruto === "" ? null : bruto } } };
  }
  if (bruto === "") return { ok: true, corpo: { tipo: "fonte", parametros: { ...base, valor: null } } };
  if (!/^\d{1,9}$/.test(bruto) || Number(bruto) <= 0 || Number(bruto) > SLA_MAXIMO) return { ok: false, erro: "O SLA é um número inteiro de horas maior que zero (ou vazio, para remover o ajuste)." };
  return { ok: true, corpo: { tipo: "fonte", parametros: { ...base, valor: Number(bruto) } } };
}

/** O que a ficha oferece, por estado: ativa e degradada suspendem; suspensa reativa; aposentada e estado desconhecido: nada. */
export function acaoDeEstado(estado: string): "suspender" | "reativar" | null {
  if (estado === "ativa" || estado === "degradada") return "suspender";
  if (estado === "suspensa") return "reativar";
  return null;
}

export type ResumoConfirmacao = { titulo: string; itens: { rotulo: string; valor: string }[]; botao: string; avisos: string[] };

/** Confirmação de Suspender e de Reativar (efeito, o que NÃO muda e o limite declarado D338.F4.d). */
export function confirmacaoDeEstadoFonte(p: { acao: "suspender" | "reativar"; nome: string; slug: string; justificativa: string; operador?: string }): ResumoConfirmacao {
  const suspende = p.acao === "suspender";
  return {
    titulo: suspende ? "Confirme a suspensão da fonte" : "Confirme a reativação da fonte",
    itens: [
      { rotulo: "Fonte", valor: `${p.nome} (${p.slug})` },
      { rotulo: "Efeito", valor: suspende ? `A fonte ${p.nome} passa a Suspensa. O processador aplica; nada muda até lá.` : `A fonte ${p.nome} volta a Ativa. O processador aplica; nada muda até lá.` },
      { rotulo: "Justificativa", valor: pyStrip(p.justificativa) },
      ...(p.operador ? [{ rotulo: "Pedindo como", valor: p.operador }] : []),
    ],
    botao: suspende ? `Suspender a fonte ${p.slug}` : `Reativar a fonte ${p.slug}`,
    avisos: suspende ? ["Hoje a suspensão ainda não faz a agenda pular a fonte: ela marca o estado e some dos alertas de SLA, mas as coletas agendadas continuam a rodar até o agendador ser ajustado (limite D338.F4.d)."] : [],
  };
}

export const ROTULO_ACAO_FONTE: Readonly<Record<AcaoFonte, string>> = { suspender: "Suspender", reativar: "Reativar", responsavel: "Definir responsável", sla: "Ajustar SLA", anotacao: "Registrar anotação" };

/** Coletores do catálogo que usam a fonte: o catálogo amarra coletor a fonte DIRETAMENTE (`fontes` de cada coletor, vindo do cadastro). Nada é deduzido por prefixo de dataset. */
export function coletoresDaFonte(catalogo: { coletores: readonly { id: string; rotulo: string; fontes: readonly string[] }[] }, slug: string): { id: string; rotulo: string }[] {
  return catalogo.coletores.filter((c) => c.fontes.includes(slug)).map((c) => ({ id: c.id, rotulo: c.rotulo && c.rotulo !== c.id ? c.rotulo : c.id }));
}

// ------------------------------------------------------------------------------------------------------------------------ linhas lidas do banco (tipos puros)

export type LinhaFonte = {
  fonte_slug: string;
  fonte_nome: string;
  orgao_slug: string;
  orgao_nome: string;
  orgao_descricao: string;
  nivel_confianca: string;
  acesso: string;
  estado: string;
  sla_horas: number | null;
  ultima_boa: string | null;
  proxima_prevista: string | null;
  sla_vencida: boolean;
  agora: string | null;
  medidas: MedidasFonte;
  runs_falha: number | null;
};

export type FichaFonte = LinhaFonte & {
  formato: string | null;
  licenca: string | null;
  url_padrao: string;
  cadencia: string | null;
  exige_chave: string | null;
  traz: string | null;
  sla_declarado: number | null;
  sla_efetivo: number | null;
  responsavel: string | null;
  anotacao: string | null;
  estado_em: string | null;
  runs_bloqueado: number | null;
};

export type ConjuntoFonte = {
  dataset: string;
  territorio: string;
  incremental: boolean;
  tabela_destino: string | null;
  politica_ausentes: string | null;
  faixa_volume: unknown;
  run_id: string | null;
  apagadas: number | null;
  denominador: number | null;
  limite: number | null;
  bloqueado: boolean | null;
  desfeito: boolean | null;
  delta_em: string | null;
};

export type FalhaDeEtapa = PortaoMedido & { etapa: string };

export type RunFonte = {
  id: string;
  dataset: string;
  conjunto: string | null;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  duration_ms: number | null;
  rows_read: number | null;
  rows_upserted: number | null;
  rows_rejected: number | null;
  falha: FalhaDeEtapa | null;
};

export type DiaDeRuns = { dia: string; succeeded: number; skipped_unchanged: number; partial: number; failed: number; bloqueado: number };
export type BloqueioFonte = { id: string; dataset: string; started_at: string | null; falha: FalhaDeEtapa | null };
export type ContratoConjunto = { dataset: string; contrato: unknown };
export type QualidadeFonte = { serie: DiaDeRuns[]; bloqueados: BloqueioFonte[] };

/** Delta em texto: "3 apagadas de 500 (0,6%; limite 10%)". Sem delta: "sem delta registrado". */
export function textoDoDelta(c: Pick<ConjuntoFonte, "apagadas" | "denominador" | "limite" | "bloqueado" | "desfeito">): string {
  if (c.apagadas === null || c.denominador === null) return "sem delta registrado";
  const prop = c.denominador > 0 ? ` (${nfPct.format(Math.round((c.apagadas / c.denominador) * 1000) / 10)}%${c.limite !== null ? `; limite ${nfPct.format(Math.round(c.limite * 1000) / 10)}%` : ""})` : "";
  const marcas = [c.bloqueado ? "barrado pelo portão" : null, c.desfeito ? "desfeito" : null].filter(Boolean).join(", ");
  return `${nfInt.format(c.apagadas)} apagadas de ${nfInt.format(c.denominador)}${prop}${marcas ? `; ${marcas}` : ""}`;
}
