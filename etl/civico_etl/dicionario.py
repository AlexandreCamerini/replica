"""Dicionário de dados (D338.5, F3b): etl/cadastro/dicionario/<tabela>.toml descreve cada coluna lida pelo `web_reader`.

A verdade é o TOML (`tomllib` + pydantic). Daqui saem:
  - `cad_colunas` (projeção no banco, `projetar`; tabela criada na migração 0180);
  - a migração de `comment on` (`db/migrations/0181_dicionario_comentarios.sql`, gerada, com marca na 1ª linha);
  - `web/src/lib/admin/dicionario-gerado.ts` (dado puro para o console, sem lógica).

Uso (de etl/):  python -m civico_etl.dicionario gerar [--migracao NOME.sql] | conferir | validar | projetar | esquema
  gerar     escreve o .ts e a migração de comentários; só toca o arquivo se o conteúdo mudou (segunda rodada = sem diff).
            Migração publicada não se edita: depois que a 0181 for aplicada, uma mudança no dicionário sai numa migração nova
            (`gerar --migracao 0186_dicionario_v2.sql`, que é um retrato completo e idempotente). `conferir` olha a migração gerada de maior número.
  conferir  sai 1 se o .ts ou a migração de comentários diverge do dicionário (puro, sem banco).
  validar   confronta o dicionário com o banco (ETL_DATABASE_URL): colunas lidas pelo web_reader, domínio x check, unidade, nulável, sensível. Sai 1 com problemas.
  projetar  grava cad_colunas (ETL_DATABASE_URL). Nunca apaga linha.
  esquema   imprime em JSON o que o banco expõe ao web_reader (insumo para escrever o TOML de uma tabela nova).

Regras que o validador faz cumprir (ADR D338.5):
  1. toda coluna que o `web_reader` lê tem entrada (e toda entrada aponta para coluna que existe);
  2. `dominio` é igual, como conjunto, ao check constraint `col = ANY (ARRAY[...])` da coluna; sem check não há `dominio`;
  3. coluna monetária ou de contagem tem `unidade` (por nome: UNIDADE_POR_NOME; por tipo de negócio: moeda, contagem, percentual, medida);
  4. coluna `sensivel` não pode ser legível pelo `web_reader`;
  5. `nulavel` confere com o banco; tipo de negócio confere com o tipo do Postgres onde a relação é inequívoca.
"""

from __future__ import annotations

import json
import logging
import re
import sys
import tomllib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator

from . import normalizar

log = logging.getLogger("etl.dicionario")

ETL = Path(__file__).resolve().parents[1]
REPO = ETL.parent
DICIONARIO = ETL / "cadastro" / "dicionario"
MIGRACOES = REPO / "db" / "migrations"
TS_GERADO = REPO / "web" / "src" / "lib" / "admin" / "dicionario-gerado.ts"
MIGRACAO_PADRAO = "0181_dicionario_comentarios.sql"
MARCA_MIGRACAO = "-- GERADO por `python -m civico_etl.dicionario gerar`"
ROLE_PUBLICO = "web_reader"

TIPOS_NEGOCIO = (
    "identificador",  # chave própria da linha (uuid, bigint sequencial)
    "referencia",  # chave estrangeira para outra tabela
    "identificador_externo",  # código da fonte (id da Câmara, sequencial TSE, número de processo)
    "categoria",  # valor de um conjunto fechado (status, tipo, resultado)
    "nome",  # nome próprio ou rótulo legível
    "texto",  # texto livre
    "codigo",  # código curto (UF, IBGE, sigla, número de partido, slug)
    "url",
    "documento",  # CPF, CNPJ ou outro documento de pessoa/entidade
    "contato",  # e-mail, telefone, endereço
    "data",
    "instante",
    "ano",
    "moeda",
    "contagem",
    "percentual",  # proporção ou índice em %, ou fração 0–1
    "medida",  # grandeza numérica que não é moeda nem contagem
    "indicador",  # booleano
    "estrutura",  # json ou lista
    "hash",
    "ordem",  # posição, sequência
    "geografia",  # coordenada ou geometria
)
UNIDADES = (
    "centavos_brl", "reais_brl", "contagem", "votos", "habitantes", "percentual_0_100", "fracao_0_1", "dias", "segundos",
    "variavel",  # a unidade depende de outra coluna da linha (a `regra` diz qual)
)
OBJETOS = ("tabela", "visao")
TIPOS_COM_UNIDADE = {"moeda", "contagem", "percentual", "medida"}
UNIDADE_POR_NOME = re.compile(r"(_cents$|^amount|(^|_)votes($|_)|_count$|^n_|^rows_|_total$|^pct_|_pct$|^population$)")
# tipo de negócio -> tipos do Postgres aceitos (só onde a relação é inequívoca)
PG_POR_TIPO = {
    "data": {"date"},
    "instante": {"timestamp with time zone", "timestamp without time zone"},
    "indicador": {"boolean"},
    "estrutura": {"jsonb", "json", "text[]", "uuid[]", "integer[]", "bigint[]"},
    "moeda": {"integer", "bigint", "smallint", "numeric"},
    "contagem": {"integer", "bigint", "smallint", "numeric"},
}
_RE_NUM = re.compile(r"^numeric(\(\d+,\d+\))?$")


class DicionarioInvalido(ValueError):
    """O TOML do dicionário não obedece ao contrato (todos os problemas vêm juntos na mensagem)."""


def _linha_unica(v: str, campo: str) -> str:
    v = v.strip()
    if not v:
        raise ValueError(f"{campo}: texto não vazio obrigatório")
    if re.search(r"[\x00-\x1f\x7f]", v):
        raise ValueError(f"{campo}: uma linha só, sem caractere de controle")
    return v


class Coluna(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    nome: str = Field(pattern=r"^[a-z_][a-z0-9_]*$")
    tipo_negocio: Literal[TIPOS_NEGOCIO]  # type: ignore[valid-type]
    dominio: list[str] | None = None
    unidade: Literal[UNIDADES] | None = None  # type: ignore[valid-type]
    nulavel: bool
    regra: str  # regra ou origem curta (uma frase)
    sensivel: bool = False
    normalizacao: str | None = None  # regra nomeada e versionada de civico_etl.normalizar (nome@N), ex.: uf@1

    @model_validator(mode="after")
    def _normalizacao(self) -> "Coluna":
        if self.normalizacao is None:
            return self
        try:
            r = normalizar.resolver(self.normalizacao)
        except normalizar.RegraDesconhecida as e:
            raise ValueError(f"normalizacao: {e}") from e
        if self.sensivel:
            raise ValueError("normalizacao: coluna sensivel não declara regra (a amostra do bruto iria para col_amostras_brutas)")
        if self.tipo_negocio not in r.tipos_negocio:
            raise ValueError(f"normalizacao: {r.ref} combina com tipo_negocio {list(r.tipos_negocio)}, não {self.tipo_negocio!r}")
        if r.unidade and self.unidade != r.unidade:
            raise ValueError(f"normalizacao: {r.ref} exige unidade {r.unidade!r}")
        return self

    @field_validator("regra")
    @classmethod
    def _regra(cls, v: str) -> str:
        v = _linha_unica(v, "regra")
        if len(v) > 300:
            raise ValueError("regra: no máximo 300 caracteres (é uma frase, não um parágrafo)")
        return v

    @field_validator("dominio")
    @classmethod
    def _dominio(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        if not v or len(set(v)) != len(v) or any(not isinstance(x, str) or not x for x in v):
            raise ValueError("dominio: lista não vazia de textos distintos")
        return v


class Tabela(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    tabela: str = Field(pattern=r"^[a-z_][a-z0-9_]*$")
    objeto: Literal[OBJETOS] = "tabela"  # type: ignore[valid-type]
    descricao: str
    coluna: list[Coluna] = Field(min_length=1)

    @field_validator("descricao")
    @classmethod
    def _descricao(cls, v: str) -> str:
        v = _linha_unica(v, "descricao")
        if len(v) > 400:
            raise ValueError("descricao: no máximo 400 caracteres")
        return v

    @property
    def colunas(self) -> list[Coluna]:
        return self.coluna


def carregar(dir_: Path = DICIONARIO) -> dict[str, Tabela]:
    """Lê e valida etl/cadastro/dicionario/*.toml. Levanta DicionarioInvalido com todos os problemas. Chave = nome da tabela, em ordem alfabética."""
    erros: list[str] = []
    out: dict[str, Tabela] = {}
    for p in sorted(dir_.glob("*.toml")):
        try:
            with open(p, "rb") as f:
                bruto = tomllib.load(f)
            t = Tabela.model_validate(bruto)
        except (tomllib.TOMLDecodeError, ValidationError) as e:
            erros.append(f"{p.name}: {e}")
            continue
        if t.tabela != p.stem:
            erros.append(f"{p.name}: `tabela` ({t.tabela!r}) tem de ser o nome do arquivo ({p.stem!r})")
        nomes = [c.nome for c in t.coluna]
        rep = sorted({n for n in nomes if nomes.count(n) > 1})
        if rep:
            erros.append(f"{p.name}: coluna repetida {rep}")
        out[t.tabela] = t
    if erros:
        raise DicionarioInvalido("dicionário inválido:\n  " + "\n  ".join(erros))
    return out


# ------------------------------------------------------------------ o que o banco expõe


@dataclass(frozen=True)
class ColunaBanco:
    nome: str
    tipo_pg: str
    nulavel: bool
    legivel: bool  # o web_reader lê (privilégio de tabela ou de coluna)
    dominio_check: frozenset[str] | None  # conjunto do check `col = ANY (ARRAY[...])`; None = sem check desse formato
    comentario: str | None = None


@dataclass(frozen=True)
class TabelaBanco:
    nome: str
    objeto: str  # tabela | visao
    colunas: dict[str, ColunaBanco] = field(default_factory=dict)

    @property
    def legivel(self) -> bool:
        return any(c.legivel for c in self.colunas.values())


_RE_ANY = re.compile(r"^CHECK \(+\s*\(?\"?([a-z_][a-z0-9_]*)\"? = ANY \(ARRAY\[(.*)\]\)\)+\s*\)$", re.S)
_RE_IGUAL = re.compile(r"^CHECK \(+\s*\(?\"?([a-z_][a-z0-9_]*)\"? = ('(?:[^']|'')*'|-?\d+)(?:::\w+)?\)+\s*\)$")
_RE_ITEM = re.compile(r"'((?:[^']|'')*)'(?:::[\w ]+)?|(-?\d+(?:\.\d+)?)")


def dominio_do_check(definicao: str) -> tuple[str, frozenset[str]] | None:
    """`CHECK ((col = ANY (ARRAY['a'::text, 'b'::text])))` -> ('col', {'a','b'}); `col = 'x'` -> ('col', {'x'}). Outro formato (faixa, regex, várias colunas) -> None."""
    m = _RE_ANY.match(definicao.strip())
    if m:
        itens = [(i.group(1).replace("''", "'") if i.group(1) is not None else i.group(2)) for i in _RE_ITEM.finditer(m.group(2))]
        return m.group(1), frozenset(itens)
    m = _RE_IGUAL.match(definicao.strip())
    if m:
        v = m.group(2)
        return m.group(1), frozenset([v[1:-1].replace("''", "'") if v.startswith("'") else v])
    return None


def esquema(conn: Any, role: str = ROLE_PUBLICO) -> dict[str, TabelaBanco]:
    """Relações do schema public com ao menos uma coluna legível pelo `role` (privilégio de tabela ou de coluna). Vazio se o role não existe."""
    if not conn.execute("select 1 from pg_roles where rolname = %s", (role,)).fetchone():
        return {}
    cols = conn.execute(
        """select c.relname, c.relkind, a.attnum, a.attname, format_type(a.atttypid, a.atttypmod) as tipo, not a.attnotnull as nulavel,
                  has_column_privilege(%s, c.oid, a.attnum, 'SELECT') as legivel, d.description
           from pg_class c
           join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
           left join pg_description d on d.objoid = c.oid and d.classoid = 'pg_class'::regclass and d.objsubid = a.attnum
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
           order by c.relname, a.attnum""",
        (role,),
    ).fetchall()
    checks: dict[tuple[str, str], frozenset[str]] = {}
    for r in conn.execute(
        """select c.relname, pg_get_constraintdef(k.oid) as def
           from pg_constraint k join pg_class c on c.oid = k.conrelid
           where c.relnamespace = 'public'::regnamespace and k.contype = 'c' and array_length(k.conkey, 1) = 1"""
    ):
        r = dict(r)
        achado = dominio_do_check(r["def"])
        if achado:
            col, conj = achado
            k = (r["relname"], col)
            checks[k] = checks[k] & conj if k in checks else conj  # dois checks de lista na mesma coluna: vale a interseção
    tabelas: dict[str, TabelaBanco] = {}
    for r in cols:
        t = tabelas.setdefault(r["relname"], TabelaBanco(r["relname"], {"v": "visao", "m": "matview"}.get(r["relkind"], "tabela")))
        t.colunas[r["attname"]] = ColunaBanco(r["attname"], r["tipo"], bool(r["nulavel"]), bool(r["legivel"]), checks.get((r["relname"], r["attname"])), r["description"])
    return {n: t for n, t in tabelas.items() if t.legivel}


# ------------------------------------------------------------------ validação


def unidade_exigida(nome: str, tipo_negocio: str) -> bool:
    return bool(UNIDADE_POR_NOME.search(nome)) or tipo_negocio in TIPOS_COM_UNIDADE


def validar(dic: dict[str, Tabela], banco: dict[str, TabelaBanco]) -> list[str]:
    """Confronta o dicionário com o que o banco expõe. Lista de problemas; vazia = confere."""
    probs: list[str] = []
    for nome, tb in sorted(banco.items()):
        t = dic.get(nome)
        if t is None:
            probs.append(f"{nome}: tabela lida por {ROLE_PUBLICO} sem dicionário (crie etl/cadastro/dicionario/{nome}.toml)")
            continue
        if t.objeto != tb.objeto:
            probs.append(f"{nome}: objeto é {tb.objeto!r} no banco e {t.objeto!r} no dicionário")
        no_dic = {c.nome for c in t.coluna}
        for cb in tb.colunas.values():
            if cb.legivel and cb.nome not in no_dic:
                probs.append(f"{nome}.{cb.nome}: coluna lida por {ROLE_PUBLICO} sem entrada no dicionário")
    for nome, t in sorted(dic.items()):
        tb = banco.get(nome)
        completo = tb
        if tb is None:
            probs.append(f"{nome}: dicionário de tabela que {ROLE_PUBLICO} não lê (ou que não existe); só tabela lida pelo site entra no dicionário")
            continue
        for c in t.coluna:
            q = f"{nome}.{c.nome}"
            cb = completo.colunas.get(c.nome) if completo else None
            if cb is None:
                probs.append(f"{q}: coluna do dicionário não existe no banco")
                continue
            if c.nulavel != cb.nulavel:
                probs.append(f"{q}: nulavel={c.nulavel} no dicionário e {cb.nulavel} no banco")
            decl = frozenset(c.dominio) if c.dominio is not None else None
            if cb.dominio_check is not None and decl != cb.dominio_check:
                probs.append(f"{q}: domínio diverge do check constraint (dicionário {sorted(decl) if decl else None}, check {sorted(cb.dominio_check)})")
            if cb.dominio_check is None and decl is not None:
                probs.append(f"{q}: domínio declarado, mas a coluna não tem check constraint de lista (a regra vai em `regra`)")
            if unidade_exigida(c.nome, c.tipo_negocio) and c.unidade is None:
                probs.append(f"{q}: coluna monetária ou de contagem sem unidade")
            if c.sensivel and cb.legivel:
                probs.append(f"{q}: coluna sensivel legível pelo {ROLE_PUBLICO} (revogue o privilégio ou corrija a marca)")
            aceitos = PG_POR_TIPO.get(c.tipo_negocio)
            if aceitos and cb.tipo_pg not in aceitos and not (c.tipo_negocio in ("moeda", "contagem", "percentual", "medida") and _RE_NUM.match(cb.tipo_pg)):
                probs.append(f"{q}: tipo de negócio {c.tipo_negocio!r} não combina com o tipo {cb.tipo_pg!r} do banco")
    return probs


# ------------------------------------------------------------------ cópias geradas


def _sql(v: str) -> str:
    return "'" + v.replace("'", "''") + "'"


def comentario_coluna(c: Coluna) -> str:
    partes = [c.tipo_negocio]
    if c.unidade:
        partes.append(f"unidade {c.unidade}")
    if c.dominio:
        partes.append("domínio " + "|".join(c.dominio))
    if not c.nulavel:
        partes.append("obrigatória")
    if c.normalizacao:
        partes.append(f"normalização {c.normalizacao}")
    cab = " · ".join(partes)
    return f"{cab}: {c.regra}" + (" [SENSÍVEL]" if c.sensivel else "")


def render_migracao(dic: dict[str, Tabela]) -> str:
    L = [MARCA_MIGRACAO + " a partir de etl/cadastro/dicionario/*.toml. NÃO EDITE: edite o dicionário e gere de novo.\n",
         "-- D338.5 (F3b): `comment on` de cada tabela, visão e coluna do dicionário, para quem inspeciona o banco (\\d+) e para o Supabase Studio.\n",
         "-- Retrato completo e idempotente: pode ser reaplicado. Só muda comentário; nenhuma tabela, coluna, privilégio ou dado muda. Para desfazer: `comment on ... is null`.\n",
         "-- Migração publicada não se edita: uma mudança no dicionário sai numa migração nova (`gerar --migracao NNNN_nome.sql`).\n"]
    for nome, t in sorted(dic.items()):
        L.append(f"comment on {'view' if t.objeto == 'visao' else 'table'} public.\"{nome}\" is {_sql(t.descricao)};\n")
        for c in t.coluna:
            L.append(f"comment on column public.\"{nome}\".\"{c.nome}\" is {_sql(comentario_coluna(c))};\n")
    return "".join(L)


def render_ts(dic: dict[str, Tabela]) -> str:
    tabelas = [
        {
            "tabela": t.tabela,
            "objeto": t.objeto,
            "descricao": t.descricao,
            "colunas": [
                {"nome": c.nome, "tipo": c.tipo_negocio, "dominio": c.dominio, "unidade": c.unidade, "nulavel": c.nulavel, "regra": c.regra, "sensivel": c.sensivel}
                for c in t.coluna
            ],
        }
        for _, t in sorted(dic.items())
    ]
    tipos = " | ".join(json.dumps(x) for x in TIPOS_NEGOCIO)
    unids = " | ".join(json.dumps(x) for x in UNIDADES)
    return (
        "// GERADO por `python -m civico_etl.dicionario gerar` a partir de etl/cadastro/dicionario/*.toml. NÃO EDITE: edite o dicionário e gere de novo.\n"
        "// Dado puro, sem lógica. test_dicionario.py falha se este arquivo divergir do dicionário.\n\n"
        f"export type TipoNegocio = {tipos};\n"
        f"export type Unidade = {unids};\n\n"
        "export interface ColunaDicionario {\n  nome: string;\n  tipo: TipoNegocio;\n  dominio: string[] | null;\n  unidade: Unidade | null;\n"
        "  nulavel: boolean;\n  regra: string;\n  sensivel: boolean;\n}\n\n"
        "export interface TabelaDicionario {\n  tabela: string;\n  objeto: \"tabela\" | \"visao\";\n  descricao: string;\n  colunas: ColunaDicionario[];\n}\n\n"
        "export const DICIONARIO: TabelaDicionario[] = " + json.dumps(tabelas, ensure_ascii=False, indent=2) + ";\n"
    )


def migracao_gerada_atual(dir_: Path | None = None) -> Path | None:
    """A migração gerada de maior número (a que vale hoje)."""
    achadas = [p for p in sorted((dir_ or MIGRACOES).glob("*.sql")) if p.read_text(encoding="utf-8").startswith(MARCA_MIGRACAO)]
    return achadas[-1] if achadas else None


def divergentes(dic: dict[str, Tabela]) -> list[Path]:
    out = []
    atual = TS_GERADO.read_text(encoding="utf-8") if TS_GERADO.exists() else None
    if atual != render_ts(dic):
        out.append(TS_GERADO)
    m = migracao_gerada_atual()
    if m is None or m.read_text(encoding="utf-8") != render_migracao(dic):
        out.append(m or MIGRACOES / MIGRACAO_PADRAO)
    return out


def gerar(dic: dict[str, Tabela], migracao: str | None = None) -> list[Path]:
    """Escreve as cópias que mudaram (LF, UTF-8). Sem `migracao`: cria a 0181 se não há migração gerada; se há e ela diverge, RECUSA (DicionarioInvalido),
    porque migração publicada não se edita: use `--migracao NNNN_nome.sql` (nova, ou o nome da vigente enquanto ela ainda não foi aplicada). Segunda chamada devolve []."""
    mudou = []
    vigente = migracao_gerada_atual()
    if migracao is None and vigente is not None and vigente.read_text(encoding="utf-8") != render_migracao(dic):
        raise DicionarioInvalido(f"{vigente.name} já existe e diverge do dicionário: não a reescrevo (migração aplicada não se edita). "
                                 f"Gere uma nova com `gerar --migracao NNNN_nome.sql` (ou repita o nome da vigente, só se ela ainda não foi aplicada em nenhum ambiente).")
    alvo_m = MIGRACOES / migracao if migracao else (vigente or MIGRACOES / MIGRACAO_PADRAO)
    for p, esperado in ((TS_GERADO, render_ts(dic)), (alvo_m, render_migracao(dic))):
        atual = p.read_text(encoding="utf-8") if p.exists() else None
        if atual != esperado:
            p.write_text(esperado, encoding="utf-8", newline="\n")
            mudou.append(p)
    return mudou


# ------------------------------------------------------------------ projeção no banco

_COLS = ("ordem", "objeto", "tipo_negocio", "dominio", "unidade", "nulavel", "regra", "sensivel", "legivel_publico", "normalizacao")


def projetar(conn: Any, dic: dict[str, Tabela] | None = None) -> dict[str, Any]:
    """Projeta o dicionário em cad_colunas. Idempotente (segunda rodada não altera linha nem `atualizado_em`); nunca apaga linha."""
    dic = dic if dic is not None else carregar()
    banco = esquema(conn)
    # 0196 pendente (código novo contra banco antigo): projeta sem `normalizacao`, em vez de quebrar o seed
    tem_norm = bool(conn.execute("select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cad_colunas' and column_name = 'normalizacao'").fetchone())
    COLS = _COLS if tem_norm else tuple(k for k in _COLS if k != "normalizacao")
    res: dict[str, Any] = {"inseridos": 0, "alterados": 0, "orfas": []}
    with conn.transaction():
        conn.execute("select pg_advisory_xact_lock(hashtext('dicionario.projetar'))")
        atuais = {(r["tabela"], r["coluna"]): r for r in conn.execute(f"select tabela, coluna, {', '.join(COLS)} from cad_colunas")}
        vistos = set()
        for nome, t in sorted(dic.items()):
            tb = banco.get(nome)
            for i, c in enumerate(t.coluna, start=1):
                cb = tb.colunas.get(c.nome) if tb else None
                if c.sensivel and cb and cb.legivel:
                    raise DicionarioInvalido(f"{nome}.{c.nome}: coluna sensivel legível pelo {ROLE_PUBLICO}; corrija antes de projetar (validar aponta)")
                novo = {"ordem": i, "objeto": t.objeto, "tipo_negocio": c.tipo_negocio, "dominio": c.dominio, "unidade": c.unidade, "nulavel": c.nulavel,
                        "regra": c.regra, "sensivel": c.sensivel, "legivel_publico": bool(cb and cb.legivel), "normalizacao": c.normalizacao}
                vistos.add((nome, c.nome))
                a = atuais.get((nome, c.nome))
                if a is None:
                    conn.execute(f"insert into cad_colunas (tabela, coluna, {', '.join(COLS)}) values (%s, %s{', %s' * len(COLS)})",
                                 (nome, c.nome, *(novo[k] for k in COLS)))
                    res["inseridos"] += 1
                elif any(a[k] != novo[k] for k in COLS):
                    sets = ", ".join(f"{k} = %s" for k in COLS)
                    conn.execute(f"update cad_colunas set {sets}, atualizado_em = now() where tabela = %s and coluna = %s", (*(novo[k] for k in COLS), nome, c.nome))
                    res["alterados"] += 1
        res["orfas"] = sorted(f"{t}.{c}" for t, c in set(atuais) - vistos)
    if res["orfas"]:
        log.warning("dicionario: %d linha(s) de cad_colunas fora do dicionário (não apagadas): %s", len(res["orfas"]), ", ".join(res["orfas"][:10]))
    return res


# ------------------------------------------------------------------ CLI


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    cmd = args[0] if args else ""
    if cmd not in ("gerar", "conferir", "validar", "projetar", "esquema"):
        print(__doc__)
        return 2
    if cmd == "esquema":
        from .db import connect

        conn = connect()
        try:
            e = esquema(conn)
        finally:
            conn.close()
        print(json.dumps({n: {"objeto": t.objeto, "colunas": [{"nome": c.nome, "tipo": c.tipo_pg, "nulavel": c.nulavel, "legivel": c.legivel,
                                                                  "dominio_check": sorted(c.dominio_check) if c.dominio_check else None, "comentario": c.comentario}
                                                                 for c in t.colunas.values()]} for n, t in sorted(e.items())}, ensure_ascii=False, indent=1))
        return 0
    try:
        dic = carregar()
    except DicionarioInvalido as e:
        print(e, file=sys.stderr)
        return 1
    if cmd == "gerar":
        nome = args[args.index("--migracao") + 1] if "--migracao" in args else None
        try:
            mudou = gerar(dic, nome)
        except DicionarioInvalido as e:
            print(e, file=sys.stderr)
            return 1
        print("gerado: " + (", ".join(str(p.relative_to(REPO)) for p in mudou) if mudou else "nada mudou"))
        return 0
    if cmd == "conferir":
        d = divergentes(dic)
        for p in d:
            print(f"DIVERGE do dicionário: {p.relative_to(REPO)} (rode: python -m civico_etl.dicionario gerar --migracao NNNN_nome.sql; sem a flag só o .ts é atualizado e a migração vigente é preservada)", file=sys.stderr)
        print("cópias geradas conferem com o dicionário" if not d else "")
        return 1 if d else 0
    from .db import connect

    logging.basicConfig(level=logging.INFO)
    conn = connect()
    try:
        if cmd == "validar":
            probs = validar(dic, esquema(conn))
            for p in probs:
                print(p, file=sys.stderr)
            print(f"dicionário confere com o banco ({len(dic)} tabelas)" if not probs else f"{len(probs)} problema(s)")
            return 1 if probs else 0
        r = projetar(conn, dic)
        conn.commit()
    finally:
        conn.close()
    print(f"projeção: inseridos={r['inseridos']} alterados={r['alterados']} órfãs={len(r['orfas'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
