import Link from "next/link";
import type { ReactNode } from "react";
import { estadoDoExecutor } from "@/lib/admin/consultas";
import { SECOES, trilhaDe, type Migalha, type SecaoConsole } from "../../lib/admin/navegacao-console.ts";
import { detalheDoProcessador, estadoDoProcessador, TEXTO_PROCESSADOR, TOM_PROCESSADOR, type ProcessadorEntrada } from "../../lib/admin/processador-tela.ts";
import { BotaoSair } from "./botao-sair.tsx";
import { MenuLateral } from "./menu-lateral.tsx";
import { PainelUltimasAcoes } from "./painel-ultimas-acoes.tsx";
import { Status } from "./status.tsx";

// CASCA da central (spec §2). Toda página da central, exceto /admin/entrar, renderiza DENTRO dela e NÃO traz <main> próprio: a casca é dona do <main className="adm-pagina">.
//   <CascaConsole atual="execucoes" migalhas={[{ rotulo: "Execuções", href: "/admin/execucoes" }, { rotulo: "Execução 1a2b3c4d" }]}> <h1>…</h1> … </CascaConsole>
// Props:
//   atual     (obrigatório) chave da seção: "visao" | "fontes" | "execucoes" | "revisao" | "registros" | "dicionario" | "atividade". Marca o item da navegação com aria-current="page".
//   migalhas  trilha de navegação, da raiz até a página atual; a ÚLTIMA é a página atual (sem link, aria-current). Omitida: só a seção.
//   processador  (opcional) executor já lido pela página (`estadoDoExecutor().executor`), para não ler duas vezes; `null` = sem leitura. Omitido: a casca lê sozinha (try/catch: falha vira "sem leitura").
//   children  conteúdo da página (um único <h1>).
// Landmarks: link "Pular para o conteúdo", <nav aria-label="Central de coleta"> (lateral), <header> com <nav aria-label="Trilha de navegação"> e o indicador do processador, <main id="adm-conteudo">.
// Indicador do processador: texto "Processador: em dia | ocupado | parado | sem leitura" com ícone + cor (componente Status); o estado vai em `data-processador` (NÃO em data-estado, que é das telas).
// O indicador é lido no servidor a cada navegação (sem polling próprio: /admin/api/estado é caro e a região viva do início já consulta). Sem busca, sem ⌘K (decisão do dono, sem busca no header).
// Sair: só em produção (ADMIN_CENTRAL=producao).

export async function CascaConsole({ atual, migalhas, processador, children }: { atual: SecaoConsole; migalhas?: readonly Migalha[]; processador?: ProcessadorEntrada | null; children: ReactNode }) {
  let exec: ProcessadorEntrada | null;
  if (processador !== undefined) exec = processador;
  else {
    try {
      exec = (await estadoDoExecutor()).executor;
    } catch {
      exec = null;
    }
  }
  const estado = estadoDoProcessador(exec);
  const trilha = trilhaDe(atual, migalhas);
  return (
    <div className="adm-casca" data-secao={atual}>
      <a className="adm-pular" href="#adm-conteudo">
        Pular para o conteúdo
      </a>
      <div className="adm-lateral">
        <p className="adm-lateral__marca">Central de coleta</p>
        <MenuLateral>
          <nav aria-label="Central de coleta">
            <ul className="adm-lateral__lista">
              {SECOES.map((s) => (
                <li key={s.chave}>
                  <Link href={s.href} className="adm-lateral__item" aria-current={s.chave === atual ? "page" : undefined}>
                    {s.rotulo}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </MenuLateral>
      </div>
      <div className="adm-casca__principal">
        <header className="adm-casca__topo">
          <nav aria-label="Trilha de navegação" className="adm-trilha">
            <ol>
              {trilha.map((m, i) => {
                const ultima = i === trilha.length - 1;
                return (
                  <li key={`${i}-${m.rotulo}`}>
                    {ultima || !m.href ? <span aria-current={ultima ? "page" : undefined}>{m.rotulo}</span> : <Link href={m.href}>{m.rotulo}</Link>}
                  </li>
                );
              })}
            </ol>
          </nav>
          <p className="adm-processador" data-processador={estado} title={detalheDoProcessador(exec)}>
            <Status tom={TOM_PROCESSADOR[estado]}>Processador: {TEXTO_PROCESSADOR[estado]}</Status>
          </p>
          {process.env.ADMIN_CENTRAL === "producao" && <BotaoSair />}
        </header>
        <main className="adm-pagina" id="adm-conteudo" tabIndex={-1}>
          {children}
        </main>
        {/* Últimas ações em qualquer tela (spec §3.7), recolhido e lido sob demanda. Visão geral e Atividade já o trazem ao lado do conteúdo. */}
        {atual !== "visao" && atual !== "atividade" && (
          <aside className="adm-casca__ultimas" aria-label="Últimas ações">
            <PainelUltimasAcoes />
          </aside>
        )}
      </div>
    </div>
  );
}
