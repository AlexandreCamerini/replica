// Como as pessoas marcadas votaram nas votações de um tema (D331): a regra que decide, para cada pessoa, o que a tela
// mostra. Puro (sem servidor nem React), para o teste unitário.
//
// As votações de um tema são do Congresso: da Câmara dos Deputados ou do Senado. Só deputado federal e senador votam
// ali, cada um na sua Casa. Para todo o resto a resposta é uma lacuna com nome: quem não vota no Congresso, quem é da
// outra Casa, quem ainda não tomou posse, quem não tem voto registrado, leitura que falhou. Nunca zero, nunca vazio.

export type Casa = "camara" | "senado";
export type VotacaoDoTema = { id: string; body: Casa; occurredAt: string };
/** O voto de uma pessoa numa votação; `T` é o que a fonte entrega (a tela usa o valor e a descrição). */
export type VotoLido<T> = { eventId: string; voto: T };

export type SituacaoNoTema<V extends VotacaoDoTema, T> =
  /** tem voto registrado em votações deste tema, da mais recente para a mais antiga */
  | { tipo: "votou"; votos: { votacao: V; voto: T }[]; /** há votações deste tema na Casa dela sem voto registrado dela */ semRegistroEmOutras: boolean; casa: Casa }
  /** lacuna com o motivo */
  | { tipo: "lacuna"; motivo: "nao_vota_no_congresso" | "outra_casa" | "aguarda_posse" | "fora_do_exercicio" | "sem_registro" | "sem_cargo" | "leitura_falhou"; casa: Casa | null };

const CASA_DO_CARGO: Record<string, Casa> = { deputado_federal: "camara", senador: "senado" };

/**
 * `votos`: os votos da pessoa nas votações do tema; null = a leitura falhou. Só são chamados quando a pessoa vota no
 * Congresso (quem não vota nem é lido).
 */
export function situacaoNoTema<V extends VotacaoDoTema, T>(pessoa: { office: string | null; status: string | null }, votacoes: readonly V[], votos: readonly VotoLido<T>[] | null): SituacaoNoTema<V, T> {
  if (!pessoa.office) return { tipo: "lacuna", motivo: "sem_cargo", casa: null };
  const casa = CASA_DO_CARGO[pessoa.office] ?? null;
  if (!casa) return { tipo: "lacuna", motivo: "nao_vota_no_congresso", casa: null };
  if (pessoa.status === "eleito_aguardando_posse") return { tipo: "lacuna", motivo: "aguarda_posse", casa };
  const daCasa = votacoes.filter((v) => v.body === casa);
  if (daCasa.length === 0) return { tipo: "lacuna", motivo: "outra_casa", casa };
  if (votos === null) return { tipo: "lacuna", motivo: "leitura_falhou", casa };
  const porVotacao = new Map(votos.map((v) => [v.eventId, v.voto]));
  const comVoto = daCasa.filter((v) => porVotacao.has(v.id)).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  if (comVoto.length === 0) return { tipo: "lacuna", motivo: pessoa.status && pessoa.status !== "em_exercicio" ? "fora_do_exercicio" : "sem_registro", casa };
  return { tipo: "votou", votos: comVoto.map((votacao) => ({ votacao, voto: porVotacao.get(votacao.id)! })), semRegistroEmOutras: comVoto.length < daCasa.length, casa };
}

/** Precisa ler os votos desta pessoa? Só quem vota no Congresso, já tomou posse e tem votação da própria Casa no tema. */
export function leVotos(pessoa: { office: string | null; status: string | null }, votacoes: readonly VotacaoDoTema[]): boolean {
  const casa = pessoa.office ? CASA_DO_CARGO[pessoa.office] : undefined;
  return !!casa && pessoa.status !== "eleito_aguardando_posse" && votacoes.some((v) => v.body === casa);
}
