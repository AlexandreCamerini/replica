import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { AcoesFonte } from "@/components/admin/acoes-fonte";
import { CascaConsole } from "@/components/admin/casca-console";
import { AbasDaFonte } from "@/components/admin/fontes-abas";
import { AvisoCriarFonte, ErroLeituraFonte } from "@/components/admin/fontes-aviso";
import { ConjuntosDaFonte } from "@/components/admin/fontes-conjuntos";
import { ContratoDaFonte } from "@/components/admin/fontes-contrato";
import { ExecucoesDaFonte } from "@/components/admin/fontes-execucoes";
import { QualidadeDaFonte } from "@/components/admin/fontes-qualidade";
import { ResumoDaFonte } from "@/components/admin/fontes-resumo";
import { Status, StatusDe } from "@/components/admin/status";
import catalogoJson from "@/lib/admin/catalogo.json";
import type { Catalogo } from "@/lib/admin/catalogo";
import { ErroLeituraBanco } from "@/lib/admin/consultas";
import { conjuntosDaFonte, contratosDaFonte, eventosDaFonte, fichaDaFonte, qualidadeDaFonte, runsDaFonte, ultimoLayoutDaFonte } from "@/lib/admin/consultas-fontes";
import { coletoresDaFonte, lerAba, slugDoCadastroValido, type FichaFonte } from "@/lib/admin/fontes";
import { exigirAdmin } from "@/lib/admin/guarda";

export const dynamic = "force-dynamic";

// Ficha da fonte (spec 3.2): cinco abas por `?aba=resumo|conjuntos|execucoes|qualidade|contrato` (padrão Resumo). O cabeçalho (estado, SLA vencida na hora) vem sempre; só os dados da aba aberta são lidos.
// A página SÓ lê; as ações são pedidos (components/admin/acoes-fonte.tsx). Slug malformado ou fonte inexistente = 404, antes de qualquer consulta do slug.

const CATALOGO = catalogoJson as Catalogo;

export default async function PaginaFicha({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAdmin();
  const { slug } = await params;
  if (!slugDoCadastroValido(slug)) notFound();
  const sp = await searchParams;
  const aba = lerAba(sp);
  const base = `/admin/fontes/${encodeURIComponent(slug)}`;
  const hrefAqui = aba === "resumo" ? base : `${base}?aba=${aba}`;

  let ficha: FichaFonte | null = null;
  let falhaFicha = false;
  try {
    ficha = await fichaDaFonte(slug);
  } catch (e) {
    if (e instanceof ErroLeituraBanco) falhaFicha = true;
    else throw e;
  }
  if (!falhaFicha && ficha === null) notFound();

  if (ficha === null) {
    return (
      <CascaConsole atual="fontes" migalhas={[{ rotulo: "Fontes", href: "/admin/fontes" }, { rotulo: slug }]}>
        <h1>Fonte {slug}</h1>
        <ErroLeituraFonte href={hrefAqui} />
      </CascaConsole>
    );
  }

  const coletores = coletoresDaFonte(CATALOGO, slug);
  let painel: ReactNode = null;
  let falhaPainel = false;
  try {
    if (aba === "resumo") {
      const eventos = await eventosDaFonte(slug);
      painel = (
        <ResumoDaFonte
          f={ficha}
          eventos={eventos}
          coletores={coletores}
          acoes={<AcoesFonte slug={slug} nome={ficha.fonte_nome} estado={ficha.estado} responsavel={ficha.responsavel} slaEfetivo={ficha.sla_efetivo} slaDeclarado={ficha.sla_declarado} anotacao={ficha.anotacao} coletores={coletores} />}
        />
      );
    } else if (aba === "conjuntos") painel = <ConjuntosDaFonte conjuntos={await conjuntosDaFonte(slug)} agora={ficha.agora} />;
    else if (aba === "execucoes") painel = <ExecucoesDaFonte runs={await runsDaFonte(slug, 50)} />;
    else if (aba === "qualidade") painel = <QualidadeDaFonte medidas={ficha.medidas} q={await qualidadeDaFonte(slug)} />;
    else painel = <ContratoDaFonte contratos={await contratosDaFonte(slug)} layout={await ultimoLayoutDaFonte(slug)} />;
  } catch (e) {
    if (e instanceof ErroLeituraBanco) falhaPainel = true;
    else throw e;
  }

  return (
    <CascaConsole atual="fontes" migalhas={[{ rotulo: "Fontes", href: "/admin/fontes" }, { rotulo: ficha.fonte_nome }]}>
      <div className="adm-fontes__cabeca" data-tela="ficha-fonte" data-fonte={slug}>
        <h1>{ficha.fonte_nome}</h1>
        <div className="adm-fontes__cabeca-linha">
          <code className="adm-fontes__mono">{slug}</code>
          <span title={ficha.orgao_descricao}>{ficha.orgao_nome}</span>
          <span className="adm-fontes__estado">
            <StatusDe tipo="fonte" valor={ficha.estado} />
            {ficha.sla_vencida && <Status tom="alerta">SLA vencida</Status>}
          </span>
          <Link href="/admin/fontes" className="chip">
            Todas as fontes
          </Link>
        </div>
      </div>
      <AbasDaFonte slug={slug} atual={aba} />
      {falhaPainel ? <ErroLeituraFonte href={hrefAqui} titulo="Não foi possível ler esta aba" /> : painel}
      {aba !== "resumo" && (
        <p className="adm-ajuda">
          Ações sobre a fonte (coletar agora, suspender ou reativar, responsável, SLA e anotação) ficam na aba <Link href={base}>Resumo</Link>.
        </p>
      )}
      <AvisoCriarFonte />
    </CascaConsole>
  );
}
