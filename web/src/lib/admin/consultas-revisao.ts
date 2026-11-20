import "server-only";
import { sqlAdmin } from "./db.ts";
import { ErroDaCentral, ErroLeituraBanco, ErroNaoEncontrado, ErroPedidoInvalido } from "./consultas.ts";
import { exigirAdmin } from "./guarda.ts";
import { codificarCursor, lerCursorRevisao, POR_PAGINA, type FiltrosRevisao } from "./revisao-url.ts";
import { SQL_FICHAS_POR_CHAVES, ehUuid } from "./sql.ts";
import { SQL_REVISAO_CAMPOS, SQL_REVISAO_CONTAGEM, SQL_REVISAO_FONTES, SQL_REVISAO_PAGINA, SQL_REVISAO_PAGINA_ANTES, SQL_REVISAO_PENDENCIA, SQL_REVISAO_PENDENCIA_DO_REGISTRO } from "./sql-revisao.ts";
import { CLASSES, NIVEL_POR_KIND } from "./tipos.ts";
import type { Territorio } from "./tipos.ts";

// Consultas da tela de Revisão (F5a). Arquivo À PARTE de consultas.ts (outro agente trabalha nele). SQL em sql-revisao.ts (puro). Só leitura, pelo pool próprio da central.
// Toda função exportada começa por `await exigirAdmin()`, como em consultas.ts. A lista usa a ORDEM FIXA da fila (classe, tipo, vencimento, cobertura, id): nunca pessoa, partido nem popularidade.
// O painel do registro NÃO tem consulta nova: a página chama `ficha()` de consultas.ts (valor vigente de agora, propostas com evidência, pareceres, decisões e ações).

type Param = string | number | boolean | null;
type Linha = Record<string, unknown>;
type Consulta = <T = Linha>(texto: string, params?: Param[]) => Promise<T[]>;
type ComUnsafe = { unsafe: (texto: string, params?: never) => PromiseLike<unknown> };

// Espelho de `lendo()` de consultas.ts (não exportada lá): erro de banco vira ErroLeituraBanco, sem detalhe técnico.
async function lendo<T>(fn: (q: Consulta) => Promise<T>): Promise<T> {
  try {
    const sql = sqlAdmin() as unknown as ComUnsafe;
    const q: Consulta = async <U,>(texto: string, params: Param[] = []) => (await sql.unsafe(texto, params as never)) as unknown as U[];
    return await fn(q);
  } catch (e) {
    if (e instanceof ErroDaCentral || e instanceof ErroPedidoInvalido) throw e;
    const codigo = e && typeof e === "object" && "code" in e && typeof (e as { code: unknown }).code === "string" ? (e as { code: string }).code : "sem_codigo";
    console.error("[admin] erro de leitura do banco (revisão):", codigo);
    throw new ErroLeituraBanco();
  }
}

// Espelho de `territorioDe` de consultas.ts (mesma regra de `_territorio_de`, classes.py): identidade nunca tem território; kind fora de município, UF e país = sem território.
function territorioDe(classe: string, ibge: string | null, kind: string | null): Territorio | null {
  if (classe === "identidade" || !ibge) return null;
  const nivel = kind !== null && Object.hasOwn(NIVEL_POR_KIND, kind) ? NIVEL_POR_KIND[kind] : undefined;
  return nivel === undefined ? null : { ibge, nivel };
}

type LinhaPagina = {
  id: string;
  classe: string;
  registro_chave: string;
  campo: string;
  tipo: string;
  pergunta: string;
  reaberta: boolean;
  motivo_reabertura: string | null;
  vence_em: Date | string | null;
  cobertura_recorte: string | number | null;
  uf: string | null;
  fonte_slug: string | null;
  pedido_ativo: boolean;
};
type LinhaFichaBase = { classe: string; chave: string; rotulo: string; ibge_code: string | null; kind: string | null };

export type ItemRevisao = Omit<LinhaPagina, "cobertura_recorte"> & { cobertura_recorte: number | null; rotulo: string | null; territorio: Territorio | null };

export type PaginaRevisao = {
  itens: ItemRevisao[];
  /** pendências abertas com estes filtros, no total (todas as páginas) */
  total: number;
  cursorProxima: string | null;
  cursorAnterior: string | null;
};

const parametrosDosFiltros = (f: FiltrosRevisao): Param[] => [f.classe, f.tipo, f.venc, f.reaberta, f.uf, f.fonte, f.campo];

/** Uma página da lista de revisão na ordem fixa da fila, com cursor (sem corte em 200) e o total do filtro. */
export async function paginaDaRevisao(filtros: FiltrosRevisao, cursorTexto: string | null, tamanho: number = POR_PAGINA): Promise<PaginaRevisao> {
  await exigirAdmin();
  if (!Number.isInteger(tamanho) || tamanho < 1 || tamanho > 200) throw new ErroPedidoInvalido("tamanho de página inválido");
  const cursor = lerCursorRevisao(cursorTexto);
  return lendo(async (q) => {
    const base = parametrosDosFiltros(filtros);
    const sql = cursor?.dir === "antes" ? SQL_REVISAO_PAGINA_ANTES : SQL_REVISAO_PAGINA;
    let rows = await q<LinhaPagina>(sql, [...base, cursor?.id ?? null, tamanho + 1]);
    const sobrou = rows.length > tamanho;
    rows = rows.slice(0, tamanho);
    if (cursor?.dir === "antes") rows.reverse();
    const total = (await q<{ total: number }>(SQL_REVISAO_CONTAGEM, base))[0]?.total ?? 0;

    const fichas = new Map<string, LinhaFichaBase>();
    if (rows.length > 0) {
      const pares = JSON.stringify(rows.map((r) => ({ classe: r.classe, chave: r.registro_chave })));
      for (const f of await q<LinhaFichaBase>(SQL_FICHAS_POR_CHAVES, [pares])) fichas.set(`${f.classe}:${f.chave}`, f);
    }
    const itens = rows.map((r): ItemRevisao => {
      const f = fichas.get(`${r.classe}:${r.registro_chave}`);
      return { ...r, cobertura_recorte: r.cobertura_recorte === null ? null : Number(r.cobertura_recorte), rotulo: f?.rotulo ?? null, territorio: f ? territorioDe(r.classe, f.ibge_code, f.kind) : null };
    });
    const primeiro = itens[0]?.id;
    const ultimo = itens[itens.length - 1]?.id;
    let cursorProxima: string | null = null;
    let cursorAnterior: string | null = null;
    if (itens.length > 0) {
      if (cursor?.dir === "antes") {
        cursorProxima = codificarCursor("depois", ultimo);
        cursorAnterior = sobrou ? codificarCursor("antes", primeiro) : null;
      } else {
        cursorProxima = sobrou ? codificarCursor("depois", ultimo) : null;
        cursorAnterior = cursor ? codificarCursor("antes", primeiro) : null;
      }
    }
    return { itens, total, cursorProxima, cursorAnterior };
  });
}

/** Fontes presentes em pendências abertas (opções do filtro "Fonte"). */
export async function fontesDaRevisao(): Promise<string[]> {
  await exigirAdmin();
  return lendo(async (q) => (await q<{ fonte_slug: string }>(SQL_REVISAO_FONTES)).map((r) => r.fonte_slug));
}

/** Prefixos de campo presentes em pendências abertas (opções do filtro "Campo"; nunca o valor pessoal que vem depois do dois-pontos). */
export async function camposDaRevisao(): Promise<string[]> {
  await exigirAdmin();
  return lendo(async (q) => (await q<{ prefixo: string }>(SQL_REVISAO_CAMPOS)).map((r) => r.prefixo));
}

export type PendenciaLocalizada = { id: string; classe: string; registro_chave: string; campo: string; tipo: string; status: string };

/** Onde está a pendência `id` (classe, registro, campo). Inexistente: ErroNaoEncontrado (a página responde 404). */
export async function localizarPendencia(id: string): Promise<PendenciaLocalizada> {
  await exigirAdmin();
  if (!ehUuid(id)) throw new ErroNaoEncontrado("pendência");
  return lendo(async (q) => {
    const r = (await q<PendenciaLocalizada>(SQL_REVISAO_PENDENCIA, [id.toLowerCase()]))[0];
    if (!r) throw new ErroNaoEncontrado("pendência");
    return r;
  });
}

/** Id da primeira pendência ABERTA do registro (por campo), ou null se o registro não tem nenhuma. */
export async function pendenciaAbertaDoRegistro(classe: string, chave: string): Promise<string | null> {
  await exigirAdmin();
  if (!(CLASSES as readonly string[]).includes(classe)) throw new ErroNaoEncontrado("registro");
  return lendo(async (q) => (await q<{ id: string }>(SQL_REVISAO_PENDENCIA_DO_REGISTRO, [classe, chave]))[0]?.id ?? null);
}
