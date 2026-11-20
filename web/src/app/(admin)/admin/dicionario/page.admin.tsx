import { AvisoParcial } from "@/components/admin/aviso-parcial";
import { CascaConsole } from "@/components/admin/casca-console";
import { DicionarioAbas } from "@/components/admin/dicionario-abas";
import { DicionarioColunas } from "@/components/admin/dicionario-colunas";
import { DicionarioReferencias } from "@/components/admin/dicionario-referencias";
import { ErroLeituraPagina } from "@/components/admin/visao-blocos";
import { ErroLeituraBanco } from "@/lib/admin/consultas";
import { dadosColunas, dadosReferencias, resumoReferencias, type DadosColunas, type DadosReferencias } from "@/lib/admin/consultas-dicionario";
import { DICIONARIO } from "@/lib/admin/dicionario-gerado";
import { arvoreDoArquivo, buscarColunas, compararFontes, filtrarTabelas, lerAba, lerBusca, lerFiltroRef, lerTabela } from "@/lib/admin/dicionario";
import { exigirAdmin } from "@/lib/admin/guarda";
import { montarHref } from "@/lib/admin/tabela-url";

export const dynamic = "force-dynamic";

// Dicionário (spec 3.6, D338 F5b), SÓ LEITURA. Abas pela URL: `?aba=colunas` (padrão) e `?aba=referencias`. Colunas: árvore tabela -> coluna (banco manda; o arquivo gerado dá a descrição da tabela e,
// sem o banco, a árvore parcial), busca por nome de coluna em `?q=`, tabela aberta em `?tabela=`. Referências: ref_* pela vista cad_referencias e alertas abertos. Nenhuma gravação.

type SP = Record<string, string | string[] | undefined>;

async function tentar<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ErroLeituraBanco) return null;
    throw e;
  }
}

export default async function PaginaDicionario({ searchParams }: { searchParams: Promise<SP> }) {
  await exigirAdmin();
  const sp = await searchParams;
  const aba = lerAba(sp);
  const migalhas = [{ rotulo: "Dicionário" }];

  let corpo;
  let vencidas: number | null = null;

  if (aba === "referencias") {
    const dados: DadosReferencias | null = await tentar(() => dadosReferencias(lerFiltroRef(sp)));
    vencidas = dados?.resumo.vencidas ?? null;
    corpo = <DicionarioReferencias dados={dados} params={sp} />;
  } else {
    vencidas = (await tentar(() => resumoReferencias()))?.vencidas ?? null;
    const dados: DadosColunas | null = await tentar(() => dadosColunas());
    const doArquivo = arvoreDoArquivo(DICIONARIO);
    const parcial = dados === null;
    if (parcial && doArquivo.length === 0) {
      corpo = <ErroLeituraPagina href={montarHref("/admin/dicionario", sp)} />;
    } else {
      const tabelas = dados ? dados.tabelas : doArquivo;
      const termo = lerBusca(sp);
      const filtroTabela = (typeof sp.f_tabela === "string" ? sp.f_tabela : "").trim().slice(0, 60);
      const pedida = lerTabela(sp);
      const aberta = pedida !== null && tabelas.some((t) => t.nome === pedida) ? pedida : null;
      const diverge = dados ? compararFontes(dados.tabelas, doArquivo) : null;
      const nDiverge = diverge ? diverge.soNoBanco.length + diverge.soNoArquivo.length + diverge.campos.length : 0;
      corpo = (
        <>
          {parcial && (
            <AvisoParcial titulo="Dicionário do arquivo gerado">
              Colunas do arquivo gerado; o banco não respondeu. A coluna de leitura pelo site fica desconhecida e a origem (conjunto e fonte) não aparece até o banco voltar.
            </AvisoParcial>
          )}
          {nDiverge > 0 && (
            <AvisoParcial titulo="Banco e arquivo gerado divergem">
              {nDiverge} {nDiverge === 1 ? "diferença" : "diferenças"} entre o banco e o arquivo gerado (por exemplo: {[...diverge!.soNoBanco, ...diverge!.soNoArquivo, ...diverge!.campos].slice(0, 3).join("; ")}). Vale o banco; rode o seed do ETL e gere o arquivo de novo.
            </AvisoParcial>
          )}
          <DicionarioColunas
            tabelas={tabelas}
            visiveis={filtrarTabelas(tabelas, filtroTabela)}
            conjuntos={dados?.conjuntos ?? {}}
            aberta={aberta}
            tabelaDesconhecida={pedida !== null && aberta === null ? pedida : null}
            params={sp}
            termo={termo}
            filtroTabela={filtroTabela}
            busca={buscarColunas(tabelas, termo)}
          />
        </>
      );
    }
  }

  return (
    <CascaConsole atual="dicionario" migalhas={migalhas}>
      <h1>Dicionário</h1>
      <p className="adm-ajuda">O que cada tabela e coluna do banco significa (estrutura, nunca valores) e as referências conferidas com evidência e validade. Esta tela só lê.</p>
      <DicionarioAbas atual={aba} vencidas={vencidas} />
      <div className="adm-dic" data-tela="dicionario" data-aba={aba}>
        {corpo}
      </div>
    </CascaConsole>
  );
}
