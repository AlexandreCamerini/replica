// Casca e TabelaConsole (F5a): lógica pura da navegação, do indicador do processador, do mapa de status e do estado da tabela na URL.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SECOES, secaoDe, trilhaDe } from "../admin/navegacao-console.ts";
import { detalheDoProcessador, estadoDoProcessador, TEXTO_PROCESSADOR, TOM_PROCESSADOR } from "../admin/processador-tela.ts";
import { statusDe } from "../admin/status-tela.ts";
import { colunaProibida, lerCursor, lerDensidade, lerFiltros, lerOrdem, montarHref, proximaDirecao } from "../admin/tabela-url.ts";

test("navegação: sete seções, na ordem da spec, com href único", () => {
  assert.deepEqual(
    SECOES.map((s) => s.rotulo),
    ["Visão geral", "Fontes", "Execuções", "Revisão", "Registros", "Dicionário", "Atividade"],
  );
  assert.equal(new Set(SECOES.map((s) => s.href)).size, 7);
  assert.equal(SECOES[0].href, "/admin");
  assert.equal(secaoDe("fontes").href, "/admin/fontes");
});

test("trilha: sem migalhas vira só a seção; com migalhas, as do chamador", () => {
  assert.deepEqual(trilhaDe("execucoes"), [{ rotulo: "Execuções" }]);
  const m = [{ rotulo: "Execuções", href: "/admin/execucoes" }, { rotulo: "Execução x" }];
  assert.deepEqual(trilhaDe("execucoes", m), m);
});

test("processador: parado vem de executor.parado; ocupado com fila ou execução; sem leitura nunca inventa estado", () => {
  assert.equal(estadoDoProcessador(null), "sem_leitura");
  assert.equal(estadoDoProcessador({ parado: true, naFila: 0, emExecucao: 0 }), "parado");
  assert.equal(estadoDoProcessador({ parado: false, naFila: 2, emExecucao: 0 }), "ocupado");
  assert.equal(estadoDoProcessador({ parado: false, naFila: 0, emExecucao: 1 }), "ocupado");
  assert.equal(estadoDoProcessador({ parado: false, naFila: 0, emExecucao: 0 }), "em_dia");
  assert.equal(TEXTO_PROCESSADOR.em_dia, "em dia");
  assert.equal(TOM_PROCESSADOR.parado, "erro");
  assert.match(detalheDoProcessador({ parado: false, naFila: 1, emExecucao: 1 }), /1 ação na fila, 1 em execução/);
  assert.match(detalheDoProcessador({ parado: true, naFila: 1, emExecucao: 0, motivoParado: "ação na fila há mais de 60 s" }), /ação na fila há mais de 60 s/);
});

test("status: valor de enum vira tom e texto; desconhecido degrada sem sublinhado", () => {
  assert.deepEqual(statusDe("acao", "em_execucao"), { tom: "andamento", texto: "Executando" });
  assert.deepEqual(statusDe("execucao", "bloqueado"), { tom: "erro", texto: "Bloqueada" });
  assert.deepEqual(statusDe("fonte", "degradada"), { tom: "alerta", texto: "Degradada" });
  assert.deepEqual(statusDe("execucao", "novo_estado"), { tom: "neutro", texto: "Novo estado" });
  assert.equal(statusDe("acao", null).texto, "Sem estado");
});

test("URL da tabela: ordem só em coluna permitida; direção; densidade; filtros; cursor", () => {
  assert.deepEqual(lerOrdem({ ordem: "inicio", dir: "desc" }, ["inicio", "fim"]), { coluna: "inicio", dir: "desc" });
  assert.deepEqual(lerOrdem({ ordem: "inicio" }, ["inicio"]), { coluna: "inicio", dir: "asc" });
  assert.equal(lerOrdem({ ordem: "drop table" }, ["inicio"]), null);
  assert.equal(lerOrdem({ ordem: "nome" }, ["nome"]), null, "nome nunca ordena");
  assert.equal(proximaDirecao(null, "a"), "asc");
  assert.equal(proximaDirecao({ coluna: "a", dir: "asc" }, "a"), "desc");
  assert.equal(proximaDirecao({ coluna: "a", dir: "desc" }, "a"), "asc");
  assert.equal(lerDensidade({}), "compacta");
  assert.equal(lerDensidade({ dens: "confortavel" }), "confortavel");
  assert.equal(lerDensidade({ dens: "xx" }), "compacta");
  assert.deepEqual(lerFiltros({ f_estado: " ativa ", f_nome: "joao", f_outro: "x" }, ["estado", "nome"]), { estado: "ativa" });
  assert.equal(lerCursor({ cursor: "abc" }), "abc");
  assert.equal(lerCursor({}), null);
});

test("URL da tabela: montarHref preserva o resto, remove vazios e volta à primeira página quando algo muda", () => {
  assert.equal(montarHref("/admin/execucoes", {}), "/admin/execucoes");
  assert.equal(montarHref("/admin/execucoes", { f_estado: "ativa", cursor: "c1", dens: "confortavel" }, { ordem: "inicio", dir: "asc" }), "/admin/execucoes?f_estado=ativa&dens=confortavel&ordem=inicio&dir=asc");
  assert.equal(montarHref("/x", { cursor: "c1", dens: "compacta" }, { cursor: "c2" }), "/x?dens=compacta&cursor=c2", "mudar só o cursor mantém a página pedida");
  assert.equal(montarHref("/x", { f_estado: "a", ordem: "i" }, { f_estado: null }), "/x?ordem=i");
  assert.equal(montarHref("/x", { a: ["1", "2"] }), "/x?a=1&a=2");
});

test("colunas proibidas: nome, partido, pessoa e popularidade não ordenam nem filtram", () => {
  for (const c of ["nome", "partido", "sigla_partido", "pessoa", "politico", "popularidade", "nome_parlamentar"]) assert.equal(colunaProibida(c), true, c);
  for (const c of ["fonte", "coletor", "vencimento", "tipo", "uf"]) assert.equal(colunaProibida(c), false, c);
});
