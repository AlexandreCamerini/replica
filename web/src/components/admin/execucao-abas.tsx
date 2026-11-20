import Link from "next/link";

// Abas e visões da tela Execuções: links comuns (a URL guarda a escolha), a atual com aria-current="page". Server Component.
// <NavAbas rotulo="Visões das execuções" itens={[{ id, rotulo, href }]} atual="coletas" />
export function NavAbas({ rotulo, itens, atual }: { rotulo: string; itens: readonly { id: string; rotulo: string; href: string }[]; atual: string }) {
  return (
    <nav aria-label={rotulo} className="adm-exec__abas">
      {itens.map((i) => (
        <Link key={i.id} href={i.href} className="chip" aria-current={i.id === atual ? "page" : undefined} data-aba={i.id}>
          {i.rotulo}
        </Link>
      ))}
    </nav>
  );
}
