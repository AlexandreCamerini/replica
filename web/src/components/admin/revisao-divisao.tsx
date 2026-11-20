"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { atalhoDaTecla, proximaPendencia, retirarMarcaDeFalha } from "../../lib/admin/revisao-atalhos.ts";
import type { AcaoRevisao } from "../../lib/admin/revisao-decisao.ts";
import { Esqueleto } from "./esqueleto.tsx";

// Layout dividido da Revisão (spec §3.4): lista à esquerda, painel do registro à direita. Cliente porque coordena o TECLADO e a NAVEGAÇÃO entre pendências:
//   J/K  navegam pela lista (links com data-pendencia, na ordem da tela)      A/C/D/P  escolhem a ação no formulário do painel      ?  mostra/esconde a ajuda
// Nada dispara com Ctrl/Meta/Alt nem com o foco em campo de texto, lista ou área de texto (revisao-atalhos.ts). Tudo é anunciado numa região aria-live.
// Depois de decidir, `avancar()` abre sozinho a próxima pendência da página que não foi decidida nesta sessão (a decisão é só um PEDIDO: a pendência segue "aberta" na lista
// até o processador aplicar, então ela é pulada pelo conjunto `decididas`, guardado em sessionStorage) e leva o foco ao título do painel.
// Estado `carregando`: enquanto o painel da próxima pendência carrega (useTransition), o painel vira esqueleto.

type Pedido = { acao: AcaoRevisao; n: number };

type Ctx = {
  /** pendência aberta no painel */
  selecionada: string | null;
  anunciar(mensagem: string): void;
  /** o último atalho de ação (A/C/D/P); `n` muda a cada tecla, para o formulário reagir mesmo com a mesma ação */
  pedido: Pedido | null;
  /** registra a decisão pedida e abre a próxima pendência */
  avancar(idDecidida: string): void;
  /** registra decisões pedidas em lote (sem navegar): a lista passa a marcá-las e o avanço automático as pula */
  marcarDecididas(ids: readonly string[]): void;
};

const Revisao = createContext<Ctx | null>(null);
export const useRevisao = (): Ctx | null => useContext(Revisao);

const CHAVE_DECIDIDAS = "adm-revisao-decididas";

const lerDecididas = (): Set<string> => {
  try {
    const j = JSON.parse(sessionStorage.getItem(CHAVE_DECIDIDAS) ?? "[]") as unknown;
    return new Set(Array.isArray(j) ? j.filter((x): x is string => typeof x === "string").slice(-500) : []);
  } catch {
    return new Set();
  }
};
const gravarDecididas = (s: ReadonlySet<string>) => {
  try {
    sessionStorage.setItem(CHAVE_DECIDIDAS, JSON.stringify([...s].slice(-500)));
  } catch {
    // sem sessionStorage: a lista só não pula as decididas depois de recarregar
  }
};

type Item = { id: string; href: string; rotulo: string; ativo: boolean };

/** Pendências da lista na ordem da tela: o link de cada linha leva o id em `data-pendencia` (no <span> que o envolve). */
function itensDaLista(raiz: HTMLElement): Item[] {
  return [...raiz.querySelectorAll<HTMLElement>("[data-pendencia]")].flatMap((el) => {
    const a = el.querySelector("a[href]");
    const id = el.getAttribute("data-pendencia");
    return a && id ? [{ id, href: a.getAttribute("href") ?? "", rotulo: (a.textContent ?? "").trim(), ativo: el.getAttribute("data-pedido-ativo") === "true" }] : [];
  });
}

export function DivisaoRevisao({ lista, painel, selecionada, painelAberto, aoFechar }: { lista: ReactNode; painel: ReactNode; selecionada: string | null; painelAberto: boolean; aoFechar: string }) {
  const router = useRouter();
  const raiz = useRef<HTMLDivElement | null>(null);
  const [pendente, comecar] = useTransition();
  const [anuncio, setAnuncio] = useState("");
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [ajuda, setAjuda] = useState(false);
  const decididas = useRef<Set<string>>(new Set());
  const vistasAtivas = useRef<Set<string>>(new Set());
  const focoDepois = useRef(false);

  const navegar = useCallback(
    (href: string, comFoco: boolean) => {
      focoDepois.current = comFoco;
      comecar(() => router.push(href, { scroll: false }));
    },
    [router],
  );

  const anunciar = useCallback((m: string) => {
    setAnuncio("");
    queueMicrotask(() => setAnuncio(m)); // limpa antes: a mesma frase de novo volta a ser lida
  }, []);

  // marca na lista (atributo) o que já foi decidido nesta sessão; o CSS escreve "ação enviada" ao lado
  const marcar = useCallback(() => {
    if (!raiz.current) return;
    for (const el of raiz.current.querySelectorAll<HTMLElement>("[data-pendencia]")) {
      const id = el.getAttribute("data-pendencia") ?? "";
      if (decididas.current.has(id)) el.setAttribute("data-decidida", "true");
      else el.removeAttribute("data-decidida");
    }
  }, []);

  useEffect(() => {
    decididas.current = lerDecididas();
    // pedido que terminou sem decidir (falhou) deixa a pendência aberta e sem ação ativa: a marca de "decidida" sai
    if (raiz.current && retirarMarcaDeFalha(decididas.current, vistasAtivas.current, itensDaLista(raiz.current)).length > 0) gravarDecididas(decididas.current);
    marcar();
  }, [marcar, lista]);

  // foco no título do painel depois que a navegação por teclado (ou o avanço automático) termina de carregar
  useEffect(() => {
    if (pendente || !focoDepois.current) return;
    focoDepois.current = false;
    document.getElementById("adm-rev-titulo")?.focus();
  }, [pendente, selecionada]);

  const avancar = useCallback(
    (idDecidida: string) => {
      decididas.current.add(idDecidida);
      gravarDecididas(decididas.current);
      marcar();
      const itens = raiz.current ? itensDaLista(raiz.current) : [];
      const ignorar = new Set([...decididas.current, ...itens.filter((i) => i.ativo).map((i) => i.id)]);
      const prox = proximaPendencia(itens.map((i) => i.id), idDecidida, 1, ignorar);
      if (prox !== null) {
        const item = itens.find((i) => i.id === prox)!;
        anunciar(`Ação gravada na fila. Abrindo a próxima pendência: ${item.rotulo}.`);
        navegar(item.href, true);
        return;
      }
      const proxima = raiz.current?.querySelector<HTMLAnchorElement>('a[rel="next"][href]');
      if (proxima) {
        anunciar("Ação gravada na fila. Fim desta página: abrindo a próxima página da lista. Use J para abrir a primeira pendência.");
        navegar(proxima.getAttribute("href") ?? "", false);
        return;
      }
      anunciar("Ação gravada na fila. Não há mais pendências para decidir nesta lista.");
    },
    [anunciar, marcar, navegar],
  );

  const marcarDecididas = useCallback(
    (ids: readonly string[]) => {
      for (const id of ids) decididas.current.add(id);
      gravarDecididas(decididas.current);
      marcar();
    },
    [marcar],
  );

  useEffect(() => {
    const aoTeclar = (ev: KeyboardEvent) => {
      const alvo = ev.target instanceof HTMLElement ? ev.target : null;
      const a = atalhoDaTecla(ev, { tagName: alvo?.tagName, type: alvo instanceof HTMLInputElement ? alvo.type : null, isContentEditable: alvo?.isContentEditable });
      if (!a) return;
      if (a.tipo === "ajuda") {
        ev.preventDefault();
        setAjuda((v) => !v);
        return;
      }
      if (a.tipo === "acao") {
        if (selecionada === null) {
          anunciar("Escolha uma pendência antes: J abre a primeira da lista.");
          return;
        }
        ev.preventDefault();
        setPedido((p) => ({ acao: a.acao, n: (p?.n ?? 0) + 1 }));
        return;
      }
      if (!raiz.current) return;
      ev.preventDefault();
      const itens = itensDaLista(raiz.current);
      const prox = proximaPendencia(itens.map((i) => i.id), selecionada, a.dir);
      if (prox === null) return anunciar(a.dir === 1 ? "Última pendência desta página." : "Primeira pendência desta página.");
      const item = itens.find((i) => i.id === prox)!;
      anunciar(`Pendência ${item.rotulo}.`);
      navegar(item.href, true);
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [anunciar, navegar, selecionada]);

  // clique numa linha: navega sem rolar a página, com esqueleto no painel enquanto carrega (modificadores e botão do meio seguem o navegador)
  const aoClicar = (ev: React.MouseEvent<HTMLDivElement>) => {
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    const a = (ev.target as HTMLElement).closest("[data-pendencia] a[href]");
    if (!a) return;
    ev.preventDefault();
    navegar(a.getAttribute("href") ?? "", false);
  };

  const ctx = useMemo<Ctx>(() => ({ selecionada, anunciar, pedido, avancar, marcarDecididas }), [selecionada, anunciar, pedido, avancar, marcarDecididas]);

  return (
    <Revisao.Provider value={ctx}>
      <div className="adm-rev" ref={raiz} data-selecionada={painelAberto ? "true" : "false"}>
        <p role="status" aria-live="polite" className="adm-sr" data-anuncio-revisao>
          {anuncio}
        </p>
        <details className="adm-rev__atalhos" open={ajuda} onToggle={(e) => setAjuda((e.currentTarget as HTMLDetailsElement).open)}>
          <summary>Atalhos de teclado (?)</summary>
          <p>
            <kbd>J</kbd> próxima pendência · <kbd>K</kbd> anterior · <kbd>A</kbd> aprovar · <kbd>C</kbd> corrigir · <kbd>D</kbd> descartar · <kbd>P</kbd> pedir confirmação · <kbd>Enter</kbd> na justificativa abre a confirmação e, na
            confirmação, envia · <kbd>Shift</kbd>+<kbd>Enter</kbd> quebra linha · <kbd>?</kbd> mostra ou esconde esta ajuda. Depois de enviar, a próxima pendência abre sozinha. Os atalhos não valem com o foco em campo de texto ou lista.
          </p>
        </details>
        <div className="adm-rev__corpo">
          <div className="adm-rev__lista" onClick={aoClicar}>
            {painelAberto && (
              <p className="adm-rev__voltar">
                <a href={aoFechar} className="chip">
                  Voltar à lista
                </a>
              </p>
            )}
            {lista}
          </div>
          <div className="adm-rev__painel" aria-busy={pendente}>
            {pendente ? <Esqueleto linhas={8} colunas={2} rotulo="Carregando o registro" /> : painel}
          </div>
        </div>
      </div>
    </Revisao.Provider>
  );
}
