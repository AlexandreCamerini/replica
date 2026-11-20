import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  arvoreDoArquivo,
  buscarColunas,
  compararFontes,
  dataIsoParaBr,
  filtrarTabelas,
  lerAba,
  lerBusca,
  lerFiltroRef,
  lerTabela,
  montarArvore,
  regrasComoTexto,
  rotuloAbaReferencias,
  rotuloRef,
  rotuloTipo,
  rotuloUnidade,
  semAcento,
  situacaoRef,
  TABELAS_REF,
  type LinhaColunaBanco,
  type TabelaDic,
} from "../admin/dicionario.ts";
import { DICIONARIO } from "../admin/dicionario-gerado.ts";
import { CONSULTAS_DICIONARIO } from "../admin/sql-dicionario.ts";

const DIR_TOML = new URL("../../../../etl/cadastro/dicionario/", import.meta.url);

// ------------------------------------------------------------------------------------------------------------------------------- consultas

test("as consultas do Dicionário só leem, com cast nos parâmetros, e não tocam dado de pessoa", () => {
  assert.equal(Object.keys(CONSULTAS_DICIONARIO).length, 5);
  for (const [nome, sql] of Object.entries(CONSULTAS_DICIONARIO)) {
    const sem = sql.replace(/'(?:[^']|'')*'/g, "''");
    assert.ok(!/\b(update|delete|truncate|alter|drop|create|grant|revoke|copy|call|do|merge|lock|vacuum|insert)\b/i.test(sem), `${nome} tem comando que não é leitura`);
    assert.ok(!/\bfor\s+(update|share)\b/i.test(sem), `${nome}: bloqueio de linha`);
    assert.ok(!/\$\d+::jsonb/.test(sql), `${nome}: use $n::text::jsonb`);
    assert.ok(!/\b(people|parties|votes|persons|profiles)\b/i.test(sql), `${nome}: lê dado de pessoa`);
    assert.ok(!/\bref_[a-z_]+\b/i.test(sem), `${nome}: o admin_central não lê ref_*; só a vista cad_referencias`);
    for (const m of sql.matchAll(/\$(\d+)(?!::)/g)) assert.fail(`${nome}: parâmetro $${m[1]} sem cast`);
  }
});

test("as referências saem só da vista cad_referencias, ordenadas com vencidas primeiro; filtros por parâmetros", () => {
  const s = CONSULTAS_DICIONARIO.SQL_DIC_REFERENCIAS;
  assert.match(s, /from cad_referencias\b/);
  assert.match(s, /order by vencida desc, valido_ate asc/);
  assert.match(s, /\$1::text/);
  assert.match(s, /\$2::text/);
  assert.match(CONSULTAS_DICIONARIO.SQL_DIC_ALERTAS, /where resolvido_em is null/);
  assert.match(CONSULTAS_DICIONARIO.SQL_DIC_COLUNAS, /from cad_colunas\b/);
  assert.match(CONSULTAS_DICIONARIO.SQL_DIC_CONJUNTOS, /from cad_conjuntos\b/);
});

// ------------------------------------------------------------------------------------------------------------------------------- as duas fontes de colunas

test("arquivo gerado, dicionário-fonte (TOML) e cad_colunas concordam em tabelas e colunas; o banco manda nos campos que tem", () => {
  const tomls = readdirSync(DIR_TOML).filter((f) => f.endsWith(".toml")).sort();
  assert.equal(DICIONARIO.length, tomls.length, "uma tabela do arquivo gerado por TOML");
  for (const f of tomls) {
    const txt = readFileSync(new URL(f, DIR_TOML), "utf8");
    const nome = /^tabela = "([a-z_][a-z0-9_]*)"/m.exec(txt)?.[1];
    assert.ok(nome, `${f}: sem tabela`);
    const t = DICIONARIO.find((x) => x.tabela === nome);
    assert.ok(t, `${nome}: ausente do arquivo gerado`);
    const nomes = [...txt.matchAll(/^nome = "([a-z_][a-z0-9_]*)"/gm)].map((m) => m[1]);
    assert.deepEqual(t.colunas.map((c) => c.nome), nomes, `${nome}: colunas do arquivo gerado diferem do TOML`);
  }
  // o seed projeta o TOML em cad_colunas; simulando a projeção (banco = TOML), não há divergência
  const banco: LinhaColunaBanco[] = DICIONARIO.flatMap((t) =>
    t.colunas.map((c, i) => ({ tabela: t.tabela, coluna: c.nome, ordem: i + 1, objeto: t.objeto, tipo_negocio: c.tipo, dominio: c.dominio, unidade: c.unidade, nulavel: c.nulavel, regra: c.regra, sensivel: c.sensivel, legivel_publico: false })),
  );
  const d = compararFontes(montarArvore(banco, DICIONARIO), arvoreDoArquivo(DICIONARIO));
  assert.deepEqual(d, { soNoBanco: [], soNoArquivo: [], campos: [] });
  assert.equal(banco.length, 846);
});

test("compararFontes aponta tabela, coluna e campo divergentes (o banco manda)", () => {
  const arquivo = arvoreDoArquivo(DICIONARIO);
  const t0 = arquivo[0]!;
  const banco: TabelaDic[] = [
    { ...t0, colunas: [{ ...t0.colunas[0]!, tipo: "texto_inventado" }, ...t0.colunas.slice(2), { ...t0.colunas[0]!, coluna: "so_no_banco" }] },
    { nome: "tabela_so_no_banco", objeto: "tabela", descricao: null, colunas: [] },
  ];
  const d = compararFontes(banco, arquivo);
  assert.ok(d.soNoBanco.includes("tabela_so_no_banco"));
  assert.ok(d.soNoBanco.includes(`${t0.nome}.so_no_banco`));
  assert.ok(d.soNoArquivo.includes(`${t0.nome}.${t0.colunas[1]!.coluna}`));
  assert.ok(d.soNoArquivo.includes(arquivo[1]!.nome));
  assert.ok(d.campos.includes(`${t0.nome}.${t0.colunas[0]!.coluna}: tipo`));
});

test("montarArvore: banco manda; descrição vem do arquivo; ordem das colunas pela ordem do banco; dominio em jsonb vira lista", () => {
  const linhas: LinhaColunaBanco[] = [
    { tabela: "b", coluna: "z", ordem: 2, objeto: "tabela", tipo_negocio: "texto", dominio: '["a","b"]', unidade: null, nulavel: true, regra: "r", sensivel: false, legivel_publico: true },
    { tabela: "b", coluna: "a", ordem: 1, objeto: "tabela", tipo_negocio: "moeda", dominio: null, unidade: "centavos_brl", nulavel: false, regra: "r", sensivel: true, legivel_publico: false },
    { tabela: "a", coluna: "x", ordem: 1, objeto: "visao", tipo_negocio: "texto", dominio: ["u"], unidade: null, nulavel: false, regra: "r", sensivel: false, legivel_publico: false },
  ];
  const arv = montarArvore(linhas, [{ tabela: "b", objeto: "tabela", descricao: "Descrição de b", colunas: [] }]);
  assert.deepEqual(arv.map((t) => t.nome), ["a", "b"]);
  assert.equal(arv[0]!.objeto, "visao");
  assert.equal(arv[0]!.descricao, null);
  assert.equal(arv[1]!.descricao, "Descrição de b");
  assert.deepEqual(arv[1]!.colunas.map((c) => c.coluna), ["a", "z"]);
  assert.deepEqual(arv[1]!.colunas[1]!.dominio, ["a", "b"]);
  assert.equal(arv[1]!.colunas[0]!.legivelPublico, false);
  assert.equal(arvoreDoArquivo(DICIONARIO)[0]!.colunas[0]!.legivelPublico, null, "sem o banco, a leitura pelo site é desconhecida");
});

test("a árvore mostra sensível e legível pelo site como dois campos, sem deduzir um do outro", () => {
  // o check de cad_colunas já impede (not (sensivel and legivel_publico)); aqui só garantimos que a tela mostra os dois campos e não deduz um do outro
  const arv = montarArvore([{ tabela: "t", coluna: "c", ordem: 1, objeto: "tabela", tipo_negocio: "texto", dominio: null, unidade: null, nulavel: false, regra: "r", sensivel: true, legivel_publico: false }], []);
  assert.equal(arv[0]!.colunas[0]!.sensivel, true);
  assert.equal(arv[0]!.colunas[0]!.legivelPublico, false);
});

// ------------------------------------------------------------------------------------------------------------------------------- busca

test("semAcento: minúsculas e sem marcas", () => {
  assert.equal(semAcento("Município_Câmara"), "municipio_camara");
});

test("buscarColunas: parcial, sem acento, sem caixa; mínimo de 2 caracteres; limite com total", () => {
  const arv = arvoreDoArquivo(DICIONARIO);
  assert.deepEqual(buscarColunas(arv, "a").itens, []);
  assert.equal(buscarColunas(arv, "a").curto, true);
  assert.equal(buscarColunas(arv, "   ").curto, false);
  const r = buscarColunas(arv, "PERSON_ID");
  assert.ok(r.total > 0);
  assert.ok(r.itens.every((i) => i.coluna.includes("person_id")));
  assert.equal(buscarColunas(arv, "person_id").total, r.total);
  const larga = buscarColunas(arv, "id", 5);
  assert.equal(larga.itens.length, 5);
  assert.ok(larga.total > 5);
  // ordenação estável tabela, coluna
  const lista = buscarColunas(arv, "id", 1000).itens.map((i) => `${i.tabela}.${i.coluna}`);
  assert.deepEqual(lista, [...lista].sort((a, b) => (a.split(".")[0] === b.split(".")[0] ? a.split(".")[1]!.localeCompare(b.split(".")[1]!) : a.split(".")[0]!.localeCompare(b.split(".")[0]!))));
  // acento na busca casa coluna sem acento
  const t: TabelaDic[] = [{ nome: "t", objeto: "tabela", descricao: null, colunas: [{ tabela: "t", coluna: "municipio_id", ordem: 1, tipo: "texto", dominio: null, unidade: null, nulavel: false, regra: "r", sensivel: false, legivelPublico: false }] }];
  assert.equal(buscarColunas(t, "Município").total, 1);
});

test("lerBusca, lerTabela, lerAba, filtrarTabelas: valores da URL só em formatos conhecidos", () => {
  assert.equal(lerBusca({ q: "  pessoa  " }), "pessoa");
  assert.equal(lerBusca({ q: "x".repeat(200) }).length, 60);
  assert.equal(lerBusca({}), "");
  assert.equal(lerTabela({ tabela: "people" }), "people");
  assert.equal(lerTabela({ tabela: "People" }), null);
  assert.equal(lerTabela({ tabela: "x; drop table y" }), null);
  assert.equal(lerTabela({ tabela: "a".repeat(64) }), null);
  assert.equal(lerAba({}), "colunas");
  assert.equal(lerAba({ aba: "referencias" }), "referencias");
  assert.equal(lerAba({ aba: "lixo" }), "colunas");
  const arv = arvoreDoArquivo(DICIONARIO);
  assert.equal(filtrarTabelas(arv, "").length, arv.length);
  assert.ok(filtrarTabelas(arv, "ACTIVITY").every((t) => t.nome.includes("activity")));
});

// ------------------------------------------------------------------------------------------------------------------------------- rótulos

test("rótulos de tipo e unidade em PT-BR; desconhecido aparece escrito; unidade nula some", () => {
  assert.equal(rotuloUnidade("centavos_brl"), "centavos de real");
  assert.equal(rotuloUnidade("percentual_0_100"), "percentual (0 a 100)");
  assert.equal(rotuloUnidade(null), null);
  assert.equal(rotuloUnidade("unidade_nova"), "Unidade nova");
  assert.equal(rotuloTipo("identificador_externo"), "Identificador externo");
  assert.equal(rotuloTipo("tipo_novo"), "Tipo novo");
  // todo tipo e unidade do dicionário gerado tem rótulo próprio (nada cai no texto genérico)
  for (const t of DICIONARIO) for (const c of t.colunas) {
    assert.notEqual(rotuloTipo(c.tipo), c.tipo, c.tipo);
    if (c.unidade) assert.ok(rotuloUnidade(c.unidade), c.unidade);
  }
});

test("regrasComoTexto: nulo/vazio = sem regra declarada; nunca inventa versão", () => {
  assert.equal(regrasComoTexto(null), null);
  assert.equal(regrasComoTexto({}), null);
  assert.equal(regrasComoTexto([]), null);
  assert.equal(regrasComoTexto(""), null);
  assert.match(regrasComoTexto({ versao: "v3", regras: ["a"] })!, /"versao": "v3"/);
  assert.match(regrasComoTexto('{"x":1}')!, /"x": 1/);
});

// ------------------------------------------------------------------------------------------------------------------------------- referências

test("situacaoRef: vencida (erro), vence em até 30 dias (alerta) e em dia (sucesso), sempre com texto", () => {
  assert.deepEqual(situacaoRef(-3), { chave: "vencida", tom: "erro", texto: "Vencida há 3 dias" });
  assert.equal(situacaoRef(-1).texto, "Vencida há 1 dia");
  assert.deepEqual(situacaoRef(0), { chave: "vence", tom: "alerta", texto: "Vence hoje" });
  assert.equal(situacaoRef(1).texto, "Vence em 1 dia");
  assert.deepEqual(situacaoRef(30), { chave: "vence", tom: "alerta", texto: "Vence em 30 dias" });
  assert.deepEqual(situacaoRef(31), { chave: "em_dia", tom: "sucesso", texto: "Em dia" });
});

test("filtros de referência: lista fechada (tabela e situação); o resto é ignorado", () => {
  assert.deepEqual(lerFiltroRef({ f_tabela: "ref_governo_uf", f_situacao: "vencida" }), { tabela: "ref_governo_uf", situacao: "vencida" });
  assert.deepEqual(lerFiltroRef({ f_tabela: "ref_x'; drop", f_situacao: "xx" }), { tabela: "", situacao: "" });
  assert.deepEqual(lerFiltroRef({}), { tabela: "", situacao: "" });
  assert.equal(TABELAS_REF.length, 7);
  for (const t of TABELAS_REF) assert.notEqual(rotuloRef(t), t);
});

test("datas puras do banco: texto ISO para dd/mm/aaaa, sem passar por fuso", () => {
  assert.equal(dataIsoParaBr("2026-11-20"), "20/11/2026");
  assert.equal(dataIsoParaBr(null), "sem data");
  assert.equal(dataIsoParaBr("lixo"), "sem data");
});

test("rótulo da aba Referências mostra as vencidas", () => {
  assert.equal(rotuloAbaReferencias(3), "Referências (3 vencidas)");
  assert.equal(rotuloAbaReferencias(1), "Referências (1 vencida)");
  assert.equal(rotuloAbaReferencias(0), "Referências");
  assert.equal(rotuloAbaReferencias(null), "Referências");
});
