// Estado do processador (o antigo "executor") para o indicador fixo no topo. Funções puras, sem React, sem Next, sem rede.
// Entrada: `executor` de `estadoDoExecutor()` (consultas.ts). Regra: `parado` vem do campo `executor.parado` (fila velha ou batimento vencido);
// senão, ação na fila ou em execução = ocupado; senão, em dia. Sem leitura (falha do banco) = "sem leitura": nunca se inventa um estado.

export type ProcessadorEstado = "em_dia" | "ocupado" | "parado" | "sem_leitura";

export type ProcessadorEntrada = { parado: boolean; naFila: number; emExecucao: number; motivoParado?: string | null };

export function estadoDoProcessador(e: ProcessadorEntrada | null | undefined): ProcessadorEstado {
  if (!e) return "sem_leitura";
  if (e.parado) return "parado";
  return e.naFila + e.emExecucao > 0 ? "ocupado" : "em_dia";
}

export const TEXTO_PROCESSADOR: Readonly<Record<ProcessadorEstado, string>> = {
  em_dia: "em dia",
  ocupado: "ocupado",
  parado: "parado",
  sem_leitura: "sem leitura",
};

/** Detalhe curto, em PT-BR de operador, para o título do indicador. */
export function detalheDoProcessador(e: ProcessadorEntrada | null | undefined): string {
  if (!e) return "A leitura do banco falhou. Recarregue a página.";
  if (e.parado) return e.motivoParado ? `${e.motivoParado}.` : "Há ação esperando além do limite.";
  const partes: string[] = [];
  if (e.naFila > 0) partes.push(`${e.naFila} ${e.naFila === 1 ? "ação na fila" : "ações na fila"}`);
  if (e.emExecucao > 0) partes.push(`${e.emExecucao} em execução`);
  return partes.length > 0 ? partes.join(", ") : "Nenhuma ação esperando.";
}

/** Tom do componente Status para cada estado do processador (cor + ícone + texto, nunca só cor). */
export const TOM_PROCESSADOR: Readonly<Record<ProcessadorEstado, "sucesso" | "andamento" | "erro" | "alerta">> = {
  em_dia: "sucesso",
  ocupado: "andamento",
  parado: "erro",
  sem_leitura: "alerta",
};
