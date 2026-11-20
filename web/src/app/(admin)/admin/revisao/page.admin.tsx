import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { CascaConsole } from "@/components/admin/casca-console";
import { StatusDe } from "@/components/admin/status";
import { LoteRevisao } from "@/components/admin/lote-revisao";
import { DivisaoRevisao } from "@/components/admin/revisao-divisao";
import { RevisaoRegistro } from "@/components/admin/revisao-registro";
import { EstadoVazio } from "@/components/admin/estado-vazio";
import { LinkFonte } from "@/components/admin/link-fonte";
import { TabelaConsole, type ColunaConsole } from "@/components/admin/tabela-console";
import { ErroLeituraBanco, ErroNaoEncontrado, ErroPedidoInvalido, ficha } from "@/lib/admin/consultas";
import { camposDaRevisao, fontesDaRevisao, localizarPendencia, paginaDaRevisao, pendenciaAbertaDoRegistro, type ItemRevisao } from "@/lib/admin/consultas-revisao";
import { exigirAdmin } from "@/lib/admin/guarda";
import { nomeDeMunicipio, nomesDeMunicipios } from "@/lib/admin/nomes-geo";
import { NOME_CLASSE, nomeDoTerritorio, tipoDaPendencia, UFS } from "@/lib/admin/rotulos";
import { lerFiltrosRevisao, lerPendenciaSelecionada, prefixoDoCampo, SEM, slugDeFonteValido, TIPOS_PENDENCIA, VENCIMENTOS } from "@/lib/admin/revisao-url";
import type { MetaPendencia } from "@/lib/admin/revisao-lote";
import { operadorAtual } from "@/lib/admin/sessao";
import { lerCursor, montarHref, type ParamsUrl } from "@/lib/admin/tabela-url";
import { dataComRelativo } from "@/lib/admin/tempo";
import { CLASSES } from "@/lib/admin/tipos";

export const dynamic = "force-dynamic";

const CAMINHO = "/admin/revisao";
const unico = (v: string | readonly string[] | undefined): string | undefined => (typeof v === "string" ? v : v?.[0]);

export default async function PaginaRevisao({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAdmin();
  const sp = (await searchParams) as ParamsUrl;
  const leitura = lerFiltrosRevisao(sp);
  if (unico(sp.pendencia) !== undefined && lerPendenciaSelecionada(sp) === null) notFound();
  const cursor = lerCursor(sp);
  const classeDoRegistro = unico(sp.classe);
  const registro = unico(sp.registro);
  const hrefDaLista = montarHref(CAMINHO, sp, { pendencia: null, registro: null, classe: null, cursor });
  const hrefDaPendencia = (id: string): string => montarHref(CAMINHO, sp, { pendencia: id, registro: null, classe: null, cursor });
  const migalhas = (comRegistro: boolean) => (comRegistro ? [{ rotulo: "Revisão", href: hrefDaLista }, { rotulo: "Registro" }] : [{ rotulo: "Revisão" }]);

  try {
    const filtros = leitura.filtros;
    const [pagina, fontesBrutas, camposBrutos] = await Promise.all([paginaDaRevisao(filtros, cursor), fontesDaRevisao(), camposDaRevisao()]);
    // as opções do filtro só trazem o que o filtro aceita (o mesmo regex da leitura da URL): valor do banco fora do formato nunca vira opção que levaria a erro
    const fontes = fontesBrutas.filter(slugDeFonteValido);
    const campos = camposBrutos.filter((c) => lerFiltrosRevisao({ f_campo: c }).filtros.campo !== null);
    const operador = await operadorAtual();
    const agora = new Date();

    // qual registro e qual pendência o painel mostra: ?pendencia=<uuid> manda; senão ?classe=&registro= (a antiga ficha), com a primeira pendência aberta dele
    let pendId = lerPendenciaSelecionada(sp);
    let alvo: { classe: string; chave: string } | null = null;
    if (pendId !== null) {
      const p = await localizarPendencia(pendId);
      alvo = { classe: p.classe, chave: p.registro_chave };
    } else if (classeDoRegistro !== undefined && registro !== undefined) {
      alvo = { classe: classeDoRegistro, chave: registro };
      pendId = await pendenciaAbertaDoRegistro(classeDoRegistro, registro);
    }

    const nomes = await nomesDeMunicipios(pagina.itens.flatMap((i) => (i.territorio?.nivel === "municipio" ? [i.territorio.ibge] : [])));
    const territorioDe = (i: ItemRevisao): string => (i.territorio ? nomeDoTerritorio(i.territorio, i.territorio.nivel === "municipio" ? nomes.get(i.territorio.ibge) : null) : "sem território no mapa");
    const meta: Record<string, MetaPendencia> = Object.fromEntries(pagina.itens.map((i) => [i.id, { id: i.id, classe: i.classe, tipo: i.tipo, campo: i.campo, rotulo: `${i.rotulo ?? "Registro sem rótulo"} (${prefixoDoCampo(i.campo)})`, pedidoAtivo: i.pedido_ativo }]));

    const colunas: ColunaConsole<ItemRevisao>[] = [
      {
        id: "registro",
        titulo: "Registro",
        rotuloLinha: true,
        celula: (i) => (
          <>
            <span data-pendencia={i.id} data-pedido-ativo={i.pedido_ativo ? "true" : "false"}>
              <a href={hrefDaPendencia(i.id)} aria-current={i.id === pendId ? "true" : undefined}>
                {i.rotulo ?? "Registro sem rótulo"}
              </a>
            </span>
            <span className="adm-ajuda adm-bloco-linha">{territorioDe(i)}</span>
          </>
        ),
      },
      { id: "classe", titulo: "Tipo de revisão", filtro: { tipo: "opcoes", opcoes: CLASSES.map((c) => ({ valor: c, rotulo: NOME_CLASSE[c] })) }, celula: (i) => NOME_CLASSE[i.classe] ?? i.classe },
      { id: "campo", titulo: "Campo", filtro: { tipo: "opcoes", opcoes: campos.map((c) => ({ valor: c, rotulo: c })) }, celula: (i) => prefixoDoCampo(i.campo) },
      { id: "tipo", titulo: "Tipo de pendência", filtro: { tipo: "opcoes", opcoes: TIPOS_PENDENCIA.map((t) => ({ valor: t, rotulo: tipoDaPendencia(t) })) }, celula: (i) => tipoDaPendencia(i.tipo) },
      { id: "vence", titulo: "Vence", filtro: { tipo: "opcoes", opcoes: VENCIMENTOS }, celula: (i) => (i.vence_em ? dataComRelativo(i.vence_em, agora) : "sem prazo") },
      {
        id: "uf",
        titulo: "UF",
        filtro: { tipo: "opcoes", opcoes: [...UFS.map((u) => ({ valor: u.sigla, rotulo: `${u.sigla} · ${u.nome}` })), { valor: SEM, rotulo: "Sem UF" }] },
        celula: (i) => i.uf ?? <span className="adm-ajuda">sem UF</span>,
      },
      {
        id: "fonte",
        titulo: "Fonte",
        filtro: { tipo: "opcoes", opcoes: [...fontes.map((f) => ({ valor: f, rotulo: f })), { valor: SEM, rotulo: "Sem fonte" }] },
        celula: (i) => (i.fonte_slug ? <LinkFonte slug={i.fonte_slug} /> : <span className="adm-ajuda">sem fonte</span>),
      },
      {
        id: "reaberta",
        titulo: "Situação",
        tipo: "status",
        filtro: { tipo: "opcoes", opcoes: [{ valor: "sim", rotulo: "Só reabertas" }] },
        celula: (i) => (
          <>
            <StatusDe tipo="revisao" valor={i.reaberta ? "reaberta" : "aberta"} />
            {i.pedido_ativo && (
              <>
                {" "}
                <StatusDe tipo="acao" valor="na_fila" />
              </>
            )}
          </>
        ),
      },
    ];

    const semUf = pagina.itens.filter((i) => i.uf === null).length;
    const semFonte = pagina.itens.filter((i) => i.fonte_slug === null).length;
    const textoLacunas =
      pagina.itens.length > 0 && (semUf > 0 || semFonte > 0)
        ? `Nesta página, ${semUf} de ${pagina.itens.length} pendências não têm UF e ${semFonte} não têm fonte registrada (a coleta ainda não preenche tudo). Elas aparecem como "sem UF" e "sem fonte" e podem ser filtradas assim.`
        : null;
    const aviso =
      leitura.avisos.length > 0 || textoLacunas !== null ? (
        <>
          {leitura.avisos.map((a) => (
            <p key={a}>{a}</p>
          ))}
          {textoLacunas !== null && <p>{textoLacunas}</p>}
        </>
      ) : undefined;

    const lista = (
      <>
        <p className="adm-ajuda">
          <strong className="adm-num">{pagina.total}</strong> {pagina.total === 1 ? "pendência aberta" : "pendências abertas"} {Object.values(filtros).some((v) => v !== null && v !== false) ? "com estes filtros" : "no total"}. Na ordem fixa da fila: tipo de revisão, tipo de
          pendência, vencimento, cobertura do escopo e identificador. Nenhum dado de pessoa ou de partido entra na ordem ou nos filtros.
        </p>
        <TabelaConsole<ItemRevisao>
          caption="Pendências abertas, na ordem da fila"
          rotuloRegiao="Pendências de revisão (role para o lado em tela pequena)"
          caminho={CAMINHO}
          params={sp}
          colunas={colunas}
          linhas={pagina.itens}
          chave={(i) => i.id}
          aviso={aviso}
          vazio={{ titulo: "Nenhuma pendência aberta", texto: "A fila de revisão está limpa. Para trazer propostas novas, colete de novo.", acao: { rotulo: "Ver execuções", href: "/admin/execucoes" } }}
          selecao={{
            idForm: "lote-revisao",
            rotuloLinha: (i) => `Selecionar a pendência ${i.rotulo ?? "sem rótulo"}, campo ${i.campo}`,
            acoes: <LoteRevisao meta={meta} ordemDaPagina={pagina.itens.map((i) => i.id)} operadorNome={operador.nome} />,
          }}
          paginacao={{ cursorAnterior: pagina.cursorAnterior, cursorProxima: pagina.cursorProxima }}
          estadoLinha={(i) => (i.id === pendId ? "selecionada" : undefined)}
        />
      </>
    );

    let painel: ReactNode;
    if (alvo === null) {
      painel = (
        <EstadoVazio
          estado="sem_selecao"
          titulo="Escolha uma pendência"
          texto={
            <>
              Clique numa linha da lista ou aperte <kbd>J</kbd> para abrir a primeira. O registro, a evidência e a decisão aparecem aqui.
            </>
          }
        />
      );
    } else {
      try {
        const f = await ficha(alvo.classe, alvo.chave);
        const nomeMunicipio = f.territorio?.nivel === "municipio" ? await nomeDeMunicipio(f.territorio.ibge) : null;
        painel = (
          <RevisaoRegistro
            f={f}
            pendenciaSelecionada={pendId}
            territorio={f.territorio ? nomeDoTerritorio(f.territorio, nomeMunicipio) : null}
            operadorNome={operador.nome}
            agora={agora}
            hrefDaPendencia={hrefDaPendencia}
          />
        );
      } catch (e) {
        if (e instanceof ErroNaoEncontrado) notFound();
        if (!(e instanceof ErroLeituraBanco)) throw e;
        painel = (
          <section className="adm-vazio" data-estado="erro_leitura" role="alert" aria-label="Erro de leitura do registro">
            <h2>Não foi possível ler o registro</h2>
            <p>A lista abaixo continua válida. O registro não foi lido agora.</p>
            <p>
              <a className="adm-botao adm-botao--secundario adm-botao--link" href={pendId ? hrefDaPendencia(pendId) : hrefDaLista}>
                Tentar de novo
              </a>
            </p>
          </section>
        );
      }
    }

    return (
      <CascaConsole atual="revisao" migalhas={migalhas(alvo !== null)}>
        <h1>Revisão</h1>
        <DivisaoRevisao lista={lista} painel={painel} selecionada={pendId} painelAberto={alvo !== null} aoFechar={hrefDaLista} />
      </CascaConsole>
    );
  } catch (e) {
    if (e instanceof ErroPedidoInvalido || e instanceof ErroNaoEncontrado) notFound();
    if (e instanceof ErroLeituraBanco) {
      return (
        <CascaConsole atual="revisao" migalhas={migalhas(false)}>
          <h1>Revisão</h1>
          <TabelaConsole<ItemRevisao>
            caption="Pendências abertas"
            rotuloRegiao="Pendências de revisão"
            caminho={CAMINHO}
            params={sp}
            colunas={[]}
            linhas={[]}
            chave={(i) => i.id}
            estado="erro_leitura"
          />
        </CascaConsole>
      );
    }
    throw e;
  }
}
