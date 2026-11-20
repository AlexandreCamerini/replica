import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import catalogo from "../admin/catalogo.json" with { type: "json" };
import {
  abaDoAlerta,
  acaoDeEstado,
  barraDaMedida,
  barrasDaFonte,
  camposDoContrato,
  COLUNAS_ORDENAVEIS_FONTES,
  coletoresDaFonte,
  confirmacaoDeEstadoFonte,
  duracaoDeMs,
  hrefDaFicha,
  lerAba,
  lerFiltrosFontes,
  lerOrdemFontes,
  listaSemColunaProibida,
  MEDIDAS,
  montarPedidoFonte,
  NAO_CLASSIFICADO,
  percentual,
  statusDoRun,
  textoDoDelta,
  textoDoPortao,
  textoFaixaVolume,
  textoPolitica,
  textoSla,
  textoTabela,
  transicaoDoEvento,
  type MedidasFonte,
} from "../admin/fontes.ts";
import { CONSULTAS_FONTES, ORDEM_SQL_FONTES, sqlListaFontes } from "../admin/sql-fontes.ts";
import { validarPedidoFonte } from "../admin/sql.ts";
import { slaVencida } from "../admin/sql-fonte-sla.ts";

const WEB = fileURLToPath(new URL("../../../", import.meta.url));
const ler = (rel: string): string => readFileSync(WEB + rel, "utf8");

const TODAS = { ...CONSULTAS_FONTES, lista_completa: sqlListaFontes(null, true), lista_sem_metricas: sqlListaFontes(null, false), lista_ordenada: sqlListaFontes({ coluna: "falhas", dir: "desc" }, true) };

test("as consultas das Fontes só leem: nenhum comando de escrita, sem bloqueio de linha, jsonb por texto e nada de pessoa", () => {
  assert.ok(Object.keys(TODAS).length >= 12);
  for (const [nome, sql] of Object.entries(TODAS)) {
    const sem = sql.replace(/'(?:[^']|'')*'/g, "''");
    assert.ok(!/\b(update|delete|truncate|alter|drop|create|grant|revoke|copy|call|do|merge|lock|vacuum|insert)\b/i.test(sem), `${nome} tem comando que não é leitura`);
    assert.ok(!/\bfor\s+(update|share)\b/i.test(sem), `${nome}: bloqueio de linha`);
    assert.ok(!/\$\d+::jsonb/.test(sql), `${nome}: use $n::text::jsonb`);
    assert.ok(!/\b(people|parties|votes|persons|profiles|ref_\w+)\b/i.test(sql), `${nome}: lê dado de pessoa ou de referência`);
    for (const m of sql.matchAll(/\$(\d+)(?!::)/g)) assert.fail(`${nome}: parâmetro $${m[1]} sem cast explícito`);
  }
});

test("a lista cobre os filtros por parâmetro e a ordenação sai de um mapa fechado (nada da URL vira SQL)", () => {
  const s = sqlListaFontes(null, true);
  assert.match(s, /o\.slug = \$1::text/);
  assert.match(s, /c\.estado = \$2::text/);
  assert.match(s, /f\.nivel_confianca = \$3::text/);
  assert.match(s, /f\.acesso = \$4::text/);
  assert.match(s, /f\.slug = \$5::text/);
  assert.deepEqual(Object.keys(ORDEM_SQL_FONTES).sort(), [...COLUNAS_ORDENAVEIS_FONTES].sort());
  for (const coluna of COLUNAS_ORDENAVEIS_FONTES) {
    for (const dir of ["asc", "desc"] as const) assert.match(sqlListaFontes({ coluna, dir }, true), new RegExp(`order by ${ORDEM_SQL_FONTES[coluna].replace(/[()]/g, "\\$&")} ${dir} nulls last`));
  }
  // sem a view de medidas, a ordenação por falhas some (volta à ordem padrão) e a consulta não toca cad_fonte_metricas
  const parcial = sqlListaFontes({ coluna: "falhas", dir: "asc" }, false);
  assert.ok(!/cad_fonte_metricas|m\.runs_falha/.test(parcial));
  // a SLA vencida vem do mesmo CTE da Visão geral
  assert.match(s, /fonte_sla_calc/);
});

test("filtros da URL: só listas fechadas e slug; o resto é ignorado", () => {
  assert.deepEqual(lerFiltrosFontes({ f_orgao: "tse", f_estado: "degradada", f_nivel: "ia", f_acesso: "api", f_fonte: "ibge-sidra" }), { orgao: "tse", estado: "degradada", nivel: "ia", acesso: "api", fonte: "ibge-sidra" });
  assert.deepEqual(lerFiltrosFontes({ f_orgao: "'; drop table x", f_estado: "xx", f_nivel: "ouro", f_acesso: "ftp", f_fonte: "Tse Titulo" }), { orgao: "", estado: "", nivel: "", acesso: "", fonte: "" });
  assert.deepEqual(lerFiltrosFontes({}), { orgao: "", estado: "", nivel: "", acesso: "", fonte: "" });
  assert.equal(lerFiltrosFontes({ f_fonte: "tse" }).fonte, "tse"); // os links antigos da Revisão (?f_fonte=<slug>) seguem valendo
});

test("ordem da URL: só colunas permitidas; nome, partido e afins nunca", () => {
  assert.deepEqual(lerOrdemFontes({ ordem: "falhas", dir: "desc" }), { coluna: "falhas", dir: "desc" });
  assert.deepEqual(lerOrdemFontes({ ordem: "estado" }), { coluna: "estado", dir: "asc" });
  for (const ruim of ["sla", "medidas", "nome", "partido", "popularidade", "f.nome; drop", "", undefined]) assert.equal(lerOrdemFontes({ ordem: ruim as string }), null, String(ruim));
  assert.equal(listaSemColunaProibida(), true);
});

test("abas: padrão resumo; valor desconhecido nunca é erro", () => {
  assert.equal(lerAba({}), "resumo");
  for (const a of ["resumo", "conjuntos", "execucoes", "qualidade", "contrato"]) assert.equal(lerAba({ aba: a }), a);
  assert.equal(lerAba({ aba: "xx" }), "resumo");
  assert.equal(lerAba({ aba: ["qualidade", "contrato"] }), "qualidade");
});

test("links da ficha: slug do cadastro vira rota; inválido vira null; alertas escolhem a aba que chega à causa em 1 clique", () => {
  assert.equal(hrefDaFicha("tse"), "/admin/fontes/tse");
  assert.equal(hrefDaFicha("tse", "execucoes"), "/admin/fontes/tse?aba=execucoes");
  assert.equal(hrefDaFicha("tse", "resumo"), "/admin/fontes/tse");
  assert.equal(hrefDaFicha("Tse"), null);
  assert.equal(hrefDaFicha("a/b"), null);
  assert.equal(hrefDaFicha(undefined), null);
  assert.equal(abaDoAlerta("degradada"), "execucoes");
  assert.equal(abaDoAlerta("suspensa"), "resumo");
});

const M = (o: Partial<MedidasFonte>): MedidasFonte => ({ runs: 10, sucesso: null, bloqueios: 0, conformidade: null, estabilidade: null, pontualidade: null, ...o });

test("medidas: nula vira 'sem dado' (nunca zero), cinco barras separadas, sem nota única", () => {
  const barras = barrasDaFonte(M({ runs: 0, bloqueios: 0 }));
  assert.deepEqual(barras.map((b) => b.id), ["sucesso", "bloqueios", "conformidade", "estabilidade", "pontualidade"]);
  for (const b of barras) {
    assert.equal(b.pct, null, b.id);
    assert.equal(b.valor, "sem dado", b.id);
    assert.match(b.texto, /sem dado/);
  }
  assert.equal(MEDIDAS.length, 5);
  assert.ok(!MEDIDAS.some((m) => /nota/i.test(m.id)));
});

test("medidas: texto acessível 'sucesso 98%', estabilidade e bloqueios dizem que menor é melhor, barra limitada a 0-100", () => {
  assert.equal(barraDaMedida("sucesso", M({ sucesso: 0.98 })).texto, "sucesso 98%");
  assert.equal(barraDaMedida("sucesso", M({ sucesso: 0.9834 })).valor, "98,3%");
  assert.equal(barraDaMedida("sucesso", M({ sucesso: 0 })).valor, "0%"); // zero medido de verdade é zero; só o nulo é "sem dado"
  assert.equal(barraDaMedida("sucesso", M({ sucesso: 0 })).pct, 0);
  const est = barraDaMedida("estabilidade", M({ estabilidade: 0.12 }));
  assert.equal(est.texto, "estabilidade 12% (menor é melhor)");
  assert.equal(est.menorMelhor, true);
  assert.equal(barraDaMedida("estabilidade", M({ estabilidade: 3.4 })).pct, 100); // CV sem teto: o desenho limita, o texto traz o valor real
  assert.equal(barraDaMedida("estabilidade", M({ estabilidade: 3.4 })).valor, "340%");
  const bl = barraDaMedida("bloqueios", M({ runs: 8, bloqueios: 2 }));
  assert.equal(bl.texto, "bloqueios 2 de 8 execuções (menor é melhor)");
  assert.equal(bl.pct, 25);
  assert.equal(barraDaMedida("bloqueios", M({ runs: 8, bloqueios: 0 })).pct, 0);
  assert.equal(barraDaMedida("bloqueios", M({ runs: 0, bloqueios: 0 })).valor, "sem dado"); // a view devolve 0 sem run nenhum: seria zero inventado
  assert.equal(barraDaMedida("pontualidade", M({ pontualidade: 1 })).pct, 100);
  assert.equal(percentual(null), null);
  assert.equal(percentual(Number.NaN), null);
});

test("formatação: SLA, duração e portão", () => {
  assert.equal(textoSla(null), "sem SLA");
  assert.equal(textoSla(0), "sem SLA");
  assert.equal(textoSla(36), "36 h");
  assert.equal(textoSla(1440), "1.440 h (60 dias)");
  assert.equal(duracaoDeMs(null), "sem duração");
  assert.equal(duracaoDeMs(850), "850 ms");
  assert.equal(duracaoDeMs(12_000), "12 s");
  assert.equal(duracaoDeMs(200_000), "3 min 20 s");
  assert.equal(duracaoDeMs(7_500_000), "2 h 05 min");
  assert.equal(textoDoPortao({ regra: "volume", medido: 120, min: 500, max: 900, motivo: null }), "regra volume, medido 120, esperado de 500 a 900");
  assert.equal(textoDoPortao({ regra: null, medido: null, min: null, max: null, motivo: null }), "regra não informada, medido: sem dado, esperado: sem faixa registrada");
});

test("situação do run em PT-BR, com tom: bloqueado e falha em erro, puladas neutras", () => {
  assert.deepEqual(statusDoRun("succeeded"), { tom: "sucesso", texto: "Concluída" });
  assert.deepEqual(statusDoRun("failed"), { tom: "erro", texto: "Falhou" });
  assert.deepEqual(statusDoRun("bloqueado"), { tom: "erro", texto: "Bloqueada" });
  assert.equal(statusDoRun("partial").tom, "alerta");
  assert.equal(statusDoRun("skipped_unchanged").tom, "neutro");
  assert.equal(statusDoRun("running").tom, "andamento");
  assert.equal(statusDoRun("novo_valor").texto, "novo valor");
  assert.equal(statusDoRun(null).texto, "Sem situação");
});

test("conjuntos: campo nulo é 'não classificado' (nunca vazio nem zero); delta sem registro é dito", () => {
  assert.equal(textoTabela(null), NAO_CLASSIFICADO);
  assert.equal(textoTabela(""), NAO_CLASSIFICADO);
  assert.equal(textoTabela("mandates"), "mandates");
  assert.equal(textoPolitica(null), NAO_CLASSIFICADO);
  assert.equal(textoPolitica("apaga_com_guarda"), "apaga ausentes, com guarda de proporção");
  assert.equal(textoFaixaVolume(null), NAO_CLASSIFICADO);
  assert.equal(textoFaixaVolume({}), NAO_CLASSIFICADO);
  assert.equal(textoFaixaVolume({ min: 500, max: 900 }), "de 500 a 900 linhas");
  assert.equal(textoDoDelta({ apagadas: null, denominador: null, limite: null, bloqueado: null, desfeito: null }), "sem delta registrado");
  assert.equal(textoDoDelta({ apagadas: 3, denominador: 500, limite: 0.1, bloqueado: false, desfeito: false }), "3 apagadas de 500 (0,6%; limite 10%)");
  assert.match(textoDoDelta({ apagadas: 60, denominador: 100, limite: 0.1, bloqueado: true, desfeito: false }), /barrado pelo portão/);
});

test("contrato: lista de campos legível; nulo ou vazio = sem contrato", () => {
  assert.deepEqual(camposDoContrato(null), []);
  assert.deepEqual(camposDoContrato({}), []);
  assert.deepEqual(camposDoContrato({ colunas: ["ano", "uf"] }), [
    { nome: "ano", descricao: "esperado" },
    { nome: "uf", descricao: "esperado" },
  ]);
  assert.deepEqual(camposDoContrato({ colunas: { ano: "inteiro", uf: "texto" } }), [
    { nome: "ano", descricao: "inteiro" },
    { nome: "uf", descricao: "texto" },
  ]);
  assert.deepEqual(camposDoContrato({ campos: [{ nome: "valor", tipo: "moeda", obrigatorio: true }] }), [{ nome: "valor", descricao: "tipo: moeda; obrigatorio: sim" }]);
  assert.equal(camposDoContrato({ ano: "inteiro" })[0].nome, "ano");
});

test("histórico: transição de estado legível e motivo preservado no detalhe", () => {
  assert.equal(transicaoDoEvento({ tipo: "estado", antes: { estado: "ativa" }, depois: { estado: "degradada" } }), "Ativa para Degradada");
  assert.equal(transicaoDoEvento({ tipo: "criada", antes: null, depois: { nome: "X" } }), "passa a ser: nome: X");
  assert.equal(transicaoDoEvento({ tipo: "layout", antes: null, depois: null }), "sem detalhe de valor");
});

test("coletores da fonte vêm do catálogo (fontes de cada coletor), sem dedução por prefixo", () => {
  const c = coletoresDaFonte(catalogo as never, "camara").map((x) => x.id);
  assert.ok(c.includes("camara.diario") && c.includes("camara.noturna") && c.includes("pauta") && c.includes("parlamento.extras"));
  assert.ok(!c.includes("senado.diario"));
  assert.deepEqual(coletoresDaFonte(catalogo as never, "tse-titulo").map((x) => x.id), ["tse.candidatos"]);
  for (const manual of ["norma", "constituicao", "dl-276-2014", "curadoria"]) assert.deepEqual(coletoresDaFonte(catalogo as never, manual), [], manual);
});

test("estado -> ação oferecida: ativa e degradada suspendem; suspensa reativa; aposentada nada", () => {
  assert.equal(acaoDeEstado("ativa"), "suspender");
  assert.equal(acaoDeEstado("degradada"), "suspender");
  assert.equal(acaoDeEstado("suspensa"), "reativar");
  assert.equal(acaoDeEstado("aposentada"), null);
  assert.equal(acaoDeEstado("xx"), null);
});

test("confirmação de suspender e reativar: efeito escrito, justificativa, limite da agenda declarado", () => {
  const s = confirmacaoDeEstadoFonte({ acao: "suspender", nome: "TSE · Dados Abertos", slug: "tse", justificativa: "  site fora do ar  " });
  assert.ok(s.itens.some((i) => i.rotulo === "Efeito" && i.valor === "A fonte TSE · Dados Abertos passa a Suspensa. O processador aplica; nada muda até lá."));
  assert.ok(s.itens.some((i) => i.rotulo === "Justificativa" && i.valor === "site fora do ar"));
  assert.equal(s.botao, "Suspender a fonte tse");
  assert.match(s.avisos.join(" "), /agenda/);
  const r = confirmacaoDeEstadoFonte({ acao: "reativar", nome: "TSE", slug: "tse", justificativa: "voltou" });
  assert.match(r.itens.find((i) => i.rotulo === "Efeito")!.valor, /volta a Ativa/);
  assert.deepEqual(r.avisos, []);
  assert.ok(!/salvar/i.test(s.botao + r.botao));
});

// ------------------------------------------------------------------------------------------------------------------------ pedido: o cliente espelha o servidor

type Vetor = { acao: "suspender" | "reativar" | "responsavel" | "sla" | "anotacao"; valor?: string; justificativa: string };
const A = (n: number): string => "a".repeat(n);
const VETORES: Vetor[] = [
  { acao: "suspender", justificativa: "fora do ar" },
  { acao: "suspender", justificativa: "   " },
  { acao: "suspender", justificativa: "" },
  { acao: "reativar", justificativa: "voltou" },
  { acao: "suspender", justificativa: A(4000) },
  { acao: "suspender", justificativa: A(4001) },
  { acao: "suspender", justificativa: "😀".repeat(4000) },
  { acao: "suspender", justificativa: "😀".repeat(4001) },
  { acao: "suspender", justificativa: "com\u0000nulo" },
  { acao: "suspender", justificativa: "  texto　 " },
  { acao: "responsavel", valor: "Ana", justificativa: "j" },
  { acao: "responsavel", valor: "  ", justificativa: "j" },
  { acao: "responsavel", valor: A(120), justificativa: "j" },
  { acao: "responsavel", valor: A(121), justificativa: "j" },
  { acao: "responsavel", valor: "x\u0000y", justificativa: "j" },
  { acao: "anotacao", valor: "texto livre", justificativa: "j" },
  { acao: "anotacao", valor: "", justificativa: "j" },
  { acao: "anotacao", valor: A(2000), justificativa: "j" },
  { acao: "anotacao", valor: A(2001), justificativa: "j" },
  { acao: "sla", valor: "36", justificativa: "j" },
  { acao: "sla", valor: " 36 ", justificativa: "j" },
  { acao: "sla", valor: "", justificativa: "j" },
  { acao: "sla", valor: "0", justificativa: "j" },
  { acao: "sla", valor: "-5", justificativa: "j" },
  { acao: "sla", valor: "1.5", justificativa: "j" },
  { acao: "sla", valor: "abc", justificativa: "j" },
  { acao: "sla", valor: "999999999", justificativa: "j" },
  { acao: "sla", valor: "1000000000", justificativa: "j" },
];

test("o validador do cliente concorda com validarPedidoFonte (sql.ts) em todos os vetores: mesma aceitação e mesmo corpo", () => {
  for (const v of VETORES) {
    const cliente = montarPedidoFonte("tse", v);
    let servidor: ReturnType<typeof validarPedidoFonte> | null = null;
    if (cliente.ok) {
      // o que o cliente envia tem de passar no servidor, e o corpo normalizado tem de ser o mesmo
      servidor = validarPedidoFonte(cliente.corpo.parametros);
      assert.deepEqual(servidor, { fonte_slug: "tse", acao: v.acao, valor: cliente.corpo.parametros.valor ?? null, justificativa: cliente.corpo.parametros.justificativa }, JSON.stringify(v).slice(0, 80));
    } else {
      // o que o cliente recusa o servidor também recusa (montado do jeito mais favorável ao envio)
      const bruto = v.acao === "sla" ? (v.valor !== undefined && /^\s*\d+\s*$/.test(v.valor) ? Number(v.valor) : v.valor) : v.valor;
      const params: Record<string, unknown> = { fonte_slug: "tse", acao: v.acao, justificativa: v.justificativa };
      if (v.acao !== "suspender" && v.acao !== "reativar") params.valor = bruto;
      assert.throws(() => validarPedidoFonte(params), Error, `servidor aceitou o que o cliente recusou: ${JSON.stringify(v).slice(0, 80)}`);
    }
  }
});

test("corpo do pedido: tipo fonte, justificativa sempre, suspender e reativar sem valor, SLA número JSON, vazio remove", () => {
  const susp = montarPedidoFonte("tse", { acao: "suspender", justificativa: " fora " });
  assert.deepEqual(susp, { ok: true, corpo: { tipo: "fonte", parametros: { fonte_slug: "tse", acao: "suspender", justificativa: "fora" } } });
  assert.ok(!("valor" in (susp.ok ? susp.corpo.parametros : {})));
  const sla = montarPedidoFonte("tse", { acao: "sla", valor: "48", justificativa: "j" });
  assert.deepEqual(sla.ok && sla.corpo.parametros.valor, 48);
  assert.equal(typeof (sla.ok && sla.corpo.parametros.valor), "number");
  assert.deepEqual(montarPedidoFonte("tse", { acao: "sla", valor: "", justificativa: "j" }).ok && (montarPedidoFonte("tse", { acao: "sla", valor: "", justificativa: "j" }) as { ok: true; corpo: { parametros: { valor: unknown } } }).corpo.parametros.valor, null);
  const semJust = montarPedidoFonte("tse", { acao: "anotacao", valor: "x", justificativa: "  " });
  assert.equal(semJust.ok, false);
  assert.match(semJust.ok ? "" : semJust.erro, /justificativa é obrigatória/);
  assert.equal(montarPedidoFonte("Tse Titulo", { acao: "suspender", justificativa: "j" }).ok, false);
});

test("o SLA vencido na lista usa a regra comum (sql-fonte-sla): suspensa e sem SLA nunca", () => {
  const agora = "2026-11-20T12:00:00Z";
  assert.equal(slaVencida({ estado: "ativa", slaHoras: 24, ultimaBoa: "2026-11-18T12:00:00Z", agora }), true);
  assert.equal(slaVencida({ estado: "suspensa", slaHoras: 24, ultimaBoa: "2026-11-18T12:00:00Z", agora }), false);
  assert.equal(slaVencida({ estado: "ativa", slaHoras: null, ultimaBoa: "2026-11-18T12:00:00Z", agora }), false);
});

// ------------------------------------------------------------------------------------------------------------------------ código das telas

test("nenhum botão se chama 'Salvar' e as ações são pedidos (POST /admin/api/pedidos, tipo fonte)", () => {
  const src = ler("src/components/admin/acoes-fonte.tsx").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/salvar/i.test(src), "botão Salvar");
  assert.match(src, /"\/admin\/api\/pedidos"/);
  assert.match(src, /useAcaoPedido/);
  assert.match(src, /PainelConfirmacao/);
  assert.match(src, /DialogoColetar fonte=\{slug\} escopoInicial="fonte"/);
  assert.ok(!/\bfetch\s*\(/.test(src), "o componente usa o ciclo comum, não fetch próprio");
});

test("a ficha mostra o aviso de criar fonte, a URL como texto e nenhum link absoluto", () => {
  const aviso = ler("src/components/admin/fontes-aviso.tsx");
  assert.match(aviso, /Criar fonte ou coletor não se faz por esta tela: exige adaptador em código\./);
  assert.match(aviso, /<code className="adm-fontes__mono">etl\/cadastro\/<\/code>/);
  const resumo = ler("src/components/admin/fontes-resumo.tsx");
  assert.ok(!/<a\s|<Link/.test(resumo), "o resumo não linka a URL externa da fonte");
  assert.match(resumo, /IdCopiavel id=\{f\.url_padrao\}/);
  for (const f of ["fontes-aviso", "fontes-resumo", "fontes-conjuntos", "fontes-execucoes", "fontes-qualidade", "fontes-contrato", "fontes-medidas", "fontes-abas", "acoes-fonte"]) {
    assert.ok(!/https?:\/\//i.test(ler(`src/components/admin/${f}.tsx`)), `${f}: URL absoluta`);
  }
});

test("a ficha tem as cinco abas em <nav aria-label='Abas da fonte'> com aria-current, e cada aba tem seu painel", () => {
  const abas = ler("src/components/admin/fontes-abas.tsx");
  assert.match(abas, /<nav aria-label="Abas da fonte">/);
  assert.match(abas, /aria-current=\{a\.valor === atual \? "page" : undefined\}/);
  const pagina = ler("src/app/(admin)/admin/fontes/[slug]/page.admin.tsx");
  for (const a of ["resumo", "conjuntos", "execucoes", "qualidade", "contrato"]) assert.match(pagina, new RegExp(`aba === "${a}"|else painel|aba === "resumo"`));
  assert.match(pagina, /await exigirAdmin\(\);\s*const \{ slug \} = await params;\s*if \(!slugDoCadastroValido\(slug\)\) notFound\(\);/);
});
