// Estado da tabela na URL (spec §2: "filtros, ordenação e aba ficam sempre na URL"). Funções puras, sem React, sem Next: importável pelos testes (node --test).
// Parâmetros: `ordem=<coluna>&dir=asc|desc`, `f_<coluna>=<valor>` (filtro), `cursor=<opaco>` (paginação), `dens=compacta|confortavel`.
// Regra: mudar ordem, direção ou filtro volta para a primeira página (remove `cursor`); os demais parâmetros da URL são preservados.

export type ParamsUrl = Readonly<Record<string, string | readonly string[] | undefined>>;
export type Direcao = "asc" | "desc";
export type Densidade = "compacta" | "confortavel";

export const PREFIXO_FILTRO = "f_";
export const MAX_FILTRO = 100;

/** Colunas que NUNCA podem ser ordenáveis nem filtráveis (restrição 7 da fila: nada por pessoa, partido ou popularidade). */
const PROIBIDAS = /^(nome|partido|sigla_partido|pessoa|politico|popularidade|candidato|parlamentar|deputado|vereador|senador)(_.*)?$/i;
export const colunaProibida = (id: string): boolean => PROIBIDAS.test(id);

const primeiro = (v: string | readonly string[] | undefined): string | undefined => (typeof v === "string" ? v : v && v.length > 0 ? v[0] : undefined);

/** Monta o href preservando os parâmetros atuais. `mudancas`: valor = define; `null`/`undefined`/"" = remove. Qualquer mudança diferente de `cursor` zera o `cursor`. */
export function montarHref(caminho: string, params: ParamsUrl, mudancas: Readonly<Record<string, string | null | undefined>> = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    for (const x of typeof v === "string" ? [v] : v) q.append(k, x);
  }
  const mudouAlgoAlemDoCursor = Object.keys(mudancas).some((k) => k !== "cursor");
  if (mudouAlgoAlemDoCursor) q.delete("cursor");
  for (const [k, v] of Object.entries(mudancas)) {
    q.delete(k);
    if (v !== null && v !== undefined && v !== "") q.set(k, v);
  }
  const s = q.toString();
  return s === "" ? caminho : `${caminho}?${s}`;
}

/** Ordem pedida na URL, só se a coluna estiver entre as ordenáveis (id desconhecido é ignorado, nunca vira SQL). */
export function lerOrdem(params: ParamsUrl, permitidas: readonly string[]): { coluna: string; dir: Direcao } | null {
  const coluna = primeiro(params.ordem);
  if (!coluna || !permitidas.includes(coluna) || colunaProibida(coluna)) return null;
  const d = primeiro(params.dir);
  return { coluna, dir: d === "desc" ? "desc" : "asc" };
}

/** Próxima direção ao clicar no cabeçalho: coluna ainda não ordenada ou em desc -> asc; em asc -> desc. */
export const proximaDirecao = (ordem: { coluna: string; dir: Direcao } | null, coluna: string): Direcao => (ordem && ordem.coluna === coluna && ordem.dir === "asc" ? "desc" : "asc");

export const lerDensidade = (params: ParamsUrl, padrao: Densidade = "compacta"): Densidade => {
  const d = primeiro(params.dens);
  return d === "compacta" || d === "confortavel" ? d : padrao;
};

/** Filtros ativos (`f_<coluna>`), só das colunas filtráveis, sem espaço nas pontas e com tamanho máximo. */
export function lerFiltros(params: ParamsUrl, permitidas: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of permitidas) {
    if (colunaProibida(c)) continue;
    const v = primeiro(params[PREFIXO_FILTRO + c])?.trim().slice(0, MAX_FILTRO);
    if (v) out[c] = v;
  }
  return out;
}

export const lerCursor = (params: ParamsUrl): string | null => primeiro(params.cursor)?.slice(0, 512) || null;
