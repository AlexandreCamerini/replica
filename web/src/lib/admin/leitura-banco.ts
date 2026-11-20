import "server-only";
import { ErroLeituraBanco } from "./consultas.ts";
import { sqlAdmin } from "./db.ts";

// Leitura do banco para as consultas novas da central (F5b: Fontes, Execuções, Dicionário, alertas da Visão geral). Mesma regra de consultas.ts e consultas-visao.ts:
// quem chama já passou por `exigirAdmin()` (primeira instrução de toda função exportada de consultas-*.ts), o pool é o próprio da central (db.ts, role admin_central) e SÓ LÊ.
// Erro de banco vira `ErroLeituraBanco` (mensagem fixa, sem detalhe técnico): as páginas já a tratam como `erro_leitura`.

export type Param = string | number | boolean | null;
export type Linha = Record<string, unknown>;
export type Q = <R = Linha>(texto: string, params?: Param[]) => Promise<R[]>;

const codigoDe = (e: unknown): string => (e && typeof e === "object" && "code" in e && typeof (e as { code: unknown }).code === "string" ? (e as { code: string }).code : "sem_codigo");

export async function lendo<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  try {
    const sql = sqlAdmin() as unknown as { unsafe: (texto: string, params?: never) => PromiseLike<unknown> };
    return await fn(async <R,>(texto: string, params: Param[] = []) => (await sql.unsafe(texto, params as never)) as unknown as R[]);
  } catch (e) {
    if (e instanceof ErroLeituraBanco) throw e;
    console.error("[admin] erro de leitura do banco:", codigoDe(e)); // só o código do Postgres: nunca a mensagem, a URL nem variável de ambiente
    throw new ErroLeituraBanco();
  }
}

/** timestamptz do driver (Date ou texto) -> ISO UTC; inválido ou nulo = null. */
export const iso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** bigint/numeric do driver (vêm como texto) -> número; nulo ou inválido = null. */
export const num = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
