"""Contrato de entrada: o que a fonte precisa trazer para a carga gravar. Chamado pelo job, dentro do run e ANTES da primeira escrita.

Por que existe: o parse dos jobs usa `.get`, então um campo renomeado na fonte vira NULL gravado com run verde (auditoria A1, emendas) e uma
chave de envelope renomeada vira leitura vazia com run verde (A2, pauta). Aqui o desvio vira ContractViolation: o run fecha `failed`, o
carimbo não anda e o dado anterior fica no ar. A agenda alerta pela falha da tarefa.

Verificações, todas opcionais:
  required             chaves que os itens BRUTOS precisam ter (presença da chave, não do valor). Falha se a chave some de mais de
                       `1 - min_presence` dos itens: renomear um campo tira a chave de todos; campo que a fonte omite quando nulo não derruba.
  non_null             como `required`, mas o valor também não pode ser nulo (campo de que o filtro do job depende: nulo em todos = leitura vazia).
  max_null_ratio       teto de fração nula por coluna nas linhas JÁ PARSEADAS (dicts). Pega mudança de formato que o parse devolve como None.
  max_reject_ratio     teto de itens brutos que o parse rejeitou (len(raw) - len(rows)). Pega mudança de tipo que faz o parse recusar tudo.
  min_rows_vs_history  fração mínima do volume lido contra a mediana de `rows_read` dos últimos runs `succeeded`. Só vale com
                       `min_history` runs no histórico; antes disso deixa nota e passa. None = dataset que pode vir vazio.

`slack`: nulos e rejeições até este número absoluto nunca violam (lote pequeno: 1 nulo em 8 linhas não é 12% de desvio de formato).

`mode="warn"` só anota as violações no run (para calibrar um contrato novo antes de ligar).
Saída operacional sem mexer em código: ETL_CONTRACT_WARN=<prefixo de dataset>[,<prefixo>...] (ou `*`) rebaixa o contrato para aviso nos
datasets que casam. É como se destrava uma queda LEGÍTIMA de volume: o run em modo aviso grava, fecha `succeeded` e entra no histórico,
e a mediana volta a andar. Sem isso o dataset ficaria parado para sempre (run falho não entra na mediana).
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from statistics import median
from typing import Any, Mapping, Sequence


class ContractViolation(RuntimeError):
    """A entrada não cumpre o contrato do dataset: nada é gravado."""


@dataclass(frozen=True)
class Contract:
    required: tuple[str, ...] = ()
    non_null: tuple[str, ...] = ()
    min_presence: float = 0.5
    max_null_ratio: Mapping[str, float] = field(default_factory=dict)
    max_reject_ratio: float | None = None
    slack: int = 2
    min_rows_vs_history: float | None = None
    history_runs: int = 8
    min_history: int = 3
    mode: str = "enforce"  # ou "warn"

    def __post_init__(self) -> None:
        if self.mode not in ("enforce", "warn"):
            raise ValueError(f"mode inválido: {self.mode}")


def expect(payload: Any, path: Sequence[str], what: str) -> Any:
    """Desce pelo envelope da resposta (`path`) e devolve o que há no fim. Chave ausente ou nível que não é objeto = contrato quebrado.
    Para o envelope, não para os itens: `{"AgendaPlenario": {...}}` sem a chave esperada hoje vira lista vazia em silêncio."""
    cur = payload
    for i, k in enumerate(path):
        if not isinstance(cur, dict) or k not in cur:
            achou = sorted(cur)[:8] if isinstance(cur, dict) else type(cur).__name__
            raise ContractViolation(f"{what}: falta a chave '{'.'.join(path[: i + 1])}' na resposta (veio: {achou}); a fonte mudou de formato?")
        cur = cur[k]
    return cur


def shape_problems(raw_items: Sequence[Any], rows: Sequence[Mapping[str, Any]] | None, c: Contract) -> list[str]:
    """Violações de forma (tudo menos o volume contra o histórico). Pura."""
    out: list[str] = []
    n = len(raw_items)
    if n:
        for k in c.required:
            have = sum(1 for it in raw_items if isinstance(it, dict) and k in it)
            if have < c.min_presence * n:
                out.append(f"campo '{k}' presente em {have} de {n} itens da fonte (mínimo {c.min_presence:.0%}); renomeado ou removido?")
        for k in c.non_null:
            have = sum(1 for it in raw_items if isinstance(it, dict) and it.get(k) is not None)
            if have < c.min_presence * n:
                out.append(f"campo '{k}' preenchido em {have} de {n} itens da fonte (mínimo {c.min_presence:.0%}); renomeado, removido ou esvaziado?")
        if c.max_reject_ratio is not None and rows is not None:
            rej = n - len(rows)
            if rej > max(c.max_reject_ratio * n, c.slack):
                out.append(f"{rej} de {n} itens da fonte rejeitados pelo parse ({rej / n:.0%} > teto de {c.max_reject_ratio:.0%}); tipo ou formato de campo-chave mudou?")
    if rows:
        for col, top in c.max_null_ratio.items():
            nulls = sum(1 for r in rows if r.get(col) is None)
            if nulls > max(top * len(rows), c.slack):
                out.append(f"coluna '{col}' nula em {nulls} de {len(rows)} linhas ({nulls / len(rows):.0%} > teto de {top:.0%}); formato mudou?")
    return out


def downgraded(dataset: str, env: Mapping[str, str] | None = None) -> bool:
    """ETL_CONTRACT_WARN casa com este dataset? Prefixos separados por vírgula; `*` = todos."""
    raw = (os.environ if env is None else env).get("ETL_CONTRACT_WARN", "")
    return any(p == "*" or dataset.startswith(p) for p in (x.strip() for x in raw.split(",")) if p)


def history_median(conn: Any, dataset: str, n: int, *, like: bool = False) -> tuple[float | None, int]:
    """(mediana de rows_read, quantos runs) dos últimos `n` runs `succeeded` que informaram a leitura. `like`: `dataset` é padrão LIKE
    (famílias com nome variável, ex. agenda.camara.%)."""
    op = "like" if like else "="
    got = [r["rows_read"] for r in conn.execute(
        f"select rows_read from ingest_runs where dataset {op} %s and status = 'succeeded' and rows_read is not null order by started_at desc limit %s",
        (dataset, n)).fetchall()]
    return (float(median(got)) if got else None), len(got)


def check(r: Any, raw_items: Sequence[Any], rows: Sequence[Mapping[str, Any]] | None, c: Contract, *, history: str | None = None) -> None:
    """Confere a entrada do run `r` contra `c`. Registra a leitura em `r.rows_read` se o job ainda não registrou.
    `history`: padrão LIKE do histórico de volume; por padrão, o próprio dataset do run."""
    if r.rows_read is None:
        r.read(len(raw_items))
    bad = shape_problems(raw_items, rows, c)
    if c.min_rows_vs_history is not None:
        med, k = history_median(r.conn, history or r.dataset, c.history_runs, like=history is not None)
        if k < c.min_history:
            r.note(f"contrato de volume ainda sem histórico ({k} de {c.min_history} runs com leitura registrada): não aplicado")
        elif len(raw_items) < c.min_rows_vs_history * med:
            bad.append(f"{len(raw_items)} itens lidos, menos que {c.min_rows_vs_history:.0%} da mediana dos últimos {k} runs ({med:.0f}); leitura truncada ou fonte incompleta?")
    if not bad:
        return
    if c.mode == "warn" or downgraded(r.dataset):
        for b in bad:
            r.note(f"contrato (aviso, não aplicado): {b}")
        return
    raise ContractViolation(f"{r.dataset}: entrada fora do contrato, nada gravado. " + " | ".join(bad)
                            + f" [se a mudança na fonte for legítima: ETL_CONTRACT_WARN={r.dataset} grava em modo aviso]")
