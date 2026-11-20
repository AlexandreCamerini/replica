// "Coletar agora": o diálogo único (spec §4 de replica/coletor-ux-spec.md). Funções puras, sem React, sem Next, sem rede: importável pelos testes (node --test), imports com extensão `.ts`.
// Monta o MESMO pedido que os formulários antigos montavam (validarPedido de sql.ts aceita byte a byte): rodada {coletor, modo, recorte} ou recoleta {classe, territorio}.
// A tela só grava pedido; o processador aplica (AC-19). Nada aqui chama rede.
import { coletorDoCatalogo, validarRodada, type Catalogo, type ColetorCatalogo, type ParametrosRodada } from "./catalogo.ts";
import { confirmacaoDeRecoleta, confirmacaoDeRepetir, confirmacaoDeRodada, type Confirmacao } from "./confirmacao.ts";
import { modoDaRodada, nomeDaClasse, nomeDaUf, ufDe, UFS } from "./rotulos.ts";

export type EscopoColeta = "tudo" | "fonte" | "territorio" | "pendencias";

export const ESCOPOS: readonly { valor: EscopoColeta; rotulo: string; ajuda: string }[] = [
  { valor: "tudo", rotulo: "Tudo", ajuda: "O coletor inteiro, sem escopo: lê tudo o que ele cobre." },
  { valor: "fonte", rotulo: "Esta fonte", ajuda: "O coletor da fonte, com escopo de ano, casa legislativa ou estado." },
  { valor: "territorio", rotulo: "Este território", ajuda: "Só um estado ou município (o coletor tem de aceitar escopo territorial)." },
  { valor: "pendencias", rotulo: "Só pendências", ajuda: "Relê só os registros com revisão pendente num território." },
];

/** Tipos de revisão com coleta de pendências (identidade não tem território, logo não tem recoleta). */
export const CLASSES_COLETA = ["vinculo_sapl", "cobertura", "contato_mandato"] as const;

/** Território da recoleta: só UF ou município (o servidor exige `ibge` de 2 ou 7 dígitos; "país inteiro" não é pedido de recoleta). */
export type TerritorioColeta = { nivel: "uf" | "municipio"; ibge: string; nome: string };
export type MunicipioEscolhido = { ibge: string; nome: string };

// ------------------------------------------------------------------------------------------------------------------------ nomes legíveis

/** Nome legível por coletor. O catálogo (catalogo.json, da F2) ainda não traz rótulo (`rotulo` = id): este mapa cobre até o cadastro trazer. O id nunca some: a tela o mostra em mono. */
export const NOMES_COLETOR: Readonly<Record<string, string>> = {
  "camara.equipe": "Câmara dos Deputados · equipe",
  "camara.diario": "Câmara dos Deputados · diário",
  "camara.noturna": "Câmara dos Deputados · rotina noturna",
  "camara.presenca": "Câmara dos Deputados · presença",
  "sapl.camaras": "SAPL · câmaras municipais",
  "sapl.assembleias": "SAPL · assembleias estaduais",
  "tse.candidatos": "TSE · candidatos",
  "tse.votos": "TSE · votos",
  "tse.contas": "TSE · prestação de contas",
  "sancoes.tcu": "Sanções · TCU",
  "sancoes.cgu": "Sanções · CGU",
  "transparencia.emendas": "Transparência · emendas",
  "ale.custom": "Assembleias estaduais · coletores próprios",
  "senado.diario": "Senado · diário",
  "senado.noturna": "Senado · rotina noturna",
  "senado.secretas": "Senado · secretas",
  "agenda.congresso": "Congresso · agenda",
  pauta: "Câmara e Senado · pauta",
  "parlamento.extras": "Parlamento · dados extras",
  "ibge.places": "IBGE · lugares",
  "ibge.populacao": "IBGE · população",
  "ibge.malhas": "IBGE · malhas",
  "governos.indicadores": "Governos · indicadores",
  "receita.arrecadacao": "Receita Federal · arrecadação",
};

export type ColetorComPolitica = ColetorCatalogo & { apaga_ausentes?: boolean };

/** Nome legível: o rótulo do cadastro, quando ele traz um diferente do id; senão o mapa acima; senão o id. */
export function nomeDoColetor(c: Pick<ColetorCatalogo, "id" | "rotulo">): string {
  if (c.rotulo && c.rotulo !== c.id) return c.rotulo;
  return NOMES_COLETOR[c.id] ?? c.id;
}

/** Coletores cujo job tem `delete` de linhas ausentes (conferido em etl/civico_etl/jobs/*.py, D338 diagnóstico §2). Provisório: vale até o cadastro (F2) declarar `apaga_ausentes` por coletor. */
export const COLETORES_QUE_APAGAM: readonly string[] = [
  "camara.equipe",
  "camara.diario",
  "camara.presenca",
  "agenda.congresso",
  "parlamento.extras",
  "tse.candidatos",
  "tse.votos",
  "tse.contas",
  "sancoes.tcu",
  "sancoes.cgu",
  "sapl.assembleias",
  "ale.custom",
  "senado.diario",
  "senado.secretas",
];

/** Política de ausentes do coletor: o campo do cadastro, se existir; senão a lista provisória. */
export const apagaAusentes = (c: ColetorComPolitica): boolean => (typeof c.apaga_ausentes === "boolean" ? c.apaga_ausentes : COLETORES_QUE_APAGAM.includes(c.id));

// ------------------------------------------------------------------------------------------------------------------------ escopo

export const MAX_ANOS = 20; // o limite de validarPedido

/** Intervalo "de 2024 até 2026" -> [2024, 2025, 2026]. Vazio = sem recorte de ano. Erro em texto para a tela. */
export function expandirAnos(de: string, ate: string): { ok: true; anos: number[] } | { ok: false; erro: string } {
  const a = de.trim();
  const b = ate.trim();
  if (a === "" && b === "") return { ok: true, anos: [] };
  const ini = Number(a === "" ? b : a);
  const fim = Number(b === "" ? a : b);
  if (!Number.isInteger(ini) || !Number.isInteger(fim) || ini < 1900 || fim > 2100 || ini > 2100 || fim < 1900) return { ok: false, erro: "Ano tem 4 dígitos, entre 1900 e 2100." };
  if (ini > fim) return { ok: false, erro: "O ano inicial não pode ser maior que o final." };
  if (fim - ini + 1 > MAX_ANOS) return { ok: false, erro: `Escolha no máximo ${MAX_ANOS} anos por coleta.` };
  return { ok: true, anos: Array.from({ length: fim - ini + 1 }, (_, i) => ini + i) };
}

/** "2024–2026" (contíguos), "2022 e 2026", "2020, 2022 e 2026". */
export function textoDeAnos(anos: readonly number[]): string {
  if (anos.length === 0) return "";
  if (anos.length === 1) return String(anos[0]);
  const contiguo = anos.every((a, i) => i === 0 || a === anos[i - 1] + 1);
  return contiguo ? `${anos[0]}–${anos[anos.length - 1]}` : listaEmFrase(anos.map(String));
}

/** "SP", "SP e MG", "SP, MG e RJ". */
export function listaEmFrase(itens: readonly string[]): string {
  if (itens.length <= 1) return itens.join("");
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Busca de município por NOME (sem acento, sem caixa), nunca por código digitado. Itens da malha da UF (`/geo/uf/NN.json`). Começa-com vem antes de contém. */
export function buscarMunicipios(itens: readonly { ibge: string; name: string }[], termo: string, max = 8): { ibge: string; nome: string }[] {
  const t = normalizar(termo);
  if (t.length < 2) return [];
  const inicio: { ibge: string; nome: string }[] = [];
  const meio: { ibge: string; nome: string }[] = [];
  for (const i of itens) {
    const n = normalizar(i.name);
    if (n.startsWith(t)) inicio.push({ ibge: i.ibge, nome: i.name });
    else if (n.includes(t)) meio.push({ ibge: i.ibge, nome: i.name });
  }
  return [...inicio, ...meio].slice(0, max);
}

// ------------------------------------------------------------------------------------------------------------------------ entrada e saída

export type EntradaColeta = {
  escopo: EscopoColeta;
  coletor: string;
  modo: string;
  /** siglas (SP, MG); vazio = todas */
  ufs: readonly string[];
  anoDe: string;
  anoAte: string;
  casas: string;
  municipios: readonly MunicipioEscolhido[];
  /** recorte extra `escopo` do coletor (capitais ou todas) */
  escopoExtra: string;
  /** só em "pendências" */
  classe: string;
  /** só em "pendências": o território da recoleta (UF ou município; "pais" = Brasil inteiro) */
  territorio: TerritorioColeta | null;
};

export type PedidoMontado = { tipo: "rodada" | "recoleta"; parametros: Record<string, unknown> };
export type SaidaColeta =
  | { ok: true; pedido: PedidoMontado; resumo: string; confirmacao: Confirmacao | null; motivoConfirmacao: string | null; detalhe?: Confirmacao }
  | { ok: false; erro: string };

/** O que o coletor aceita de escopo territorial. */
export const aceitaUf = (c: ColetorCatalogo | null): boolean => !!c && c.recortes.includes("uf");
export const aceitaMunicipio = (c: ColetorCatalogo | null): boolean => !!c && c.recortes.includes("ibge");
export const aceitaTerritorio = (c: ColetorCatalogo | null): boolean => aceitaUf(c) || aceitaMunicipio(c);

/** Coletores oferecidos para um escopo. `fonteSlug` (a fonte do contexto) limita aos coletores dela. Em "território", só os que aceitam escopo territorial. */
export function coletoresDoEscopo(cat: Catalogo, escopo: EscopoColeta, fonteSlug?: string | null): ColetorCatalogo[] {
  let lista = cat.coletores.slice();
  if (fonteSlug) lista = lista.filter((c) => c.fontes.includes(fonteSlug));
  if (escopo === "territorio") lista = lista.filter((c) => aceitaTerritorio(c));
  return lista.sort((a, b) => nomeDoColetor(a).localeCompare(nomeDoColetor(b), "pt-BR"));
}

/** Recortes que VALEM para o escopo e para o coletor: só o que a tela mostra naquele escopo E o coletor aceita. Campo escondido (estado velho de outro coletor ou escopo) nunca entra no pedido nem no resumo. */
export type RecortesEfetivos = { ufs: string[]; municipios: MunicipioEscolhido[]; anoDe: string; anoAte: string; casas: string; escopoExtra: string };
export function recortesEfetivos(c: ColetorCatalogo | null, e: EntradaColeta): RecortesEfetivos {
  const fonteOuTerritorio = e.escopo === "fonte" || e.escopo === "territorio";
  const municipios = fonteOuTerritorio && aceitaMunicipio(c) ? [...e.municipios] : [];
  const ano = e.escopo === "fonte" && !!c && c.recortes.includes("ano");
  return {
    ufs: fonteOuTerritorio && aceitaUf(c) ? [...e.ufs] : [],
    municipios,
    anoDe: ano ? e.anoDe : "",
    anoAte: ano ? e.anoAte : "",
    casas: e.escopo === "fonte" && !!c && c.recortes.includes("casa") ? e.casas : "",
    escopoExtra: e.escopo === "fonte" && !!c && c.recortes.includes("escopo") && municipios.length === 0 ? e.escopoExtra : "",
  };
}

const textoDoTerritorio = (t: TerritorioColeta): string => (t.nivel === "uf" ? nomeDaUf(t.ibge) : t.nome);

/** Resumo do efeito em UMA linha, escrito antes de enviar: "Coleta TSE · candidatos, SP e MG, 2024–2026; sem apagamento declarado de ausentes." */
export function resumoDoEfeito(cat: Catalogo, e: EntradaColeta): string {
  if (e.escopo === "pendencias") {
    const onde = e.territorio ? textoDoTerritorio(e.territorio) : "território não escolhido";
    return `Coleta de pendências · ${e.classe ? nomeDaClasse(e.classe) : "tipo de revisão não escolhido"}, ${onde}; relê só os registros pendentes e não apaga ausentes.`;
  }
  const c = coletorDoCatalogo(cat, e.coletor) as ColetorComPolitica | null;
  if (!c) return "Escolha um coletor para ver o efeito.";
  const partes: string[] = [];
  const r = recortesEfetivos(c, e);
  if (r.ufs.length >= UFS.length) partes.push("todos os estados");
  else if (r.ufs.length > 0) partes.push(listaEmFrase(r.ufs));
  if (r.municipios.length > 0) partes.push(listaEmFrase(r.municipios.map((m) => m.nome)));
  const anos = expandirAnos(r.anoDe, r.anoAte);
  if (anos.ok && anos.anos.length > 0) partes.push(textoDeAnos(anos.anos));
  const casas = r.casas.split(/[\s,;]+/).filter(Boolean);
  if (casas.length > 0) partes.push(`casas ${casas.join(", ")}`);
  if (r.escopoExtra !== "") partes.push(r.escopoExtra === "capitais" ? "só capitais" : "todos os municípios");
  const escopoTxt = partes.length > 0 ? partes.join(", ") : "sem escopo (tudo o que o coletor cobre)";
  const modo = e.modo && e.modo !== "recoletar" ? `, ${modoDaRodada(e.modo).toLowerCase()}` : "";
  const politica = e.modo === "reprocessar" ? "sem rede" : apagaAusentes(c) ? "pode apagar ausentes" : "sem apagamento declarado de ausentes";
  return `Coleta ${nomeDoColetor(c)} · ${escopoTxt}${modo}; ${politica}.`;
}

/** Monta o pedido, valida contra o catálogo e decide a confirmação proporcional: escopo nacional OU coletor que apaga ausentes pedem confirmação; o resto envia direto. */
export function montarColeta(cat: Catalogo, e: EntradaColeta): SaidaColeta {
  const resumo = resumoDoEfeito(cat, e);
  if (e.escopo === "pendencias") {
    if (!(CLASSES_COLETA as readonly string[]).includes(e.classe)) return { ok: false, erro: "Escolha o tipo de revisão antes de coletar agora." };
    if (!e.territorio) return { ok: false, erro: "Escolha o estado ou o município das pendências." };
    const t = e.territorio;
    if (t.nivel === "uf" && !/^\d{2}$/.test(t.ibge)) return { ok: false, erro: "Estado desconhecido." };
    if (t.nivel === "municipio" && !/^\d{7}$/.test(t.ibge)) return { ok: false, erro: "Município inválido: escolha um da busca." };
    const conf = confirmacaoDeRecoleta({ classe: e.classe, territorioNome: textoDoTerritorio(t), nivel: t.nivel, pendentes: null, truncado: false });
    // recoleta de pendências relê só registros já conhecidos de UM território: proporcional, sem confirmação (idempotente)
    return { ok: true, pedido: { tipo: "recoleta", parametros: { classe: e.classe, territorio: { nivel: t.nivel, ibge: t.ibge } } }, resumo, confirmacao: null, motivoConfirmacao: null, detalhe: conf };
  }

  const c = coletorDoCatalogo(cat, e.coletor) as ColetorComPolitica | null;
  if (!c) return { ok: false, erro: "Escolha um coletor da lista." };
  const ef = recortesEfetivos(c, e);
  const anos = expandirAnos(ef.anoDe, ef.anoAte);
  if (!anos.ok) return anos;
  const ufs = ef.ufs;
  const ibges = ef.municipios.map((m) => m.ibge);
  if (e.escopo === "territorio" && ufs.length === 0 && ibges.length === 0) return { ok: false, erro: "Escolha ao menos um estado ou município para o escopo territorial." };
  if (e.escopo === "territorio" && !aceitaTerritorio(c)) return { ok: false, erro: `${nomeDoColetor(c)} não aceita escopo territorial: use "Esta fonte" ou "Tudo".` };
  const r = validarRodada(cat, {
    coletor: c.id,
    modo: e.modo,
    anos: anos.anos.join(","),
    ufs,
    casas: ef.casas,
    ibges: ibges.join(","),
    escopo: ef.escopoExtra,
  });
  if (!r.ok) return { ok: false, erro: r.erro };
  const p: ParametrosRodada = r.parametros;
  const { confirmacao, motivoConfirmacao } = confirmacaoProporcionalDaRodada(cat, c, p);
  return {
    ok: true,
    pedido: { tipo: "rodada", parametros: p as unknown as Record<string, unknown> },
    resumo,
    confirmacao,
    motivoConfirmacao,
  };
}

/** Confirmação proporcional de uma rodada já montada: escopo nacional OU coletor que apaga ausentes confirmam; o resto envia direto (confirmacao null). */
export function confirmacaoProporcionalDaRodada(cat: Catalogo, c: ColetorComPolitica, p: ParametrosRodada): { confirmacao: Confirmacao | null; motivoConfirmacao: string | null } {
  const nacional = (!p.recorte?.ufs?.length && !p.recorte?.ibges?.length) || (p.recorte?.ufs?.length ?? 0) >= UFS.length; // todas as 27 UFs = país inteiro
  const apaga = apagaAusentes(c) && p.modo !== "reprocessar";
  const motivos: string[] = [];
  if (nacional && p.modo !== "reprocessar") motivos.push("escopo nacional");
  if (apaga) motivos.push("coletor com política que apaga ausentes");
  if (motivos.length === 0) return { confirmacao: null, motivoConfirmacao: null };
  const base = confirmacaoDeRodada(cat, p);
  const avisos = [...base.avisos];
  if (nacional && p.modo !== "reprocessar") avisos.push("Escopo nacional: sem estado nem município, a coleta cobre o país inteiro.");
  if (apaga) avisos.push("Este coletor pode apagar registros que sumirem da fonte (política de ausentes). Confira o escopo antes de confirmar.");
  return {
    confirmacao: { ...base, titulo: "Confirme a coleta", itens: base.itens.map((i) => (i.rotulo === "Coletor" ? { ...i, valor: `${nomeDoColetor(c)} (${c.id})` } : i)), botao: `Coletar agora: ${nomeDoColetor(c)}`, avisos },
    motivoConfirmacao: motivos.join(" e "),
  };
}

/**
 * "Tentar de novo" da Atividade: reenvia os parâmetros guardados. Confirma pela MESMA regra proporcional do diálogo "Coletar agora" quando o pedido é de escopo nacional ou de coletor que apaga ausentes.
 * Recoleta e parecer: sem confirmação (idempotentes, escopo de um território). Rodada de repetição (`repetir`): o escopo e o coletor estão na execução original, não no pedido; por segurança confirma sempre.
 * Rodada com coletor fora do catálogo: confirma (não dá para provar que é inofensiva).
 */
export function confirmacaoDeTentarDeNovo(cat: Catalogo, tipo: string, parametros: Record<string, unknown>): Confirmacao | null {
  if (tipo !== "rodada") return null;
  if (typeof parametros.repetir === "string") {
    return confirmacaoDeRepetir({ coletor: "da execução original", modo: "recoletar", recorte: undefined, soPendencias: parametros.so_pendencias === true });
  }
  const c = typeof parametros.coletor === "string" ? (coletorDoCatalogo(cat, parametros.coletor) as ColetorComPolitica | null) : null;
  if (!c) return confirmacaoDeRepetir({ coletor: String(parametros.coletor ?? "coletor desconhecido"), modo: String(parametros.modo ?? "recoletar"), recorte: parametros.recorte, soPendencias: false });
  return confirmacaoProporcionalDaRodada(cat, c, parametros as unknown as ParametrosRodada).confirmacao;
}

/** Siglas das UFs (para os campos do diálogo), na ordem da tabela. */
export const SIGLAS_UF: readonly string[] = UFS.map((u) => u.sigla);

/** Território da pendência a partir de um ibge (2 ou 7 dígitos) e de um nome opcional. */
export function territorioDeIbge(ibge: string, nome?: string): TerritorioColeta | null {
  if (/^\d{2}$/.test(ibge)) return ufDe(ibge) ? { nivel: "uf", ibge, nome: nomeDaUf(ibge) } : null;
  if (/^\d{7}$/.test(ibge)) return { nivel: "municipio", ibge, nome: nome && nome.trim() !== "" ? nome : `município ${ibge}` };
  return null;
}
