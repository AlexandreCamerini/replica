import { CascaConsole } from "@/components/admin/casca-console";
import { EstadoVazio } from "@/components/admin/estado-vazio";
import { exigirAdmin } from "@/lib/admin/guarda";
import { slugDeFonteValido } from "@/lib/admin/revisao-url";
import { PREFIXO_FILTRO } from "@/lib/admin/tabela-url";

export const dynamic = "force-dynamic";

// Fontes: o cadastro ainda não foi publicado, então a tela diz isso (sem inventar dado). `?f_fonte=<slug>` (vindo dos links de fonte da Revisão) só aparece escrito como filtro.
export default async function PaginaFontes({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAdmin();
  const sp = await searchParams;
  const bruto = sp[`${PREFIXO_FILTRO}fonte`];
  const valor = (typeof bruto === "string" ? bruto : bruto?.[0])?.trim().slice(0, 100);
  const slug = slugDeFonteValido(valor) ? valor : null;
  return (
    <CascaConsole atual="fontes" migalhas={[{ rotulo: "Fontes" }]}>
      <h1>Fontes</h1>
      <EstadoVazio
        titulo="Ainda não disponível"
        texto="Disponível depois da próxima etapa do coletor: o cadastro de fontes ainda não foi publicado."
        acao={{ rotulo: "Ver as pendências na Revisão", href: slug ? `/admin/revisao?${PREFIXO_FILTRO}fonte=${encodeURIComponent(slug)}` : "/admin/revisao" }}
      >
        {slug && <p className="adm-ajuda">Filtro: fonte {slug}</p>}
      </EstadoVazio>
    </CascaConsole>
  );
}
