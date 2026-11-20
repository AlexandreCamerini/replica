import Link from "next/link";
import { rotuloAbaReferencias, type AbaDic } from "../../lib/admin/dicionario.ts";

// Abas do Dicionário (D338 F5b): links com aria-current, estado todo na URL (`?aba=colunas` padrão | `?aba=referencias`). A contagem de referências vencidas aparece na aba ("Referências (3 vencidas)"); sem leitura, só "Referências".
export function DicionarioAbas({ atual, vencidas }: { atual: AbaDic; vencidas: number | null }) {
  return (
    <nav className="adm-dic__abas" aria-label="Abas do dicionário">
      <Link href="/admin/dicionario?aba=colunas" className="chip" aria-current={atual === "colunas" ? "page" : undefined}>
        Colunas
      </Link>
      <Link href="/admin/dicionario?aba=referencias" className="chip" aria-current={atual === "referencias" ? "page" : undefined} data-vencidas={vencidas ?? undefined}>
        {rotuloAbaReferencias(vencidas)}
      </Link>
    </nav>
  );
}
