import Link from "next/link";
import type { ReactNode } from "react";
import { colunaProibida, lerDensidade, lerFiltros, lerOrdem, montarHref, PREFIXO_FILTRO, proximaDirecao, type ParamsUrl } from "../../lib/admin/tabela-url.ts";
import { AvisoParcial } from "./aviso-parcial.tsx";
import { Esqueleto } from "./esqueleto.tsx";
import { EstadoVazio, type AcaoSugerida } from "./estado-vazio.tsx";
import { BarraLote, CheckLinha, CheckTodos, ProvedorSelecao } from "./tabela-console-selecao.tsx";

// TabelaConsole: a tabela única da central (spec §2). Server Component: use a partir de páginas/Server Components. A consulta (ordenar, filtrar, paginar) é da PÁGINA, que lê
// `searchParams`; a tabela só desenha, com os controles gravando tudo na URL (nada de estado oculto). Ordem e filtro por coluna NUNCA aceitam nome/partido/popularidade (lança erro).
//
// <TabelaConsole<L>
//   caption="Execuções, da mais recente para a mais antiga"   (obrigatório; vira <caption>, visível; use `captionOculta` para só leitor de tela)
//   rotuloRegiao="Execuções (role para o lado em tela pequena)"   (aria-label do wrapper de rolagem, role="region" tabIndex=0)
//   caminho="/admin/execucoes"  params={searchParamsResolvidos}  (para montar os links preservando a URL)
//   colunas={[{ id, titulo, tipo?: "texto"|"num"|"status"|"id", ordenavel?, filtro?: { tipo:"texto" } | { tipo:"opcoes", opcoes:[{valor,rotulo}] }, celula:(l)=>ReactNode, rotuloLinha?, titleHint? }]}
//   linhas={L[]}  chave={(l)=>string}
//   estado?: "ok"|"carregando"|"erro_leitura"   (padrão "ok"; vazio é derivado de linhas.length===0)  aviso?: ReactNode  (estado parcial: dados + AvisoParcial)
//   vazio?: { titulo, texto?, acao?: AcaoSugerida|ReactNode }   erroTexto?: string
//   selecao?: { idForm?: string; rotuloLinha:(l)=>string; acoes?: ReactNode }   (lote: checkbox por linha + selecionar todos da página + contagem em aria-live; `acoes` = componente cliente com useSelecaoLote())
//   detalhe?: { titulo?: string; resumo?: string; conteudo:(l)=>ReactNode|null }   (linha expansível: <details> em coluna extra; null = sem detalhe naquela linha)
//   paginacao?: { cursorAnterior?: string|null; cursorProxima?: string|null }   (cursor opaco em ?cursor=; mostra "N itens nesta página"; sem corte fixo)
//   densidadePadrao?: "compacta"|"confortavel"   estadoLinha?: (l)=>string|undefined (vira data-estado da <tr>)   densidade pela URL: ?dens=
// >
// Estados: carregando (Esqueleto, data-estado="carregando"), vazio (EstadoVazio, data-estado="vazio"; com filtro ativo oferece "Limpar filtros"), erro_leitura (data-estado="erro_leitura", role=alert,
// "Tentar de novo" = link para a mesma URL), parcial (AvisoParcial, data-estado="parcial"). Linha: 32 px compacta, 40 px confortável (tokens). Cabeçalho fixo dentro do wrapper de rolagem.

export type FiltroColuna = { tipo: "texto" } | { tipo: "opcoes"; opcoes: readonly { valor: string; rotulo: string }[] };

export type ColunaConsole<L> = {
  id: string;
  titulo: string;
  tipo?: "texto" | "num" | "status" | "id";
  ordenavel?: boolean;
  filtro?: FiltroColuna;
  celula: (linha: L) => ReactNode;
  /** a célula vira <th scope="row"> (padrão: a primeira coluna) */
  rotuloLinha?: boolean;
};

export type PropsTabelaConsole<L> = {
  caption: string;
  captionOculta?: boolean;
  rotuloRegiao: string;
  caminho: string;
  params: ParamsUrl;
  colunas: readonly ColunaConsole<L>[];
  linhas: readonly L[];
  chave: (linha: L) => string;
  estado?: "ok" | "carregando" | "erro_leitura";
  aviso?: ReactNode;
  vazio?: { titulo: string; texto?: ReactNode; acao?: AcaoSugerida | ReactNode };
  erroTexto?: string;
  selecao?: { idForm?: string; rotuloLinha: (linha: L) => string; acoes?: ReactNode };
  detalhe?: { titulo?: string; resumo?: string; conteudo: (linha: L) => ReactNode | null };
  paginacao?: { cursorAnterior?: string | null; cursorProxima?: string | null };
  densidadePadrao?: "compacta" | "confortavel";
  estadoLinha?: (linha: L) => string | undefined;
};

const CLASSE_TIPO = { texto: "", num: "adm-tc__num", status: "adm-tc__status", id: "adm-tc__id" } as const;

export function TabelaConsole<L>(p: PropsTabelaConsole<L>) {
  const { caption, captionOculta, rotuloRegiao, caminho, params, colunas, linhas, chave, estado = "ok", aviso, vazio, erroTexto, selecao, detalhe, paginacao, estadoLinha } = p;

  for (const c of colunas) {
    if ((c.ordenavel || c.filtro) && colunaProibida(c.id)) throw new Error(`TabelaConsole: a coluna "${c.id}" não pode ser ordenável nem filtrável (restrição 7: sem nome, partido ou popularidade).`);
  }
  const ordenaveis = colunas.filter((c) => c.ordenavel).map((c) => c.id);
  const filtraveis = colunas.filter((c) => c.filtro).map((c) => c.id);
  const ordem = lerOrdem(params, ordenaveis);
  const filtros = lerFiltros(params, filtraveis);
  const dens = lerDensidade(params, p.densidadePadrao);
  const temFiltro = Object.keys(filtros).length > 0;
  const hrefAqui = montarHref(caminho, params);
  const hrefSemFiltros = montarHref(caminho, params, Object.fromEntries(filtraveis.map((c) => [PREFIXO_FILTRO + c, null])));
  const idForm = selecao?.idForm;
  const chavesDaPagina = linhas.map(chave);
  const nColunas = colunas.length + (selecao ? 1 : 0) + (detalhe ? 1 : 0);

  const barraDensidade = (
    <p className="adm-tc__dens" role="group" aria-label="Densidade das linhas">
      <Link href={montarHref(caminho, params, { dens: "compacta" })} className="chip" aria-current={dens === "compacta" ? "true" : undefined}>
        Compacta
      </Link>
      <Link href={montarHref(caminho, params, { dens: "confortavel" })} className="chip" aria-current={dens === "confortavel" ? "true" : undefined}>
        Confortável
      </Link>
    </p>
  );

  const formFiltros =
    filtraveis.length > 0 ? (
      <form method="get" action={caminho} className="adm-tc__filtros" aria-label="Filtros da tabela">
        {/* preserva ordem, direção, densidade e demais parâmetros; o cursor volta ao início ao filtrar */}
        {Object.entries(params)
          .filter(([k, v]) => v !== undefined && k !== "cursor" && !k.startsWith(PREFIXO_FILTRO))
          .flatMap(([k, v]) => (typeof v === "string" ? [v] : (v ?? [])).map((x, i) => <input key={`${k}-${i}`} type="hidden" name={k} value={x} />))}
        {colunas
          .filter((c) => c.filtro)
          .map((c) => {
            const f = c.filtro!;
            const nome = PREFIXO_FILTRO + c.id;
            const idc = `adm-tc-f-${c.id}`;
            return (
              <div className="adm-tc__filtro" key={c.id}>
                <label htmlFor={idc}>{c.titulo}</label>
                {f.tipo === "opcoes" ? (
                  <select id={idc} name={nome} defaultValue={filtros[c.id] ?? ""}>
                    <option value="">Todos</option>
                    {f.opcoes.map((o) => (
                      <option key={o.valor} value={o.valor}>
                        {o.rotulo}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input id={idc} name={nome} type="text" defaultValue={filtros[c.id] ?? ""} maxLength={100} autoComplete="off" />
                )}
              </div>
            );
          })}
        <button type="submit" className="adm-botao adm-botao--secundario">
          Filtrar
        </button>
        {temFiltro && (
          <Link href={hrefSemFiltros} className="adm-tc__limpar">
            Limpar filtros
          </Link>
        )}
      </form>
    ) : null;

  const barra = (
    <div className="adm-tc__barra">
      {formFiltros}
      {barraDensidade}
    </div>
  );

  if (estado === "carregando") {
    return (
      <div className="adm-tc" data-densidade={dens}>
        <Esqueleto linhas={6} colunas={Math.max(2, Math.min(nColunas, 8))} rotulo={`Carregando: ${caption}`} />
      </div>
    );
  }
  if (estado === "erro_leitura") {
    return (
      <div className="adm-tc" data-densidade={dens}>
        <section className="adm-tc__erro" data-estado="erro_leitura" role="alert" aria-label="Erro de leitura">
          <h2>Não foi possível ler os dados</h2>
          <p>{erroTexto ?? "A central não conseguiu consultar o banco agora. Nenhum número é mostrado até a leitura voltar."}</p>
          <p>
            <Link href={hrefAqui} className="adm-botao adm-botao--secundario adm-botao--link">
              Tentar de novo
            </Link>
          </p>
        </section>
      </div>
    );
  }

  const cabecalho = (
    <thead>
      <tr>
        {selecao && (
          <th scope="col" className="adm-tc__check">
            <CheckTodos chaves={chavesDaPagina} rotulo="Selecionar todos desta página" />
          </th>
        )}
        {colunas.map((c) => {
          const classe = CLASSE_TIPO[c.tipo ?? "texto"];
          if (!c.ordenavel) {
            return (
              <th key={c.id} scope="col" className={classe}>
                {c.titulo}
              </th>
            );
          }
          const ativa = ordem?.coluna === c.id ? ordem.dir : null;
          const prox = proximaDirecao(ordem, c.id);
          return (
            <th key={c.id} scope="col" className={classe} aria-sort={ativa === "asc" ? "ascending" : ativa === "desc" ? "descending" : "none"}>
              <Link href={montarHref(caminho, params, { ordem: c.id, dir: prox })} className="adm-tc__ordenar" aria-label={`${c.titulo}: ordenar em ordem ${prox === "asc" ? "crescente" : "decrescente"}`}>
                {c.titulo}
                <span aria-hidden="true">{ativa === "asc" ? " ▲" : ativa === "desc" ? " ▼" : " ↕"}</span>
              </Link>
            </th>
          );
        })}
        {detalhe && <th scope="col">{detalhe.titulo ?? "Detalhes"}</th>}
      </tr>
    </thead>
  );

  const indiceLinha = Math.max(0, colunas.findIndex((c) => c.rotuloLinha));
  const corpo = (
    <tbody>
      {linhas.map((l) => {
        const k = chave(l);
        const det = detalhe?.conteudo(l) ?? null;
        return (
          <tr key={k} data-estado={estadoLinha?.(l)}>
            {selecao && (
              <td className="adm-tc__check">
                <CheckLinha chave={k} rotulo={selecao.rotuloLinha(l)} idForm={idForm} />
              </td>
            )}
            {colunas.map((c, i) => {
              const classe = CLASSE_TIPO[c.tipo ?? "texto"];
              return i === indiceLinha ? (
                <th key={c.id} scope="row" className={classe}>
                  {c.celula(l)}
                </th>
              ) : (
                <td key={c.id} className={classe}>
                  {c.celula(l)}
                </td>
              );
            })}
            {detalhe && (
              <td className="adm-tc__detalhe">
                {det !== null && (
                  <details>
                    <summary>{detalhe.resumo ?? "Ver"}</summary>
                    <div className="adm-tc__detalhe-corpo">{det}</div>
                  </details>
                )}
              </td>
            )}
          </tr>
        );
      })}
    </tbody>
  );

  const vaziaDeFato = linhas.length === 0;
  const conteudo = vaziaDeFato ? (
    <EstadoVazio
      titulo={temFiltro ? "Nenhum item para os filtros atuais" : (vazio?.titulo ?? "Nada por aqui ainda")}
      texto={temFiltro ? "Tire ou troque um filtro para ver mais itens." : vazio?.texto}
      acao={temFiltro ? { rotulo: "Limpar filtros", href: hrefSemFiltros } : vazio?.acao}
    />
  ) : (
    <div className="adm-rolagem adm-tc__rolagem" tabIndex={0} role="region" aria-label={rotuloRegiao}>
      <table className="adm-tc__tabela">
        <caption className={captionOculta ? "adm-sr" : undefined}>{caption}</caption>
        {cabecalho}
        {corpo}
      </table>
    </div>
  );

  const rodape = (
    <div className="adm-tc__rodape">
      <p className="adm-tc__contagem" role="status">
        {linhas.length === 1 ? "1 item nesta página" : `${linhas.length} itens nesta página`}
      </p>
      {paginacao && (
        <nav aria-label="Paginação" className="adm-tc__paginas">
          {p.params.cursor !== undefined && (
            <Link href={montarHref(caminho, params, { cursor: null })} className="chip">
              Primeira página
            </Link>
          )}
          {paginacao.cursorAnterior ? (
            <Link href={montarHref(caminho, params, { cursor: paginacao.cursorAnterior })} className="chip" rel="prev">
              Anterior
            </Link>
          ) : (
            <span className="chip" aria-disabled="true">
              Anterior
            </span>
          )}
          {paginacao.cursorProxima ? (
            <Link href={montarHref(caminho, params, { cursor: paginacao.cursorProxima })} className="chip" rel="next">
              Próxima
            </Link>
          ) : (
            <span className="chip" aria-disabled="true">
              Próxima
            </span>
          )}
        </nav>
      )}
    </div>
  );

  const miolo = (
    <>
      {barra}
      {aviso !== undefined && aviso !== null && <AvisoParcial>{aviso}</AvisoParcial>}
      {selecao && <BarraLote>{selecao.acoes}</BarraLote>}
      {conteudo}
      {rodape}
    </>
  );

  return (
    <div className="adm-tc" data-densidade={dens}>
      {selecao ? <ProvedorSelecao>{miolo}</ProvedorSelecao> : miolo}
    </div>
  );
}
