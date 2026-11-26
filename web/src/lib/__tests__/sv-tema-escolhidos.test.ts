import assert from "node:assert/strict";
import { test } from "node:test";
import { leVotos, situacaoNoTema, type VotacaoDoTema } from "../../components/sv/tema-escolhidos-regra.ts";

// D331: o que a tela do tema mostra para cada pessoa marcada.
const v = (id: string, body: "camara" | "senado", dia: string): VotacaoDoTema => ({ id, body, occurredAt: `${dia}T18:00:00-03:00` });
const TEMA = [v("c1", "camara", "2026-10-01"), v("s1", "senado", "2026-10-05"), v("c2", "camara", "2026-10-09"), v("s2", "senado", "2026-09-01")];
const senadora = { office: "senador", status: "em_exercicio" };
const deputado = { office: "deputado_federal", status: "em_exercicio" };

test("quem vota na Casa aparece com os votos dela, do mais recente para o mais antigo, só nas votações da própria Casa", () => {
  const r = situacaoNoTema(senadora, TEMA, [{ eventId: "s2", voto: "sim" }, { eventId: "s1", voto: "nao" }, { eventId: "c1", voto: "sim" }]);
  assert.equal(r.tipo, "votou");
  if (r.tipo !== "votou") return;
  assert.deepEqual(r.votos.map((x) => [x.votacao.id, x.voto]), [["s1", "nao"], ["s2", "sim"]]); // o voto "c1" não é do Senado: fica de fora
  assert.equal(r.semRegistroEmOutras, false);
  assert.equal(r.casa, "senado");
});

test("voto que não é de votação deste tema não entra (a leitura por tema pode trazer votação de outro recorte)", () => {
  const r = situacaoNoTema(deputado, TEMA, [{ eventId: "c2", voto: "sim" }, { eventId: "c999", voto: "nao" }]);
  assert.equal(r.tipo, "votou");
  if (r.tipo !== "votou") return;
  assert.deepEqual(r.votos.map((x) => x.votacao.id), ["c2"]);
  assert.equal(r.semRegistroEmOutras, true); // há a votação c1 da Câmara sem voto registrado dele
});

test("deputado estadual, vereador, governador, prefeito e presidente não votam no Congresso: lacuna com esse nome, sem ler votos", () => {
  for (const office of ["deputado_estadual", "deputado_distrital", "vereador", "governador", "vice_governador", "prefeito", "vice_prefeito", "presidente", "vice_presidente"]) {
    const p = { office, status: "em_exercicio" };
    assert.deepEqual(situacaoNoTema(p, TEMA, null), { tipo: "lacuna", motivo: "nao_vota_no_congresso", casa: null }, office);
    assert.equal(leVotos(p, TEMA), false, office);
  }
});

test("o tema só tem votação da outra Casa: lacuna que diz isso, sem ler votos", () => {
  const soSenado = TEMA.filter((x) => x.body === "senado");
  assert.deepEqual(situacaoNoTema(deputado, soSenado, null), { tipo: "lacuna", motivo: "outra_casa", casa: "camara" });
  assert.equal(leVotos(deputado, soSenado), false);
  assert.equal(leVotos(senadora, soSenado), true);
});

test("eleito que ainda não tomou posse: lacuna própria, sem ler votos", () => {
  const eleito = { office: "senador", status: "eleito_aguardando_posse" };
  assert.deepEqual(situacaoNoTema(eleito, TEMA, []), { tipo: "lacuna", motivo: "aguarda_posse", casa: "senado" });
  assert.equal(leVotos(eleito, TEMA), false);
});

test("leitura que falhou não vira 'sem registro'", () => {
  assert.deepEqual(situacaoNoTema(senadora, TEMA, null), { tipo: "lacuna", motivo: "leitura_falhou", casa: "senado" });
});

test("leu e não há voto: sem registro; fora do exercício, diz que está fora", () => {
  assert.deepEqual(situacaoNoTema(senadora, TEMA, []), { tipo: "lacuna", motivo: "sem_registro", casa: "senado" });
  assert.deepEqual(situacaoNoTema({ office: "senador", status: "licenciado" }, TEMA, []), { tipo: "lacuna", motivo: "fora_do_exercicio", casa: "senado" });
  // licenciado que votou antes da licença continua aparecendo com os votos
  assert.equal(situacaoNoTema({ office: "senador", status: "licenciado" }, TEMA, [{ eventId: "s1", voto: "sim" }]).tipo, "votou");
});

test("pessoa sem cargo conhecido: lacuna, nunca erro", () => {
  assert.deepEqual(situacaoNoTema({ office: null, status: null }, TEMA, null), { tipo: "lacuna", motivo: "sem_cargo", casa: null });
  assert.equal(leVotos({ office: null, status: null }, TEMA), false);
});
