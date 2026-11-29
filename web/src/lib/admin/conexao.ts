// Falta de conexão no banco da central (SQLSTATE 53300, "too many connections"): erro de CONEXÃO, não de consulta.
// O Postgres recusa antes de executar qualquer comando, então repetir é seguro (nada foi gravado). Em 28 e 29/11/2026 uma rajada de requisições
// simultâneas do painel esgotou o limite do role `admin_central` e o login virou 404 / "o e-mail não chega". Aqui a recusa passageira ganha
// até duas novas tentativas curtas, em vez de derrubar o login; recusa persistente continua sendo erro (e continua fechando a central).

const SEM_CONEXAO = "53300";

export function semConexaoDisponivel(e: unknown): boolean {
  return !!e && typeof e === "object" && "code" in e && (e as { code: unknown }).code === SEM_CONEXAO;
}

/** Repete `fn` só quando a falha é 53300; qualquer outro erro sobe na hora. `esperasMs` = pausa antes de cada nova tentativa. */
export async function comNovaTentativa<T>(fn: () => Promise<T>, esperasMs: readonly number[] = [300, 900], pausa: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!semConexaoDisponivel(e) || i >= esperasMs.length) throw e;
      await pausa(Math.round(esperasMs[i]! * (0.5 + Math.random()))); // jitter: instâncias que falharam juntas não voltam juntas
    }
  }
}
