// Estado da tela de Revisão na URL (F5a, spec §2: "filtros ficam sempre na URL"). Funções puras, sem React, sem Next.
// Filtros da lista (TabelaConsole): f_classe, f_tipo, f_vence, f_uf, f_fonte, f_reaberta, f_campo (prefixo do campo, nunca o valor). Paginação: ?cursor=d.<uuid> (depois de) ou a.<uuid> (antes de).
// Painel: ?pendencia=<uuid> (seleciona) ou ?classe=<classe>&registro=<chave> (um registro, vindo da antiga ficha). Nenhum filtro nem ordem é por nome, partido ou popularidade (restrição 7).
import { lerFiltros, PREFIXO_FILTRO, type ParamsUrl } from "./tabela-url.ts";
import { UFS } from "./rotulos.ts";
import { CLASSES } from "./tipos.ts";

export const POR_PAGINA = 50;
export const COLUNAS_FILTRO_REVISAO = ["classe", "tipo", "vence", "uf", "fonte", "reaberta", "campo"] as const;
export const TIPOS_PENDENCIA = ["divergencia", "mudanca", "duplicata", "confirmacao"] as const;
export const VENCIMENTOS = [
  { valor: "vencidas", rotulo: "Vencidas" },
  { valor: "24h", rotulo: "Vencem em 24 h" },
  { valor: "semana", rotulo: "Vencem em 7 dias" },
  { valor: "sem_prazo", rotulo: "Sem prazo" },
] as const;
/** Valor do filtro de UF ou de fonte que significa "o campo está vazio" (a ETL ainda não preenche tudo). */
export const SEM = "sem";

export type FiltrosRevisao = {
  classe: string | null;
  tipo: string | null;
  venc: string | null;
  uf: string | null;
  fonte: string | null;
  reaberta: boolean;
  campo: string | null;
};

/** Filtros lidos e avisos: valor inválido na URL é IGNORADO (o filtro não vale) e vira um aviso na tela; nunca é 404 (o valor pode ter vindo do banco, de um link antigo ou de uma edição à mão). */
export type LeituraFiltros = { ok: true; filtros: FiltrosRevisao; avisos: string[] };

const SLUG = /^[A-Za-z0-9._:-]{1,100}$/;
/** Prefixo do campo: só letras, dígitos, ponto, sublinhado e hífen (sem ":"), para não carregar valor de pessoa. */
const PREFIXO_CAMPO = /^[A-Za-z0-9._-]{1,60}$/;

/** `contato_mandato` guarda o campo como `<tipo>:<valor>` (o valor é dado pessoal). O filtro e o lote usam só o que vem antes do primeiro ":" (ou o campo inteiro, sem ":"). */
export const prefixoDoCampo = (campo: string): string => {
  const i = campo.indexOf(":");
  return i === -1 ? campo : campo.slice(0, i);
};

export function lerFiltrosRevisao(params: ParamsUrl): LeituraFiltros {
  const f = lerFiltros(params, COLUNAS_FILTRO_REVISAO);
  const avisos: string[] = [];
  const bom = (chave: string, ok: boolean, rotulo: string): string | null => {
    const v = f[chave];
    if (v === undefined) return null;
    if (ok) return v;
    avisos.push(`${rotulo} "${v.length > 40 ? `${v.slice(0, 40)}…` : v}" não é válido: o filtro foi ignorado.`);
    return null;
  };
  const classe = bom("classe", (CLASSES as readonly string[]).includes(f.classe ?? ""), "O tipo de revisão");
  const tipo = bom("tipo", (TIPOS_PENDENCIA as readonly string[]).includes(f.tipo ?? ""), "O tipo de pendência");
  const venc = bom("vence", VENCIMENTOS.some((v) => v.valor === f.vence), "O vencimento");
  const uf = bom("uf", f.uf === SEM || UFS.some((u) => u.sigla === f.uf), "A UF");
  const fonte = bom("fonte", f.fonte === SEM || SLUG.test(f.fonte ?? ""), "A fonte");
  const campo = bom("campo", PREFIXO_CAMPO.test(f.campo ?? ""), "O campo");
  const reaberta = bom("reaberta", f.reaberta === "sim", "O filtro de reabertas");
  return { ok: true, filtros: { classe, tipo, venc, uf, fonte, reaberta: reaberta === "sim", campo }, avisos };
}

export type CursorRevisao = { dir: "depois" | "antes"; id: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const codificarCursor = (dir: CursorRevisao["dir"], id: string): string => `${dir === "depois" ? "d" : "a"}.${id.toLowerCase()}`;

/** O cursor é o id da última (ou da primeira) linha vista: a posição vem da própria tabela, sem corte e sem estado no servidor. Cursor malformado = sem cursor. */
export function lerCursorRevisao(texto: string | null | undefined): CursorRevisao | null {
  if (typeof texto !== "string") return null;
  const m = /^([da])\.(.+)$/.exec(texto);
  if (!m || !UUID.test(m[2])) return null;
  return { dir: m[1] === "d" ? "depois" : "antes", id: m[2].toLowerCase() };
}

const primeiro = (v: string | readonly string[] | undefined): string | undefined => (typeof v === "string" ? v : v && v.length > 0 ? v[0] : undefined);

/** Uuid válido de `?pendencia=`; senão null. */
export const lerPendenciaSelecionada = (params: ParamsUrl): string | null => {
  const v = primeiro(params.pendencia);
  return v !== undefined && UUID.test(v) ? v.toLowerCase() : null;
};

/** Destino permanente da antiga /admin/fila: mesma query, com `classe` virando o filtro da lista (`f_classe`). Parâmetros repetidos são preservados. */
export function destinoDaFila(params: ParamsUrl): string {
  const q = new URLSearchParams();
  const classe = primeiro(params.classe);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || k === "classe") continue;
    for (const x of typeof v === "string" ? [v] : v) q.append(k, x);
  }
  if (classe !== undefined && classe !== "" && primeiro(params[`${PREFIXO_FILTRO}classe`]) === undefined) q.set(`${PREFIXO_FILTRO}classe`, classe);
  const s = q.toString();
  return s === "" ? "/admin/revisao" : `/admin/revisao?${s}`;
}

/** Destino permanente da antiga /admin/ficha/[classe]/[chave]. */
export function destinoDaFicha(classe: string, chave: string): string {
  const q = new URLSearchParams({ classe, registro: chave });
  return `/admin/revisao?${q.toString()}`;
}

/** Slug de fonte aceito como valor de filtro e de link. */
export const SLUG_FONTE = SLUG;
export const slugDeFonteValido = (v: unknown): v is string => typeof v === "string" && SLUG.test(v);
/** Endereço da ficha da fonte (/admin/fontes/<slug>, aba padrão Resumo). Só aceita a regra do cadastro (minúsculas, números, hífen), para o link nunca levar a um 404; slug fora dela: null (o chamador mostra texto, não link). */
export const hrefDaFonte = (slug: unknown): string | null => (typeof slug === "string" && /^[a-z0-9-]{1,100}$/.test(slug) ? `/admin/fontes/${encodeURIComponent(slug)}` : null);
