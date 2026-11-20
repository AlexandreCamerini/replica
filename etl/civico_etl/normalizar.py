"""Regras de normalização nomeadas e versionadas (D338.5, F6).

Cada regra é uma função pura e determinística, sem rede e sem banco, registrada como `nome@versão`. O dicionário
(`etl/cadastro/dicionario/*.toml`, campo `normalizacao`) declara a regra POR COLUNA; um job aplica `aplicar("nome@1", valor)`.
Uma regra publicada nunca muda: comportamento novo é `nome@2`, e as duas convivem.

  nome_proprio@1       = util.titlecase_pt (igual, sem NFC: NFC fica para @2, porque os reparos legados chamam titlecase_pt direto).
                         None, vazio ou só espaço -> "".
  uf@1                 strip + maiúsculas; vazio -> None; duas letras A-Z passam (inclui BR e ZZ do TSE); outro formato -> None.
  moeda_centavos@1     texto em reais no formato do Brasil -> centavos (int). ESTRITO, espelha receita_arrecadacao.parse_reais:
                       vírgula decimal; ponto só como milhar em grupos de 3; "1234.56" levanta ValorInvalido; vazio -> None;
                       sentinela ("#NULO#") e qualquer tipo que não seja texto levantam ValorInvalido; arredondamento half-even.
                       NÃO é util.cents (frouxo: aceita ponto decimal e trata "-1" como nulo).
  data_fuso_brasilia@1 texto, date ou datetime -> datetime com fuso America/Sao_Paulo. Texto sem fuso = hora de Brasília (fold=0
                       em hora ambígua); com Z ou offset converte para Brasília; só data = meia-noite de Brasília. Vazio, sentinela
                       ou ilegível -> None. Diverge de util.parse_ts_br (que trunca em 19 caracteres e ignora offset): não é substituto.

Idempotência: f(f(x)) == f(x) para nome_proprio, uf e data_fuso_brasilia. Em moeda_centavos a saída é int (centavos) e a entrada é
texto em reais: o ponto fixo é `ja_normalizado(saida)` e o teste reescreve a saída como texto em reais.

Amostra do bruto (`col_amostras_brutas`, migração 0195): `aplicar(..., campo=(tabela, coluna))` guarda até 20 pares
bruto/normalizado por (run, tabela, coluna) no Run corrente (`portao.RUN_ATUAL`) quando `ETL_AMOSTRAS_BRUTAS=1`; o job chama
`gravar_amostras(conn)` ao fim. Desligado por padrão. Coluna `sensivel` no dicionário nunca é amostrada.
"""

from __future__ import annotations

import logging
import os
import re
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Callable

from . import util

log = logging.getLogger("etl.normalizar")

LIMITE_AMOSTRAS = 20
BRT = util.BRT


class RegraDesconhecida(ValueError):
    """Regra ou versão que não existe no registro."""


class ValorInvalido(ValueError):
    """Valor fora do contrato da regra (a regra estrita falha alto, nunca adivinha)."""


# ------------------------------------------------------------------ regras


def nome_proprio_v1(v: str | None) -> str:
    return util.titlecase_pt(v)


_RE_UF = re.compile(r"^[A-Z]{2}$")


def uf_v1(v: str | None) -> str | None:
    if v is None:
        return None
    s = v.strip().upper()
    return s if _RE_UF.match(s) else None


_RE_MILHAR = re.compile(r"-?[0-9]{1,3}(\.[0-9]{3})+(,[0-9]+)?")
_RE_SIMPLES = re.compile(r"-?[0-9]+(,[0-9]+)?")


def moeda_centavos_v1(v: str | None) -> int | None:
    if v is None:
        return None
    if not isinstance(v, str):  # inclui int, float e bool: ambíguos entre reais e centavos
        raise ValorInvalido(f"moeda_centavos@1 só aceita texto em reais, veio {type(v).__name__}")
    s = v.strip()
    if not s:
        return None
    if "." in s and not _RE_MILHAR.fullmatch(s):
        raise ValorInvalido(f"ponto que não é de milhar: {s!r}")
    if "." not in s and not _RE_SIMPLES.fullmatch(s):  # só dígitos ASCII: nada de "1e3", "1_000", "NaN", "Infinity" nem dígito não latino
        raise ValorInvalido(f"valor ilegível: {s!r}")
    t = s.replace(".", "").replace(",", ".")
    try:
        return int((Decimal(t) * 100).to_integral_value())
    except InvalidOperation as e:
        raise ValorInvalido(f"valor ilegível: {s!r}") from e


def ja_normalizado_moeda(v: Any) -> bool:
    """Saída válida de moeda_centavos@1 (int, não bool) ou None."""
    return v is None or (isinstance(v, int) and not isinstance(v, bool))


_SENT_DATA = {"", "#NULO#", "#NE#", "-1", "-3"}
_FORMATOS_NAIVE = ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M")
_RE_ISO_FUSO = re.compile(r"^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$")


def data_fuso_brasilia_v1(v: str | date | datetime | None) -> datetime | None:
    if v is None:
        return None
    if isinstance(v, datetime):  # antes de date: datetime é subclasse
        return v.replace(tzinfo=BRT) if v.tzinfo is None else v.astimezone(BRT)
    if isinstance(v, date):
        return util.midnight_br(v)
    if not isinstance(v, str):
        raise ValorInvalido(f"data_fuso_brasilia@1 não aceita {type(v).__name__}")
    s = v.strip()
    if s in _SENT_DATA:
        return None
    if _RE_ISO_FUSO.match(s):
        try:
            return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(BRT)
        except ValueError:
            return None
    for fmt in _FORMATOS_NAIVE:
        try:
            return datetime.strptime(s, fmt).replace(tzinfo=BRT)
        except ValueError:
            continue
    d = util.parse_date(s) if re.fullmatch(r"\d{2}/\d{2}/\d{4}|\d{4}-\d{2}-\d{2}", s) else None
    return util.midnight_br(d) if d else None


# ------------------------------------------------------------------ registro


@dataclass(frozen=True)
class Regra:
    nome: str
    versao: int
    fn: Callable[[Any], Any]
    tipos_negocio: tuple[str, ...]  # tipo_negocio do dicionário com que a regra combina
    unidade: str | None = None  # unidade exigida na coluna, quando houver

    @property
    def ref(self) -> str:
        return f"{self.nome}@{self.versao}"


REGRAS: dict[str, Regra] = {
    r.ref: r
    for r in (
        Regra("nome_proprio", 1, nome_proprio_v1, ("nome",)),
        Regra("uf", 1, uf_v1, ("codigo",)),
        Regra("moeda_centavos", 1, moeda_centavos_v1, ("moeda",), "centavos_brl"),
        Regra("data_fuso_brasilia", 1, data_fuso_brasilia_v1, ("instante",)),
    )
}
_RE_REF = re.compile(r"^([a-z][a-z0-9_]*)@([1-9][0-9]*)$")


def resolver(ref: str) -> Regra:
    """`nome@N` -> Regra. Levanta RegraDesconhecida para formato ruim, nome inexistente ou versão inexistente."""
    if not isinstance(ref, str) or not _RE_REF.match(ref):
        raise RegraDesconhecida(f"referência de regra mal formada: {ref!r} (esperado nome@versão, ex.: uf@1)")
    r = REGRAS.get(ref)
    if r is None:
        nome = ref.split("@")[0]
        vers = sorted(x.versao for x in REGRAS.values() if x.nome == nome)
        if vers:
            raise RegraDesconhecida(f"{ref}: versão desconhecida (existem: {', '.join(f'{nome}@{x}' for x in vers)})")
        raise RegraDesconhecida(f"{ref}: regra inexistente (existem: {', '.join(sorted(REGRAS))})")
    return r


# ------------------------------------------------------------------ amostras


def amostras_ligadas() -> bool:
    return os.environ.get("ETL_AMOSTRAS_BRUTAS", "") == "1"


def _sensivel(tabela: str, coluna: str) -> bool:
    try:
        from . import dicionario

        t = dicionario.carregar().get(tabela)
        return bool(t and any(c.nome == coluna and c.sensivel for c in t.coluna))
    except Exception:  # dicionário ilegível não pode derrubar a carga; na dúvida, não amostra
        return True


class Amostras:
    """Até LIMITE_AMOSTRAS pares distintos (bruto, normalizado) por (tabela, coluna, regra), com prioridade para os que MUDARAM."""

    def __init__(self, limite: int = LIMITE_AMOSTRAS) -> None:
        self.limite = limite
        self.itens: dict[tuple[str, str, str], list[tuple[str, str, bool]]] = {}
        self._barradas: dict[tuple[str, str], bool] = {}

    def registrar(self, tabela: str, coluna: str, ref: str, bruto: Any, norm: Any) -> None:
        k2 = (tabela, coluna)
        if k2 not in self._barradas:
            self._barradas[k2] = _sensivel(tabela, coluna)
        if self._barradas[k2]:
            return
        b, n = "" if bruto is None else str(bruto), "" if norm is None else str(norm)
        lista = self.itens.setdefault((tabela, coluna, ref), [])
        mudou = b != n
        if any(x[0] == b for x in lista):
            return
        if len(lista) < self.limite:
            lista.append((b, n, mudou))
        elif mudou:
            for i in range(len(lista) - 1, -1, -1):  # troca o último inalterado
                if not lista[i][2]:
                    lista[i] = (b, n, mudou)
                    break

    def gravar(self, conn: Any, run_id: Any) -> int:
        """Grava em col_amostras_brutas, em savepoint próprio. Tabela ausente ou falha de insert: avisa e segue (nunca derruba o run)."""
        if not self.itens or run_id is None:
            return 0
        try:
            with conn.transaction():
                if not conn.execute("select to_regclass('public.col_amostras_brutas') is not null as ok").fetchone()["ok"]:
                    return 0
                n = 0
                for (tabela, coluna, ref), lista in sorted(self.itens.items()):
                    for b, nn, _ in lista[: self.limite]:
                        conn.execute(
                            "insert into col_amostras_brutas (run_id, tabela, coluna, regra, bruto, normalizado) values (%s, %s, %s, %s, %s, %s)",
                            (run_id, tabela, coluna, ref, b, nn),
                        )
                        n += 1
                return n
        except Exception as e:  # noqa: BLE001
            log.warning("amostras brutas não gravadas: %s", e)
            return 0


def _amostras_do_run() -> tuple[Amostras, Any] | None:
    from . import portao

    r = portao.RUN_ATUAL.get()
    if r is None:
        return None
    a = getattr(r, "_amostras", None)
    if a is None:
        a = Amostras()
        r._amostras = a
    return a, r.id


def aplicar(ref: str, valor: Any, *, campo: tuple[str, str] | None = None) -> Any:
    """Aplica a regra nomeada. Com `campo=(tabela, coluna)` e ETL_AMOSTRAS_BRUTAS=1, guarda a amostra no run corrente."""
    out = resolver(ref).fn(valor)
    if campo is not None and amostras_ligadas():
        ctx = _amostras_do_run()
        if ctx:
            ctx[0].registrar(campo[0], campo[1], ref, valor, out)
    return out


def gravar_amostras(conn: Any) -> int:
    """Chamado pelo job ao fim da carga: grava as amostras acumuladas no run corrente (0 se desligado)."""
    if not amostras_ligadas():
        return 0
    ctx = _amostras_do_run()
    return ctx[0].gravar(conn, ctx[1]) if ctx else 0
