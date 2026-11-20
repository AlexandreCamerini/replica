import assert from "node:assert/strict";
import { test } from "node:test";
import { criarFilaLote, JANELA_MS, LIMITE_POR_JANELA, MARGEM_MS, minutosDeEnvioDaFila, segundosDeRetryAfter, type ItemLote, type RespostaEnvio, type Relogio } from "../admin/fila-lote.ts";
import { atalhoDaTecla, alvoEDigitacao, enterConfirma, proximaPendencia } from "../admin/revisao-atalhos.ts";
import { ACOES_DO_LOTE, corpoDaDecisao, ehTextoDeModelo, MODELOS_JUSTIFICATIVA, modeloPadrao } from "../admin/revisao-decisao.ts";
import { idsIguaisA, montarLote, validarSelecaoLote, type MetaPendencia } from "../admin/revisao-lote.ts";

// Relógio injetado: `esperar` só avança o tempo virtual (nada de setTimeout, nada de espera real).
function relogioFalso() {
  let t = 1_000_000;
  const esperas: number[] = [];
  const r: Relogio = {
    agora: () => t,
    esperar: async (ms) => {
      esperas.push(ms);
      t += ms;
    },
  };
  return { r, esperas, agora: () => t };
}

const itens = (n: number): ItemLote[] => Array.from({ length: n }, (_, i) => ({ id: `id-${i + 1}`, rotulo: `item ${i + 1}`, corpo: { n: i + 1 } }));

function janelaMaxima(instantes: number[]): number {
  let max = 0;
  for (let i = 0; i < instantes.length; i++) {
    const n = instantes.filter((x) => x >= instantes[i] && x < instantes[i] + JANELA_MS).length;
    max = Math.max(max, n);
  }
  return max;
}

test("fila: 45 itens saem 20 + 20 + 5, em ordem, nunca mais de 20 em 60 s e sem tomar 429", async () => {
  const { r, esperas, agora } = relogioFalso();
  const envios: { id: string; t: number }[] = [];
  const f = criarFilaLote({
    itens: itens(45),
    relogio: r,
    enviar: async (i) => {
      envios.push({ id: i.id, t: agora() });
      return { ok: true, id: `p-${i.id}`, novo: true };
    },
  });
  const e = await f.iniciar();
  assert.equal(e.situacao, "concluido");
  assert.equal(e.enviados, 45);
  assert.deepEqual(envios.map((x) => x.id), itens(45).map((x) => x.id), "ordem preservada");
  assert.ok(janelaMaxima(envios.map((x) => x.t)) <= LIMITE_POR_JANELA, "no máximo 20 por janela de 60 s");
  assert.equal(esperas.length, 2, "duas esperas: entre o 20º e o 21º, e entre o 40º e o 41º");
  for (const ms of esperas) assert.ok(ms >= JANELA_MS && ms <= JANELA_MS + MARGEM_MS, `espera de ${ms} ms`);
  assert.equal(envios[19].t, envios[0].t, "os 20 primeiros saem de imediato");
});

test("fila: 20 itens saem de uma vez, sem esperar", async () => {
  const { r, esperas } = relogioFalso();
  const f = criarFilaLote({ itens: itens(20), relogio: r, enviar: async (i) => ({ ok: true, id: i.id, novo: true }) });
  const e = await f.iniciar();
  assert.equal(e.enviados, 20);
  assert.equal(esperas.length, 0);
});

test("fila: o progresso é informado a cada passo (12 de 45 aparece)", async () => {
  const { r } = relogioFalso();
  const vistos: number[] = [];
  const f = criarFilaLote({ itens: itens(45), relogio: r, enviar: async (i) => ({ ok: true, id: i.id, novo: true }), aoMudar: (e) => vistos.push(e.enviados) });
  await f.iniciar();
  assert.ok(vistos.includes(12));
  assert.equal(vistos[vistos.length - 1], 45);
});

test("fila: 429 espera o Retry-After, repete o MESMO item e não conta como falha", async () => {
  const { r, esperas } = relogioFalso();
  const tentativas: string[] = [];
  let chamadas = 0;
  const f = criarFilaLote({
    itens: itens(4),
    relogio: r,
    enviar: async (i) => {
      chamadas++;
      tentativas.push(i.id);
      if (chamadas === 3) return { ok: false, status: 429, erro: "limite", retryAfterS: 30 };
      return { ok: true, id: i.id, novo: true };
    },
  });
  const e = await f.iniciar();
  assert.equal(e.situacao, "concluido");
  assert.deepEqual(tentativas, ["id-1", "id-2", "id-3", "id-3", "id-4"], "o item recusado volta a ser o próximo");
  assert.deepEqual(esperas, [30_000]);
  assert.equal(e.falhas.length, 0);
});

test("fila: 429 sem cabeçalho espera 60 s; 429 repetido demais para a fila sem perder nada", async () => {
  const { r, esperas } = relogioFalso();
  const f = criarFilaLote({ itens: itens(3), relogio: r, maxSeguidos429: 2, enviar: async () => ({ ok: false, status: 429, erro: "limite" }) });
  const e = await f.iniciar();
  assert.equal(e.situacao, "parado");
  assert.match(e.motivoParada ?? "", /excesso de ações/);
  assert.deepEqual(esperas, [60_000, 60_000]);
  assert.equal(e.enviados, 0);
  assert.equal(e.restantes, 3, "nada foi descartado");
});

test("fila: 'novo = false' (pedido já ativo) é sucesso idempotente, contado à parte", async () => {
  const { r } = relogioFalso();
  const f = criarFilaLote({ itens: itens(3), relogio: r, enviar: async (i) => ({ ok: true, id: i.id, novo: i.id !== "id-2" }) });
  const e = await f.iniciar();
  assert.equal(e.situacao, "concluido");
  assert.equal(e.enviados, 3);
  assert.equal(e.jaExistiam, 1);
});

test("fila: falha PARA, relata o item e retomar nunca reenvia o que já foi concluído", async () => {
  const { r } = relogioFalso();
  const chamadas: string[] = [];
  let falhaUmaVez = true;
  const f = criarFilaLote({
    itens: itens(6),
    relogio: r,
    enviar: async (i): Promise<RespostaEnvio> => {
      chamadas.push(i.id);
      if (i.id === "id-4" && falhaUmaVez) {
        falhaUmaVez = false;
        return { ok: false, status: 400, erro: "a justificativa é obrigatória" };
      }
      return { ok: true, id: i.id, novo: true };
    },
  });
  const e1 = await f.iniciar();
  assert.equal(e1.situacao, "falhou");
  assert.deepEqual(chamadas, ["id-1", "id-2", "id-3", "id-4"], "parou na falha");
  assert.equal(e1.enviados, 3);
  assert.equal(e1.restantes, 2);
  assert.deepEqual(e1.falhas.map((x) => ({ id: x.id, status: x.status })), [{ id: "id-4", status: 400 }]);

  const e2 = await f.retomar(true);
  assert.equal(e2.situacao, "concluido");
  assert.deepEqual(chamadas, ["id-1", "id-2", "id-3", "id-4", "id-4", "id-5", "id-6"], "só o 4 (falhou) e o resto; 1, 2 e 3 nunca voltam");
  assert.equal(e2.enviados, 6);
  assert.equal(e2.falhas.length, 0);
});

test("fila: retomar sem as que falharam as deixa de fora e as mantém relatadas", async () => {
  const { r } = relogioFalso();
  const chamadas: string[] = [];
  const f = criarFilaLote({
    itens: itens(4),
    relogio: r,
    enviar: async (i) => {
      chamadas.push(i.id);
      return i.id === "id-2" ? { ok: false, status: 500, erro: "x" } : { ok: true, id: i.id, novo: true };
    },
  });
  await f.iniciar();
  const e = await f.retomar(false);
  assert.deepEqual(chamadas, ["id-1", "id-2", "id-3", "id-4"]);
  assert.equal(e.enviados, 3);
  assert.equal(e.falhas.length, 1);
  assert.equal(e.situacao, "falhou");
});

test("fila: exceção inesperada no envio vira falha do item, não derruba a fila", async () => {
  const { r } = relogioFalso();
  const f = criarFilaLote({
    itens: itens(2),
    relogio: r,
    enviar: async () => {
      throw new Error("boom");
    },
  });
  const e = await f.iniciar();
  assert.equal(e.situacao, "falhou");
  assert.equal(e.falhas.length, 1);
});

test("fila: parar() interrompe depois do envio em curso e deixa o resto", async () => {
  const { r } = relogioFalso();
  const f: ReturnType<typeof criarFilaLote> = criarFilaLote({
    itens: itens(5),
    relogio: r,
    enviar: async (i) => {
      if (i.id === "id-2") f.parar();
      return { ok: true, id: i.id, novo: true };
    },
  });
  const e = await f.iniciar();
  assert.equal(e.situacao, "parado");
  assert.equal(e.enviados, 2);
  assert.equal(e.restantes, 3);
});

test("Retry-After: segundos inteiros limitados; ausente, data HTTP ou lixo = 60", () => {
  assert.equal(segundosDeRetryAfter("60"), 60);
  assert.equal(segundosDeRetryAfter("5"), 5);
  assert.equal(segundosDeRetryAfter("99999"), 300);
  assert.equal(segundosDeRetryAfter(null), 60);
  assert.equal(segundosDeRetryAfter("Wed, 21 Oct 2026 07:28:00 GMT"), 60);
  assert.equal(segundosDeRetryAfter("0"), 60);
  assert.equal(minutosDeEnvioDaFila(45), 2);
  assert.equal(minutosDeEnvioDaFila(20), 0);
});

// ---------------------------------------------------------------------------------------------------------------------- seleção e montagem do lote

const m = (id: string, classe = "vinculo_sapl", tipo = "mudanca", campo = "base_url"): MetaPendencia => ({ id, classe, tipo, campo, rotulo: `reg ${id}` });
const metaDe = (xs: MetaPendencia[]): Record<string, MetaPendencia> => Object.fromEntries(xs.map((x) => [x.id, x]));

test("lote: seleção homogênea passa; mista é recusada com o motivo escrito", () => {
  const meta = metaDe([m("a"), m("b"), m("c", "vinculo_sapl", "divergencia"), m("d", "vinculo_sapl", "mudanca", "status"), m("e", "cobertura")]);
  const ok = validarSelecaoLote(["a", "b"], meta);
  assert.deepEqual(ok, { ok: true, classe: "vinculo_sapl", tipo: "mudanca", campo: "base_url", total: 2 });
  const tipo = validarSelecaoLote(["a", "c"], meta);
  assert.ok(!tipo.ok && /tipos de pendência/.test(tipo.motivo) && tipo.discordantes.join() === "c");
  const campo = validarSelecaoLote(["a", "d"], meta);
  assert.ok(!campo.ok && /campos/.test(campo.motivo));
  const classe = validarSelecaoLote(["a", "e"], meta);
  assert.ok(!classe.ok && /tipos de revisão/.test(classe.motivo));
  assert.ok(!validarSelecaoLote([], meta).ok);
  assert.ok(!validarSelecaoLote(["a", "sumiu"], meta).ok);
});

test("lote: 'selecionar iguais' pega só mesma classe, tipo e campo, na ordem da lista", () => {
  const meta = metaDe([m("a"), m("b", "cobertura"), m("c"), m("d", "vinculo_sapl", "mudanca", "status"), m("e")]);
  assert.deepEqual(idsIguaisA("c", ["a", "b", "c", "d", "e"], meta), ["a", "c", "e"]);
  assert.deepEqual(idsIguaisA("zzz", ["a"], meta), []);
});

test("lote: um pedido por pendência, com autoria e justificativa replicadas, na ordem; 20 pendências homogêneas", () => {
  const xs = Array.from({ length: 20 }, (_, i) => m(`p${i}`));
  const meta = metaDe(xs);
  const r = montarLote({ ids: xs.map((x) => x.id), meta, acao: "aprovar", justificativa: "  Conferi a evidência.  ", aplicar: true, por: "Maria" });
  assert.ok(r.ok);
  assert.equal(r.itens.length, 20);
  assert.deepEqual(r.itens.map((i) => i.id), xs.map((x) => x.id));
  for (const [i, it] of r.itens.entries()) {
    assert.deepEqual(it.corpo, { pendencia_id: `p${i}`, acao: "aprovar", justificativa: "Conferi a evidência.", por: "Maria", aplicar: true });
  }
});

test("lote: recusa corrigir, justificativa vazia, aplicar em descartar e seleção mista", () => {
  const meta = metaDe([m("a"), m("b", "cobertura")]);
  const base = { ids: ["a"], meta, acao: "aprovar" as const, justificativa: "ok", aplicar: false, por: "Maria" };
  assert.ok(montarLote(base).ok);
  assert.ok(!montarLote({ ...base, acao: "corrigir" }).ok);
  assert.ok(!montarLote({ ...base, justificativa: "  " }).ok);
  assert.ok(!montarLote({ ...base, acao: "descartar", aplicar: true }).ok);
  assert.ok(!montarLote({ ...base, ids: ["a", "b"] }).ok);
  assert.ok(!montarLote({ ...base, por: "" }).ok);
  assert.deepEqual([...ACOES_DO_LOTE], ["aprovar", "descartar", "pedir_confirmacao"]);
});

test("decisão: corpo só leva aplicar com aprovar/corrigir e o valor quando há", () => {
  assert.deepEqual(corpoDaDecisao({ pendenciaId: "x", acao: "descartar", justificativa: " j ", aplicar: true }), { pendencia_id: "x", acao: "descartar", justificativa: "j" });
  assert.deepEqual(corpoDaDecisao({ pendenciaId: "x", acao: "corrigir", justificativa: "j", valor: " 2026-01-02 ", aplicar: true, por: "Ana" }), {
    pendencia_id: "x",
    acao: "corrigir",
    justificativa: "j",
    por: "Ana",
    valor: "2026-01-02",
    aplicar: true,
  });
});

test("decisão: toda ação tem modelo padrão e o texto de modelo é reconhecido como tal (editado, não)", () => {
  for (const acao of ["aprovar", "corrigir", "descartar", "pedir_confirmacao"] as const) {
    assert.ok(MODELOS_JUSTIFICATIVA[acao].length >= 1);
    assert.ok(ehTextoDeModelo(modeloPadrao(acao).texto));
  }
  assert.ok(ehTextoDeModelo(""));
  assert.ok(!ehTextoDeModelo("Conferi a evidência na fonte e o valor proposto confere. Também liguei para a câmara."));
});

// ---------------------------------------------------------------------------------------------------------------------- atalhos

const alvoPagina = { tagName: "BODY" };

test("atalhos: J/K navegam, A/C/D/P escolhem a ação, ? abre a ajuda (maiúscula ou minúscula)", () => {
  assert.deepEqual(atalhoDaTecla({ key: "j" }, alvoPagina), { tipo: "navegar", dir: 1 });
  assert.deepEqual(atalhoDaTecla({ key: "K" }, alvoPagina), { tipo: "navegar", dir: -1 });
  assert.deepEqual(atalhoDaTecla({ key: "a" }, alvoPagina), { tipo: "acao", acao: "aprovar" });
  assert.deepEqual(atalhoDaTecla({ key: "c" }, alvoPagina), { tipo: "acao", acao: "corrigir" });
  assert.deepEqual(atalhoDaTecla({ key: "D" }, alvoPagina), { tipo: "acao", acao: "descartar" });
  assert.deepEqual(atalhoDaTecla({ key: "p" }, alvoPagina), { tipo: "acao", acao: "pedir_confirmacao" });
  assert.deepEqual(atalhoDaTecla({ key: "?" }, alvoPagina), { tipo: "ajuda" });
  assert.equal(atalhoDaTecla({ key: "x" }, alvoPagina), null);
  assert.equal(atalhoDaTecla({ key: "Enter" }, alvoPagina), null);
  assert.equal(atalhoDaTecla({ key: "constructor" }, alvoPagina), null);
});

test("atalhos: não disparam com Ctrl/Meta/Alt nem com o foco em campo de texto, área de texto, lista ou contenteditable", () => {
  for (const mod of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) assert.equal(atalhoDaTecla({ key: "a", ...mod }, alvoPagina), null);
  for (const alvo of [{ tagName: "TEXTAREA" }, { tagName: "SELECT" }, { tagName: "INPUT", type: "text" }, { tagName: "INPUT" }, { tagName: "INPUT", type: "search" }, { tagName: "DIV", isContentEditable: true }]) {
    assert.equal(alvoEDigitacao(alvo), true, JSON.stringify(alvo));
    assert.equal(atalhoDaTecla({ key: "j" }, alvo), null);
  }
  for (const alvo of [{ tagName: "INPUT", type: "checkbox" }, { tagName: "BUTTON" }, { tagName: "A" }, { tagName: "INPUT", type: "radio" }]) assert.equal(atalhoDaTecla({ key: "j" }, alvo)?.tipo, "navegar", JSON.stringify(alvo));
});

test("atalhos: Enter confirma; Shift+Enter e composição não", () => {
  assert.equal(enterConfirma({ key: "Enter" }), true);
  assert.equal(enterConfirma({ key: "Enter", shiftKey: true }), false);
  assert.equal(enterConfirma({ key: "Enter", isComposing: true }), false);
  assert.equal(enterConfirma({ key: "Enter", ctrlKey: true }), false);
  assert.equal(enterConfirma({ key: "a" }), false);
});

test("próxima pendência: segue a ordem da lista e pula as decididas; sem atual, a primeira/última livre", () => {
  const ids = ["a", "b", "c", "d"];
  assert.equal(proximaPendencia(ids, "a", 1), "b");
  assert.equal(proximaPendencia(ids, "a", 1, new Set(["b", "c"])), "d");
  assert.equal(proximaPendencia(ids, "d", 1), null);
  assert.equal(proximaPendencia(ids, "b", -1), "a");
  assert.equal(proximaPendencia(ids, "a", -1), null);
  assert.equal(proximaPendencia(ids, null, 1), "a");
  assert.equal(proximaPendencia(ids, null, -1), "d");
  assert.equal(proximaPendencia(ids, null, 1, new Set(["a"])), "b");
  assert.equal(proximaPendencia(ids, "fora", 1), "a");
  assert.equal(proximaPendencia([], "a", 1), null);
});

test("critério de aceite: uma pendência pelo teclado em até 4 teclas (J, A, Enter, Enter) mais a justificativa, que o modelo já traz", () => {
  // J escolhe a pendência; A escolhe a ação e preenche o modelo; Enter (na justificativa) abre a confirmação; Enter (no botão) confirma
  const teclas = [{ key: "j" }, { key: "a" }, { key: "Enter" }, { key: "Enter" }];
  assert.ok(teclas.length <= 4);
  assert.equal(atalhoDaTecla(teclas[0], alvoPagina)?.tipo, "navegar");
  assert.equal(atalhoDaTecla(teclas[1], alvoPagina)?.tipo, "acao");
  assert.ok(modeloPadrao("aprovar").texto.trim().length > 0, "o modelo satisfaz a justificativa obrigatória");
  assert.ok(enterConfirma(teclas[2]) && enterConfirma(teclas[3]));
});

test("lote: o campo compara pelo prefixo (sem o valor pessoal de contato_mandato)", () => {
  const m = (id: string, campo: string): MetaPendencia => ({ id, classe: "contato_mandato", tipo: "mudanca", campo, rotulo: id });
  const meta = { a: m("a", "email:um@x.com"), b: m("b", "email:dois@x.com"), c: m("c", "telefone:123") };
  const ok = validarSelecaoLote(["a", "b"], meta);
  assert.ok(ok.ok && ok.campo === "email");
  const mistura = validarSelecaoLote(["a", "c"], meta);
  assert.ok(!mistura.ok);
  assert.ok(!mistura.motivo.includes("@x.com"));
  assert.deepEqual(idsIguaisA("a", ["a", "b", "c"], meta), ["a", "b"]);
});

test("lote: pendência com decisão já na fila ou em execução não entra, com o motivo escrito", () => {
  const m = (id: string, ativo: boolean): MetaPendencia => ({ id, classe: "cobertura", tipo: "mudanca", campo: "x", rotulo: id, pedidoAtivo: ativo });
  const meta = { a: m("a", false), b: m("b", true) };
  const v = validarSelecaoLote(["a", "b"], meta);
  assert.ok(!v.ok);
  assert.match(v.motivo, /já tem uma decisão na fila ou em execução/);
  assert.deepEqual(v.discordantes, ["b"]);
  assert.deepEqual(idsIguaisA("a", ["a", "b"], meta), ["a"]);
  const mont = montarLote({ ids: ["a", "b"], meta, acao: "aprovar", justificativa: "ok", aplicar: false, por: "Op" });
  assert.ok(!mont.ok);
});

test("fila: a janela é semeada com as ações recentes (relógio injetado) antes do primeiro envio", async () => {
  const { enviosDaJanela } = await import("../admin/fila-lote.ts");
  const { r, esperas } = relogioFalso();
  const agoraLocal = r.agora();
  const srv = "2026-11-20T12:00:00.000Z";
  const recentes = Array.from({ length: LIMITE_POR_JANELA }, (_, i) => ({ criado_em: new Date(Date.parse(srv) - 10_000 - i).toISOString() }));
  const velha = { criado_em: new Date(Date.parse(srv) - 10 * 60_000).toISOString() };
  const semente = enviosDaJanela([...recentes, velha, { criado_em: "lixo" }], srv, agoraLocal);
  assert.equal(semente.length, LIMITE_POR_JANELA);
  assert.deepEqual(enviosDaJanela(recentes, "lixo", agoraLocal), []);
  const enviados: string[] = [];
  const f = criarFilaLote({ itens: itens(1), enviar: async (i) => (enviados.push(i.id), { ok: true, id: i.id, novo: true }), relogio: r, enviosAnteriores: semente });
  await f.iniciar();
  assert.equal(esperas.length, 1, "esperou a janela antes de enviar");
  assert.ok(esperas[0] > 40_000 && esperas[0] <= JANELA_MS + MARGEM_MS);
  assert.deepEqual(enviados, ["id-1"]);
});
