import { CascaConsole } from "@/components/admin/casca-console";
import { BlocoErro } from "@/components/admin/blocos";
import { EstadoVazio } from "@/components/admin/estado-vazio";
import { ListaExecucoes } from "@/components/admin/lista-execucoes";
import { ErroLeituraBanco, rodadas } from "@/lib/admin/consultas";
import { exigirAdmin } from "@/lib/admin/guarda";

export const dynamic = "force-dynamic";

export default async function PaginaExecucoes() {
  await exigirAdmin();
  try {
    const lista = await rodadas(100);
    return (
      <CascaConsole atual="execucoes" migalhas={[{ rotulo: "Execuções" }]}>
        <h1>Execuções</h1>
        <ListaExecucoes lista={lista as Record<string, unknown>[]} agora={new Date()} />
        <EstadoVazio
          titulo="Portão e etapas: ainda não disponíveis"
          texto="Disponível depois da próxima etapa do coletor: o portão e as etapas de cada execução ainda não foram publicados."
          acao={{ rotulo: "Ver a atividade recente", href: "/admin/atividade" }}
        />
      </CascaConsole>
    );
  } catch (e) {
    if (e instanceof ErroLeituraBanco) {
      return (
        <CascaConsole atual="execucoes" migalhas={[{ rotulo: "Execuções" }]}>
          <h1>Execuções</h1>
          <BlocoErro />
        </CascaConsole>
      );
    }
    throw e;
  }
}
