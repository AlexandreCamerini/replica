import Link from "next/link";
import { BlocoTerritorioSemFicha } from "@/components/admin/blocos";
import { CascaConsole } from "@/components/admin/casca-console";
import { DialogoColetar } from "@/components/admin/dialogo-coletar";
import { Status } from "@/components/admin/status";
import { TabelaConsole } from "@/components/admin/tabela-console";
import { ErroLeituraPagina } from "@/components/admin/visao-blocos";
import { chaveDaFicha, formatarContagem, verRegistros } from "@/lib/admin/agregacao";
import { LIMITE_FILA } from "@/lib/admin/confirmacao";
import { ErroLeituraBanco, fichas, fila } from "@/lib/admin/consultas";
import { estadoDoTerritorio } from "@/lib/admin/estado-tela";
import { exigirAdmin } from "@/lib/admin/guarda";
import { nomesDeMunicipios } from "@/lib/admin/nomes-geo";
import { nomeDaClasse, nomeDaUf, nomeDoTerritorio, UFS } from "@/lib/admin/rotulos";
import { destinoDaFicha } from "@/lib/admin/revisao-url";
import { lerCursor, lerFiltros } from "@/lib/admin/tabela-url";
import { CLASSES, type FiltroRegistros, type RegistroLista } from "@/lib/admin/tipos";

export const dynamic = "force-dynamic";

// Registros (spec §3.5): navegação territorial Brasil → UF → município na trilha (migalhas da casca), tabela com tipo, estado e fontes vinculadas (links), e o botão "Coletar agora" no escopo do território.
// Filtros (f_tipo, f_estado), cursor e densidade ficam na URL, junto com ?uf= e ?municipio=. A coluna do registro NÃO é ordenável nem filtrável (o rótulo pode ser nome de pessoa).
// Coleta e Revisão nunca são somadas: o "estado" aqui é só "com pendência de revisão" ou não; a contagem da coleta mora na Visão geral.

const PAGINA = 50;
const OPCOES_TIPO = CLASSES.map((c) => ({ valor: c, rotulo: nomeDaClasse(c) }));
const OPCOES_ESTADO = [
  { valor: "com_pendencia", rotulo: "Com pendência de revisão" },
  { valor: "sem_pendencia", rotulo: "Sem pendência de revisão" },
];
const SLUG = /^[a-z0-9][a-z0-9_.-]{0,60}$/i;
const CURSOR_INICIO = "inicio";

type Busca = Record<string, string | string[] | undefined>;
const um = (v: string | string[] | undefined): string | undefined => (typeof v === "string" ? v : undefined);

export default async function PaginaRegistros({ searchParams }: { searchParams: Promise<Busca> }) {
  await exigirAdmin();
  const sp = await searchParams;
  const ufParam = um(sp.uf);
  const munParam = um(sp.municipio);
  const uf = typeof ufParam === "string" && /^\d{2}$/.test(ufParam) ? ufParam : null;
  const municipio = typeof munParam === "string" && /^\d{7}$/.test(munParam) ? munParam : null;
  const filtro: FiltroRegistros = municipio ? { nivel: "municipio", ibge: municipio } : uf ? { nivel: "uf", ibge: uf } : { nivel: "pais" };
  const ufDoMunicipio = municipio ? municipio.slice(0, 2) : null;
  const ufAtual = uf ?? ufDoMunicipio;
  try {
    const nomesMun = municipio ? await nomesDeMunicipios([municipio]) : new Map<string, string>();
    const nomeMunicipio = municipio ? (nomesMun.get(municipio) ?? null) : null;
    const nome = municipio ? nomeDoTerritorio({ nivel: "municipio", ibge: municipio }, nomeMunicipio) : uf ? nomeDaUf(uf) : "Brasil";
    const migalhas = [
      { rotulo: "Registros" },
      ...(ufAtual || municipio ? [{ rotulo: "Brasil", href: "/admin/registros" }] : [{ rotulo: "Brasil" }]),
      ...(ufAtual ? [municipio ? { rotulo: nomeDaUf(ufAtual), href: `/admin/registros?uf=${ufAtual}` } : { rotulo: nomeDaUf(ufAtual) }] : []),
      ...(municipio ? [{ rotulo: nomeMunicipio ?? `município ${municipio}` }] : []),
    ];

    const todas = verRegistros(await fichas(), filtro);
    const semMapa = todas.filter((r) => r.motivo);
    const itensFila = await fila(undefined, LIMITE_FILA);
    const truncadaFila = itensFila.length >= LIMITE_FILA;
    const comPendencia = new Set(itensFila.map((i) => `${i.classe}:${i.registro_chave}`));

    // filtros da tabela (só tipo e estado; nome e partido nunca entram), aplicados antes da paginação
    const f = lerFiltros(sp, ["tipo", "estado"]);
    const filtradas = todas.filter((r) => (!f.tipo || r.ficha.classe === f.tipo) && (!f.estado || (f.estado === "com_pendencia") === comPendencia.has(chaveDaFicha(r.ficha))));
    const cursor = lerCursor(sp);
    // cursor = chave do último registro da página anterior; "inicio" volta ao começo. Cursor que não existe mais (a lista mudou) não volta ao início em silêncio: avisa.
    const posicao = cursor && cursor !== CURSOR_INICIO ? filtradas.findIndex((r) => chaveDaFicha(r.ficha) === cursor) : -1;
    const cursorPerdido = cursor !== null && cursor !== CURSOR_INICIO && posicao === -1;
    const inicio = posicao === -1 ? 0 : posicao + 1;
    const pagina = filtradas.slice(inicio, inicio + PAGINA);
    const proxima = inicio + PAGINA < filtradas.length && pagina.length > 0 ? chaveDaFicha(pagina[pagina.length - 1].ficha) : null;
    const inicioAnterior = Math.max(0, inicio - PAGINA);
    const anterior = inicio === 0 ? null : inicioAnterior === 0 ? CURSOR_INICIO : chaveDaFicha(filtradas[inicioAnterior - 1].ficha);
    const nomesPagina = await nomesDeMunicipios(pagina.flatMap((r) => (r.ficha.territorio?.nivel === "municipio" ? [r.ficha.territorio.ibge] : [])));

    const territorioDaLinha = (r: RegistroLista) => {
      const t = r.ficha.territorio;
      if (!t) return <span className="adm-ajuda">sem território</span>;
      if (t.nivel === "pais") return "Brasil";
      if (t.nivel === "uf") return <Link href={`/admin/registros?uf=${t.ibge}`}>{nomeDaUf(t.ibge)}</Link>;
      return <Link href={`/admin/registros?uf=${t.ibge.slice(0, 2)}&municipio=${t.ibge}`}>{nomesPagina.get(t.ibge) ?? `município ${t.ibge}`}</Link>;
    };

    const territorioDoDialogo = municipio ? { nivel: "municipio" as const, ibge: municipio, nome } : uf ? { nivel: "uf" as const, ibge: uf, nome } : null;
    const temFiltroDeTabela = Boolean(f.tipo || f.estado);

    return (
      <CascaConsole atual="registros" migalhas={migalhas}>
        <h1>Registros: {nome}</h1>
        <div className="adm-vg__topo">
          <p>
            <strong>{formatarContagem(todas.length)}</strong>, das quais <strong>{formatarContagem(semMapa.length)}</strong> sem ponto no mapa (cada uma com o motivo). Esta lista é o equivalente em texto do mapa.
          </p>
          <DialogoColetar rotuloBotao="Coletar agora" territorio={territorioDoDialogo} escopoInicial={territorioDoDialogo ? "pendencias" : "fonte"} />
        </div>
        <nav aria-label="Navegação territorial" className="adm-registros__nav">
          {municipio || uf ? (
            <>
              <Link href="/admin/registros" className="chip">
                Brasil
              </Link>
              {ufAtual && (
                <Link href={`/admin/uf/${ufAtual}`} className="chip">
                  Mapa do estado
                </Link>
              )}
            </>
          ) : (
            <ul className="adm-registros__ufs" aria-label="Estados">
              {UFS.map((u) => (
                <li key={u.ibge}>
                  <Link href={`/admin/registros?uf=${u.ibge}`} className="chip">
                    {u.sigla}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </nav>
        {estadoDoTerritorio(todas.length) === "territorio_sem_ficha" && <BlocoTerritorioSemFicha nome={nome} />}
        {todas.length > 0 && (
          <TabelaConsole<RegistroLista>
            caption="Registros do território"
            captionOculta
            rotuloRegiao="Registros (role para o lado em tela pequena)"
            caminho="/admin/registros"
            params={sp}
            chave={(r) => r.id}
            linhas={pagina}
            aviso={
              truncadaFila || cursorPerdido ? (
                <>
                  {cursorPerdido && <p>O ponto de partida desta página não existe mais (a lista mudou). Mostrando desde o início.</p>}
                  {truncadaFila && <p>O estado de pendência considera só as primeiras 1000 pendências abertas da fila; um registro mais adiante pode aparecer como sem pendência.</p>}
                </>
              ) : undefined
            }
            vazio={{ titulo: temFiltroDeTabela ? "Nenhum registro para os filtros" : "Nenhum registro", texto: "Tire ou troque um filtro para ver mais registros." }}
            paginacao={{ cursorAnterior: anterior, cursorProxima: proxima }}
            colunas={[
              { id: "registro", titulo: "Registro", rotuloLinha: true, celula: (r) => <Link href={destinoDaFicha(r.ficha.classe, r.ficha.chave)}>{r.ficha.rotulo}</Link> },
              { id: "tipo", titulo: "Tipo de revisão", filtro: { tipo: "opcoes", opcoes: OPCOES_TIPO }, celula: (r) => nomeDaClasse(r.ficha.classe) },
              {
                id: "estado",
                titulo: "Estado",
                tipo: "status",
                filtro: { tipo: "opcoes", opcoes: OPCOES_ESTADO },
                celula: (r) => (comPendencia.has(chaveDaFicha(r.ficha)) ? <Status tom="alerta">Com pendência</Status> : <Status tom="neutro">Sem pendência</Status>),
              },
              { id: "territorio", titulo: "Território", celula: territorioDaLinha },
              {
                id: "fontes",
                titulo: "Fontes vinculadas",
                celula: (r) =>
                  r.ficha.fontes.length === 0 ? (
                    <span className="adm-ajuda">nenhuma</span>
                  ) : (
                    <span className="adm-registros__fontes">
                      {r.ficha.fontes.map((s, i) => (
                        <span key={`${s}-${i}`}>
                          {i > 0 ? ", " : ""}
                          {SLUG.test(s) ? <Link href={`/admin/fontes?f_fonte=${encodeURIComponent(s)}`}>{s}</Link> : s}
                        </span>
                      ))}
                    </span>
                  ),
              },
              { id: "posicao", titulo: "Posição no mapa", celula: (r) => (r.textoMotivo ? <span className="adm-ajuda">Fora do mapa: {r.textoMotivo}</span> : r.aproximada ? "aproximada: registro de UF mostrado no estado, não num município" : "no mapa") },
            ]}
          />
        )}
      </CascaConsole>
    );
  } catch (e) {
    if (e instanceof ErroLeituraBanco) {
      return (
        <CascaConsole atual="registros" migalhas={[{ rotulo: "Registros" }, { rotulo: municipio ? `município ${municipio}` : uf ? nomeDaUf(uf) : "Brasil" }]}>
          <h1>Registros: {municipio ? `município ${municipio}` : uf ? nomeDaUf(uf) : "Brasil"}</h1>
          <ErroLeituraPagina href={`/admin/registros${uf ? `?uf=${uf}` : ""}`} />
        </CascaConsole>
      );
    }
    throw e;
  }
}
