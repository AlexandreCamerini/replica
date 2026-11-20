"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import catalogoJson from "../../lib/admin/catalogo.json";
import type { Catalogo } from "../../lib/admin/catalogo.ts";
import { confirmacaoDeTentarDeNovo } from "../../lib/admin/coletar-agora.ts";
import { BotaoPedido } from "./botao-pedido.tsx";

const CATALOGO = catalogoJson as Catalogo;

// Peças cliente da Atividade (a tabela em si é renderizada no servidor).

/**
 * "Tentar de novo": reenvia os PARÂMETROS GUARDADOS da ação (já normalizados; validarPedido é idempotente sobre eles) pelo mesmo endpoint da ação original.
 * Só é oferecido para ação idempotente (rodada, recoleta, parecer): a página decide com podeTentarDeNovo. Decisão NUNCA recebe este botão.
 */
export function BotaoTentarDeNovo({ tipo, parametros }: { tipo: "rodada" | "recoleta" | "parecer"; parametros: Record<string, unknown> }) {
  // confirmação proporcional (a mesma regra do "Coletar agora"): escopo nacional ou coletor que apaga ausentes confirmam; o resto envia direto
  const confirmacao = confirmacaoDeTentarDeNovo(CATALOGO, tipo, parametros);
  return <BotaoPedido rotulo="Tentar de novo" endpoint="/admin/api/pedidos" corpo={{ tipo, parametros }} confirmacao={confirmacao ?? undefined} />;
}

const INTERVALO_MS = 5000;

/** Atualiza a página (router.refresh: a tabela volta renderizada no servidor) a cada 5 s enquanto houver ação na fila ou em execução, e PARA com a aba oculta. Sem ação ativa, não faz nada. */
export function AtualizarEnquantoAtiva({ ativa }: { ativa: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!ativa) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const parar = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const iniciar = () => {
      parar();
      if (document.visibilityState !== "visible") return;
      timer = setInterval(() => router.refresh(), INTERVALO_MS);
    };
    const aoMudar = () => (document.visibilityState === "visible" ? iniciar() : parar());
    iniciar();
    document.addEventListener("visibilitychange", aoMudar);
    return () => {
      parar();
      document.removeEventListener("visibilitychange", aoMudar);
    };
  }, [ativa, router]);
  return ativa ? (
    <p className="adm-ajuda" data-atualizando="true">
      Há ações na fila ou em execução: a lista se atualiza sozinha enquanto esta aba estiver visível.
    </p>
  ) : null;
}
