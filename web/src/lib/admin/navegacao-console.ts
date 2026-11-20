// Seções da navegação lateral da central (spec §2 de replica/coletor-ux-spec.md). Funções puras, sem React, sem Next: importável pelos testes (node --test).
// `atual` das páginas é uma CHAVE de seção (não um href): páginas internas (ficha, uf, rodadas/[id]) apontam para a seção a que pertencem.

export const SECOES = [
  { chave: "visao", href: "/admin", rotulo: "Visão geral" },
  { chave: "fontes", href: "/admin/fontes", rotulo: "Fontes" },
  { chave: "execucoes", href: "/admin/execucoes", rotulo: "Execuções" },
  { chave: "revisao", href: "/admin/revisao", rotulo: "Revisão" },
  { chave: "registros", href: "/admin/registros", rotulo: "Registros" },
  { chave: "dicionario", href: "/admin/dicionario", rotulo: "Dicionário" },
  { chave: "atividade", href: "/admin/atividade", rotulo: "Atividade" },
] as const;

export type SecaoConsole = (typeof SECOES)[number]["chave"];

export type Migalha = { rotulo: string; href?: string };

export const secaoDe = (chave: SecaoConsole) => SECOES.find((s) => s.chave === chave) ?? SECOES[0];

/** Trilha de navegação. Sem `migalhas`, a trilha é só a seção atual. A última migalha é sempre a página atual (sem link, com aria-current no componente). */
export function trilhaDe(atual: SecaoConsole, migalhas?: readonly Migalha[]): readonly Migalha[] {
  if (migalhas && migalhas.length > 0) return migalhas;
  return [{ rotulo: secaoDe(atual).rotulo }];
}
