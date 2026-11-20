import { permanentRedirect } from "next/navigation";
import { exigirAdmin } from "@/lib/admin/guarda";

export const dynamic = "force-dynamic";

// A lista de rodadas virou /admin/execucoes (D338 F5a): redirecionamento permanente. /admin/rodadas/[id] continua existindo (a execução).
// Continua sendo página (a guarda vem primeiro): com a central fechada, responde 404 como o resto.
export default async function PaginaRodadas() {
  await exigirAdmin();
  permanentRedirect("/admin/execucoes");
}
