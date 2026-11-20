// Validação do valor de "Corrigir" pelo TIPO do campo (F5a, spec §3.4: data, moeda, UF, URL). Função pura, sem React, sem Next.
// O tipo vem do dicionário de dados quando ele existir (frente do Dicionário); até lá, `tipoDoCampo` o infere pelo nome do campo, e o operador pode trocar o tipo na tela.
// A saída `valor` é o texto NORMALIZADO que vai no pedido (data em AAAA-MM-DD, moeda em ponto decimal com 2 casas, UF em maiúsculas, URL como digitada, sem espaço nas pontas).
// Esta validação é de apoio à digitação: quem decide se o valor serve é o processador, que valida de novo (decisoes.decidir).
import { UFS } from "./rotulos.ts";

export const TIPOS_VALOR = ["texto", "data", "moeda", "uf", "url"] as const;
export type TipoValor = (typeof TIPOS_VALOR)[number];

export const ROTULO_TIPO_VALOR: Readonly<Record<TipoValor, string>> = { texto: "Texto", data: "Data", moeda: "Moeda (R$)", uf: "UF", url: "URL" };

export type ResultadoValor = { ok: true; tipo: TipoValor; valor: string } | { ok: false; tipo: TipoValor; erro: string };

export const MAX_TEXTO_VALOR = 4000;

/** Tipo provável pelo nome do campo (o nome vem da própria pendência). Sem pista, texto. */
export function tipoDoCampo(campo: string): TipoValor {
  const c = campo.toLowerCase();
  if (/(^|[_:.-])(url|uri|link|site)([_:.-]|$)|_url$|^url|evidence_url|base_url/.test(c)) return "url";
  if (/(^|[_:.-])uf([_:.-]|$)|sigla_uf|^estado$/.test(c)) return "uf";
  if (/(^|[_:.-])(data|date)([_:.-]|$)|_em$|_data$|_date$|nascimento/.test(c)) return "data";
  if (/valor|preco|custo|montante|salario|subsidio|amount|moeda|reais/.test(c)) return "moeda";
  return "texto";
}

const bissexto = (a: number): boolean => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
const diasDoMes = (a: number, m: number): number => (m === 2 ? (bissexto(a) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31);
const dois = (n: number): string => String(n).padStart(2, "0");

function validarData(t: string): ResultadoValor {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  const [a, m, d] = iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : br ? [Number(br[3]), Number(br[2]), Number(br[1])] : [NaN, NaN, NaN];
  if (Number.isNaN(a)) return { ok: false, tipo: "data", erro: "Data inválida: use DD/MM/AAAA ou AAAA-MM-DD." };
  if (m < 1 || m > 12 || d < 1 || d > diasDoMes(a, m)) return { ok: false, tipo: "data", erro: "Essa data não existe no calendário." };
  if (a < 1900 || a > 2100) return { ok: false, tipo: "data", erro: "Ano fora do intervalo aceito (1900 a 2100)." };
  return { ok: true, tipo: "data", valor: `${a}-${dois(m)}-${dois(d)}` };
}

/**
 * Moeda em reais. Com vírgula, a vírgula é o decimal e o ponto é milhar ("R$ 1.234,56"). Sem vírgula: ponto único com 1 ou 2 casas é decimal ("1234.5"); pontos
 * em grupos de 3 dígitos são milhar ("1.234" = 1234, "1.234.567"); qualquer outra mistura é recusada (ambígua). Sem negativo. Saída: "1234.56".
 */
function validarMoeda(t: string): ResultadoValor {
  const sem = t.replace(/^R\$\s*/i, "").trim();
  const recusa = (erro: string): ResultadoValor => ({ ok: false, tipo: "moeda", erro });
  if (sem === "") return recusa("Informe o valor em reais.");
  if (sem.startsWith("-")) return recusa("Valor negativo não é aceito.");
  let inteiro: string;
  let frac = "";
  if (sem.includes(",")) {
    const partes = sem.split(",");
    if (partes.length !== 2) return recusa("Moeda inválida: só uma vírgula, antes dos centavos.");
    if (!/^\d{1,3}(\.\d{3})*$|^\d+$/.test(partes[0])) return recusa("Moeda inválida: o ponto só separa milhares (1.234,56).");
    inteiro = partes[0].replaceAll(".", "");
    frac = partes[1];
  } else if (/^\d{1,3}(\.\d{3})+$/.test(sem)) inteiro = sem.replaceAll(".", "");
  else if (/^\d+\.\d{1,2}$/.test(sem)) [inteiro, frac] = sem.split(".");
  else if (/^\d+$/.test(sem)) inteiro = sem;
  else return recusa("Moeda inválida: use 1.234,56 ou 1234.56.");
  if (!/^\d{0,2}$/.test(frac)) return recusa("Moeda inválida: no máximo 2 casas depois da vírgula.");
  if (inteiro.length > 15) return recusa("Valor grande demais.");
  return { ok: true, tipo: "moeda", valor: `${BigInt(inteiro)}.${frac.padEnd(2, "0")}` };
}

function validarUf(t: string): ResultadoValor {
  const s = t.toUpperCase();
  return UFS.some((u) => u.sigla === s) ? { ok: true, tipo: "uf", valor: s } : { ok: false, tipo: "uf", erro: "UF inválida: use a sigla de 2 letras (SP, MG, RJ…)." };
}

function validarUrl(t: string): ResultadoValor {
  if (/\s/.test(t)) return { ok: false, tipo: "url", erro: "URL inválida: não pode ter espaço." };
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    return { ok: false, tipo: "url", erro: "URL inválida: informe o endereço completo, com o protocolo no começo." };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, tipo: "url", erro: "URL inválida: só se aceita o protocolo http ou https." };
  if (u.hostname === "") return { ok: false, tipo: "url", erro: "URL inválida: falta o endereço do site." };
  return { ok: true, tipo: "url", valor: t };
}

export function validarValor(tipo: TipoValor, texto: string): ResultadoValor {
  const t = texto.trim();
  if (t === "") return { ok: false, tipo, erro: "Corrigir exige o valor." };
  if (t.length > MAX_TEXTO_VALOR) return { ok: false, tipo, erro: `O valor passa de ${MAX_TEXTO_VALOR} caracteres.` };
  switch (tipo) {
    case "data":
      return validarData(t);
    case "moeda":
      return validarMoeda(t);
    case "uf":
      return validarUf(t);
    case "url":
      return validarUrl(t);
    default:
      return { ok: true, tipo: "texto", valor: t };
  }
}
