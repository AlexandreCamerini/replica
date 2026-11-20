import Link from "next/link";
import { CascaConsole } from "@/components/admin/casca-console";
import { AvisoCriarFonte } from "@/components/admin/fontes-aviso";
import { LegendaDasMedidas, MedidasDaFonte } from "@/components/admin/fontes-medidas";
import { Status, StatusDe } from "@/components/admin/status";
import { TabelaConsole } from "@/components/admin/tabela-console";
import { ErroLeituraBanco } from "@/lib/admin/consultas";
import { listaDeFontes, type ListaFontes } from "@/lib/admin/consultas-fontes";
import { ACESSOS, ESTADOS_FONTE, hrefDaFicha, lerFiltrosFontes, lerOrdemFontes, NIVEIS_CONFIANCA, rotuloAcesso, rotuloNivel, textoSla, type LinhaFonte } from "@/lib/admin/fontes";
import { exigirAdmin } from "@/lib/admin/guarda";
import { dataBrasilia, dataComRelativo } from "@/lib/admin/tempo";
import { statusDe } from "@/lib/admin/status-tela";

export const dynamic = "force-dynamic";

// Fontes (spec 3.2): a lista do cadastro em TabelaConsole. Filtros na URL (f_orgao, f_estado, f_nivel, f_acesso e f_fonte = slug, que é o que os links antigos da Revisão usavam),
// ordenação só nas colunas fonte, órgão, estado, última leitura e falhas (mapa fechado no SQL). A página SÓ lê; as ações vivem na ficha, como pedido.
// "SLA vencida" é calculada na hora (CTE_FONTE_SLA): com o ETL parado, nada degrada sozinho.

const OPCOES_ESTADO = ESTADOS_FONTE.map((e) => ({ valor: e, rotulo: statusDe("fonte", e).texto }));
const OPCOES_NIVEL = NIVEIS_CONFIANCA.map((n) => ({ valor: n.valor, rotulo: n.rotulo }));
const OPCOES_ACESSO = ACESSOS.map((a) => ({ valor: a.valor, rotulo: a.rotulo }));

export default async function PaginaFontes({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAdmin();
  const sp = await searchParams;
  const filtros = lerFiltrosFontes(sp);
  const ordem = lerOrdemFontes(sp);
  let lista: ListaFontes | null = null;
  let falhaDeLeitura = false;
  try {
    lista = await listaDeFontes(filtros, ordem);
  } catch (e) {
    if (e instanceof ErroLeituraBanco) falhaDeLeitura = true;
    else throw e;
  }
  const linhas = lista?.linhas ?? [];
  const semMedidas = lista?.medidasIndisponiveis === true;
  const opcoesOrgao = (lista?.orgaos ?? []).map((o) => ({ valor: o.slug, rotulo: o.nome }));

  return (
    <CascaConsole atual="fontes" migalhas={[{ rotulo: "Fontes" }]}>
      <h1>Fontes</h1>
      <p className="adm-ajuda">O cadastro de fontes, com o estado de cada uma, o prazo (SLA) e as cinco medidas dos últimos 30 dias. Abra a ficha de uma fonte para ver o histórico, as execuções e pedir uma ação.</p>
      <AvisoCriarFonte />
      <LegendaDasMedidas />
      <div data-tela="fontes">
        <TabelaConsole<LinhaFonte>
          caption="Fontes cadastradas"
          rotuloRegiao="Fontes (role para o lado em tela pequena)"
          caminho="/admin/fontes"
          params={sp}
          chave={(l) => l.fonte_slug}
          linhas={linhas}
          estado={falhaDeLeitura ? "erro_leitura" : "ok"}
          aviso={semMedidas ? "As medidas dos últimos 30 dias não puderam ser lidas agora. A lista abaixo está completa, mas sem elas, e a ordenação por falhas fica indisponível." : undefined}
          vazio={{ titulo: "Nenhuma fonte cadastrada", texto: "O cadastro de fontes está vazio neste banco. O cadastro vem do repositório (etl/cadastro/) e é carregado pelo ETL.", acao: { rotulo: "Voltar à Visão geral", href: "/admin" } }}
          estadoLinha={(l) => (l.sla_vencida ? "sla_vencida" : l.estado === "degradada" ? "degradada" : undefined)}
          colunas={[
            {
              id: "orgao",
              titulo: "Órgão",
              ordenavel: true,
              filtro: { tipo: "opcoes", opcoes: opcoesOrgao },
              celula: (l) => (
                <span title={l.orgao_descricao} data-orgao={l.orgao_slug}>
                  {l.orgao_nome}
                </span>
              ),
            },
            {
              id: "fonte",
              titulo: "Fonte",
              rotuloLinha: true,
              ordenavel: true,
              filtro: { tipo: "texto" },
              celula: (l) => {
                const href = hrefDaFicha(l.fonte_slug);
                return (
                  <>
                    {href ? <Link href={href}>{l.fonte_nome}</Link> : l.fonte_nome}
                    <code className="adm-fontes__mono adm-fontes__sub">{l.fonte_slug}</code>
                  </>
                );
              },
            },
            { id: "nivel", titulo: "Nível de confiança", filtro: { tipo: "opcoes", opcoes: OPCOES_NIVEL }, celula: (l) => rotuloNivel(l.nivel_confianca) },
            { id: "acesso", titulo: "Acesso", filtro: { tipo: "opcoes", opcoes: OPCOES_ACESSO }, celula: (l) => rotuloAcesso(l.acesso) },
            {
              id: "estado",
              titulo: "Estado",
              tipo: "status",
              ordenavel: true,
              filtro: { tipo: "opcoes", opcoes: OPCOES_ESTADO },
              celula: (l) => (
                <span className="adm-fontes__estado">
                  <StatusDe tipo="fonte" valor={l.estado} />
                  {l.sla_vencida && <Status tom="alerta">SLA vencida</Status>}
                </span>
              ),
            },
            { id: "medidas", titulo: "Medidas (30 dias)", celula: (l) => <MedidasDaFonte medidas={l.medidas} indisponiveis={semMedidas} /> },
            { id: "ultima_leitura", titulo: "Última leitura boa", ordenavel: true, celula: (l) => (l.ultima_boa ? dataComRelativo(l.ultima_boa, l.agora) : "nenhuma leitura boa") },
            { id: "proxima", titulo: "Próxima prevista", celula: (l) => (l.proxima_prevista ? dataBrasilia(l.proxima_prevista) : l.sla_horas === null ? "sem SLA" : "sem leitura boa") },
            { id: "sla", titulo: "SLA vigente", celula: (l) => textoSla(l.sla_horas) },
            {
              id: "falhas",
              titulo: "Falhas em 30 dias",
              tipo: "num",
              ordenavel: true,
              celula: (l) => (l.runs_falha === null ? "sem dado" : l.runs_falha === 0 && (l.medidas.runs ?? 0) === 0 ? "0 (sem execuções)" : String(l.runs_falha)),
            },
          ]}
        />
      </div>
    </CascaConsole>
  );
}
