// Dicionário da central (D338.5 / F5b): lógica pura da tela. Sem banco, sem React. O dicionário descreve ESTRUTURA (tabela, coluna, tipo de negócio, regra), nunca valor de dado.
//
// Duas fontes de colunas, e qual manda:
//   - `cad_colunas` (banco, lida com o role admin_central): manda em TUDO que ela tem (tipo, domínio, unidade, nulável, regra, sensível, legível ao site, ordem, objeto).
//   - `DICIONARIO` (dicionario-gerado.ts, gerado do mesmo TOML): só entra com o que o banco não tem: a DESCRIÇÃO da tabela. Se o banco não respondeu, o arquivo
//     mostra a árvore sozinho (estado parcial) e `legivelPublico` fica desconhecido (null).
// `compararFontes` diz onde as duas divergem (tabela só de um lado, coluna só de um lado, campo diferente); o teste exige que não haja divergência no repositório.

import type { TabelaDicionario } from "./dicionario-gerado.ts";

export type ColunaDic = {
  tabela: string;
  coluna: string;
  ordem: number;
  tipo: string;
  dominio: string[] | null;
  unidade: string | null;
  nulavel: boolean;
  regra: string;
  sensivel: boolean;
  /** o site público lê a coluna? `null` = desconhecido (árvore do arquivo gerado, sem o banco) */
  legivelPublico: boolean | null;
};

export type TabelaDic = { nome: string; objeto: "tabela" | "visao"; descricao: string | null; colunas: ColunaDic[] };

/** Linha crua de cad_colunas como a consulta devolve (dominio via to_jsonb). */
export type LinhaColunaBanco = {
  tabela: string;
  coluna: string;
  ordem: number;
  objeto: string;
  tipo_negocio: string;
  dominio: unknown;
  unidade: string | null;
  nulavel: boolean;
  regra: string;
  sensivel: boolean;
  legivel_publico: boolean;
};

export type ConjuntoDeTabela = { dataset: string; fonteSlug: string; regras: unknown };

// ---------------------------------------------------------------------------------------------------------------------------- rótulos

const ROTULO_TIPO: Readonly<Record<string, string>> = {
  identificador: "Identificador",
  referencia: "Referência a outra tabela",
  identificador_externo: "Identificador externo",
  categoria: "Categoria",
  nome: "Nome",
  texto: "Texto",
  codigo: "Código",
  url: "Endereço (URL)",
  documento: "Documento",
  contato: "Contato",
  data: "Data",
  instante: "Data e hora",
  ano: "Ano",
  moeda: "Valor monetário",
  hash: "Impressão digital (hash)",
  percentual: "Percentual",
  medida: "Medida",
  estrutura: "Estrutura (JSON)",
  indicador: "Indicador (sim/não)",
  ordem: "Ordem",
  contagem: "Contagem",
};

const ROTULO_UNIDADE: Readonly<Record<string, string>> = {
  centavos_brl: "centavos de real",
  reais_brl: "reais",
  contagem: "contagem",
  votos: "votos",
  habitantes: "habitantes",
  percentual_0_100: "percentual (0 a 100)",
  fracao_0_1: "fração (0 a 1)",
  dias: "dias",
  segundos: "segundos",
  variavel: "varia por linha",
};

const humano = (v: string): string => {
  const t = v.replaceAll("_", " ").trim();
  return t === "" ? "sem rótulo" : t.charAt(0).toUpperCase() + t.slice(1);
};

/** Rótulo PT-BR do tipo de negócio; valor desconhecido aparece escrito (nada some). */
export const rotuloTipo = (tipo: string): string => ROTULO_TIPO[tipo] ?? humano(tipo);

/** Rótulo PT-BR da unidade; nulo = null (a tela omite). */
export const rotuloUnidade = (unidade: string | null): string | null => (unidade === null || unidade === "" ? null : (ROTULO_UNIDADE[unidade] ?? humano(unidade)));

// ---------------------------------------------------------------------------------------------------------------------------- busca

/** minúsculas e sem acento (NFD sem marcas combinantes). */
export const semAcento = (s: string): string => s.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();

export const MIN_BUSCA = 2;
export const MAX_BUSCA = 60;
export const LIMITE_BUSCA = 50;

const primeiro = (v: string | readonly string[] | undefined): string => (typeof v === "string" ? v : v && v.length > 0 ? v[0] : "");

/** `?q=`: texto aparado, no máximo MAX_BUSCA caracteres. Vazio = sem busca. (A busca é em memória: nada vira SQL.) */
export const lerBusca = (sp: Record<string, string | readonly string[] | undefined>): string => primeiro(sp.q).trim().slice(0, MAX_BUSCA);

export type ResultadoBusca = { termo: string; curto: boolean; itens: { tabela: string; coluna: string }[]; total: number; limite: number };

/** Busca por NOME DE COLUNA (parcial, sem acento, sem diferenciar caixa). Termo com menos de MIN_BUSCA caracteres: `curto`, sem resultado. */
export function buscarColunas(tabelas: readonly TabelaDic[], termo: string, limite = LIMITE_BUSCA): ResultadoBusca {
  const q = semAcento(termo.trim());
  if (q.length < MIN_BUSCA) return { termo, curto: q.length > 0, itens: [], total: 0, limite };
  const todos: { tabela: string; coluna: string }[] = [];
  for (const t of tabelas) for (const c of t.colunas) if (semAcento(c.coluna).includes(q)) todos.push({ tabela: t.nome, coluna: c.coluna });
  todos.sort((a, b) => (a.tabela === b.tabela ? a.coluna.localeCompare(b.coluna) : a.tabela.localeCompare(b.tabela)));
  return { termo, curto: false, itens: todos.slice(0, limite), total: todos.length, limite };
}

/** `?f_tabela=` na aba Colunas: filtro de texto no NOME DA TABELA (a lista de tabelas). */
export const filtrarTabelas = (tabelas: readonly TabelaDic[], filtro: string): TabelaDic[] => {
  const q = semAcento(filtro.trim());
  return q === "" ? [...tabelas] : tabelas.filter((t) => semAcento(t.nome).includes(q));
};

const NOME_SQL = /^[a-z_][a-z0-9_]*$/;
/** `?tabela=`: só nome de tabela no formato do banco; o resto é ignorado. */
export const lerTabela = (sp: Record<string, string | readonly string[] | undefined>): string | null => {
  const v = primeiro(sp.tabela).trim();
  return v.length <= 63 && NOME_SQL.test(v) ? v : null;
};

// ---------------------------------------------------------------------------------------------------------------------------- árvore

const comoLista = (v: unknown): string[] | null => {
  let x = v;
  if (typeof x === "string") {
    try {
      x = JSON.parse(x);
    } catch {
      return null;
    }
  }
  return Array.isArray(x) ? x.map(String) : null;
};

/** Monta a árvore (tabela -> coluna) com o banco mandando e a descrição vinda do arquivo gerado. Ordem: tabelas por nome; colunas por `ordem`. */
export function montarArvore(banco: readonly LinhaColunaBanco[], gerado: readonly TabelaDicionario[]): TabelaDic[] {
  const descricoes = new Map(gerado.map((t) => [t.tabela, t.descricao]));
  const porTabela = new Map<string, TabelaDic>();
  for (const l of banco) {
    let t = porTabela.get(l.tabela);
    if (!t) {
      t = { nome: l.tabela, objeto: l.objeto === "visao" ? "visao" : "tabela", descricao: descricoes.get(l.tabela) ?? null, colunas: [] };
      porTabela.set(l.tabela, t);
    }
    t.colunas.push({
      tabela: l.tabela,
      coluna: l.coluna,
      ordem: Number(l.ordem),
      tipo: l.tipo_negocio,
      dominio: comoLista(l.dominio),
      unidade: l.unidade,
      nulavel: l.nulavel === true,
      regra: l.regra,
      sensivel: l.sensivel === true,
      legivelPublico: l.legivel_publico === true,
    });
  }
  for (const t of porTabela.values()) t.colunas.sort((a, b) => a.ordem - b.ordem || a.coluna.localeCompare(b.coluna));
  return [...porTabela.values()].sort((a, b) => a.nome.localeCompare(b.nome));
}

/** Árvore só do arquivo gerado (o banco não respondeu): `legivelPublico` desconhecido. */
export function arvoreDoArquivo(gerado: readonly TabelaDicionario[]): TabelaDic[] {
  return gerado
    .map((t) => ({
      nome: t.tabela,
      objeto: t.objeto,
      descricao: t.descricao,
      colunas: t.colunas.map((c, i) => ({
        tabela: t.tabela,
        coluna: c.nome,
        ordem: i + 1,
        tipo: c.tipo,
        dominio: c.dominio,
        unidade: c.unidade,
        nulavel: c.nulavel,
        regra: c.regra,
        sensivel: c.sensivel,
        legivelPublico: null,
      })),
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
}

export type Divergencia = { soNoBanco: string[]; soNoArquivo: string[]; campos: string[] };

/** Onde banco e arquivo gerado discordam (tabelas, colunas "tabela.coluna" e campos de cada coluna). Vazio em tudo = concordam. O banco manda; isto só aponta. */
export function compararFontes(banco: readonly TabelaDic[], arquivo: readonly TabelaDic[]): Divergencia {
  const d: Divergencia = { soNoBanco: [], soNoArquivo: [], campos: [] };
  const a = new Map(arquivo.map((t) => [t.nome, t]));
  const b = new Map(banco.map((t) => [t.nome, t]));
  for (const nome of b.keys()) if (!a.has(nome)) d.soNoBanco.push(nome);
  for (const nome of a.keys()) if (!b.has(nome)) d.soNoArquivo.push(nome);
  for (const [nome, tb] of b) {
    const ta = a.get(nome);
    if (!ta) continue;
    const ca = new Map(ta.colunas.map((c) => [c.coluna, c]));
    const cb = new Map(tb.colunas.map((c) => [c.coluna, c]));
    for (const c of cb.keys()) if (!ca.has(c)) d.soNoBanco.push(`${nome}.${c}`);
    for (const c of ca.keys()) if (!cb.has(c)) d.soNoArquivo.push(`${nome}.${c}`);
    for (const [c, x] of cb) {
      const y = ca.get(c);
      if (!y) continue;
      if (x.tipo !== y.tipo) d.campos.push(`${nome}.${c}: tipo`);
      if (x.nulavel !== y.nulavel) d.campos.push(`${nome}.${c}: nulável`);
      if (x.sensivel !== y.sensivel) d.campos.push(`${nome}.${c}: sensível`);
      if ((x.unidade ?? null) !== (y.unidade ?? null)) d.campos.push(`${nome}.${c}: unidade`);
      if (x.regra !== y.regra) d.campos.push(`${nome}.${c}: regra`);
      if (JSON.stringify(x.dominio ?? null) !== JSON.stringify(y.dominio ?? null)) d.campos.push(`${nome}.${c}: domínio`);
    }
  }
  return d;
}

// ---------------------------------------------------------------------------------------------------------------------------- origem e regras

/** Texto das regras de normalização VERSIONADAS de um conjunto (cad_conjuntos.regras_normalizacao); nulo/vazio = null (a tela escreve "sem regra ... declarada"). Não inventa versão. */
export function regrasComoTexto(v: unknown): string | null {
  let x: unknown = v;
  if (typeof v === "string") {
    try {
      x = JSON.parse(v);
    } catch {
      return v.trim() === "" ? null : v.slice(0, 2000);
    }
  }
  if (x === null || x === undefined) return null;
  if (Array.isArray(x) && x.length === 0) return null;
  if (typeof x === "object" && Object.keys(x as object).length === 0) return null;
  return JSON.stringify(x, null, 2).slice(0, 4000);
}

// ---------------------------------------------------------------------------------------------------------------------------- referências

export const TABELAS_REF = ["ref_governo_uf", "ref_governador_excecao", "ref_prefeito_excecao", "ref_presidente_tse", "ref_cota_deputado", "ref_vereador_faixa", "ref_vereador_excecao"] as const;
export type TabelaRef = (typeof TABELAS_REF)[number];

const ROTULO_REF: Readonly<Record<TabelaRef, string>> = {
  ref_governo_uf: "Governo por UF",
  ref_governador_excecao: "Governador: exceção",
  ref_prefeito_excecao: "Prefeito: exceção",
  ref_presidente_tse: "Presidente (TSE)",
  ref_cota_deputado: "Cota parlamentar",
  ref_vereador_faixa: "Vereadores: faixa de população",
  ref_vereador_excecao: "Vereadores: exceção",
};
export const rotuloRef = (t: string): string => (ROTULO_REF as Record<string, string>)[t] ?? humano(t.replace(/^ref_/, ""));

export const SITUACOES_REF = ["vencida", "vence", "em_dia"] as const;
export type SituacaoRef = (typeof SITUACOES_REF)[number];
export const ROTULO_SITUACAO_FILTRO: Readonly<Record<SituacaoRef, string>> = { vencida: "Vencida", vence: "Vence em até 30 dias", em_dia: "Em dia" };
export const DIAS_AVISO = 30;

export type FiltroRef = { tabela: TabelaRef | ""; situacao: SituacaoRef | "" };

/** `?f_tabela=` e `?f_situacao=` da aba Referências: lista fechada; o que não está na lista é ignorado. */
export function lerFiltroRef(sp: Record<string, string | readonly string[] | undefined>): FiltroRef {
  const t = primeiro(sp.f_tabela).trim();
  const s = primeiro(sp.f_situacao).trim();
  return { tabela: (TABELAS_REF as readonly string[]).includes(t) ? (t as TabelaRef) : "", situacao: (SITUACOES_REF as readonly string[]).includes(s) ? (s as SituacaoRef) : "" };
}

export type SituacaoInfo = { chave: SituacaoRef; tom: "erro" | "alerta" | "sucesso"; texto: string };

/** Situação de uma referência. `dias` = valido_ate - hoje (relógio do banco): negativo = vencida. */
export function situacaoRef(dias: number): SituacaoInfo {
  if (dias < 0) {
    const n = -dias;
    return { chave: "vencida", tom: "erro", texto: n === 1 ? "Vencida há 1 dia" : `Vencida há ${n} dias` };
  }
  if (dias <= DIAS_AVISO) return { chave: "vence", tom: "alerta", texto: dias === 0 ? "Vence hoje" : dias === 1 ? "Vence em 1 dia" : `Vence em ${dias} dias` };
  return { chave: "em_dia", tom: "sucesso", texto: "Em dia" };
}

/** "2026-11-20" (texto do banco) -> "20/11/2026". Nulo ou fora do formato: "sem data". (Data pura: não passa por fuso.) */
export function dataIsoParaBr(v: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof v === "string" ? v : "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "sem data";
}

/** "Referências" + contagem de vencidas na aba: "Referências (3 vencidas)"; zero = só "Referências". */
export const rotuloAbaReferencias = (vencidas: number | null): string => (vencidas && vencidas > 0 ? `Referências (${vencidas} ${vencidas === 1 ? "vencida" : "vencidas"})` : "Referências");

export type AbaDic = "colunas" | "referencias";
export const lerAba = (sp: Record<string, string | readonly string[] | undefined>): AbaDic => (primeiro(sp.aba).trim() === "referencias" ? "referencias" : "colunas");
