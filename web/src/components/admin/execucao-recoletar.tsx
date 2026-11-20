"use client";

import Link from "next/link";
import { ResultadoPedido } from "./resultado-pedido.tsx";
import { useAcaoPedido } from "./use-acao-pedido.ts";

/**
 * "Coletar de novo" e "Só pendências" de uma execução pedida (adm_rodadas). SEM diálogo de confirmação (spec §3.3): repetir é idempotente (o pedido leva `repetir` e a chave de idempotência
 * já recusa um igual na fila; o que o coletor apaga passa pelo portão de carga). Grava só o pedido (POST /admin/api/pedidos); o processador consome. O resultado linka para a Atividade.
 */
export function AcoesRecoletar({ rodadaId }: { rodadaId: string }) {
  const { executar, emVoo, resposta, acomp, refMensagem } = useAcaoPedido();
  const pedir = (soPendencias: boolean) => void executar("/admin/api/pedidos", { tipo: "rodada", parametros: { repetir: rodadaId, so_pendencias: soPendencias } });
  return (
    <div className="adm-exec__acoes" data-acoes="recoletar">
      <div className="adm-acoes">
        <button type="button" className="adm-botao" onClick={() => pedir(false)} disabled={emVoo} aria-busy={emVoo} data-acao="coletar-de-novo">
          {emVoo ? "Enviando…" : "Coletar de novo"}
        </button>
        <button type="button" className="adm-botao adm-botao--secundario" onClick={() => pedir(true)} disabled={emVoo} data-acao="so-pendencias">
          Só pendências
        </button>
      </div>
      <p className="adm-ajuda">Repete a execução com o mesmo escopo, sem pedir confirmação: o pedido é idempotente e nada é coletado por esta tela, o processador consome a ação.</p>
      <ResultadoPedido r={resposta} acomp={acomp} refMensagem={refMensagem} />
      {resposta?.ok === true && (
        <p>
          <Link href="/admin/atividade" className="chip">
            Ver na Atividade
          </Link>
        </p>
      )}
    </div>
  );
}
