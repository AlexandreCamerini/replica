import { CascaConsole } from "@/components/admin/casca-console";
import { ListaExecucoes, type DadosDaLista } from "@/components/admin/lista-execucoes";
import { ErroLeituraBanco } from "@/lib/admin/consultas";
import { listaColetas, listaPublicacoes, listaRuns } from "@/lib/admin/consultas-execucoes";
import { lerFiltroColetas, lerFiltroPublicacoes, lerFiltroRuns, lerVisao } from "@/lib/admin/execucoes";
import { exigirAdmin } from "@/lib/admin/guarda";
import { lerCursor } from "@/lib/admin/tabela-url";

export const dynamic = "force-dynamic";

// Execuções (spec §3.3): três visões por ?visao= (coletas = execuções pedidas, padrão; runs = runs do ETL; publicacoes = portão de publicação). Filtros e cursor ficam na URL.
// A leitura do banco é de lib/admin/consultas-execucoes.ts; falha de leitura vira o estado erro_leitura da tabela (com "Tentar de novo").
export default async function PaginaExecucoes({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAdmin();
  const sp = await searchParams;
  const visao = lerVisao(sp);
  const cursor = lerCursor(sp);
  let dados: DadosDaLista;
  try {
    if (visao === "runs") dados = { visao, pagina: await listaRuns(lerFiltroRuns(sp), cursor) };
    else if (visao === "publicacoes") dados = { visao, pagina: await listaPublicacoes(lerFiltroPublicacoes(sp), cursor) };
    else dados = { visao: "coletas", pagina: await listaColetas(lerFiltroColetas(sp), cursor) };
  } catch (e) {
    if (!(e instanceof ErroLeituraBanco)) throw e;
    dados = { visao, pagina: null } as DadosDaLista;
  }
  return (
    <CascaConsole atual="execucoes" migalhas={[{ rotulo: "Execuções" }]}>
      <h1>Execuções</h1>
      <ListaExecucoes dados={dados} params={sp} />
    </CascaConsole>
  );
}
