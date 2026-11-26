// Como votaram, nas votações de um tema, as pessoas que o leitor marcou (D331). Leitura no servidor; a regra do que
// mostrar para cada pessoa está em tema-escolhidos-regra.ts.
import "server-only";
import { data, type PersonVote, type VotingEventSummary } from "@/lib/data";
import { compararNomes } from "@/lib/ordem-nomes";
import { leVotos, situacaoNoTema, type SituacaoNoTema } from "./tema-escolhidos-regra";

export type EscolhidoNoTema = {
  slug: string;
  nome: string;
  /** cargo em palavra ("Senadora"); null = a fonte não tem o cargo */
  cargo: string | null;
  /** onde exerce ("São Paulo", "Campinas, SP"); null = sem cargo */
  lugar: string | null;
  office: string | null;
  situacao: SituacaoNoTema<VotingEventSummary, PersonVote>;
};

export type EscolhidosNoTema =
  /** o cookie não tem ninguém */
  | { estado: "vazio" }
  /** a leitura das pessoas (ou dos cargos) falhou: não dá para dizer quem são */
  | { estado: "falhou"; marcadas: number }
  /** `naoEncontradas`: marcações que não são de nenhuma pessoa dos dados de hoje */
  | { estado: "lido"; pessoas: EscolhidoNoTema[]; naoEncontradas: number };

/**
 * `ler`: embrulha cada leitura (na demonstração, `?simular=` faz falhar). `lerVotos` separa a falha dos votos de uma
 * pessoa da falha de saber quem são as pessoas.
 * Os votos de cada pessoa vêm de `listVotes` com o filtro do tema e o mesmo recorte da tela ("lei": sem requerimento e
 * urgência). O filtro do banco aceita qualquer tema da proposta; a tela do tema usa só o primeiro. Por isso o cruzamento é
 * pelo id das votações que a tela lista, e voto de votação fora dessa lista não entra.
 */
export async function carregarEscolhidosNoTema(
  slugs: readonly string[],
  tema: { slug: string; events: VotingEventSummary[] },
  ler: <T>(fn: () => Promise<T>) => Promise<T> = (fn) => fn(),
  lerVotos: <T>(fn: () => Promise<T>) => Promise<T> = ler,
): Promise<EscolhidosNoTema> {
  if (slugs.length === 0) return { estado: "vazio" };
  // ordenados: a mesma lista dá a mesma chave de cache
  const achadas = await ler(() => data.getPeopleBySlugs([...slugs].sort())).catch(() => null);
  if (!achadas) return { estado: "falhou", marcadas: slugs.length };
  // a mesma pessoa pelo endereço antigo e pelo atual conta uma vez (D327)
  const vistos = new Set<string>();
  const pessoas = achadas.encontradas.map((e) => e.person).filter((p) => !vistos.has(p.id) && !!vistos.add(p.id));
  if (pessoas.length === 0) return { estado: "lido", pessoas: [], naoEncontradas: achadas.naoEncontradas.length };
  const ids = pessoas.map((p) => p.id).sort();
  const mandatos = await ler(() => data.getMandatesForPeople(ids)).catch(() => null);
  if (!mandatos) return { estado: "falhou", marcadas: slugs.length };

  const lista = await Promise.all(
    pessoas.map(async (p): Promise<EscolhidoNoTema> => {
      const m = mandatos[p.id]?.[0] ?? null; // o contrato entrega o mandato principal primeiro
      const cargo = { office: m?.office ?? null, status: m?.status ?? null };
      const votos = leVotos(cargo, tema.events)
        ? await lerVotos(() => data.listVotes(p.id, { scope: "lei", topic: tema.slug, limit: 500 }))
            .then((pg) => pg.items.map((v) => ({ eventId: v.event.id, voto: v })))
            .catch(() => null)
        : [];
      return { slug: p.slug, nome: p.displayName, cargo: m?.officeName ?? null, lugar: m?.placeLabel ?? null, office: m?.office ?? null, situacao: situacaoNoTema(cargo, tema.events, votos) };
    }),
  );
  return { estado: "lido", pessoas: lista.sort((a, b) => compararNomes(a.nome, b.nome)), naoEncontradas: achadas.naoEncontradas.length };
}
