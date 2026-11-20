import assert from "node:assert/strict";
import { test } from "node:test";
import { tipoDoCampo, validarValor } from "../admin/validar-valor.ts";

const ok = (tipo: Parameters<typeof validarValor>[0], entrada: string): string => {
  const r = validarValor(tipo, entrada);
  assert.ok(r.ok, `${tipo} "${entrada}" devia valer: ${r.ok ? "" : r.erro}`);
  return r.valor;
};
const recusa = (tipo: Parameters<typeof validarValor>[0], entrada: string): string => {
  const r = validarValor(tipo, entrada);
  assert.ok(!r.ok, `${tipo} "${entrada}" devia ser recusado`);
  return r.erro;
};

test("data: aceita DD/MM/AAAA e AAAA-MM-DD, normaliza para ISO, recusa o que não existe", () => {
  assert.equal(ok("data", "05/03/2026"), "2026-03-05");
  assert.equal(ok("data", "2026-03-05"), "2026-03-05");
  assert.equal(ok("data", "29/02/2024"), "2024-02-29");
  recusa("data", "29/02/2026");
  recusa("data", "31/04/2026");
  recusa("data", "2026-13-01");
  recusa("data", "ontem");
  recusa("data", "05/03/26");
  recusa("data", "01/01/1800");
});

test("moeda: pt-BR com vírgula, ponto decimal curto, milhar; sem negativo nem ambiguidade", () => {
  assert.equal(ok("moeda", "R$ 1.234,56"), "1234.56");
  assert.equal(ok("moeda", "1234,5"), "1234.50");
  assert.equal(ok("moeda", "1234.56"), "1234.56");
  assert.equal(ok("moeda", "1.234"), "1234.00");
  assert.equal(ok("moeda", "1.234.567"), "1234567.00");
  assert.equal(ok("moeda", "0,99"), "0.99");
  assert.equal(ok("moeda", "10"), "10.00");
  recusa("moeda", "-5");
  recusa("moeda", "1,234,56");
  recusa("moeda", "12,345");
  recusa("moeda", "1.23.4");
  recusa("moeda", "abc");
  recusa("moeda", "R$");
});

test("UF: sigla existente, em maiúsculas", () => {
  assert.equal(ok("uf", "sp"), "SP");
  assert.equal(ok("uf", " MG "), "MG");
  recusa("uf", "XX");
  recusa("uf", "São Paulo");
});

test("URL: só http e https, sem espaço, com endereço", () => {
  assert.equal(ok("url", "https://camara.example.gov.br/pagina?a=1"), "https://camara.example.gov.br/pagina?a=1");
  ok("url", "http://x.example");
  recusa("url", "javascript:alert(1)");
  recusa("url", "ftp://x.example/a");
  recusa("url", "camara.example.gov.br");
  recusa("url", "https://x .example");
  recusa("url", "https://");
});

test("texto e vazio", () => {
  assert.equal(ok("texto", "  algo  "), "algo");
  assert.match(recusa("texto", "   "), /exige o valor/);
  assert.match(recusa("texto", "x".repeat(4001)), /4000/);
});

test("tipoDoCampo infere pelo nome", () => {
  assert.equal(tipoDoCampo("base_url"), "url");
  assert.equal(tipoDoCampo("evidence_url"), "url");
  assert.equal(tipoDoCampo("uf"), "uf");
  assert.equal(tipoDoCampo("data_posse"), "data");
  assert.equal(tipoDoCampo("valor_subsidio"), "moeda");
  assert.equal(tipoDoCampo("status"), "texto");
});
