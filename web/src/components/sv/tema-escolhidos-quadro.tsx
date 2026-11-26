import Link from "next/link";
import type { Stamp, VotingEventSummary } from "@/lib/data";
import { fraseLida } from "./carimbo";
import { esferaDoCargo } from "./esfera";
import { FALHOU_LEITURA } from "./estados";
import { BODY_NAME, clip, fmtDate } from "./fmt";
import type { EscolhidoNoTema, EscolhidosNoTema } from "./tema-escolhidos";
import type { Casa } from "./tema-escolhidos-regra";
import { Lacuna, Nota, Quadro, VotoMarca } from "./ui";

// "Como votaram as pessoas que eu marquei?" na tela de um tema (D331).
// Cada pessoa tem o próprio bloco, em ordem alfabética, com os votos dela, a data de cada um e a fonte. Não há soma por
// pessoa, coluna lado a lado nem placar entre elas: comparar pessoas por contagem de votos viraria ranking.
// O voto aparece em forma e palavra (VotoMarca), nunca em cor. Quem não vota essas propostas é lacuna com nome.

/** Votos à vista por pessoa; os mais antigos ficam recolhidos (abrem sem JavaScript). */
const A_VISTA = 5;

const NA: Record<Casa, string> = { camara: "na Câmara dos Deputados", senado: "no Senado Federal" };
const OUTRA: Record<Casa, Casa> = { camara: "senado", senado: "camara" };
const titulo = (v: VotingEventSummary) => clip(v.proposal?.summary || v.description, 140);

/** Onde vota quem não vota no Congresso, dito pelo cargo. */
function ondeVota(e: EscolhidoNoTema): string {
  const cargo = e.cargo ?? "Esta pessoa";
  const lugar = e.lugar ? ` (${e.lugar})` : "";
  switch (e.office) {
    case "deputado_estadual":
    case "deputado_distrital":
      return `${cargo} vota na Assembleia Legislativa${lugar}, que não decide as propostas do Congresso.`;
    case "vereador":
      return `${cargo} vota na Câmara Municipal${lugar}, que não decide as propostas do Congresso.`;
    default:
      return `${cargo}${lugar} é cargo do Executivo: não vota propostas no Congresso.`;
  }
}

function Votos({ e, stamps }: { e: EscolhidoNoTema; stamps: Record<Casa, Stamp | null> }) {
  const s = e.situacao;
  if (s.tipo === "lacuna") {
    switch (s.motivo) {
      case "nao_vota_no_congresso":
        return <Lacuna motivo={ondeVota(e)}>Não vota nestas votações.</Lacuna>;
      case "outra_casa":
        return (
          <Lacuna motivo={`As votações deste tema que lemos foram ${NA[OUTRA[s.casa!]]}. ${e.cargo ?? "Esta pessoa"} vota só ${NA[s.casa!]}.`}>Não vota nestas votações.</Lacuna>
        );
      case "aguarda_posse":
        return <Lacuna motivo="Foi eleita ou eleito e ainda não tomou posse. Só há voto depois da posse.">Ainda não vota.</Lacuna>;
      case "fora_do_exercicio":
        return <Lacuna motivo={`O mandato não está em exercício, e a fonte não traz voto de ${e.nome} nas votações deste tema que lemos ${NA[s.casa!]}.`}>Sem voto registrado nestas votações.</Lacuna>;
      case "sem_registro":
        return <Lacuna motivo={`A fonte não traz voto de ${e.nome} nas votações deste tema que lemos ${NA[s.casa!]}. Sem voto não é voto contra.`}>Sem voto registrado nestas votações.</Lacuna>;
      case "sem_cargo":
        return <Lacuna motivo="Sem o cargo não dá para dizer se vota nestas votações.">Ainda não temos o cargo desta pessoa.</Lacuna>;
      default:
        return <Lacuna motivo={`Os votos de ${e.nome} não puderam ser lidos agora. Tente de novo em alguns minutos.`}>{FALHOU_LEITURA}</Lacuna>;
    }
  }
  const linha = ({ votacao, voto }: (typeof s.votos)[number]) => (
    <li key={votacao.id}>
      <span className="sv-tm1-vd">{fmtDate(votacao.occurredAt)}</span> <VotoMarca voto={voto.value} /> em <Link href={`/votacao/${votacao.id}`}>{titulo(votacao)}</Link>
    </li>
  );
  const aVista = s.votos.slice(0, A_VISTA);
  const resto = s.votos.slice(A_VISTA);
  return (
    <>
      <ul className="sv-tm1-votos">{aVista.map(linha)}</ul>
      {resto.length > 0 && (
        <details>
          <summary>Ver os votos mais antigos de {e.nome} neste tema</summary>
          <ul className="sv-tm1-votos">{resto.map(linha)}</ul>
        </details>
      )}
      {s.semRegistroEmOutras && (
        <p className="sv-nota">
          Em outras votações deste tema {NA[s.casa]} a fonte não traz voto de {e.nome}. Sem voto não é voto contra.
        </p>
      )}
      <p className="sv-fonte">
        Fonte: {BODY_NAME[s.casa]}, votações nominais{fraseLida(stamps[s.casa], "as")}.
      </p>
    </>
  );
}

export function EscolhidosNoTemaQuadro({ id, numero, tema, r, stamps, className }: { id: string; numero: number; tema: string; r: EscolhidosNoTema; stamps: Record<Casa, Stamp | null>; className?: string }) {
  const prova = `Pessoas em ordem alfabética. Cada voto traz a data da votação. Fonte: Câmara dos Deputados (votações nominais${fraseLida(stamps.camara, "as")}) e Senado Federal (votações nominais${fraseLida(stamps.senado, "as")}).`;
  if (r.estado === "vazio")
    return (
      <Quadro id={id} numero={numero} pergunta="Como votaram as pessoas que eu marquei?" className={className}>
        <p className="sv-t">Você ainda não marcou ninguém. Marque as pessoas em quem você votou para ver aqui como elas votaram sobre {tema}.</p>
        <Link className="sv-lk" href="/pessoas">
          Escolher em quem votei <span aria-hidden="true">→</span>
        </Link>
      </Quadro>
    );
  if (r.estado === "falhou")
    return (
      <Quadro id={id} variante="lacuna" numero={numero} pergunta="Como votaram as pessoas que eu marquei?" className={className} prova={prova}>
        <Lacuna motivo={r.marcadas === 1 ? "A pessoa que você marcou não pôde ser lida agora." : `As ${r.marcadas} pessoas que você marcou não puderam ser lidas agora.`}>{FALHOU_LEITURA}</Lacuna>
      </Quadro>
    );
  return (
    <Quadro id={id} variante={r.pessoas.length ? "padrao" : "lacuna"} numero={numero} pergunta="Como votaram as pessoas que eu marquei?" className={className} prova={prova}>
      {r.pessoas.length > 0 && (
        <>
          <Nota>Cada pessoa aparece com os próprios votos nas votações deste tema, da mais recente para a mais antiga. Não somamos nem comparamos: quem votou mais ou menos vezes não é melhor nem pior.</Nota>
          <ul className="sv-pes sv-tm1-esc">
            {r.pessoas.map((e) => (
              <li key={e.slug}>
                <b>
                  <Link href={`/pessoa/${e.slug}`}>{e.nome}</Link>
                  {e.cargo ? `, ${e.cargo}` : ""}
                </b>
                <span className="sv-esf">Esfera: {(e.office && esferaDoCargo(e.office)) ?? "ainda não temos esse dado"}</span>
                <Votos e={e} stamps={stamps} />
              </li>
            ))}
          </ul>
        </>
      )}
      {r.naoEncontradas > 0 && (
        <Lacuna motivo="Pode ser pessoa que saiu dos dados ou um endereço que mudou.">
          {r.naoEncontradas === 1 ? "1 marcação guardada não é de nenhuma pessoa dos dados de hoje." : `${r.naoEncontradas} marcações guardadas não são de nenhuma pessoa dos dados de hoje.`}
        </Lacuna>
      )}
    </Quadro>
  );
}
