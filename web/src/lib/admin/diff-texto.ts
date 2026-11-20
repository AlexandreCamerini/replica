// Diff de valores da revisão (F5a, spec §3.4): função pura, sem React, sem Next. Importável pelos testes (node --test).
// Granularidade: PALAVRAS (e pontuação) primeiro; onde uma palavra foi trocada por outra, refina por CARACTERES (ex.: "12/03/2026" vs "12/04/2026" destaca só "3" e "4").
// O resultado é uma lista de trechos { tipo, texto }. `igual` aparece nos dois lados; `removido` só no valor vigente; `adicionado` só no valor proposto.
// Dois invariantes (testados): juntar `igual` + `removido` devolve o valor vigente; juntar `igual` + `adicionado` devolve o valor proposto.

export type TipoTrecho = "igual" | "removido" | "adicionado";
export type Trecho = { tipo: TipoTrecho; texto: string };

/** Acima deste produto (n × m) o LCS exato não roda (memória e tempo): cai para prefixo e sufixo comuns. */
const LIMITE_CELULAS = 400_000;

const unir = (trechos: Trecho[]): Trecho[] => {
  const saida: Trecho[] = [];
  for (const t of trechos) {
    if (t.texto === "") continue;
    const ult = saida[saida.length - 1];
    if (ult && ult.tipo === t.tipo) ult.texto += t.texto;
    else saida.push({ tipo: t.tipo, texto: t.texto });
  }
  return saida;
};

/** Diff genérico por maior subsequência comum. Devolve, em ordem, os pares (tipo, item). */
function lcs<T>(a: readonly T[], b: readonly T[]): { tipo: TipoTrecho; item: T }[] {
  let ini = 0;
  while (ini < a.length && ini < b.length && a[ini] === b[ini]) ini++;
  let fimA = a.length;
  let fimB = b.length;
  while (fimA > ini && fimB > ini && a[fimA - 1] === b[fimB - 1]) {
    fimA--;
    fimB--;
  }
  const meioA = a.slice(ini, fimA);
  const meioB = b.slice(ini, fimB);
  const saida: { tipo: TipoTrecho; item: T }[] = [];
  for (let i = 0; i < ini; i++) saida.push({ tipo: "igual", item: a[i] });

  const n = meioA.length;
  const m = meioB.length;
  if (n === 0) for (const x of meioB) saida.push({ tipo: "adicionado", item: x });
  else if (m === 0) for (const x of meioA) saida.push({ tipo: "removido", item: x });
  else if (n * m > LIMITE_CELULAS) {
    for (const x of meioA) saida.push({ tipo: "removido", item: x });
    for (const x of meioB) saida.push({ tipo: "adicionado", item: x });
  } else {
    const w = m + 1;
    const t = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        t[i * w + j] = meioA[i] === meioB[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (meioA[i] === meioB[j]) {
        saida.push({ tipo: "igual", item: meioA[i] });
        i++;
        j++;
      } else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) saida.push({ tipo: "removido", item: meioA[i++] });
      else saida.push({ tipo: "adicionado", item: meioB[j++] });
    }
    while (i < n) saida.push({ tipo: "removido", item: meioA[i++] });
    while (j < m) saida.push({ tipo: "adicionado", item: meioB[j++] });
  }
  for (let i = fimA; i < a.length; i++) saida.push({ tipo: "igual", item: a[i] });
  return saida;
}

/** Palavras, espaços e cada sinal de pontuação como itens separados (a barra de uma data ou o ponto de uma URL viram itens próprios). */
const tokens = (s: string): string[] => s.match(/[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu) ?? [];

/** Diff de caracteres (pelos pontos de código: letra acentuada ou emoji nunca é cortado ao meio). */
export function diffCaracteres(vigente: string, proposto: string): Trecho[] {
  return unir(lcs(Array.from(vigente), Array.from(proposto)).map((p) => ({ tipo: p.tipo, texto: p.item })));
}

/** Diff por palavras, com refinamento por caracteres onde uma palavra foi trocada por outra. */
export function diffTexto(vigente: string, proposto: string): Trecho[] {
  if (vigente === proposto) return vigente === "" ? [] : [{ tipo: "igual", texto: vigente }];
  const bruto = unir(lcs(tokens(vigente), tokens(proposto)).map((p) => ({ tipo: p.tipo, texto: p.item })));
  // refinamento: um bloco removido seguido de um adicionado (ou o inverso) é uma troca; diff por caracteres só dentro dela
  const saida: Trecho[] = [];
  for (let k = 0; k < bruto.length; k++) {
    const a = bruto[k];
    const b = bruto[k + 1];
    if (a.tipo !== "igual" && b && b.tipo !== "igual" && a.tipo !== b.tipo) {
      const rem = a.tipo === "removido" ? a.texto : b.texto;
      const add = a.tipo === "adicionado" ? a.texto : b.texto;
      const fino = diffCaracteres(rem, add);
      const iguais = fino.reduce((n, t) => n + (t.tipo === "igual" ? Array.from(t.texto).length : 0), 0);
      // só vale refinar quando as duas palavras se parecem (metade ou mais em comum); senão a troca inteira é mais legível que letras soltas
      if (iguais * 2 >= Math.max(Array.from(rem).length, Array.from(add).length)) saida.push(...fino);
      else saida.push({ tipo: "removido", texto: rem }, { tipo: "adicionado", texto: add });
      k++;
    } else saida.push(a);
  }
  return unir(saida);
}

/** O que aparece em cada coluna do lado a lado: vigente = igual + removido; proposto = igual + adicionado. */
export function ladoVigente(trechos: readonly Trecho[]): Trecho[] {
  return trechos.filter((t) => t.tipo !== "adicionado");
}
export function ladoProposto(trechos: readonly Trecho[]): Trecho[] {
  return trechos.filter((t) => t.tipo !== "removido");
}

/** Há alguma diferença? Dois valores iguais não pedem destaque. */
export const haDiferenca = (trechos: readonly Trecho[]): boolean => trechos.some((t) => t.tipo !== "igual");
