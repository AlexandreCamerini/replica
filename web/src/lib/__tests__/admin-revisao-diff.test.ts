import assert from "node:assert/strict";
import { test } from "node:test";
import { diffCaracteres, diffTexto, haDiferenca, ladoProposto, ladoVigente, type Trecho } from "../admin/diff-texto.ts";

const juntar = (t: readonly Trecho[]): string => t.map((x) => x.texto).join("");

test("diff: valores iguais não têm diferença", () => {
  assert.deepEqual(diffTexto("abc", "abc"), [{ tipo: "igual", texto: "abc" }]);
  assert.deepEqual(diffTexto("", ""), []);
  assert.equal(haDiferenca(diffTexto("x", "x")), false);
});

test("diff: invariantes (igual+removido = vigente; igual+adicionado = proposto) em vários casos", () => {
  const casos: [string, string][] = [
    ["12/03/2026", "12/04/2026"],
    ["Câmara Municipal de Adamantina", "Câmara Municipal de Adamantina (SP)"],
    ["", "novo"],
    ["velho", ""],
    ["a b c d e", "a x c y e"],
    ["https://x.example/a", "https://y.example/a"],
    ["João da Silva", "Maria Souza"],
    ["ação 😀", "ação 😁"],
  ];
  for (const [a, b] of casos) {
    const d = diffTexto(a, b);
    assert.equal(juntar(ladoVigente(d)), a, `vigente de ${a} -> ${b}`);
    assert.equal(juntar(ladoProposto(d)), b, `proposto de ${a} -> ${b}`);
    const c = diffCaracteres(a, b);
    assert.equal(juntar(ladoVigente(c)), a);
    assert.equal(juntar(ladoProposto(c)), b);
  }
});

test("diff: uma data com um dígito trocado destaca só o dígito (refino por caracteres)", () => {
  const d = diffTexto("12/03/2026", "12/04/2026");
  assert.deepEqual(d.filter((t) => t.tipo === "removido"), [{ tipo: "removido", texto: "3" }]);
  assert.deepEqual(d.filter((t) => t.tipo === "adicionado"), [{ tipo: "adicionado", texto: "4" }]);
});

test("diff: palavra acrescentada aparece só como adicionada", () => {
  const d = diffTexto("Câmara de Adamantina", "Câmara Municipal de Adamantina");
  assert.deepEqual(d.filter((t) => t.tipo === "removido"), []);
  assert.equal(juntar(d.filter((t) => t.tipo === "adicionado")).trim(), "Municipal");
});

test("diff: palavras totalmente diferentes não viram letras soltas (troca inteira)", () => {
  const d = diffTexto("Marcos", "João");
  assert.deepEqual(d, [
    { tipo: "removido", texto: "Marcos" },
    { tipo: "adicionado", texto: "João" },
  ]);
});

test("diff: entrada enorme cai para prefixo/sufixo sem estourar tempo", () => {
  const a = Array.from({ length: 3000 }, (_, i) => `a${i}`).join(" ");
  const b = Array.from({ length: 3000 }, (_, i) => `b${i}`).join(" ");
  const t0 = Date.now();
  const d = diffTexto(a, b);
  assert.ok(Date.now() - t0 < 2000);
  assert.equal(juntar(ladoVigente(d)), a);
  assert.equal(juntar(ladoProposto(d)), b);
});

test("diff: ponto de código (emoji, acento) nunca é cortado ao meio", () => {
  const d = diffCaracteres("😀", "😁");
  assert.deepEqual(d, [
    { tipo: "removido", texto: "😀" },
    { tipo: "adicionado", texto: "😁" },
  ]);
});
