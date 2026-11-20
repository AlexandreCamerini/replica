import Link from "next/link";
import { ABAS, type AbaFonte } from "../../lib/admin/fontes.ts";

// Abas da ficha da fonte: links (a aba fica na URL, `?aba=`), a atual com aria-current="page". O painel só carrega os dados da aba aberta.
export function AbasDaFonte({ slug, atual }: { slug: string; atual: AbaFonte }) {
  const base = `/admin/fontes/${encodeURIComponent(slug)}`;
  return (
    <nav aria-label="Abas da fonte">
      <ul className="adm-fontes__abas">
        {ABAS.map((a) => (
          <li key={a.valor}>
            <Link href={a.valor === "resumo" ? base : `${base}?aba=${a.valor}`} className="chip" aria-current={a.valor === atual ? "page" : undefined} data-aba={a.valor}>
              {a.rotulo}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
