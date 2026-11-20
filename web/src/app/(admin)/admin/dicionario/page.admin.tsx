import { CascaConsole } from "@/components/admin/casca-console";
import { EstadoVazio } from "@/components/admin/estado-vazio";
import { exigirAdmin } from "@/lib/admin/guarda";

export const dynamic = "force-dynamic";

export default async function PaginaDicionario() {
  await exigirAdmin();
  return (
    <CascaConsole atual="dicionario" migalhas={[{ rotulo: "Dicionário" }]}>
      <h1>Dicionário</h1>
      <EstadoVazio
        titulo="Ainda não disponível"
        texto="Disponível depois da etapa de normalização: o dicionário de campos ainda não foi publicado."
        acao={{ rotulo: "Ver a Revisão", href: "/admin/revisao" }}
      />
    </CascaConsole>
  );
}
