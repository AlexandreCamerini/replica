"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { tipoDoPedido } from "../../lib/admin/rotulos.ts";
import { tempoRelativo } from "../../lib/admin/tempo.ts";
import { Esqueleto } from "./esqueleto.tsx";
import { StatusDe } from "./status.tsx";

// PAINEL "Últimas ações" (spec §3.7): as 5 últimas ações (coleta e decisão), recolhível, com link para Atividade. Componente cliente.
//   <PainelUltimasAcoes inicial={estado.pedidosRecentes} agora={estado.agora} />
//   `inicial` (opcional): os pedidos recentes que a página já leu (evita uma consulta; vale o relógio de `agora`). Sem `inicial`, a primeira abertura consulta GET /admin/api/estado.
// Lê só a rota que já existe (/admin/api/estado; NENHUMA rota nova). Essa rota também lê as fichas, então não há consulta periódica aqui: lê ao abrir e no botão "Atualizar".
//
// PENDÊNCIA DE INTEGRAÇÃO (a casca é da fundação, casca-console.tsx, e este agente não a edita): para o painel valer em QUALQUER tela, a casca deve renderizar
//   <PainelUltimasAcoes /> como coluna lateral recolhível, em <div className="adm-casca__principal">, ao lado do <main>. Hoje ele é usado na Visão geral e na Atividade.

export type AcaoRecente = { origem?: string; id: string; tipo: string; status: string; erro?: string | null; criado_em?: unknown };
type Estado = { pedidosRecentes?: AcaoRecente[]; agora?: string | null };

const N = 5;

export function PainelUltimasAcoes({ inicial = null, agora = null, abertoInicial = false }: { inicial?: readonly AcaoRecente[] | null; agora?: string | null; abertoInicial?: boolean }) {
  const uid = useId();
  const [aberto, setAberto] = useState(abertoInicial);
  const [acoes, setAcoes] = useState<readonly AcaoRecente[] | null>(inicial);
  const [relogio, setRelogio] = useState<string | null>(agora);
  const [carregando, setCarregando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const jaLeu = useRef(inicial !== null);

  const ler = useCallback(async () => {
    setCarregando(true);
    setFalhou(false);
    try {
      const r = await fetch("/admin/api/estado", { cache: "no-store" });
      if (!r.ok) throw new Error("estado");
      const j = (await r.json()) as Estado;
      setAcoes(j.pedidosRecentes ?? []);
      setRelogio(j.agora ?? null);
      jaLeu.current = true;
    } catch {
      setFalhou(true);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    if (aberto && !jaLeu.current && document.visibilityState === "visible") void ler();
  }, [aberto, ler]);

  const ultimas = (acoes ?? []).slice(0, N);
  return (
    <section className="adm-ultimas" aria-labelledby={`${uid}-t`} data-regiao="ultimas-acoes" data-aberto={aberto ? "true" : "false"}>
      <h2 id={`${uid}-t`} className="adm-ultimas__titulo">
        <button type="button" className="adm-ultimas__alternar" aria-expanded={aberto} aria-controls={`${uid}-c`} onClick={() => setAberto(!aberto)}>
          Últimas ações
          <span aria-hidden="true">{aberto ? " ▾" : " ▸"}</span>
        </button>
      </h2>
      <div id={`${uid}-c`} hidden={!aberto}>
        {carregando && acoes === null && <Esqueleto linhas={3} colunas={2} rotulo="Carregando as últimas ações" />}
        {falhou && (
          <p role="alert" className="adm-aviso adm-aviso--erro">
            Não foi possível ler as ações agora.{" "}
            <button type="button" className="adm-botao adm-botao--secundario" onClick={() => void ler()}>
              Tentar de novo
            </button>
          </p>
        )}
        {acoes !== null && ultimas.length === 0 && !falhou && <p className="adm-ajuda">Nenhuma ação registrada ainda.</p>}
        {ultimas.length > 0 && (
          <ol className="adm-ultimas__lista">
            {ultimas.map((a) => (
              <li key={`${a.origem ?? "p"}-${a.id}`} data-status-acao={a.status}>
                <span className="adm-ultimas__tipo">{tipoDoPedido(a.tipo)}</span>
                <StatusDe tipo="acao" valor={a.status} />
                <span className="adm-ultimas__quando">{tempoRelativo(a.criado_em, relogio)}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="adm-ultimas__rodape">
          <button type="button" className="chip" onClick={() => void ler()} disabled={carregando}>
            Atualizar
          </button>{" "}
          <Link href="/admin/atividade">Ver todas em Atividade</Link>
        </p>
      </div>
    </section>
  );
}
