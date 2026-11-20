import Link from "next/link";
import { montarHref } from "../../lib/admin/tabela-url.ts";
import { regrasComoTexto, rotuloTipo, rotuloUnidade, semAcento, type ColunaDic, type ConjuntoDeTabela, type ResultadoBusca, type TabelaDic } from "../../lib/admin/dicionario.ts";
import { EstadoVazio } from "./estado-vazio.tsx";
import { LinkFonte } from "./link-fonte.tsx";
import { Status } from "./status.tsx";

// Aba Colunas do Dicionário (D338 F5b): ÁRVORE tabela -> coluna, só leitura. A tabela aberta vem de `?tabela=`; a busca por NOME DE COLUNA, de `?q=` (formulário GET, sem JavaScript).
// Descreve estrutura, nunca valor de dado. Server Component.

const CAMINHO = "/admin/dicionario";
type Params = Readonly<Record<string, string | readonly string[] | undefined>>;

const hrefTabela = (params: Params, tabela: string | null, extra: Record<string, string | null> = {}): string => montarHref(CAMINHO, params, { aba: "colunas", tabela, ...extra });

function Nada({ leitor }: { leitor: string }) {
  return (
    <span className="adm-dic__nada">
      —<span className="adm-sr"> {leitor}</span>
    </span>
  );
}

function Dominio({ valores }: { valores: string[] | null }) {
  if (valores === null || valores.length === 0) return <Nada leitor="sem domínio declarado" />;
  const lista = <code className="adm-dic__dominio">{valores.join(" · ")}</code>;
  if (valores.length <= 8) return lista;
  return (
    <details>
      <summary>{valores.length} valores</summary>
      {lista}
    </details>
  );
}

function Acesso({ c }: { c: ColunaDic }) {
  return (
    <span className="adm-dic__acesso">
      {c.sensivel ? <Status tom="alerta">Sensível</Status> : <Status tom="neutro">Não sensível</Status>}
      {c.legivelPublico === null ? <Status tom="neutro">Leitura pelo site: desconhecida</Status> : c.legivelPublico ? <Status tom="neutro">Legível pelo site</Status> : <Status tom="sucesso">Não legível pelo site</Status>}
    </span>
  );
}

function LinhaColuna({ c, achada }: { c: ColunaDic; achada: boolean }) {
  const un = rotuloUnidade(c.unidade);
  return (
    <tr id={`c-${c.tabela}-${c.coluna}`} data-coluna={c.coluna} data-achada={achada ? "true" : undefined} data-sensivel={c.sensivel ? "true" : "false"}>
      <th scope="row">
        <code>{c.coluna}</code>
      </th>
      <td title={c.tipo}>{rotuloTipo(c.tipo)}</td>
      <td>
        <Dominio valores={c.dominio} />
      </td>
      <td>{un ?? <Nada leitor="sem unidade" />}</td>
      <td>{c.nulavel ? "sim" : "não"}</td>
      <td className="adm-dic__regra">{c.regra}</td>
      <td>
        <Acesso c={c} />
      </td>
    </tr>
  );
}

function Origem({ conjuntos }: { conjuntos: ConjuntoDeTabela[] }) {
  if (conjuntos.length === 0) {
    return (
      <>
        <p data-origem="nao-declarada">Origem ainda não declarada: nenhum conjunto do cadastro aponta esta tabela como destino.</p>
        <p data-regras="nenhuma">Sem regra de normalização declarada.</p>
      </>
    );
  }
  return (
    <>
      <ul className="adm-dic__origem" data-origem="declarada">
        {conjuntos.map((c) => (
          <li key={c.dataset}>
            conjunto <code>{c.dataset}</code>, fonte <LinkFonte slug={c.fonteSlug} />
          </li>
        ))}
      </ul>
      {conjuntos.map((c) => {
        const txt = regrasComoTexto(c.regras);
        return txt === null ? (
          <p key={c.dataset} data-regras="nenhuma">
            Conjunto <code>{c.dataset}</code>: sem regra de normalização declarada.
          </p>
        ) : (
          <div key={c.dataset} data-regras="declaradas">
            <p>
              Regras de normalização do conjunto <code>{c.dataset}</code>:
            </p>
            <pre className="adm-dic__regras">{txt}</pre>
          </div>
        );
      })}
    </>
  );
}

function DetalheTabela({ t, conjuntos, params, termo }: { t: TabelaDic; conjuntos: ConjuntoDeTabela[]; params: Params; termo: string }) {
  const q = semAcento(termo.trim());
  return (
    <div className="adm-dic__detalhe" data-detalhe-tabela={t.nome}>
      {t.descricao !== null && <p className="adm-dic__descricao">{t.descricao}</p>}
      <Origem conjuntos={conjuntos} />
      <div className="adm-dic__rolagem" role="region" aria-label={`Colunas de ${t.nome} (role para o lado em tela pequena)`} tabIndex={0}>
        <table className="adm-dic__tabela">
          <caption>
            Colunas de {t.nome}, na ordem da tabela ({t.colunas.length})
          </caption>
          <thead>
            <tr>
              <th scope="col">Coluna</th>
              <th scope="col">Tipo de negócio</th>
              <th scope="col">Domínio</th>
              <th scope="col">Unidade</th>
              <th scope="col">Nulável</th>
              <th scope="col">Regra de normalização</th>
              <th scope="col">Acesso</th>
            </tr>
          </thead>
          <tbody>
            {t.colunas.map((c) => (
              <LinhaColuna key={c.coluna} c={c} achada={q.length >= 2 && semAcento(c.coluna).includes(q)} />
            ))}
          </tbody>
        </table>
      </div>
      <p>
        <Link href={hrefTabela(params, null)}>Fechar a tabela {t.nome}</Link>
      </p>
    </div>
  );
}

export function DicionarioColunas({
  tabelas,
  visiveis,
  conjuntos,
  aberta,
  tabelaDesconhecida,
  params,
  termo,
  filtroTabela,
  busca,
}: {
  tabelas: readonly TabelaDic[];
  visiveis: readonly TabelaDic[];
  conjuntos: Record<string, ConjuntoDeTabela[]>;
  aberta: string | null;
  tabelaDesconhecida: string | null;
  params: Params;
  termo: string;
  filtroTabela: string;
  busca: ResultadoBusca;
}) {
  const nCols = tabelas.reduce((n, t) => n + t.colunas.length, 0);
  if (tabelas.length === 0) {
    return <EstadoVazio titulo="Dicionário ainda não publicado" texto="O dicionário ainda não foi publicado no banco; rode o seed do ETL." acao={{ rotulo: "Ver a Atividade", href: "/admin/atividade" }} />;
  }
  return (
    <div className="adm-dic__colunas" data-aba="colunas">
      <form method="get" action={CAMINHO} className="adm-dic__busca" role="search" aria-label="Buscar no dicionário">
        <input type="hidden" name="aba" value="colunas" />
        {aberta && <input type="hidden" name="tabela" value={aberta} />}
        <div className="adm-dic__campo">
          <label htmlFor="dic-q">Buscar por nome de coluna</label>
          <input id="dic-q" name="q" type="search" defaultValue={termo} maxLength={60} autoComplete="off" />
        </div>
        <div className="adm-dic__campo">
          <label htmlFor="dic-ft">Filtrar a lista por nome de tabela</label>
          <input id="dic-ft" name="f_tabela" type="text" defaultValue={filtroTabela} maxLength={60} autoComplete="off" />
        </div>
        <button type="submit" className="adm-botao adm-botao--secundario">
          Buscar
        </button>
        {(termo !== "" || filtroTabela !== "") && (
          <Link href={hrefTabela(params, aberta, { q: null, f_tabela: null })} className="adm-dic__limpar">
            Limpar busca
          </Link>
        )}
      </form>

      {termo !== "" && (
        <section className="adm-dic__resultados" aria-label="Resultado da busca por coluna" data-resultados={busca.total}>
          {busca.curto ? (
            <p role="status">Digite ao menos 2 caracteres para buscar por nome de coluna.</p>
          ) : busca.total === 0 ? (
            <p role="status">Nenhuma coluna tem “{termo}” no nome.</p>
          ) : (
            <>
              <p role="status">{busca.total > busca.itens.length ? `Mostrando ${busca.itens.length} de ${busca.total} colunas com “${termo}” no nome.` : `${busca.total} ${busca.total === 1 ? "coluna" : "colunas"} com “${termo}” no nome.`}</p>
              <ul className="adm-dic__achadas">
                {busca.itens.map((i) => (
                  <li key={`${i.tabela}.${i.coluna}`}>
                    <Link href={`${hrefTabela(params, i.tabela)}#c-${i.tabela}-${i.coluna}`} data-achada-em={i.tabela}>
                      <code>
                        {i.tabela}.{i.coluna}
                      </code>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {tabelaDesconhecida !== null && (
        <p role="status" className="adm-dic__aviso">
          A tabela <code>{tabelaDesconhecida}</code> não existe no dicionário.
        </p>
      )}

      <h2 className="adm-dic__titulo">
        Tabelas e colunas{" "}
        <span className="adm-ajuda">({visiveis.length === tabelas.length ? `${tabelas.length} tabelas, ${nCols} colunas` : `${visiveis.length} de ${tabelas.length} tabelas`})</span>
      </h2>
      {visiveis.length === 0 ? (
        <p role="status">Nenhuma tabela tem “{filtroTabela}” no nome.</p>
      ) : (
        <ul className="adm-dic__arvore" aria-label="Tabelas do dicionário" data-arvore="tabelas">
          {visiveis.map((t) => {
            const aberto = t.nome === aberta;
            return (
              <li key={t.nome} id={`t-${t.nome}`} data-tabela={t.nome} data-aberta={aberto ? "true" : "false"}>
                <Link href={`${hrefTabela(params, t.nome)}#t-${t.nome}`} className="adm-dic__tabela-link" aria-current={aberto ? "true" : undefined}>
                  <code>{t.nome}</code>
                  {t.objeto === "visao" && <span className="adm-dic__selo">visão</span>}
                  <span className="adm-ajuda">
                    {t.colunas.length} {t.colunas.length === 1 ? "coluna" : "colunas"}
                  </span>
                </Link>
                {!aberto && t.descricao !== null && <p className="adm-dic__resumo">{t.descricao.length > 160 ? `${t.descricao.slice(0, 160).trimEnd()}…` : t.descricao}</p>}
                {aberto && <DetalheTabela t={t} conjuntos={conjuntos[t.nome] ?? []} params={params} termo={termo} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
