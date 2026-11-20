import { permanentRedirect } from "next/navigation";
import { exigirAdmin } from "@/lib/admin/guarda";
import { destinoDaFicha } from "@/lib/admin/revisao-url";

export const dynamic = "force-dynamic";

const decodifica = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

// A ficha virou o painel do registro na Revisão (D338 F5a): redirecionamento permanente para /admin/revisao?classe=..&registro=.. . A rota de API da ficha (/admin/api/ficha) segue como está.
// Registro inexistente: a Revisão responde 404, então o resultado final é o mesmo de antes.
export default async function PaginaFicha({ params }: { params: Promise<{ classe: string; chave: string }> }) {
  await exigirAdmin();
  const p = await params;
  permanentRedirect(destinoDaFicha(decodifica(p.classe), decodifica(p.chave)));
}
