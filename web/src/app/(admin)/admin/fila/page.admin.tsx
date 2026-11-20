import { permanentRedirect } from "next/navigation";
import { exigirAdmin } from "@/lib/admin/guarda";
import { destinoDaFila } from "@/lib/admin/revisao-url";

export const dynamic = "force-dynamic";

// A fila virou a lista da Revisão (D338 F5a): redirecionamento permanente para /admin/revisao, com a query preservada (`classe` vira o filtro `f_classe`).
// Continua sendo página (a guarda vem primeiro): com a central fechada, responde 404 como o resto.
export default async function PaginaFila({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAdmin();
  const sp = await searchParams;
  permanentRedirect(destinoDaFila(sp));
}
