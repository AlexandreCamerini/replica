// Fila de envio do lote de decisões (F5a, spec §0 e §3.4). Função pura de orquestração: o envio e o relógio são INJETADOS (nada de fetch, setTimeout nem Date aqui),
// então o teste roda sem rede e sem esperar de verdade. Quem fala com o servidor é o componente cliente (lote-revisao.tsx), que passa `enviar` e um `relogio` real.
//
// Regras (todas testadas em admin-revisao-lote.test.ts):
//  - Limite do servidor: 20 pedidos por admin por minuto (gatilho 0156). A fila envia até `limite` (20) por janela deslizante de 60 s (+ margem para o relógio do banco)
//    e espera o tempo certo antes de passar disso. Nunca depende de tomar 429 para se regular.
//  - 429 (outras ações do operador já gastaram o orçamento do minuto): espera o `Retry-After` (padrão 60 s), recoloca o MESMO item na frente e segue. Não conta como falha.
//    Depois de `maxSeguidos429` esperas seguidas sem nenhum envio passar, a fila para e diz isso (o servidor não está liberando).
//  - `novo = false` (já existe pedido igual na fila) é SUCESSO idempotente: a decisão está pedida; conta como enviada e é contada à parte (`jaExistiam`).
//  - Qualquer outra falha (validação, sessão, rede, 5xx) PARA a fila e relata o item. Nada é reenviado por conta própria. `retomar()` só reenvia o que não foi concluído:
//    o que já deu certo NUNCA volta a ser enviado (um pedido concluído não é mais "ativo", então reenviar criaria uma segunda decisão).
//  - A ordem de envio é a da lista recebida.

export const LIMITE_POR_JANELA = 20;
export const JANELA_MS = 60_000;
/** Folga sobre a janela: o contador do servidor usa o relógio do banco, não o do navegador. */
export const MARGEM_MS = 1500;
export const MAX_SEGUIDOS_429 = 5;
export const RETRY_AFTER_PADRAO_S = 60;
export const RETRY_AFTER_MAX_S = 300;

export type ItemLote = { id: string; rotulo: string; corpo: unknown };

export type RespostaEnvio = { ok: true; id: string; novo: boolean } | { ok: false; status: number | null; erro: string; retryAfterS?: number | null };

export type Enviar = (item: ItemLote) => Promise<RespostaEnvio>;

export type Relogio = {
  /** milissegundos (qualquer origem, desde que monotônica) */
  agora(): number;
  /** resolve depois de `ms`; resolve antes se `sinal` abortar */
  esperar(ms: number, sinal: AbortSignal): Promise<void>;
};

export type SituacaoLote = "ocioso" | "enviando" | "aguardando" | "parado" | "falhou" | "concluido";

export type FalhaItem = { id: string; rotulo: string; status: number | null; erro: string };

export type EstadoLote = {
  situacao: SituacaoLote;
  total: number;
  /** concluídos com sucesso (inclui os que já existiam) */
  enviados: number;
  /** dos enviados, quantos já existiam na fila (novo = false) */
  jaExistiam: number;
  /** ids dos concluídos, na ordem em que foram enviados */
  idsConcluidos: string[];
  /** ainda por enviar (não inclui falhas) */
  restantes: number;
  falhas: FalhaItem[];
  /** espera em curso: instante (do relógio injetado) em que volta a enviar, e o motivo */
  espera: { ate: number; motivo: "janela" | "limite_429" } | null;
  /** quando parou por 429 repetido */
  motivoParada: string | null;
};

export type OpcoesFila = {
  itens: readonly ItemLote[];
  enviar: Enviar;
  relogio: Relogio;
  limite?: number;
  janelaMs?: number;
  margemMs?: number;
  maxSeguidos429?: number;
  /** instantes (do relógio injetado) de ações do operador JÁ enviadas na janela corrente: semeiam a janela deslizante antes do primeiro envio */
  enviosAnteriores?: readonly number[];
  aoMudar?: (e: EstadoLote) => void;
};

/** Retry-After em segundos (inteiro), limitado a 1..300; ausente, inválido ou data HTTP: 60. */
export function segundosDeRetryAfter(valor: string | number | null | undefined): number {
  const n = typeof valor === "number" ? valor : typeof valor === "string" && /^\d{1,6}$/.test(valor.trim()) ? Number(valor.trim()) : NaN;
  if (!Number.isFinite(n) || n < 1) return RETRY_AFTER_PADRAO_S;
  return Math.min(Math.floor(n), RETRY_AFTER_MAX_S);
}

export function criarFilaLote(op: OpcoesFila) {
  const limite = op.limite ?? LIMITE_POR_JANELA;
  const janela = op.janelaMs ?? JANELA_MS;
  const margem = op.margemMs ?? MARGEM_MS;
  const max429 = op.maxSeguidos429 ?? MAX_SEGUIDOS_429;
  const ordem = op.itens.map((i) => i);
  const concluidos = new Map<string, { novo: boolean }>();
  const falhas = new Map<string, FalhaItem>();
  let fila: ItemLote[] = [...ordem];
  const envios: number[] = [...(op.enviosAnteriores ?? [])].filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
  let situacao: SituacaoLote = "ocioso";
  let espera: EstadoLote["espera"] = null;
  let motivoParada: string | null = null;
  let abortar: AbortController | null = null;
  let rodando: Promise<EstadoLote> | null = null;

  const estado = (): EstadoLote => ({
    situacao,
    total: ordem.length,
    enviados: concluidos.size,
    jaExistiam: [...concluidos.values()].filter((c) => !c.novo).length,
    idsConcluidos: [...concluidos.keys()],
    restantes: fila.length,
    falhas: [...falhas.values()],
    espera,
    motivoParada,
  });
  const avisar = () => op.aoMudar?.(estado());

  const dormir = async (ms: number, motivo: "janela" | "limite_429", sinal: AbortSignal) => {
    situacao = "aguardando";
    espera = { ate: op.relogio.agora() + ms, motivo };
    avisar();
    await op.relogio.esperar(ms, sinal);
    espera = null;
    if (!sinal.aborted) situacao = "enviando";
  };

  async function laco(sinal: AbortSignal): Promise<EstadoLote> {
    situacao = "enviando";
    motivoParada = null;
    let seguidos429 = 0;
    avisar();
    while (fila.length > 0) {
      if (sinal.aborted) break;
      const agora = op.relogio.agora();
      while (envios.length > 0 && agora - envios[0] >= janela + margem) envios.shift();
      if (envios.length >= limite) {
        await dormir(Math.max(1, envios[0] + janela + margem - agora), "janela", sinal);
        continue;
      }
      const item = fila[0];
      const quando = op.relogio.agora();
      let r: RespostaEnvio;
      try {
        r = await op.enviar(item);
      } catch {
        r = { ok: false, status: null, erro: "Falha inesperada ao enviar." };
      }
      if (r.ok) {
        envios.push(quando);
        concluidos.set(item.id, { novo: r.novo });
        falhas.delete(item.id);
        fila.shift();
        seguidos429 = 0;
        avisar();
        continue;
      }
      if (r.status === 429) {
        // o servidor recusou ESTE pedido (não gravou nada): mesmo item de novo, depois da espera
        seguidos429++;
        if (seguidos429 > max429) {
          motivoParada = "O servidor continua recusando por excesso de ações no minuto. Nada foi perdido: continue depois.";
          situacao = "parado";
          avisar();
          return estado();
        }
        await dormir(segundosDeRetryAfter(r.retryAfterS ?? null) * 1000, "limite_429", sinal);
        continue;
      }
      envios.push(quando); // pode ter gravado antes de falhar (5xx, rede): conta contra o minuto, por segurança
      falhas.set(item.id, { id: item.id, rotulo: item.rotulo, status: r.status, erro: r.erro });
      fila.shift();
      situacao = "falhou";
      avisar();
      return estado();
    }
    situacao = sinal.aborted && fila.length > 0 ? "parado" : falhas.size > 0 ? "falhou" : "concluido";
    avisar();
    return estado();
  }

  const executar = (): Promise<EstadoLote> => {
    if (rodando) return rodando;
    abortar = new AbortController();
    rodando = laco(abortar.signal).finally(() => {
      rodando = null;
    });
    return rodando;
  };

  return {
    estado,
    /** Começa (ou continua) o envio. Chamada repetida enquanto roda devolve a mesma promessa. */
    iniciar: executar,
    /** Pede para parar depois do envio em curso. O que já foi enviado fica enviado. */
    parar(): void {
      abortar?.abort();
    },
    /**
     * Recomeça do que não foi concluído, na ordem original. `incluirFalhas`: tenta de novo também os itens que falharam; senão eles ficam de fora (relatados).
     * Nunca reenvia item concluído.
     */
    retomar(incluirFalhas: boolean): Promise<EstadoLote> {
      if (rodando) return rodando;
      fila = ordem.filter((i) => !concluidos.has(i.id) && (incluirFalhas || !falhas.has(i.id)));
      if (incluirFalhas) falhas.clear();
      return executar();
    },
  };
}

export type AcaoRecenteDoServidor = { criado_em?: unknown };

/**
 * Instantes (no relógio do navegador) das ações recentes que contam contra o limite do minuto. `agoraServidor` é o relógio do banco (`agora` de /admin/api/estado) e
 * `agoraLocal` o do navegador: usa-se a IDADE de cada ação (servidor - criação), sem depender de os dois relógios baterem. O estado não diz quem fez cada ação:
 * por conservadorismo contam TODAS as ações da janela (decisão e coleta), como o gatilho do servidor conta por admin; contar a mais só atrasa o envio, nunca estoura o limite.
 * Dado ilegível é ignorado (a fila ainda se regula pelo 429).
 */
export function enviosDaJanela(acoes: readonly AcaoRecenteDoServidor[], agoraServidor: unknown, agoraLocal: number, janelaMs: number = JANELA_MS, margemMs: number = MARGEM_MS): number[] {
  const srv = typeof agoraServidor === "string" || agoraServidor instanceof Date ? new Date(agoraServidor).getTime() : NaN;
  if (!Number.isFinite(srv)) return [];
  const saida: number[] = [];
  for (const a of acoes) {
    const c = typeof a.criado_em === "string" || a.criado_em instanceof Date ? new Date(a.criado_em).getTime() : NaN;
    if (!Number.isFinite(c)) continue;
    const idade = srv - c;
    if (idade < 0 || idade >= janelaMs + margemMs) continue;
    saida.push(agoraLocal - idade);
  }
  return saida.sort((a, b) => a - b);
}

/** Quantos minutos o envio de `total` itens leva ALÉM do primeiro lote de `limite` (que sai de imediato). */
export const minutosDeEnvioDaFila = (total: number, limite: number = LIMITE_POR_JANELA): number => Math.max(0, Math.ceil(total / limite) - 1);
