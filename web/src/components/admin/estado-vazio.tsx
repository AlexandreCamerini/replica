import Link from "next/link";
import { isValidElement, type ReactNode } from "react";

// API (estável):
//   <EstadoVazio titulo="Nenhuma execução ainda" texto="…" acao={{ rotulo: "Coletar agora", href: "/admin/…" }} estado="vazio" />
//   `acao`: a PRÓXIMA ação sugerida (spec §5: vazio nunca é beco sem saída). Pode ser { rotulo, href } (link) ou um ReactNode (ex.: um botão/diálogo).
//   `estado`: valor de data-estado (padrão "vazio", o que as specs esperam). `nivel`: nível do título (padrão 2). `children`: conteúdo extra abaixo do texto.
//   Server Component compatível. Sem moldura dupla: um único contêiner (.adm-vazio).

export type AcaoSugerida = { rotulo: string; href: string };

export function EstadoVazio({ titulo, texto, acao, estado = "vazio", nivel = 2, children }: { titulo: string; texto?: ReactNode; acao?: AcaoSugerida | ReactNode; estado?: string; nivel?: 2 | 3; children?: ReactNode }) {
  const H = nivel === 3 ? "h3" : "h2";
  const ehLink = acao !== null && typeof acao === "object" && !isValidElement(acao) && "href" in acao && "rotulo" in acao;
  return (
    <section className="adm-vazio" data-estado={estado} aria-label={titulo}>
      <H>{titulo}</H>
      {texto !== undefined && <p>{texto}</p>}
      {children}
      {acao !== undefined && acao !== null && (
        <p className="adm-vazio__acao">
          {ehLink ? (
            <Link href={(acao as AcaoSugerida).href} className="adm-botao adm-botao--secundario adm-botao--link">
              {(acao as AcaoSugerida).rotulo}
            </Link>
          ) : (
            (acao as ReactNode)
          )}
        </p>
      )}
    </section>
  );
}
