"""Cadastro de órgãos, fontes e conjuntos (D338.1, D338.2): carrega etl/cadastro/*.toml, valida, gera as cópias e projeta no banco.

A verdade estrutural é o TOML (`tomllib`, sem pacote novo). Daqui saem:
  - `etl/civico_etl/cadastro_gerado.py`  (SOURCES, SALARY_NORMS, MAX_AGE_H, SOURCE_ENV, EVERY_H, ROTULOS_COLETOR)
  - o bloco SOURCE_META de `web/src/lib/sources.ts` (entre os marcadores `// <cadastro-gerado>` e `// </cadastro-gerado>`)
  - `web/src/lib/admin/catalogo.json` (o catálogo de coletores, agora com rótulo legível)
  - as linhas de cad_orgaos, cad_fontes, cad_conjuntos e cad_fonte_estado (projeção, `projetar`).

Uso (de etl/):  python -m civico_etl.cadastro gerar | conferir | projetar
  gerar     escreve as três cópias; só toca o arquivo se o conteúdo mudou (segunda rodada = sem diff)
  conferir  sai 1 se alguma cópia diverge do cadastro ou se o cadastro diverge do catálogo de coletores
  projetar  grava a projeção no banco (ETL_DATABASE_URL); sai 1 se faltar linha em `sources` de fonte de origem seed ou migração

Nada aqui importa `civico_etl.jobs.*` (o catálogo é puro) nem escreve fora destes arquivos. A projeção nunca apaga linha, e o estado
operacional (cad_fonte_estado) só é criado, nunca sobrescrito. Estrutura nova de coletor continua exigindo adaptador em código.
"""

from __future__ import annotations

import json
import logging
import re
import sys
import tomllib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

log = logging.getLogger("etl.cadastro")

ETL = Path(__file__).resolve().parents[1]
REPO = ETL.parent
CADASTRO = ETL / "cadastro"
GERADO_PY = Path(__file__).with_name("cadastro_gerado.py")
SOURCES_TS = REPO / "web" / "src" / "lib" / "sources.ts"
CATALOGO_JSON = REPO / "web" / "src" / "lib" / "admin" / "catalogo.json"
MARCA_INI = "// <cadastro-gerado>"
MARCA_FIM = "// </cadastro-gerado>"

ESFERAS = ("federal", "estadual", "municipal", "interna")
ORIGENS = ("seed", "migracao", "job")
ACESSOS = ("api", "arquivo", "manual", "ia")
NIVEIS = ("oficial_primaria", "oficial_secundaria", "curadoria", "ia")
TERRITORIOS = ("pais", "uf", "municipio", "nenhuma")
POLITICAS = ("nao_apaga", "apaga", "apaga_com_guarda")
GRUPOS = ("norma_salarial",)
_RE_SLUG = re.compile(r"^[a-z0-9-]+$")
_RE_ENV = re.compile(r"^[A-Z][A-Z0-9_]*$")

CHAVES_ORGAO = {"slug", "nome", "nome_completo", "esfera", "descricao"}
CHAVES_FONTE = {"slug", "orgao", "nome", "url_padrao", "licenca", "origem", "acesso", "formato", "nivel_confianca", "grupo",
                "sla_horas", "cada_horas", "exige_chave", "cadencia", "traz", "ordem_site", "seed_tambem"}
CHAVES_CONJUNTO = {"dataset", "fonte", "territorio", "incremental", "politica_ausentes", "tabela_destino", "denominador_delete",
                   "faixa_volume", "contrato_entrada", "regras_normalizacao"}


class CadastroInvalido(ValueError):
    """O TOML do cadastro não obedece ao contrato (todos os problemas vêm juntos na mensagem)."""


@dataclass(frozen=True)
class Orgao:
    slug: str
    nome: str
    nome_completo: str
    esfera: str
    descricao: str


@dataclass(frozen=True)
class Fonte:
    slug: str
    orgao: str
    nome: str
    url_padrao: str
    licenca: str | None
    origem: str
    acesso: str
    formato: str | None
    nivel_confianca: str
    grupo: str | None
    sla_horas: int | None
    cada_horas: int | None
    exige_chave: str | None
    cadencia: str | None
    traz: str | None
    ordem_site: int | None
    seed_tambem: bool


@dataclass(frozen=True)
class Conjunto:
    dataset: str
    fonte: str
    territorio: str
    incremental: bool
    politica_ausentes: str | None
    tabela_destino: str | None
    denominador_delete: str | None
    faixa_volume: dict | None
    contrato_entrada: dict | None
    regras_normalizacao: dict | None


@dataclass(frozen=True)
class Cadastro:
    orgaos: tuple[Orgao, ...]
    fontes: tuple[Fonte, ...]
    conjuntos: tuple[Conjunto, ...]
    rotulos: dict[str, str] = field(default_factory=dict)


def _ler(nome: str, dir_: Path) -> dict[str, Any]:
    with open(dir_ / nome, "rb") as f:
        return tomllib.load(f)


def carregar(dir_: Path = CADASTRO) -> Cadastro:
    """Lê e valida o cadastro. Levanta CadastroInvalido com todos os problemas encontrados."""
    erros: list[str] = []
    brutos = {n: _ler(n, dir_) for n in ("orgaos.toml", "fontes.toml", "conjuntos.toml", "rotulos.toml")}

    def conferir_chaves(tab: str, i: int, d: dict, validas: set[str], obrig: set[str]) -> bool:
        ok = True
        extras = set(d) - validas
        faltam = obrig - set(d)
        if extras:
            erros.append(f"{tab}[{i}]: chave(s) desconhecida(s) {sorted(extras)}")
            ok = False
        if faltam:
            erros.append(f"{tab}[{i}]: falta {sorted(faltam)}")
            ok = False
        return ok

    def texto(tab: str, i: int, d: dict, k: str, *, opcional: bool = False) -> None:
        v = d.get(k)
        if v is None and opcional:
            return
        if not isinstance(v, str) or not v.strip():
            erros.append(f"{tab}[{i}].{k}: texto não vazio obrigatório")

    def dentro(tab: str, i: int, d: dict, k: str, ok: tuple[str, ...], *, opcional: bool = False) -> None:
        v = d.get(k)
        if v is None and opcional:
            return
        if v not in ok:
            erros.append(f"{tab}[{i}].{k}: {v!r} fora de {ok}")

    orgaos: list[Orgao] = []
    for i, d in enumerate(brutos["orgaos.toml"].get("orgao", [])):
        if not conferir_chaves("orgao", i, d, CHAVES_ORGAO, CHAVES_ORGAO):
            continue
        for k in ("slug", "nome", "nome_completo", "descricao"):
            texto("orgao", i, d, k)
        dentro("orgao", i, d, "esfera", ESFERAS)
        if isinstance(d["slug"], str) and not _RE_SLUG.match(d["slug"]):
            erros.append(f"orgao[{i}].slug: {d['slug']!r} fora de [a-z0-9-]")
        orgaos.append(Orgao(**{k: d[k] for k in CHAVES_ORGAO}))
    slugs_orgao = [o.slug for o in orgaos]
    if len(set(slugs_orgao)) != len(slugs_orgao):
        erros.append("orgao: slug repetido")

    fontes: list[Fonte] = []
    for i, d in enumerate(brutos["fontes.toml"].get("fonte", [])):
        obrig = {"slug", "orgao", "nome", "url_padrao", "origem", "acesso", "nivel_confianca"}
        if not conferir_chaves("fonte", i, d, CHAVES_FONTE, obrig):
            continue
        for k in ("slug", "nome", "url_padrao"):
            texto("fonte", i, d, k)
        for k in ("licenca", "formato", "cadencia", "traz"):
            texto("fonte", i, d, k, opcional=True)
        dentro("fonte", i, d, "origem", ORIGENS)
        dentro("fonte", i, d, "acesso", ACESSOS)
        dentro("fonte", i, d, "nivel_confianca", NIVEIS)
        dentro("fonte", i, d, "grupo", GRUPOS, opcional=True)
        if d["orgao"] not in slugs_orgao:
            erros.append(f"fonte[{i}].orgao: {d['orgao']!r} não está em orgaos.toml")
        if isinstance(d["slug"], str) and not _RE_SLUG.match(d["slug"]):
            erros.append(f"fonte[{i}].slug: {d['slug']!r} fora de [a-z0-9-]")
        for k in ("sla_horas", "cada_horas", "ordem_site"):
            v = d.get(k)
            if v is not None and (not isinstance(v, int) or isinstance(v, bool) or v <= 0):
                erros.append(f"fonte[{i}].{k}: inteiro positivo obrigatório (veio {v!r})")
        if d.get("exige_chave") is not None and not (isinstance(d["exige_chave"], str) and _RE_ENV.match(d["exige_chave"])):
            erros.append(f"fonte[{i}].exige_chave: só o NOME da variável de ambiente (MAIÚSCULAS_COM_SUBLINHADO)")
        publicada = d.get("sla_horas") is not None
        for k in ("cada_horas", "cadencia", "traz", "ordem_site"):
            if publicada != (d.get(k) is not None):
                erros.append(f"fonte[{i}].{k}: sla_horas, cada_horas, cadencia, traz e ordem_site vêm juntos (fonte publicada no site)")
        if "seed_tambem" in d and (d["seed_tambem"] is not True or d["origem"] == "seed"):
            erros.append(f"fonte[{i}].seed_tambem: só true, e só em fonte de origem migracao/job (origem seed já grava no seed)")
        fontes.append(Fonte(**{**{k: d.get(k) for k in CHAVES_FONTE}, "seed_tambem": bool(d.get("seed_tambem"))}))
    slugs_fonte = [f.slug for f in fontes]
    if len(set(slugs_fonte)) != len(slugs_fonte):
        erros.append("fonte: slug repetido")
    ordens = [f.ordem_site for f in fontes if f.ordem_site is not None]
    if len(set(ordens)) != len(ordens):
        erros.append("fonte: ordem_site repetida")

    conjuntos: list[Conjunto] = []
    for i, d in enumerate(brutos["conjuntos.toml"].get("conjunto", [])):
        if not conferir_chaves("conjunto", i, d, CHAVES_CONJUNTO, {"dataset", "fonte", "territorio", "incremental"}):
            continue
        texto("conjunto", i, d, "dataset")
        texto("conjunto", i, d, "tabela_destino", opcional=True)
        texto("conjunto", i, d, "denominador_delete", opcional=True)
        dentro("conjunto", i, d, "territorio", TERRITORIOS)
        dentro("conjunto", i, d, "politica_ausentes", POLITICAS, opcional=True)
        if not isinstance(d["incremental"], bool):
            erros.append(f"conjunto[{i}].incremental: bool obrigatório")
        if d["fonte"] not in slugs_fonte:
            erros.append(f"conjunto[{i}].fonte: {d['fonte']!r} não está em fontes.toml")
        for k in ("faixa_volume", "contrato_entrada", "regras_normalizacao"):
            if d.get(k) is not None and not isinstance(d[k], dict):
                erros.append(f"conjunto[{i}].{k}: tabela TOML obrigatória")
        conjuntos.append(Conjunto(**{k: d.get(k) for k in CHAVES_CONJUNTO}))
    datasets = [c.dataset for c in conjuntos]
    if len(set(datasets)) != len(datasets):
        erros.append("conjunto: dataset repetido")

    rotulos = brutos["rotulos.toml"].get("coletor", {})
    for k, v in rotulos.items():
        if not isinstance(v, str) or not v.strip():
            erros.append(f"rotulos.coletor.{k}: texto não vazio obrigatório")

    if erros:
        raise CadastroInvalido("cadastro inválido:\n  " + "\n  ".join(erros))
    return Cadastro(tuple(orgaos), tuple(fontes), tuple(conjuntos), dict(rotulos))


def conferir_catalogo(cad: Cadastro) -> list[str]:
    """Cadastro x catálogo de coletores (código). Lista de divergências; vazia = confere."""
    from .catalogo import COLETORES

    probs: list[str] = []
    fontes = {f.slug: f for f in cad.fontes}
    conj = {c.dataset: c for c in cad.conjuntos}
    ids = {c.id for c in COLETORES}
    for c in COLETORES:
        if c.id not in cad.rotulos:
            probs.append(f"coletor {c.id}: sem rótulo em rotulos.toml")
        slugs = {f.slug for f in c.fontes}
        for f in c.fontes:
            d = fontes.get(f.slug)
            if d is None:
                probs.append(f"coletor {c.id}: fonte {f.slug} não declarada em fontes.toml")
            elif d.origem != f.origem:
                probs.append(f"coletor {c.id}: fonte {f.slug} com origem {d.origem!r} no cadastro e {f.origem!r} no catálogo")
        if c.env is not None:
            for f in c.fontes:
                d = fontes.get(f.slug)
                if d is not None and d.exige_chave != c.env:
                    probs.append(f"coletor {c.id}: exige {c.env}, mas a fonte {f.slug} declara exige_chave={d.exige_chave!r}")
        for ds in c.datasets:
            k = conj.get(ds)
            if k is None:
                probs.append(f"coletor {c.id}: dataset {ds} não declarado em conjuntos.toml")
            elif k.fonte not in slugs:
                probs.append(f"coletor {c.id}: conjunto {ds} é da fonte {k.fonte}, que não está entre as fontes do coletor {sorted(slugs)}")
    for r in cad.rotulos:
        if r not in ids:
            probs.append(f"rotulos.toml: {r} não é um coletor do catálogo")
    em_uso = {ds for c in COLETORES for ds in c.datasets}
    for ds in conj:
        if ds not in em_uso:
            probs.append(f"conjuntos.toml: {ds} não é dataset de nenhum coletor do catálogo")
    usadas = {f.slug for c in COLETORES for f in c.fontes}
    for f in cad.fontes:
        if f.origem == "job" and f.slug not in usadas:
            probs.append(f"fonte {f.slug}: origem job, mas nenhum coletor a usa")
    return probs


# ------------------------------------------------------------------ cópias geradas


def _s(v: str | None) -> str:
    return "None" if v is None else json.dumps(v, ensure_ascii=False)


def _publicadas(cad: Cadastro) -> list[Fonte]:
    return sorted((f for f in cad.fontes if f.sla_horas is not None), key=lambda f: f.ordem_site or 0)


def render_py(cad: Cadastro) -> str:
    seed = [f for f in cad.fontes if f.origem == "seed" or f.seed_tambem]  # seed_tambem: nasce em migração, mas o seed também faz o upsert
    fontes = [f for f in seed if f.grupo is None]
    normas = [f for f in seed if f.grupo == "norma_salarial"]

    def tupla(f: Fonte) -> str:
        return f"    ({_s(f.slug)}, {_s(f.nome)}, {_s(f.url_padrao)}, {_s(f.licenca)}),\n"

    pub = _publicadas(cad)
    out = ['"""GERADO por `python -m civico_etl.cadastro gerar` a partir de etl/cadastro/*.toml. NÃO EDITE: edite o cadastro e gere de novo.\n\n'
           "test_cadastro*.py falha se este arquivo divergir do cadastro. `schedule.py` ainda tem cópias próprias de MAX_AGE_H e SOURCE_ENV (arquivo da F1);\n"
           'a troca por `from .cadastro_gerado import MAX_AGE_H, SOURCE_ENV` é a pendência registrada em replica/prompts/evidencias/coletor-v2/f2.md.\n"""\n\n'
           ""# (slug, nome, url, licença) das fontes de origem seed, na ordem do cadastro (jobs/seed.py faz o upsert em `sources`)\n"
           "SOURCES = [\n"]
    out += [tupla(f) for f in fontes]
    out.append("]\n\n# normas que fundamentam os subsídios (grupo norma_salarial): também linhas de `sources`\n"
               "SALARY_NORMS = [\n")
    out += [tupla(f) for f in normas]
    out.append("]\n\n# prazo do site por fonte, em horas (fonte publicada = com sla_horas)\nMAX_AGE_H = {\n")
    out += [f"    {_s(f.slug)}: {f.sla_horas},\n" for f in pub]
    out.append("}\n\n# cadência da agenda por fonte, em horas (everyHours do site)\nEVERY_H = {\n")
    out += [f"    {_s(f.slug)}: {f.cada_horas},\n" for f in pub]
    out.append("}\n\n# fonte -> variável de ambiente sem a qual a carga não roda (só o nome)\nSOURCE_ENV = {\n")
    out += [f"    {_s(f.slug)}: {_s(f.exige_chave)},\n" for f in cad.fontes if f.exige_chave]
    out.append("}\n\n# id do coletor -> nome legível\nROTULOS_COLETOR = {\n")
    out += [f"    {_s(k)}: {_s(v)},\n" for k, v in cad.rotulos.items()]
    out.append("}\n")
    return "".join(out)


def render_ts_bloco(cad: Cadastro) -> str:
    L = [MARCA_INI + "\n",
         "// GERADO por `python -m civico_etl.cadastro gerar` a partir de etl/cadastro/fontes.toml. NÃO EDITE aqui: edite o cadastro e gere de novo.\n",
         "// everyHours = de quanto em quanto tempo a agenda do ETL (etl/civico_etl/schedule.py, Task.every_h) lê a fonte; maxAgeHours = prazo do site.\n",
         "// test_schedule.py confere os dois contra schedule.py (mesma régua do `run-due`) e test_cadastro*.py confere este bloco contra o cadastro.\n",
         "export const SOURCE_META: Record<string, SourceMeta> = {\n"]
    for f in _publicadas(cad):
        L.append(f"  {json.dumps(f.slug)}: {{\n    brings: {json.dumps(f.traz, ensure_ascii=False)},\n    cadence: {json.dumps(f.cadencia, ensure_ascii=False)},\n"
                 f"    everyHours: {f.cada_horas},\n    maxAgeHours: {f.sla_horas},\n  }},\n")
    L.append("};\n" + MARCA_FIM)
    return "".join(L)


def render_ts(cad: Cadastro, atual: str) -> str:
    """`atual` = conteúdo de sources.ts; troca só o trecho entre os marcadores."""
    i, j = atual.find(MARCA_INI), atual.find(MARCA_FIM)
    if i < 0 or j < i:
        raise CadastroInvalido(f"{SOURCES_TS.name}: marcadores {MARCA_INI} e {MARCA_FIM} ausentes")
    return atual[:i] + render_ts_bloco(cad) + atual[j + len(MARCA_FIM):]


def render_catalogo_json(cad: Cadastro) -> str:
    from .catalogo import COLETORES

    saida = []
    for c in COLETORES:
        saida.append({
            "id": c.id,
            "rotulo": cad.rotulos[c.id],
            "territorio": c.territorio,
            "fontes": [f.slug for f in c.fontes],
            "modos": [m for m in ("descobrir", "recoletar", "reprocessar") if c.modos[m].suporta],
            "modos_recusados": {m: c.modos[m].motivo for m in ("descobrir", "recoletar", "reprocessar") if not c.modos[m].suporta},
            "recortes": list(c.recortes_aceitos),
            "exige_chave": c.env is not None,
        })
    return json.dumps({"fonte": "etl/cadastro + etl/civico_etl/catalogo (COLETORES)", "coletores": saida}, ensure_ascii=False, sort_keys=True, indent=2) + "\n"


def copias(cad: Cadastro) -> dict[Path, str]:
    """Caminho -> conteúdo esperado de cada cópia gerada."""
    return {
        GERADO_PY: render_py(cad),
        SOURCES_TS: render_ts(cad, SOURCES_TS.read_text(encoding="utf-8")),
        CATALOGO_JSON: render_catalogo_json(cad),
    }


def divergentes(cad: Cadastro) -> list[Path]:
    out = []
    for p, esperado in copias(cad).items():
        atual = p.read_text(encoding="utf-8") if p.exists() else None
        if atual != esperado:
            out.append(p)
    return out


def gerar(cad: Cadastro) -> list[Path]:
    """Escreve as cópias que mudaram (LF, UTF-8) e devolve quais mudaram. Segunda chamada devolve []."""
    mudou = []
    for p, esperado in copias(cad).items():
        atual = p.read_text(encoding="utf-8") if p.exists() else None
        if atual != esperado:
            p.write_text(esperado, encoding="utf-8", newline="\n")
            mudou.append(p)
    return mudou


def catalogo_json() -> str:
    """Único gerador de catalogo.json (o .mjs da web chama esta função)."""
    return render_catalogo_json(carregar())


# ------------------------------------------------------------------ projeção no banco

_COLS_FONTE = ("orgao_slug", "nome", "url_padrao", "licenca", "origem", "acesso", "formato", "nivel_confianca", "grupo", "sla_horas", "cada_horas",
               "exige_chave", "cadencia", "traz")
_COLS_CONJ = ("fonte_slug", "territorio", "incremental", "politica_ausentes", "tabela_destino", "denominador_delete", "faixa_volume",
              "contrato_entrada", "regras_normalizacao")
_EVENTOS_DE_MUDANCA = (("nome", "nome"), ("url_padrao", "url"), ("licenca", "licenca"))  # coluna de cad_fontes -> tipo do evento


def _linha_fonte(f: Fonte) -> dict[str, Any]:
    return {"orgao_slug": f.orgao, "nome": f.nome, "url_padrao": f.url_padrao, "licenca": f.licenca, "origem": f.origem, "acesso": f.acesso,
            "formato": f.formato, "nivel_confianca": f.nivel_confianca, "grupo": f.grupo, "sla_horas": f.sla_horas, "cada_horas": f.cada_horas,
            "exige_chave": f.exige_chave, "cadencia": f.cadencia, "traz": f.traz}


def _linha_conj(c: Conjunto) -> dict[str, Any]:
    return {"fonte_slug": c.fonte, "territorio": c.territorio, "incremental": c.incremental, "politica_ausentes": c.politica_ausentes,
            "tabela_destino": c.tabela_destino, "denominador_delete": c.denominador_delete, "faixa_volume": c.faixa_volume,
            "contrato_entrada": c.contrato_entrada, "regras_normalizacao": c.regras_normalizacao}


@dataclass
class Projecao:
    inseridos: dict[str, int] = field(default_factory=dict)
    alterados: dict[str, int] = field(default_factory=dict)
    eventos: int = 0
    orfas: dict[str, list[str]] = field(default_factory=dict)  # linha do banco que não está mais no cadastro (nunca é apagada)
    faltando_em_sources: list[str] = field(default_factory=list)  # origem seed ou migração sem linha em `sources`: erro
    job_sem_linha: list[str] = field(default_factory=list)  # origem job ainda sem linha em `sources`: normal antes da primeira carga
    divergentes_de_sources: list[str] = field(default_factory=list)  # nome, url ou licença diferentes de `sources`

    def mudou(self) -> bool:
        return bool(sum(self.inseridos.values()) or sum(self.alterados.values()) or self.eventos)


def projetar(conn: Any, cad: Cadastro | None = None) -> Projecao:
    """Projeta o cadastro em cad_*. Idempotente: segunda rodada não altera linha, `atualizado_em` nem evento. Roda numa transação
    (ou savepoint, se o chamador já abriu uma); quem chama decide o commit. Nunca apaga linha e nunca sobrescreve estado operacional."""
    from psycopg.types.json import Jsonb

    cad = cad or carregar()
    res = Projecao()

    def jb(v: Any) -> Any:
        return Jsonb(v) if isinstance(v, dict) else v

    def contar(d: dict[str, int], t: str) -> None:
        d[t] = d.get(t, 0) + 1

    with conn.transaction():
        conn.execute("select pg_advisory_xact_lock(hashtext('cadastro.projetar'))")
        # órgãos
        atuais = {r["slug"]: r for r in conn.execute("select slug, nome, nome_completo, esfera, descricao from cad_orgaos")}
        for o in cad.orgaos:
            novo = {"nome": o.nome, "nome_completo": o.nome_completo, "esfera": o.esfera, "descricao": o.descricao}
            a = atuais.get(o.slug)
            if a is None:
                conn.execute("insert into cad_orgaos (slug, nome, nome_completo, esfera, descricao) values (%s, %s, %s, %s, %s)",
                             (o.slug, o.nome, o.nome_completo, o.esfera, o.descricao))
                contar(res.inseridos, "cad_orgaos")
            elif any(a[k] != v for k, v in novo.items()):
                conn.execute("update cad_orgaos set nome = %s, nome_completo = %s, esfera = %s, descricao = %s, atualizado_em = now() where slug = %s",
                             (o.nome, o.nome_completo, o.esfera, o.descricao, o.slug))
                contar(res.alterados, "cad_orgaos")
        res.orfas["cad_orgaos"] = sorted(set(atuais) - {o.slug for o in cad.orgaos})

        # fontes (+ eventos)
        atuais = {r["slug"]: r for r in conn.execute(f"select slug, {', '.join(_COLS_FONTE)} from cad_fontes")}
        for f in cad.fontes:
            novo = _linha_fonte(f)
            a = atuais.get(f.slug)
            if a is None:
                conn.execute(f"insert into cad_fontes (slug, {', '.join(_COLS_FONTE)}) values (%s{', %s' * len(_COLS_FONTE)})",
                             (f.slug, *(novo[c] for c in _COLS_FONTE)))
                conn.execute("insert into cad_fonte_eventos (fonte_slug, tipo, depois, detalhe) values (%s, 'criada', %s, %s)",
                             (f.slug, Jsonb({"nome": f.nome, "url_padrao": f.url_padrao, "licenca": f.licenca}), "projeção do cadastro"))
                contar(res.inseridos, "cad_fontes")
                res.eventos += 1
            elif any(a[c] != novo[c] for c in _COLS_FONTE):
                for col, tipo in _EVENTOS_DE_MUDANCA:
                    if a[col] != novo[col]:
                        conn.execute("insert into cad_fonte_eventos (fonte_slug, tipo, antes, depois, detalhe) values (%s, %s, %s, %s, %s)",
                                     (f.slug, tipo, Jsonb({col: a[col]}), Jsonb({col: novo[col]}), "mudança no cadastro"))
                        res.eventos += 1
                sets = ", ".join(f"{c} = %s" for c in _COLS_FONTE)
                conn.execute(f"update cad_fontes set {sets}, atualizado_em = now() where slug = %s", (*(novo[c] for c in _COLS_FONTE), f.slug))
                contar(res.alterados, "cad_fontes")
            # estado operacional: só nasce; nunca é sobrescrito pela projeção
            # sla_horas_efetivo fica nulo = sem override (o SLA vigente é coalesce(efetivo, cad_fontes.sla_horas)): mudar o SLA no TOML chega a quem lê
            cur = conn.execute("insert into cad_fonte_estado (fonte_slug) values (%s) on conflict (fonte_slug) do nothing", (f.slug,))
            if cur.rowcount:
                contar(res.inseridos, "cad_fonte_estado")
        res.orfas["cad_fontes"] = sorted(set(atuais) - {f.slug for f in cad.fontes})

        # conjuntos
        atuais = {r["dataset"]: r for r in conn.execute(f"select dataset, {', '.join(_COLS_CONJ)} from cad_conjuntos")}
        for c in cad.conjuntos:
            novo = _linha_conj(c)
            a = atuais.get(c.dataset)
            if a is None:
                conn.execute(f"insert into cad_conjuntos (dataset, {', '.join(_COLS_CONJ)}) values (%s{', %s' * len(_COLS_CONJ)})",
                             (c.dataset, *(jb(novo[k]) for k in _COLS_CONJ)))
                contar(res.inseridos, "cad_conjuntos")
            elif any(a[k] != novo[k] for k in _COLS_CONJ):
                sets = ", ".join(f"{k} = %s" for k in _COLS_CONJ)
                conn.execute(f"update cad_conjuntos set {sets}, atualizado_em = now() where dataset = %s", (*(jb(novo[k]) for k in _COLS_CONJ), c.dataset))
                contar(res.alterados, "cad_conjuntos")
        res.orfas["cad_conjuntos"] = sorted(set(atuais) - {c.dataset for c in cad.conjuntos})

        # `sources`: o gerador não cria a linha (migração publicada não se edita); confere que existe e que nome, url e licença batem
        src = {r["slug"]: r for r in conn.execute("select slug, name, url, license from sources")}
        for f in cad.fontes:
            s = src.get(f.slug)
            if s is None:
                (res.job_sem_linha if f.origem == "job" else res.faltando_em_sources).append(f.slug)
            elif (s["name"], s["url"], s["license"]) != (f.nome, f.url_padrao, f.licenca):
                res.divergentes_de_sources.append(f.slug)
    for t, lista in res.orfas.items():
        if lista:
            log.warning("cadastro: %s tem linha(s) fora do cadastro (não apagadas): %s", t, ", ".join(lista))
    if res.faltando_em_sources:
        log.warning("cadastro: fonte(s) sem linha em `sources`: %s", ", ".join(res.faltando_em_sources))
    if res.divergentes_de_sources:
        log.warning("cadastro: nome, url ou licença diferem de `sources` em: %s", ", ".join(res.divergentes_de_sources))
    return res


# ------------------------------------------------------------------ CLI


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    cmd = args[0] if args else ""
    if cmd not in ("gerar", "conferir", "projetar"):
        print(__doc__)
        return 2
    cad = carregar()
    probs = conferir_catalogo(cad)
    if probs:
        print("cadastro diverge do catálogo de coletores:\n  " + "\n  ".join(probs), file=sys.stderr)
        return 1
    if cmd == "gerar":
        mudou = gerar(cad)
        print("gerado: " + (", ".join(str(p.relative_to(REPO)) for p in mudou) if mudou else "nada mudou"))
        return 0
    if cmd == "conferir":
        d = divergentes(cad)
        for p in d:
            print(f"DIVERGE do cadastro: {p.relative_to(REPO)} (rode: python -m civico_etl.cadastro gerar)", file=sys.stderr)
        print("cópias geradas conferem com o cadastro" if not d else "")
        return 1 if d else 0
    from .db import connect

    logging.basicConfig(level=logging.INFO)
    conn = connect()
    try:
        r = projetar(conn, cad)
        conn.commit()
    finally:
        conn.close()
    print(f"projeção: inseridos={r.inseridos} alterados={r.alterados} eventos={r.eventos} órfãs={ {k: v for k, v in r.orfas.items() if v} }")
    return 1 if r.faltando_em_sources else 0


if __name__ == "__main__":
    raise SystemExit(main())
