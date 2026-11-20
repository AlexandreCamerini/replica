// Mapa estado -> tom + texto curto do componente Status. Funções puras. O tom decide cor e ícone; o texto é sempre escrito (nunca só cor).
// Os valores de entrada são os de enum do banco (não renomear); o texto é o vocabulário de operador (spec §1).

export type TomStatus = "sucesso" | "alerta" | "erro" | "andamento" | "neutro";
export type StatusInfo = { tom: TomStatus; texto: string };
export type TipoStatus = "acao" | "execucao" | "fonte" | "revisao";

const MAPAS: Readonly<Record<TipoStatus, Readonly<Record<string, StatusInfo>>>> = {
  // adm_pedidos.status (ação)
  acao: {
    na_fila: { tom: "neutro", texto: "Na fila" },
    em_execucao: { tom: "andamento", texto: "Executando" },
    concluido: { tom: "sucesso", texto: "Concluída" },
    falhou: { tom: "erro", texto: "Falhou" },
    interrompido: { tom: "alerta", texto: "Interrompida" },
    perdido: { tom: "alerta", texto: "Perdida" },
  },
  // adm_rodadas.status (execução) e, na F5b, col_* (bloqueado = barrado pelo portão)
  execucao: {
    aberta: { tom: "neutro", texto: "Aberta" },
    em_andamento: { tom: "andamento", texto: "Em andamento" },
    concluida: { tom: "sucesso", texto: "Concluída" },
    interrompida: { tom: "alerta", texto: "Interrompida" },
    falhou: { tom: "erro", texto: "Falhou" },
    bloqueado: { tom: "erro", texto: "Bloqueada" },
  },
  // estado da fonte (cad_fonte_estado, F2)
  fonte: {
    ativa: { tom: "sucesso", texto: "Ativa" },
    degradada: { tom: "alerta", texto: "Degradada" },
    suspensa: { tom: "erro", texto: "Suspensa" },
    aposentada: { tom: "neutro", texto: "Aposentada" },
  },
  // adm_pendencias / revisão
  revisao: {
    aberta: { tom: "alerta", texto: "Aberta" },
    reaberta: { tom: "alerta", texto: "Reaberta" },
    decidida: { tom: "sucesso", texto: "Decidida" },
  },
};

/** Tom e texto de um valor de enum. Valor desconhecido: neutro, com o valor escrito sem sublinhado (nada some). */
export function statusDe(tipo: TipoStatus, valor: string | null | undefined): StatusInfo {
  const v = (valor ?? "").trim();
  const achado = MAPAS[tipo][v];
  if (achado) return achado;
  const texto = v === "" ? "Sem estado" : v.replaceAll("_", " ");
  return { tom: "neutro", texto: texto.charAt(0).toUpperCase() + texto.slice(1) };
}
