// Atividade (spec §3.7): todas as ações (adm_pedidos e adm_pedidos_decisao), com filtros na URL e paginação por cursor. Funções puras, sem React, sem Next, sem banco: importável pelos testes.
// A página lê `searchParams` (f_tipo, f_estado, f_autor, f_periodo, cursor), valida AQUI contra listas fechadas e só então passa o valor à consulta: nada do que vem da URL vira SQL por texto.
import { descreverRecorte, nomeDaClasse, nomeDaUf, tipoDoPedido, ufDe } from "./rotulos.ts";
import type { ParamsUrl } from "./tabela-url.ts";

export const TIPOS_ACAO = ["rodada", "recoleta", "parecer", "aprovar", "corrigir", "descartar", "pedir_confirmacao", "fonte_suspender", "fonte_reativar", "fonte_responsavel", "fonte_sla", "fonte_anotacao"] as const;
export const ESTADOS_ACAO = ["na_fila", "em_execucao", "concluido", "falhou", "interrompido"] as const;
export const PERIODOS = [
  { valor: "24h", rotulo: "Últimas 24 horas", horas: 24 },
  { valor: "7d", rotulo: "Últimos 7 dias", horas: 168 },
  { valor: "30d", rotulo: "Últimos 30 dias", horas: 720 },
] as const;

export const TAMANHO_PAGINA = 50;

export type FiltroAtividade = { tipo: string; estado: string; autor: string; horas: number };

const primeiro = (v: string | readonly string[] | undefined): string => (typeof v === "string" ? v : v && v.length > 0 ? v[0] : "");

/** Filtros da URL, validados: tipo e estado só dos valores conhecidos; período só de 24h/7d/30d; autor é um e-mail em minúsculas (ou "cli"). Valor inválido = sem filtro. */
export function lerFiltroAtividade(params: ParamsUrl): FiltroAtividade {
  const tipo = primeiro(params.f_tipo).trim();
  const estado = primeiro(params.f_estado).trim();
  const periodo = primeiro(params.f_periodo).trim();
  const autor = primeiro(params.f_autor).trim().toLowerCase().slice(0, 100);
  return {
    tipo: (TIPOS_ACAO as readonly string[]).includes(tipo) ? tipo : "",
    estado: (ESTADOS_ACAO as readonly string[]).includes(estado) ? estado : "",
    autor: /^[^\s'"\\;]{1,100}$/.test(autor) ? autor : "",
    horas: PERIODOS.find((p) => p.valor === periodo)?.horas ?? 0,
  };
}

// ------------------------------------------------------------------------------------------------------------------------ cursor

export type CursorAtividade = { ts: string; id: string };
const TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cursor da página seguinte: "<criado_em em UTC com microssegundos>_<id>", da última linha da página ((criado_em, id) decrescente). Sem Buffer: vale no servidor e no navegador. */
export const codificarCursor = (c: CursorAtividade): string => `${c.ts}_${c.id}`;

/** Cursor da URL -> campos validados; qualquer defeito = null (primeira página). Nunca lança. */
export function decodificarCursor(texto: string | null | undefined): CursorAtividade | null {
  if (typeof texto !== "string" || texto === "" || texto.length > 100) return null;
  const partes = texto.split("_");
  if (partes.length !== 2) return null;
  const [ts, id] = partes;
  if (!TS.test(ts) || !ID.test(id)) return null;
  return { ts, id: id.toLowerCase() };
}

// ------------------------------------------------------------------------------------------------------------------------ linha da tela

export type LinhaAtividade = {
  origem: "pedido" | "decisao" | "fonte";
  id: string;
  tipo: string;
  status: string;
  criado_em: string;
  finalizado_em: string | null;
  por_email: string | null;
  erro: string | null;
  rodada_id: string | null;
  pendencia_id: string | null;
  parametros: unknown;
  cursor_ts: string;
};

/** Só ação idempotente tem "Tentar de novo": rodada, recoleta e parecer. Decisão NÃO (decisão aplicada não tem desfazer nem repetição cega). */
export const ehIdempotente = (l: Pick<LinhaAtividade, "origem" | "tipo">): boolean => l.origem === "pedido" && (l.tipo === "rodada" || l.tipo === "recoleta" || l.tipo === "parecer");

export const podeTentarDeNovo = (l: Pick<LinhaAtividade, "origem" | "tipo" | "status" | "parametros">): boolean =>
  ehIdempotente(l) && (l.status === "falhou" || l.status === "interrompido") && l.parametros !== null && typeof l.parametros === "object" && !Array.isArray(l.parametros);

/** Autor para a tela: e-mail do operador; sem e-mail = ação feita pela linha de comando. */
export const autorDaAcao = (porEmail: string | null): string => (porEmail && porEmail.trim() !== "" ? porEmail : "linha de comando");

/** Causa legível do erro (uma frase), sem o texto técnico, que vai no detalhe expansível. */
export function causaLegivel(l: Pick<LinhaAtividade, "origem" | "status" | "tipo" | "erro">): string | null {
  if (l.status === "interrompido") return "O processador parou de dar sinal antes de terminar: a ação foi interrompida. O que já foi gravado ficou.";
  if (l.status !== "falhou") return null;
  const e = (l.erro ?? "").toLowerCase();
  if (/timeout|tempo|timed out/.test(e)) return "A fonte ou o banco demorou mais que o limite e a ação foi encerrada.";
  if (/catálogo|catalogo|não aceita|nao aceita|inválid|invalid/.test(e)) return "O processador recusou os parâmetros da ação (fora do que o coletor aceita).";
  if (/chave|api[_ ]?key|token/.test(e)) return "Faltou uma chave de acesso no ambiente do processador.";
  if (l.tipo === "rodada" || l.tipo === "recoleta") return "A execução falhou no processador. O que já foi gravado ficou; coletar de novo não duplica nada.";
  if (l.origem === "decisao") return "O processador não conseguiu registrar a decisão.";
  if (l.origem === "fonte") return "O processador recusou ou não conseguiu aplicar a mudança na fonte. O estado da fonte não mudou.";
  return "O processador não conseguiu concluir a ação.";
}

/** "SP e MG, 2024" da ação, para a coluna "Escopo". Parâmetros desconhecidos viram "—". */
export function escopoDaAcao(l: Pick<LinhaAtividade, "origem" | "tipo" | "parametros">): string {
  const p = l.parametros;
  if (l.origem === "decisao" || p === null || typeof p !== "object" || Array.isArray(p)) return "—";
  const o = p as Record<string, unknown>;
  if (l.origem === "fonte") return typeof o.fonte_slug === "string" ? `fonte ${o.fonte_slug}` : "—";
  if (l.tipo === "rodada") {
    if (typeof o.repetir === "string") return o.so_pendencias === true ? "mesmo escopo, só pendências" : "mesmo escopo";
    const nome = typeof o.coletor === "string" ? o.coletor : "";
    const r = descreverRecorte(o.recorte && typeof o.recorte === "object" && Object.values(o.recorte as Record<string, unknown>).some((v) => (Array.isArray(v) ? v.length > 0 : v && typeof v === "object" ? Object.keys(v as object).length > 0 : !!v)) ? o.recorte : null);
    return `${nome}${nome ? ": " : ""}${r}`;
  }
  if (l.tipo === "recoleta") {
    const t = o.territorio && typeof o.territorio === "object" ? (o.territorio as Record<string, unknown>) : null;
    const onde = t ? (t.nivel === "pais" ? "Brasil" : t.nivel === "uf" && typeof t.ibge === "string" ? nomeDaUf(t.ibge) : typeof t.ibge === "string" ? `município ${t.ibge}${ufDe(t.ibge.slice(0, 2)) ? ` (${ufDe(t.ibge.slice(0, 2))!.sigla})` : ""}` : "") : "";
    return `${typeof o.classe === "string" ? nomeDaClasse(o.classe) : "pendências"}${onde ? `, ${onde}` : ""}`;
  }
  if (l.tipo === "parecer") return typeof o.rodada_id === "string" ? "parecer da execução" : "parecer da pendência";
  return "—";
}

export const rotuloDoTipo = tipoDoPedido;
