import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Catalogo } from "../admin/catalogo.ts";
import { buscarMunicipios, coletoresDoEscopo, expandirAnos, montarColeta, nomeDoColetor, resumoDoEfeito, textoDeAnos, type EntradaColeta } from "../admin/coletar-agora.ts";
import { validarPedido } from "../admin/sql.ts";

const cat = JSON.parse(readFileSync(fileURLToPath(new URL("../admin/catalogo.json", import.meta.url)), "utf8")) as Catalogo;

const base: EntradaColeta = { escopo: "fonte", coletor: "tse.candidatos", modo: "recoletar", ufs: [], anoDe: "", anoAte: "", casas: "", municipios: [], escopoExtra: "", classe: "", territorio: null };

test("anos: intervalo vira lista; invertido, fora da faixa e acima de 20 anos são recusados", () => {
  assert.deepEqual(expandirAnos("2024", "2026"), { ok: true, anos: [2024, 2025, 2026] });
  assert.deepEqual(expandirAnos("", ""), { ok: true, anos: [] });
  assert.deepEqual(expandirAnos("2024", ""), { ok: true, anos: [2024] });
  assert.equal(expandirAnos("2026", "2024").ok, false);
  assert.equal(expandirAnos("1800", "1801").ok, false);
  assert.equal(expandirAnos("2000", "2026").ok, false);
  assert.equal(textoDeAnos([2024, 2025, 2026]), "2024–2026");
  assert.equal(textoDeAnos([2020, 2022, 2026]), "2020, 2022 e 2026");
});

test("município se busca por nome, sem acento e sem caixa; nunca por código", () => {
  const itens = [{ ibge: "3550308", name: "São Paulo" }, { ibge: "3550704", name: "São Carlos" }, { ibge: "3509502", name: "Campinas" }, { ibge: "3548500", name: "Santos" }];
  assert.deepEqual(buscarMunicipios(itens, "sao p").map((m) => m.ibge), ["3550308"]);
  assert.deepEqual(buscarMunicipios(itens, "SAO").map((m) => m.nome), ["São Paulo", "São Carlos"]);
  assert.deepEqual(buscarMunicipios(itens, "s"), [], "termo curto não busca");
  assert.deepEqual(buscarMunicipios(itens, "pinas").map((m) => m.nome), ["Campinas"], "contém também acha");
});

test("nome legível: mapa próprio quando o cadastro ainda não traz rótulo; o id nunca some", () => {
  assert.equal(nomeDoColetor({ id: "tse.candidatos", rotulo: "tse.candidatos" }), "TSE · candidatos");
  assert.equal(nomeDoColetor({ id: "tse.candidatos", rotulo: "TSE, candidatos" }), "TSE, candidatos");
  assert.equal(nomeDoColetor({ id: "novo.coletor", rotulo: "novo.coletor" }), "novo.coletor");
  for (const c of cat.coletores) assert.notEqual(nomeDoColetor(c), "", c.id);
});

test("tudo: rodada sem recorte, confirmação por escopo nacional; passa em validarPedido", () => {
  const r = montarColeta(cat, { ...base, escopo: "tudo", coletor: "ibge.places" });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.pedido.tipo, "rodada");
  assert.deepEqual(r.pedido.parametros, { coletor: "ibge.places", modo: "recoletar" });
  assert.ok(r.confirmacao, "nacional pede confirmação");
  assert.match(r.motivoConfirmacao ?? "", /nacional/);
  validarPedido(r.pedido.tipo, r.pedido.parametros);
});

test("município de coletor que não apaga: o recorte territorial dispensa a confirmação e o pedido passa em validarPedido", () => {
  const r = montarColeta(cat, { ...base, coletor: "sapl.camaras", municipios: [{ ibge: "3550308", nome: "São Paulo" }, { ibge: "3304557", nome: "Rio de Janeiro" }] });
  assert.ok(r.ok, r.ok ? "" : r.erro);
  if (!r.ok) return;
  assert.equal(r.confirmacao, null, "escopo municipal, sem política que apaga: envia direto");
  const v = validarPedido("rodada", r.pedido.parametros);
  assert.deepEqual((v.parametros.recorte as { ibges: string[] }).ibges, ["3304557", "3550308"]);
  assert.match(r.resumo, /^Coleta Câmaras Municipais \(SAPL\) · São Paulo e Rio de Janeiro; sem apagamento declarado de ausentes\.$/);
});

test("resumo em uma linha: coletor, UFs, anos e política de ausentes", () => {
  const r = montarColeta(cat, { ...base, coletor: "tse.candidatos", ufs: ["SP", "MG"], anoDe: "2024", anoAte: "2026" });
  assert.ok(r.ok, r.ok ? "" : r.erro);
  if (r.ok) assert.equal(r.resumo, "Coleta TSE · candidaturas e eleitos · SP e MG, 2024–2026; pode apagar ausentes.");
});

test("coletor que apaga ausentes pede confirmação mesmo com escopo estadual", () => {
  const r = montarColeta(cat, { ...base, coletor: "tse.candidatos", ufs: ["SP"], anoDe: "2024", anoAte: "2024" });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.ok(r.confirmacao);
  assert.match(r.motivoConfirmacao ?? "", /apaga/);
  assert.match(r.resumo, /pode apagar ausentes/);
  assert.ok(r.confirmacao!.avisos.some((a) => /apagar/.test(a)));
});

test("reprocessar (sem rede) não pede confirmação por 'apaga' nem por escopo nacional", () => {
  const r = montarColeta(cat, { ...base, escopo: "tudo", coletor: "camara.equipe", modo: "reprocessar" });
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.confirmacao, null);
});

test("este território: exige estado ou município e coletor que aceite; município escolhido vira ibges", () => {
  assert.equal(montarColeta(cat, { ...base, escopo: "territorio", coletor: "sapl.camaras" }).ok, false, "sem território");
  assert.equal(montarColeta(cat, { ...base, escopo: "territorio", coletor: "camara.equipe", ufs: ["SP"] }).ok, false, "coletor sem escopo territorial");
  const r = montarColeta(cat, { ...base, escopo: "territorio", coletor: "sapl.camaras", municipios: [{ ibge: "3550308", nome: "São Paulo" }] });
  assert.ok(r.ok, r.ok ? "" : r.erro);
  if (r.ok) {
    const v = validarPedido("rodada", r.pedido.parametros);
    assert.deepEqual((v.parametros.recorte as { ibges: string[] }).ibges, ["3550308"]);
    assert.match(r.resumo, /São Paulo/);
  }
});

test("só pendências: pedido de recoleta {classe, territorio} de UF ou município, sem confirmação; identidade e território ausente são recusados", () => {
  const uf = montarColeta(cat, { ...base, escopo: "pendencias", classe: "cobertura", territorio: { nivel: "uf", ibge: "35", nome: "São Paulo" } });
  assert.ok(uf.ok);
  if (uf.ok) {
    assert.deepEqual(uf.pedido, { tipo: "recoleta", parametros: { classe: "cobertura", territorio: { nivel: "uf", ibge: "35" } } });
    assert.equal(uf.confirmacao, null);
    validarPedido("recoleta", uf.pedido.parametros);
    assert.match(uf.resumo, /^Coleta de pendências · Cobertura, São Paulo;/);
  }
  const mun = montarColeta(cat, { ...base, escopo: "pendencias", classe: "vinculo_sapl", territorio: { nivel: "municipio", ibge: "3550308", nome: "São Paulo" } });
  assert.ok(mun.ok);
  if (mun.ok) validarPedido("recoleta", mun.pedido.parametros);
  assert.equal(montarColeta(cat, { ...base, escopo: "pendencias", classe: "identidade", territorio: { nivel: "uf", ibge: "35", nome: "x" } }).ok, false, "identidade não tem recoleta");
  assert.equal(montarColeta(cat, { ...base, escopo: "pendencias", classe: "cobertura", territorio: null }).ok, false);
  assert.equal(montarColeta(cat, { ...base, escopo: "pendencias", classe: "cobertura", territorio: { nivel: "municipio", ibge: "12", nome: "x" } }).ok, false, "município com ibge de 2 dígitos");
});

test("Tentar de novo: validarPedido é idempotente sobre os parâmetros já normalizados (rodada, repetir, recoleta, parecer)", () => {
  const casos: [string, unknown][] = [
    ["rodada", { coletor: "tse.candidatos", modo: "recoletar", recorte: { anos: [2026, 2024], ufs: ["SP", "MG"], extras: {} } }],
    ["rodada", { coletor: "sapl.camaras", recorte: { ibges: ["3550308"], extras: { escopo: "capitais" } } }],
    ["rodada", { repetir: "11111111-2222-4333-8444-555555555555", so_pendencias: true }],
    ["recoleta", { classe: "cobertura", territorio: { nivel: "uf", ibge: "35" } }],
    ["parecer", { pendencia_id: "11111111-2222-4333-8444-555555555555" }],
  ];
  for (const [tipo, p] of casos) {
    const uma = validarPedido(tipo, p);
    const duas = validarPedido(tipo, uma.parametros);
    assert.deepEqual(duas, uma, tipo);
  }
});

test("coletores do escopo: 'território' só oferece os que aceitam escopo territorial; a fonte do contexto filtra", () => {
  const t = coletoresDoEscopo(cat, "territorio");
  assert.ok(t.length > 0 && t.every((c) => c.recortes.includes("uf") || c.recortes.includes("ibge")));
  const doTse = coletoresDoEscopo(cat, "fonte", "tse");
  assert.ok(doTse.length > 0 && doTse.every((c) => c.fontes.includes("tse")));
  assert.equal(resumoDoEfeito(cat, { ...base, coletor: "" }), "Escolha um coletor para ver o efeito.");
});

test("campo escondido nunca entra no pedido: ano velho em 'território' ou de coletor que não aceita ano é ignorado", () => {
  // território: anos/casas/extra não são mostrados, mesmo com estado velho
  const terr = montarColeta(cat, { ...base, escopo: "territorio", coletor: "tse.candidatos", ufs: ["SP"], anoDe: "2024", anoAte: "2026", casas: "x", escopoExtra: "capitais" });
  assert.ok(terr.ok, terr.ok ? "" : terr.erro);
  if (terr.ok) {
    const rec = validarPedido("rodada", terr.pedido.parametros).parametros.recorte as { anos: number[]; casas: string[]; extras: object };
    assert.deepEqual(rec.anos, []);
    assert.deepEqual(rec.casas, []);
    assert.deepEqual(rec.extras, {});
    assert.ok(!/2024/.test(terr.resumo), "o resumo diz só o que será enviado");
  }
  // fonte: ano que o coletor atual não aceita (estado velho de outro coletor) não vira erro nem entra no pedido
  const velho = montarColeta(cat, { ...base, escopo: "fonte", coletor: "sapl.camaras", anoDe: "2024", anoAte: "2026", ufs: ["SP"], municipios: [{ ibge: "3550308", nome: "São Paulo" }] });
  assert.ok(velho.ok, velho.ok ? "" : velho.erro);
  if (velho.ok) {
    const rec = validarPedido("rodada", velho.pedido.parametros).parametros.recorte as { anos: number[]; ufs: string[]; ibges: string[] };
    assert.deepEqual(rec.anos, []);
    assert.deepEqual(rec.ufs, [], "sapl.camaras não aceita UF: o estado velho não vai");
    assert.deepEqual(rec.ibges, ["3550308"]);
    assert.ok(!/2024|SP/.test(velho.resumo.replace("São Paulo", "")), "resumo sem o que não vai");
  }
});

test("Tentar de novo: confirmação proporcional (nacional ou coletor que apaga ausentes confirmam; escopo restrito de coletor inofensivo envia direto)", async () => {
  const { confirmacaoDeTentarDeNovo, COLETORES_QUE_APAGAM } = await import("../admin/coletar-agora.ts");
  const cat = JSON.parse((await import("node:fs")).readFileSync(new URL("../admin/catalogo.json", import.meta.url), "utf8"));
  assert.equal(confirmacaoDeTentarDeNovo(cat, "parecer", { pendencia_id: "x" }), null);
  assert.equal(confirmacaoDeTentarDeNovo(cat, "recoleta", { classe: "cobertura", territorio: { ibge: "35", nivel: "uf" } }), null);
  assert.ok(confirmacaoDeTentarDeNovo(cat, "rodada", { repetir: "id", so_pendencias: false }), "repetição: escopo desconhecido, confirma");
  const apaga = COLETORES_QUE_APAGAM[0];
  const c = cat.coletores.find((x: { id: string }) => x.id === apaga);
  if (c) assert.ok(confirmacaoDeTentarDeNovo(cat, "rodada", { coletor: apaga, modo: "recoletar", recorte: { ufs: ["SP"], anos: [], casas: [], ibges: [], extras: {} } }), "coletor que apaga ausentes confirma");
  assert.ok(confirmacaoDeTentarDeNovo(cat, "rodada", { coletor: "nao.existe", modo: "recoletar" }), "fora do catálogo: confirma");
});
