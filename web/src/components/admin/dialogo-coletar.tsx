"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import catalogoJson from "../../lib/admin/catalogo.json";
import { coletorDoCatalogo, type Catalogo } from "../../lib/admin/catalogo.ts";
import {
  CLASSES_COLETA,
  ESCOPOS,
  aceitaMunicipio,
  aceitaUf,
  buscarMunicipios,
  coletoresDoEscopo,
  montarColeta,
  nomeDoColetor,
  resumoDoEfeito,
  territorioDeIbge,
  type EntradaColeta,
  type EscopoColeta,
  type MunicipioEscolhido,
  type TerritorioColeta,
} from "../../lib/admin/coletar-agora.ts";
import { OPCOES_ESCOPO, ROTULO_ESCOPO } from "../../lib/admin/catalogo.ts";
import type { Confirmacao } from "../../lib/admin/confirmacao.ts";
import { modoDaRodada, nomeDaClasse, UFS } from "../../lib/admin/rotulos.ts";
import { PainelConfirmacao } from "./painel-confirmacao.tsx";
import { ResultadoPedido } from "./resultado-pedido.tsx";
import { useAcaoPedido } from "./use-acao-pedido.ts";

// DIÁLOGO ÚNICO "Coletar agora" (spec §4 de replica/coletor-ux-spec.md): substitui "abrir rodada", "recoleta", "repetir" e "repetir só pendências" por um verbo e um diálogo.
//   <DialogoColetar coletor="tse.candidatos" fonte="tse" territorio={{ nivel: "uf", ibge: "35", nome: "São Paulo" }} escopoInicial="pendencias" rotuloBotao="Coletar agora" />
// Todas as props são opcionais: sem nenhuma, abre em branco ("Coletar agora" da Visão geral).
//   coletor        id do coletor pré-preenchido (nome legível no campo; o id fica em mono ao lado).
//   fonte          slug da fonte do contexto: limita a lista aos coletores dela.
//   territorio     território do contexto (Registros, UF): pré-preenche estado ou município e o escopo de pendências.
//   escopoInicial  "tudo" | "fonte" | "territorio" | "pendencias".
// Nativo: <dialog>.showModal() (foco preso e Esc fechando vêm do navegador); ao fechar, o foco volta ao botão que abriu.
// Envia pelos MESMOS endpoints e formatos dos formulários antigos (POST /admin/api/pedidos, via use-acao-pedido.ts): a tela só grava pedido; o processador aplica (AC-19).
// Confirmação proporcional: escopo nacional ou coletor que apaga ausentes confirmam; o resto envia direto. O resumo do efeito (uma linha) fica sempre visível.

const CATALOGO = catalogoJson as Catalogo;

type Props = {
  rotuloBotao?: string;
  coletor?: string;
  fonte?: string | null;
  territorio?: TerritorioColeta | null;
  escopoInicial?: EscopoColeta;
  classeInicial?: string;
  /** "secundario" desenha o botão discreto; o padrão é o botão principal */
  variante?: "primario" | "secundario";
};

type MalhaItem = { ibge: string; name: string };
const malhas = new Map<string, Promise<MalhaItem[]>>();
function carregarMalha(ufIbge: string): Promise<MalhaItem[]> {
  let p = malhas.get(ufIbge);
  if (!p) {
    p = fetch(`/geo/uf/${ufIbge}.json`).then((r) => (r.ok ? (r.json() as Promise<{ items?: MalhaItem[] }>).then((j) => j.items ?? []) : Promise.reject(new Error(String(r.status)))));
    p.catch(() => malhas.delete(ufIbge));
    malhas.set(ufIbge, p);
  }
  return p;
}

const FOCAVEIS = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

/** Elementos que recebem Tab dentro do diálogo: visíveis, habilitados, fora de fieldset desabilitado; de um grupo de rádio, só o marcado (ou o primeiro, se nenhum está marcado). */
function paradasDeTab(dialogo: HTMLElement): HTMLElement[] {
  const todos = [...dialogo.querySelectorAll<HTMLElement>(FOCAVEIS)].filter((el) => el.getClientRects().length > 0 && !el.hasAttribute("disabled") && !el.closest("fieldset[disabled]"));
  return todos.filter((el) => {
    if (!(el instanceof HTMLInputElement) || el.type !== "radio" || el.name === "") return true;
    const grupo = todos.filter((o): o is HTMLInputElement => o instanceof HTMLInputElement && o.type === "radio" && o.name === el.name);
    const marcado = grupo.find((o) => o.checked);
    return marcado ? el === marcado : el === grupo[0];
  });
}

/** Foco preso: Tab no último elemento volta ao primeiro e Shift+Tab no primeiro vai ao último (o navegador sozinho deixaria o foco sair para a interface dele). */
function prenderTab(ev: React.KeyboardEvent<HTMLDialogElement>) {
  if (ev.key !== "Tab") return;
  const paradas = paradasDeTab(ev.currentTarget);
  if (paradas.length === 0) return;
  const primeiro = paradas[0];
  const ultimo = paradas[paradas.length - 1];
  const ativo = document.activeElement;
  if (ev.shiftKey && (ativo === primeiro || !ev.currentTarget.contains(ativo))) {
    ev.preventDefault();
    ultimo.focus();
  } else if (!ev.shiftKey && (ativo === ultimo || !ev.currentTarget.contains(ativo))) {
    ev.preventDefault();
    primeiro.focus();
  }
}

export function DialogoColetar(props: Props) {
  const uid = useId();
  const ref = useRef<HTMLDialogElement | null>(null);
  const gatilho = useRef<HTMLButtonElement | null>(null);
  const [aberto, setAberto] = useState(false);
  const abrir = () => setAberto(true);
  // showModal() só depois de o corpo existir (o <h2> que dá nome ao diálogo já está no DOM); o navegador torna o resto da página inerte e o Esc fecha
  useEffect(() => {
    const d = ref.current;
    if (aberto && d && !d.open) d.showModal();
  }, [aberto]);
  return (
    <>
      <button ref={gatilho} type="button" className={props.variante === "secundario" ? "adm-botao adm-botao--secundario" : "adm-botao"} onClick={abrir} aria-haspopup="dialog">
        {props.rotuloBotao ?? "Coletar agora"}
      </button>
      <dialog
        ref={ref}
        className="adm-dialogo"
        aria-labelledby={`${uid}-t`}
        onClose={() => {
          setAberto(false);
          gatilho.current?.focus();
        }}
        onKeyDown={prenderTab}
      >
        {aberto && <CorpoDialogo {...props} uid={uid} onFechar={() => ref.current?.close()} />}
      </dialog>
    </>
  );
}

function CorpoDialogo({ uid, coletor: coletorInicial, fonte, territorio, escopoInicial, classeInicial, onFechar }: Props & { uid: string; onFechar: () => void }) {
  const { executar, emVoo, resposta, acomp, refMensagem } = useAcaoPedido();
  const terrUf = territorio ? (territorio.nivel === "uf" ? territorio.ibge : territorio.ibge.slice(0, 2)) : "";
  const siglaDoTerritorio = UFS.find((u) => u.ibge === terrUf)?.sigla ?? "";

  const [escopo, setEscopo] = useState<EscopoColeta>(escopoInicial ?? (territorio ? "pendencias" : "fonte"));
  const [coletor, setColetor] = useState(coletorInicial ?? "");
  const [modo, setModo] = useState(() => modoPadrao(coletorInicial ?? ""));
  const [ufs, setUfs] = useState<string[]>(siglaDoTerritorio ? [siglaDoTerritorio] : []);
  const [anoDe, setAnoDe] = useState("");
  const [anoAte, setAnoAte] = useState("");
  const [casas, setCasas] = useState("");
  const [municipios, setMunicipios] = useState<MunicipioEscolhido[]>(territorio?.nivel === "municipio" ? [{ ibge: territorio.ibge, nome: territorio.nome }] : []);
  const [escopoExtra, setEscopoExtra] = useState("");
  const [classe, setClasse] = useState(classeInicial ?? "");
  const [ufP, setUfP] = useState(terrUf);
  const [munP, setMunP] = useState<MunicipioEscolhido | null>(territorio?.nivel === "municipio" ? { ibge: territorio.ibge, nome: territorio.nome } : null);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<{ conf: Confirmacao; corpo: { tipo: string; parametros: Record<string, unknown> }; motivo: string | null } | null>(null);

  const c = useMemo(() => coletorDoCatalogo(CATALOGO, coletor), [coletor]);
  const lista = useMemo(() => coletoresDoEscopo(CATALOGO, escopo, fonte), [escopo, fonte]);
  const territorioP: TerritorioColeta | null = munP ? { nivel: "municipio", ibge: munP.ibge, nome: munP.nome } : ufP ? territorioDeIbge(ufP) : null;
  const entrada: EntradaColeta = { escopo, coletor, modo: c && c.modos.includes(modo) ? modo : "", ufs, anoDe, anoAte, casas, municipios, escopoExtra, classe, territorio: territorioP };
  const resumo = resumoDoEfeito(CATALOGO, entrada);
  const modoValido = c && c.modos.includes(modo) ? modo : "";
  const bloqueado = confirmando !== null || (resposta?.ok ?? false);

  function modoPadrao(id: string): string {
    const x = coletorDoCatalogo(CATALOGO, id);
    return x ? (x.modos.includes("recoletar") ? "recoletar" : x.modos[0]) : "";
  }

  const escolherEscopo = (e: EscopoColeta) => {
    setEscopo(e);
    setErro(null);
    // o coletor escolhido que não serve ao novo escopo (ex.: sem escopo territorial) sai; o resto fica
    if (coletor && !coletoresDoEscopo(CATALOGO, e, fonte).some((x) => x.id === coletor)) {
      setColetor("");
      setModo("");
    }
  };
  const escolherColetor = (id: string) => {
    setColetor(id);
    setModo(modoPadrao(id));
    setErro(null);
    const novo = coletorDoCatalogo(CATALOGO, id);
    if (novo && !aceitaUf(novo)) setUfs([]);
    if (novo && !aceitaMunicipio(novo)) setMunicipios([]);
    if (novo && !novo.recortes.includes("escopo")) setEscopoExtra("");
  };

  const revisar = (ev: React.FormEvent) => {
    ev.preventDefault();
    const r = montarColeta(CATALOGO, entrada);
    if (!r.ok) return setErro(r.erro);
    setErro(null);
    const corpo = { tipo: r.pedido.tipo, parametros: r.pedido.parametros };
    if (r.confirmacao) return setConfirmando({ conf: r.confirmacao, corpo, motivo: r.motivoConfirmacao });
    void executar("/admin/api/pedidos", corpo);
  };
  const enviarConfirmado = () => {
    if (!confirmando) return;
    void executar("/admin/api/pedidos", confirmando.corpo, () => setConfirmando(null));
  };

  const mostraRecortes = escopo === "fonte" || escopo === "territorio";
  const mostraUf = mostraRecortes && aceitaUf(c);
  const mostraMun = mostraRecortes && aceitaMunicipio(c);
  const mostraAno = escopo === "fonte" && !!c && c.recortes.includes("ano");
  const mostraCasa = escopo === "fonte" && !!c && c.recortes.includes("casa");
  const mostraExtra = escopo === "fonte" && !!c && c.recortes.includes("escopo") && municipios.length === 0;
  const ufDaBusca = ufs.length === 1 ? (UFS.find((u) => u.sigla === ufs[0])?.ibge ?? "") : "";

  return (
    <div className="adm-dialogo__corpo" data-dialogo="coletar">
      <h2 id={`${uid}-t`}>Coletar agora</h2>
      <p className="adm-ajuda">Grava uma ação na fila. Nada é coletado antes do envio; o processador consome a ação.</p>

      {resposta?.ok ? (
        <div className="adm-dialogo__enviado">
          <p className="adm-dialogo__resumo">{resumo}</p>
          <ResultadoPedido r={resposta} acomp={acomp} refMensagem={refMensagem} />
          <div className="adm-acoes">
            <Link href="/admin/atividade" className="adm-botao adm-botao--link">
              Ver em Atividade
            </Link>
            <button type="button" className="adm-botao adm-botao--secundario" onClick={onFechar}>
              Fechar
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={revisar} className="adm-form" aria-label="Coletar agora" noValidate>
          <fieldset className="adm-campo adm-dialogo__escopo" disabled={bloqueado}>
            <legend>Escopo</legend>
            {ESCOPOS.map((e) => (
              <label key={e.valor} className="adm-dialogo__opcao">
                <input type="radio" name={`${uid}-escopo`} value={e.valor} checked={escopo === e.valor} onChange={() => escolherEscopo(e.valor)} />
                <span>
                  <strong>{e.rotulo}</strong>
                  <span className="adm-ajuda"> {e.ajuda}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {escopo !== "pendencias" && (
            <div className="adm-campo">
              <label htmlFor={`${uid}-col`}>Coletor</label>
              <select id={`${uid}-col`} value={coletor} onChange={(e) => escolherColetor(e.target.value)} disabled={bloqueado}>
                <option value="">Escolha o coletor…</option>
                {lista.map((x) => (
                  <option key={x.id} value={x.id}>
                    {nomeDoColetor(x)}
                  </option>
                ))}
              </select>
              {c && (
                <span className="adm-ajuda">
                  Identificador: <code>{c.id}</code>. Fontes: {c.fontes.join(", ")}.{c.exige_chave ? " Exige chave de API no ambiente do processador." : ""}
                </span>
              )}
              {lista.length === 0 && <span className="adm-ajuda">Nenhum coletor atende este escopo{fonte ? ` para a fonte ${fonte}` : ""}.</span>}
            </div>
          )}

          {escopo === "tudo" && c && <p className="adm-ajuda">Sem escopo: o coletor lê tudo o que cobre. Por ser nacional, o envio pede confirmação.</p>}

          {mostraUf && (
            <fieldset className="adm-campo adm-ufs" disabled={bloqueado}>
              <legend>Estados {escopo === "territorio" ? "" : "(opcional)"}</legend>
              <div className="adm-dialogo__atalhos">
                <button type="button" className="chip" onClick={() => setUfs(UFS.map((u) => u.sigla))}>
                  Todas
                </button>
                <button type="button" className="chip" onClick={() => setUfs([])}>
                  Limpar
                </button>
                <span className="adm-ajuda" aria-live="polite">
                  {ufs.length === 0 ? "Nenhuma selecionada" : ufs.length === UFS.length ? "Todas selecionadas" : `${ufs.length} selecionada${ufs.length === 1 ? "" : "s"}`}
                </span>
              </div>
              <div className="adm-ufs__grade">
                {UFS.map((u) => (
                  <label key={u.sigla} className="chip adm-ufs__item" data-on={ufs.includes(u.sigla) ? "true" : undefined}>
                    <input type="checkbox" checked={ufs.includes(u.sigla)} onChange={(e) => setUfs(e.target.checked ? [...ufs, u.sigla] : ufs.filter((x) => x !== u.sigla))} />
                    {u.sigla}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {mostraAno && (
            <fieldset className="adm-campo adm-dialogo__anos" disabled={bloqueado}>
              <legend>Anos (opcional)</legend>
              <label htmlFor={`${uid}-ade`}>De</label>
              <input id={`${uid}-ade`} type="text" inputMode="numeric" maxLength={4} value={anoDe} onChange={(e) => setAnoDe(e.target.value)} autoComplete="off" />
              <label htmlFor={`${uid}-aate`}>Até</label>
              <input id={`${uid}-aate`} type="text" inputMode="numeric" maxLength={4} value={anoAte} onChange={(e) => setAnoAte(e.target.value)} autoComplete="off" />
            </fieldset>
          )}

          {mostraCasa && (
            <div className="adm-campo">
              <label htmlFor={`${uid}-casas`}>Casas legislativas (opcional)</label>
              <input id={`${uid}-casas`} type="text" value={casas} onChange={(e) => setCasas(e.target.value)} autoComplete="off" disabled={bloqueado} />
            </div>
          )}

          {mostraMun && (
            <SeletorMunicipio
              uid={`${uid}-mun`}
              legenda={`Municípios ${escopo === "territorio" ? "" : "(opcional) "}`.trim()}
              ufIbge={ufDaBusca || terrUf}
              escolherUf
              escolhidos={municipios}
              multiplo
              desabilitado={bloqueado}
              onAdicionar={(m) => setMunicipios((x) => (x.some((y) => y.ibge === m.ibge) ? x : [...x, m]))}
              onRemover={(ibge) => setMunicipios((x) => x.filter((y) => y.ibge !== ibge))}
              aviso={null}
            />
          )}

          {mostraExtra && (
            <div className="adm-campo">
              <label htmlFor={`${uid}-extra`}>Municípios do coletor (opcional)</label>
              <select id={`${uid}-extra`} value={escopoExtra} onChange={(e) => setEscopoExtra(e.target.value)} disabled={bloqueado}>
                <option value="">Padrão do coletor</option>
                {OPCOES_ESCOPO.map((o) => (
                  <option key={o} value={o}>
                    {ROTULO_ESCOPO[o]}
                  </option>
                ))}
              </select>
            </div>
          )}

          {mostraRecortes && c && !aceitaUf(c) && !aceitaMunicipio(c) && !mostraAno && !mostraCasa && !mostraExtra && <p className="adm-ajuda">Este coletor não aceita escopo: ele lê tudo o que cobre.</p>}

          {escopo === "pendencias" && (
            <>
              <div className="adm-campo">
                <label htmlFor={`${uid}-classe`}>Tipo de revisão</label>
                <select id={`${uid}-classe`} value={classe} onChange={(e) => setClasse(e.target.value)} disabled={bloqueado}>
                  <option value="">Escolha o tipo de revisão…</option>
                  {CLASSES_COLETA.map((k) => (
                    <option key={k} value={k}>
                      {nomeDaClasse(k)}
                    </option>
                  ))}
                </select>
                <span className="adm-ajuda">A coleta relê só os registros pendentes deste tipo, no território abaixo.</span>
              </div>
              <div className="adm-campo">
                <label htmlFor={`${uid}-ufp`}>Estado</label>
                <select
                  id={`${uid}-ufp`}
                  value={ufP}
                  onChange={(e) => {
                    setUfP(e.target.value);
                    setMunP(null);
                  }}
                  disabled={bloqueado}
                >
                  <option value="">Escolha o estado…</option>
                  {UFS.map((u) => (
                    <option key={u.ibge} value={u.ibge}>
                      {u.nome}
                    </option>
                  ))}
                </select>
              </div>
              <SeletorMunicipio
                uid={`${uid}-munp`}
                legenda="Município (opcional: sem ele, o estado inteiro)"
                ufIbge={ufP}
                escolhidos={munP ? [munP] : []}
                multiplo={false}
                desabilitado={bloqueado}
                onAdicionar={(m) => setMunP(m)}
                onRemover={() => setMunP(null)}
                aviso={ufP ? null : "Escolha o estado para buscar município."}
              />
            </>
          )}

          {escopo !== "pendencias" && c && (
            <details className="adm-dialogo__avancado">
              <summary>Avançado</summary>
              <div className="adm-campo">
                <label htmlFor={`${uid}-modo`}>Modo</label>
                <select id={`${uid}-modo`} value={modoValido} onChange={(e) => setModo(e.target.value)} disabled={bloqueado}>
                  {c.modos.map((m) => (
                    <option key={m} value={m}>
                      {modoDaRodada(m)}
                    </option>
                  ))}
                </select>
                {Object.entries(c.modos_recusados).map(([m, motivo]) => (
                  <span key={m} className="adm-ajuda">
                    {modoDaRodada(m)} não vale para este coletor: {motivo}.
                  </span>
                ))}
              </div>
            </details>
          )}

          <p className="adm-dialogo__resumo" data-resumo="efeito">
            <strong>Efeito:</strong> {resumo}
          </p>

          {confirmando ? (
            <>
              {confirmando.motivo && <p className="adm-aviso adm-aviso--atencao">Confirmação pedida por: {confirmando.motivo}.</p>}
              <PainelConfirmacao conf={confirmando.conf} emVoo={emVoo} onConfirmar={enviarConfirmado} onVoltar={() => setConfirmando(null)} />
            </>
          ) : (
            <div className="adm-acoes">
              <button type="submit" className="adm-botao" disabled={emVoo} aria-busy={emVoo}>
                {emVoo ? "Enviando…" : "Coletar agora"}
              </button>
              <button type="button" className="adm-botao adm-botao--secundario" onClick={onFechar} disabled={emVoo}>
                Cancelar
              </button>
            </div>
          )}
          {erro && (
            <p role="alert" className="adm-aviso adm-aviso--erro">
              {erro}
            </p>
          )}
          {!resposta?.ok && <ResultadoPedido r={resposta} acomp={acomp} refMensagem={refMensagem} />}
        </form>
      )}
    </div>
  );
}

/** Município por BUSCA de nome (nunca por código digitado), dentro da malha de UMA UF (`/geo/uf/NN.json`, do próprio site). */
function SeletorMunicipio({
  uid,
  legenda,
  ufIbge: ufInicial,
  escolherUf = false,
  escolhidos,
  multiplo,
  desabilitado,
  onAdicionar,
  onRemover,
  aviso,
}: {
  uid: string;
  legenda: string;
  /** UF da busca (ibge de 2 dígitos). Com `escolherUf`, é só o valor inicial: o campo "Estado da busca" passa a mandar */
  ufIbge: string;
  escolherUf?: boolean;
  escolhidos: readonly MunicipioEscolhido[];
  multiplo: boolean;
  desabilitado: boolean;
  onAdicionar: (m: MunicipioEscolhido) => void;
  onRemover: (ibge: string) => void;
  aviso: string | null;
}) {
  const [termo, setTermo] = useState("");
  const [ufEscolhida, setUfEscolhida] = useState(ufInicial);
  const ufIbge = escolherUf ? ufEscolhida : ufInicial;
  const [itens, setItens] = useState<MalhaItem[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    setItens(null);
    setFalhou(false);
    if (!/^\d{2}$/.test(ufIbge)) return;
    let ativo = true;
    carregarMalha(ufIbge).then(
      (x) => ativo && setItens(x),
      () => ativo && setFalhou(true),
    );
    return () => {
      ativo = false;
    };
  }, [ufIbge]);
  const achados = itens ? buscarMunicipios(itens, termo) : [];
  return (
    <fieldset className="adm-campo adm-dialogo__mun" disabled={desabilitado}>
      <legend>{legenda}</legend>
      {aviso && <span className="adm-ajuda">{aviso}</span>}
      {escolherUf && (
        <>
          <label htmlFor={`${uid}-uf`}>Estado da busca</label>
          <select id={`${uid}-uf`} value={ufEscolhida} onChange={(e) => setUfEscolhida(e.target.value)}>
            <option value="">Escolha o estado…</option>
            {UFS.map((u) => (
              <option key={u.ibge} value={u.ibge}>
                {u.nome}
              </option>
            ))}
          </select>
        </>
      )}
      {/^\d{2}$/.test(ufIbge) && (
        <>
          <label htmlFor={`${uid}-busca`}>Buscar município pelo nome</label>
          <input id={`${uid}-busca`} type="search" value={termo} onChange={(e) => setTermo(e.target.value)} autoComplete="off" placeholder="Digite ao menos 2 letras" />
          {falhou && <span className="adm-ajuda">Não foi possível carregar a lista de municípios deste estado.</span>}
          {termo.trim().length >= 2 && itens && achados.length === 0 && <span className="adm-ajuda">Nenhum município com esse nome neste estado.</span>}
          {achados.length > 0 && (
            <ul className="adm-dialogo__achados" aria-label="Municípios encontrados">
              {achados.map((m) => (
                <li key={m.ibge}>
                  <button
                    type="button"
                    className="chip"
                    onClick={() => {
                      onAdicionar(m);
                      setTermo("");
                    }}
                  >
                    {m.nome}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {escolhidos.length > 0 && (
        <ul className="adm-dialogo__escolhidos" aria-label="Municípios escolhidos">
          {escolhidos.map((m) => (
            <li key={m.ibge}>
              <span className="chip" data-on="true">
                {m.nome}
                <button type="button" className="adm-dialogo__remover" onClick={() => onRemover(m.ibge)} aria-label={`Remover ${m.nome}`}>
                  ×
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {!multiplo && escolhidos.length === 0 && <span className="adm-ajuda">Sem município: a coleta vale para o estado inteiro.</span>}
    </fieldset>
  );
}
