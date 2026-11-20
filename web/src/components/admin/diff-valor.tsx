import { diffTexto, haDiferenca, ladoProposto, ladoVigente, type Trecho } from "../../lib/admin/diff-texto.ts";

// Valor vigente | valor proposto, lado a lado, com o que mudou destacado (spec §3.4). Server Component compatível, sem estado.
//   <DiffValor vigente="12/03/2026" proposto="12/04/2026" />
// Destaque SEMPRE em texto, não só em cor: o trecho removido leva "−" e o adicionado "+" (visíveis), mais um "removido:"/"adicionado:" só para leitor de tela; sublinhado e tachado reforçam.
// Marcação semântica: <del> (removido, só no vigente) e <ins> (adicionado, só no proposto). Cada coluna é um grupo com nome; valores iguais mostram "sem diferença".

function Lado({ trechos, marca }: { trechos: readonly Trecho[]; marca: "removido" | "adicionado" }) {
  if (trechos.length === 0) return <span className="adm-diff__vazio">sem valor</span>;
  return (
    <>
      {trechos.map((t, i) => {
        if (t.tipo === "igual") return <span key={i}>{t.texto}</span>;
        const sinal = marca === "removido" ? "−" : "+";
        const Tag = marca === "removido" ? "del" : "ins";
        return (
          <Tag key={i} className={`adm-diff__${marca}`}>
            <span className="adm-diff__marca" aria-hidden="true">
              {sinal}
            </span>
            <span className="adm-sr">{marca}: </span>
            {t.texto}
          </Tag>
        );
      })}
    </>
  );
}

export function DiffValor({ vigente, proposto }: { vigente: string; proposto: string }) {
  const trechos = diffTexto(vigente, proposto);
  const mudou = haDiferenca(trechos);
  return (
    <div className="adm-diff" role="group" aria-label="Comparação entre o valor vigente e o valor proposto" data-diff={mudou ? "mudou" : "igual"}>
      <div className="adm-diff__col" role="group" aria-label="Valor vigente">
        <p className="adm-diff__titulo">Valor vigente</p>
        <p className="adm-diff__valor">
          <Lado trechos={ladoVigente(trechos)} marca="removido" />
        </p>
      </div>
      <div className="adm-diff__col" role="group" aria-label="Valor proposto">
        <p className="adm-diff__titulo">Valor proposto</p>
        <p className="adm-diff__valor">
          <Lado trechos={ladoProposto(trechos)} marca="adicionado" />
        </p>
      </div>
      {!mudou && <p className="adm-diff__nota">Sem diferença entre os dois valores.</p>}
    </div>
  );
}
