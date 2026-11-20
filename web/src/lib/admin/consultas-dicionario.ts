import "server-only";
import { montarArvore, type ConjuntoDeTabela, type LinhaColunaBanco, type TabelaDic, type FiltroRef } from "./dicionario.ts";
import { DICIONARIO } from "./dicionario-gerado.ts";
import { exigirAdmin } from "./guarda.ts";
import { iso, lendo, num } from "./leitura-banco.ts";
import { SQL_DIC_ALERTAS, SQL_DIC_COLUNAS, SQL_DIC_CONJUNTOS, SQL_DIC_REFERENCIAS, SQL_DIC_REF_RESUMO } from "./sql-dicionario.ts";

// Consultas do Dicionário (F5b). Regra de consultas.ts: toda função exportada começa por `exigirAdmin()`, usa o pool próprio da central e só LÊ.
// Erro de banco vira ErroLeituraBanco (mensagem fixa); a página decide entre erro_leitura e a árvore parcial do arquivo gerado.

export type DadosColunas = { tabelas: TabelaDic[]; conjuntos: Record<string, ConjuntoDeTabela[]> };

export async function dadosColunas(): Promise<DadosColunas> {
  await exigirAdmin();
  return lendo(async (q) => {
    const linhas = await q<LinhaColunaBanco>(SQL_DIC_COLUNAS);
    const conj = await q<{ tabela: string; dataset: string; fonte_slug: string; regras_normalizacao: unknown }>(SQL_DIC_CONJUNTOS);
    const conjuntos: Record<string, ConjuntoDeTabela[]> = {};
    for (const c of conj) (conjuntos[c.tabela] ??= []).push({ dataset: c.dataset, fonteSlug: c.fonte_slug, regras: c.regras_normalizacao });
    return { tabelas: montarArvore(linhas, DICIONARIO), conjuntos };
  });
}

export type LinhaReferencia = { tabela: string; chave: string; valor: string; urlEvidencia: string; conferidoEm: string; validoAte: string; vencida: boolean; dias: number };
export type AlertaReferencia = { tabela: string; chave: string; motivo: string; validoAte: string; abertoEm: string | null };
export type DadosReferencias = { resumo: { total: number; vencidas: number; vencem: number }; linhas: LinhaReferencia[]; alertas: AlertaReferencia[] };

export async function resumoReferencias(): Promise<{ total: number; vencidas: number; vencem: number }> {
  await exigirAdmin();
  return lendo(async (q) => {
    const r = (await q<{ total: number; vencidas: number; vencem: number }>(SQL_DIC_REF_RESUMO))[0];
    return { total: num(r?.total) ?? 0, vencidas: num(r?.vencidas) ?? 0, vencem: num(r?.vencem) ?? 0 };
  });
}

export async function dadosReferencias(filtro: FiltroRef): Promise<DadosReferencias> {
  await exigirAdmin();
  return lendo(async (q) => {
    const r = (await q<{ total: number; vencidas: number; vencem: number }>(SQL_DIC_REF_RESUMO))[0];
    const linhas = await q<{ tabela: string; chave: string; valor: string; url_evidencia: string; conferido_em: string; valido_ate: string; vencida: boolean; dias: number }>(SQL_DIC_REFERENCIAS, [filtro.tabela, filtro.situacao]);
    const alertas = await q<{ tabela: string; chave: string; motivo: string; valido_ate: string; aberto_em: unknown }>(SQL_DIC_ALERTAS);
    return {
      resumo: { total: num(r?.total) ?? 0, vencidas: num(r?.vencidas) ?? 0, vencem: num(r?.vencem) ?? 0 },
      linhas: linhas.map((l) => ({ tabela: l.tabela, chave: l.chave, valor: l.valor, urlEvidencia: l.url_evidencia, conferidoEm: l.conferido_em, validoAte: l.valido_ate, vencida: l.vencida === true, dias: num(l.dias) ?? 0 })),
      alertas: alertas.map((a) => ({ tabela: a.tabela, chave: a.chave, motivo: a.motivo, validoAte: a.valido_ate, abertoEm: iso(a.aberto_em) })),
    };
  });
}
