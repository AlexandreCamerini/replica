// Tempo mínimo de resposta das ações de entrada (achado A3): a resposta é neutra, mas a latência não podia ser: só para admin há envio de e-mail. Módulo PURO, com relógio injetável.
// Limite de ritmo (D335): por e-mail, no banco (6 envios por e-mail e 3 por origem por hora, 5 tentativas por código, migrações 0157 e 0159; a passkey dispensa limite de tentativas: cada uma exige desafio novo e assinatura, 0161). Por origem (hash do IP) há, no banco, desde o M12 (0159); por IP bruto, o firewall da Vercel.

export type Relogio = { agora: () => number; dormir: (ms: number) => Promise<void> };
export const RELOGIO_REAL: Relogio = { agora: () => Date.now(), dormir: (ms) => new Promise((r) => setTimeout(r, ms)) };
export const PISO_ENTRADA_MS = 1500;

/** Roda `trabalho` e só devolve (ou lança) depois de `piso` ms desde o início. Se o trabalho passar do piso, devolve quando ele termina. */
export async function completarAte<T>(piso: number, trabalho: () => Promise<T>, r: Relogio = RELOGIO_REAL): Promise<T> {
  const t0 = r.agora();
  try {
    return await trabalho();
  } finally {
    const falta = piso - (r.agora() - t0);
    if (falta > 0) await r.dormir(falta);
  }
}

/**
 * Responde NO piso, sempre, e deixa o trabalho continuar: `pendente` é a promessa dele (nunca rejeita), para o chamador entregar a `after()` do Next e a função não ser congelada antes de o
 * provedor responder. Assim a latência da resposta não depende de o trabalho ter ido ao provedor ou não, mesmo quando o provedor demora mais que o piso.
 */
export async function responderNoPiso(piso: number, trabalho: () => Promise<void>, r: Relogio = RELOGIO_REAL): Promise<{ pendente: Promise<void> }> {
  const pendente = Promise.resolve()
    .then(trabalho)
    .catch(() => undefined);
  await r.dormir(piso);
  return { pendente };
}
