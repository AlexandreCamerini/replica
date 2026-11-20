"""Portões de consistência do coletor (D338.3, replica/adr-d338-coletor.md).

Portão de carga (D338.3a), dentro da transação do db.run, antes do commit:
  - `apagar`: todo delete de ausentes passa por aqui. Conta o escopo (denominador), lista as chaves que sairiam, bloqueia acima do
    limite (padrão 10%) e registra o delta (col_deltas). Lista vazia da fonte com escopo cheio = 100% = bloqueado.
  - `medir`: tamanho do conjunto na tabela de destino depois da carga. O contrato de volume compara com a mediana dos últimos
    5 runs succeeded do mesmo dataset; com menos de 5, só registra. Conjunto incremental só é cobrado por queda.
  Reprovado = PortaoReprovado: o db.run desfaz a carga, fecha como `bloqueado` e o carimbo não anda. O dado anterior fica no ar.

Portão de publicação (D338.3b), depois da derivação: `publicar` roda as invariantes globais (checks.run_checks) e só invalida o
cache do site se nenhuma quebrou. Limite declarado: o dado já está gravado; sem o revalidate ele aparece quando o cache expira
(TTL de 1 h) ou num cache frio. É contenção, não isolamento.
"""

from __future__ import annotations

import logging
import os
import statistics
from datetime import date
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, Sequence

import httpx
import psycopg
from psycopg import sql

if TYPE_CHECKING:
    from .db import Run

log = logging.getLogger("etl.portao")

LIMITE_DELETE_PADRAO = 0.10
PISO_DELETE = 5  # até 5 linhas a fração não bloqueia (conjunto pequeno muda muito em %); esvaziar o escopo bloqueia sempre
FAIXA_PADRAO = (0.30, 1.00)  # cai até 30% ou sobe até 100% da mediana
MIN_RUNS = 5
MAX_CHAVES = 10_000

# Faixa própria por prefixo de dataset (o primeiro prefixo que casa vale). Pico legítimo conhecido entra aqui, nunca desligando o portão.
FAIXAS: dict[str, tuple[float, float]] = {
    "tse.": (0.30, 3.00),  # ano eleitoral multiplica candidaturas e contas
}
# Conjunto que só cresce: o pico não é cobrado, só a queda. Além destes prefixos, todo dataset do ano corrente (`*.{ano}`) cresce
# ao longo do ano (cota, presença, verba das ALEs) e entra aqui automaticamente (_incremental).
INCREMENTAIS: tuple[str, ...] = ()

ENV_FORCAR = "ETL_FORCAR_DELETE"  # justificativa; posta pela CLI (--forcar-delete DATASET JUSTIFICATIVA)
ENV_FORCAR_DATASET = "ETL_FORCAR_DELETE_DATASET"  # prefixo de dataset a que a justificativa vale (vazio = recusa)
ENV_ACEITAR_VOLUME = "ETL_ACEITAR_VOLUME"  # justificativa do --aceitar-volume DATASET JUSTIFICATIVA
ENV_ACEITAR_DATASET = "ETL_ACEITAR_VOLUME_DATASET"
MIN_JUSTIFICATIVA = 15


RUN_ATUAL: ContextVar["Run | None"] = ContextVar("run_atual", default=None)  # posto pelo db.run; helpers de job não recebem o Run


class PortaoReprovado(Exception):
    """Portão de carga reprovou: o run vira `bloqueado`, a carga volta atrás e a CLI sai com 3."""

    def __init__(self, regra: str, motivo: str):
        super().__init__(f"{regra}: {motivo}")
        self.regra = regra
        self.motivo = motivo


@dataclass
class Etapa:
    etapa: str
    situacao: str  # ok | reprovada | registrada
    regra: str | None = None
    medido: int | None = None
    esperado_min: int | None = None
    esperado_max: int | None = None
    motivo: str | None = None


@dataclass
class Delta:
    tabela: str
    escopo: str
    apagadas: int
    denominador: int
    limite: float | None
    bloqueado: bool = False
    forcado_justificativa: str | None = None
    chaves: list[str] = field(default_factory=list)
    desfeito: bool = False  # o run terminou failed/bloqueado e o rollback desfez este delete


def _justificativa(env: str, env_ds: str, dataset: str | None) -> str | None:
    """A justificativa só vale para o dataset (ou prefixo) nomeado junto dela: forçar um conjunto não libera os outros da mesma chamada."""
    j, ds = (os.environ.get(env) or "").strip(), (os.environ.get(env_ds) or "").strip()
    if not j or not ds or dataset is None or not dataset.startswith(ds):
        return None
    return j


def justificativa_forcada(dataset: str | None) -> str | None:
    return _justificativa(ENV_FORCAR, ENV_FORCAR_DATASET, dataset)


def volume_aceito(dataset: str | None) -> str | None:
    """`--aceitar-volume` ou `--forcar-delete` nomeando o dataset: quem força o delete de um conjunto que encolheu aceita o tamanho novo dele."""
    return (_justificativa(ENV_ACEITAR_VOLUME, ENV_ACEITAR_DATASET, dataset)
            or _justificativa(ENV_FORCAR, ENV_FORCAR_DATASET, dataset))


def exigir_sem_bloqueio(r: "Run") -> None:
    """Job que capturou o PortaoReprovado (um `except Exception` em volta de `apagar`) e seguiu: o run não fecha como succeeded."""
    ruim = [d for d in r.deltas if d.bloqueado]
    reprovada = [e for e in r.etapas if e.situacao == "reprovada"]
    if ruim or reprovada:
        e = reprovada[0] if reprovada else None
        raise PortaoReprovado((e.regra if e else None) or "proporcao_delete", (e.motivo if e else None) or f"{ruim[0].tabela}: delete bloqueado e ignorado pelo job")


def validar_justificativa(j: str | None) -> str:
    j = (j or "").strip()
    if len(j) < MIN_JUSTIFICATIVA:
        raise ValueError(f"--forcar-delete exige justificativa com pelo menos {MIN_JUSTIFICATIVA} caracteres")
    return j


# ------------------------------------------------------------------ portão de carga


def apagar(
    conn: psycopg.Connection,
    tabela: str,
    *,
    escopo: str,
    escopo_params: Sequence[Any] = (),
    alvo: str,
    alvo_params: Sequence[Any] = (),
    chave: str = "source_key",
    limite: float | None = LIMITE_DELETE_PADRAO,
    rotulo: str | None = None,
    r: "Run | None" = None,
) -> int:
    """Apaga `escopo AND alvo` de `tabela` com trava de proporção: bloqueia se esvaziaria o escopo ou se passa de PISO_DELETE linhas
    e de `limite` do escopo. `escopo` e `alvo` são SQL fixo do job (nunca dado externo);
    os valores vão em `*_params`. Denominador = linhas do escopo antes do delete. `limite=None` só registra (substitui escopo).

    Devolve quantas linhas apagou. Acima do limite, sem --forcar-delete: PortaoReprovado (nada apagado; o db.run desfaz o resto).
    Fora de um db.run (helper chamado direto) a trava vale do mesmo jeito; só não há onde registrar o delta."""
    r = r if r is not None else RUN_ATUAL.get()
    t = sql.Identifier(tabela)
    esc, alv, ch = sql.SQL(escopo), sql.SQL(alvo), sql.SQL(chave)
    den = conn.execute(sql.SQL("select count(*) as n from {} where ({})").format(t, esc), list(escopo_params)).fetchone()["n"]
    if limite is None:  # só registra (substitui escopo): contar basta; guardar até 10.000 chaves por run, todo dia, é custo sem uso
        chaves = []
        n = conn.execute(sql.SQL("select count(*) as n from {} where ({}) and ({})").format(t, esc, alv), [*escopo_params, *alvo_params]).fetchone()["n"]
    else:
        chaves = [str(x["k"]) for x in conn.execute(
            sql.SQL("select ({})::text as k from {} where ({}) and ({})").format(ch, t, esc, alv), [*escopo_params, *alvo_params])]
        n = len(chaves)
    d = Delta(tabela, rotulo or escopo, n, den, limite, chaves=chaves[:MAX_CHAVES])
    esvazia = den > 0 and n == den
    if n and limite is not None and (esvazia or (n > PISO_DELETE and n / den > limite)):
        forcado = justificativa_forcada(r.dataset if r is not None else None)
        if not forcado:
            d.bloqueado = True
            motivo = (f"{tabela} ({d.escopo}): apagaria {n} de {den} ({n / den:.0%})"
                      + (": esvaziaria o escopo (leitura vazia ou truncada?)" if esvazia else f", limite {limite:.0%}"))
            if r is not None:
                r.deltas.append(d)
                r.etapas.append(Etapa("portao_carga", "reprovada", "proporcao_delete", n, None, int(den * limite), motivo))
            raise PortaoReprovado("proporcao_delete", motivo)
        d.forcado_justificativa = forcado
        log.warning("delete forçado em %s: %d de %d; justificativa: %s", tabela, n, den, forcado)
        if r is not None:
            r.note(f"delete forçado em {tabela}: {n} de {den}; justificativa: {forcado}")
    if n:
        conn.execute(sql.SQL("delete from {} where ({}) and ({})").format(t, esc, alv), [*escopo_params, *alvo_params])
        log.info("%s (%s): %d de %d apagadas (ausentes na fonte)", tabela, d.escopo, n, den)
    if r is not None:
        r.deleted(n)
        r.deltas.append(d)
    return n


def medir(conn: psycopg.Connection, tabela: str, *, escopo: str, escopo_params: Sequence[Any] = (), r: "Run | None" = None) -> int:
    """Tamanho do conjunto depois da carga. Chame uma vez por tabela do conjunto, depois do upsert; várias tabelas somam."""
    r = r if r is not None else RUN_ATUAL.get()
    n = conn.execute(sql.SQL("select count(*) as n from {} where ({})").format(sql.Identifier(tabela), sql.SQL(escopo)),
                     list(escopo_params)).fetchone()["n"]
    if r is not None:
        r.tamanho_conjunto = (r.tamanho_conjunto or 0) + int(n)
    return int(n)


def _faixa(dataset: str) -> tuple[float, float]:
    for p, f in FAIXAS.items():
        if dataset.startswith(p):
            return f
    return FAIXA_PADRAO


def _incremental(dataset: str, hoje: date | None = None) -> bool:
    ano = (hoje or date.today()).year
    return (bool(INCREMENTAIS) and dataset.startswith(INCREMENTAIS)) or dataset.endswith(f".{ano}")


def contrato_volume(conn: psycopg.Connection, r: "Run") -> None:
    """Compara r.tamanho_conjunto com a mediana dos últimos MIN_RUNS runs succeeded do dataset. Reprova com PortaoReprovado."""
    if r.tamanho_conjunto is None or not tem_portao(conn):
        return
    hist = [x["t"] for x in conn.execute(
        """select e.medido as t from col_etapas e join ingest_runs i on i.id = e.run_id
           where i.dataset = %s and i.status = 'succeeded' and e.regra = 'volume' and e.medido is not null and i.id <> %s
           order by i.started_at desc limit %s""", (r.dataset, r.id, MIN_RUNS))]
    n = r.tamanho_conjunto
    if len(hist) < MIN_RUNS:
        r.etapas.append(Etapa("portao_carga", "registrada", "volume", n, motivo=f"{len(hist)} run(s) de base; contrato começa com {MIN_RUNS}"))
        return
    med = statistics.median(hist)
    queda, pico = _faixa(r.dataset)
    lo, hi = int(med * (1 - queda)), (None if _incremental(r.dataset) else int(med * (1 + pico)))
    if n < lo or (hi is not None and n > hi):
        motivo = f"tamanho {n} fora da faixa [{lo}, {hi if hi is not None else '∞'}] (mediana {med:g} dos últimos {MIN_RUNS})"
        aceito = volume_aceito(r.dataset)
        if aceito:  # mudança real na fonte: passa com registro, e este run entra na mediana dos próximos
            r.etapas.append(Etapa("portao_carga", "ok", "volume", n, lo, hi, f"aceito por pessoa: {aceito}; {motivo}"))
            r.note(f"volume fora da faixa aceito: {aceito}")
            return
        r.etapas.append(Etapa("portao_carga", "reprovada", "volume", n, lo, hi, motivo))
        raise PortaoReprovado("volume", motivo)
    r.etapas.append(Etapa("portao_carga", "ok", "volume", n, lo, hi))


# ------------------------------------------------------------------ registro


def tem_portao(conn: psycopg.Connection) -> bool:
    """A migração 0160 está aplicada? Código novo contra banco antigo degrada: mede, mas não grava etapas nem usa `bloqueado`."""
    row = conn.execute("select to_regclass('public.col_etapas') is not null as ok").fetchone()
    return bool(row["ok"])


def gravar(conn: psycopg.Connection, r: "Run") -> None:
    """Grava etapas e deltas do run (chamado pelo fechamento do db.run, em qualquer status, depois do rollback quando houve)."""
    if not (r.etapas or r.deltas) or not tem_portao(conn):
        return
    for e in r.etapas:
        conn.execute(
            """insert into col_etapas (run_id, etapa, situacao, regra, medido, esperado_min, esperado_max, motivo)
               values (%s, %s, %s, %s, %s, %s, %s, %s)""",
            (r.id, e.etapa, e.situacao, e.regra, e.medido, e.esperado_min, e.esperado_max, (e.motivo or "")[:2000] or None))
    for d in r.deltas:
        conn.execute(
            """insert into col_deltas (run_id, tabela, escopo, apagadas, denominador, limite, bloqueado, desfeito, forcado_justificativa, chaves_apagadas)
               values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (r.id, d.tabela, d.escopo[:500], d.apagadas, d.denominador, d.limite, d.bloqueado, d.desfeito, d.forcado_justificativa, d.chaves))


def marcar_desfeitos(r: "Run") -> None:
    """Depois do rollback de um run failed/bloqueado, os deletes feitos voltaram: a auditoria tem de dizer isso."""
    for d in r.deltas:
        if not d.bloqueado:
            d.desfeito = True


# ------------------------------------------------------------------ portão de publicação


ENV_ADIADO = "ETL_PUBLICAR_ADIADO"  # o run-due põe nos subprocessos das tarefas: publica uma vez, no fim


def publicacao_adiada() -> bool:
    return os.environ.get(ENV_ADIADO) == "1"


def revalidar() -> bool:
    """Invalida o cache do site (tag `data`). Sem REVALIDATE_URL/SECRET não faz nada. Nunca levanta."""
    url, secret = os.environ.get("REVALIDATE_URL"), os.environ.get("REVALIDATE_SECRET")
    if not (url and secret):
        return False
    try:
        # `data` é a tag de toda leitura da camada web (web/src/lib/data/index.ts); invalida tudo uma vez.
        resp = httpx.post(url, json={"tags": ["data"]}, headers={"authorization": f"Bearer {secret}"}, timeout=30)
        if resp.status_code == 200:
            log.info("revalidate: %s", resp.text[:200])
            return True
        log.warning("revalidate respondeu %s (o dado novo aparece no próximo TTL): %s", resp.status_code, resp.text[:200])
    except httpx.HTTPError as e:
        log.warning("revalidate falhou (o dado novo aparece no próximo TTL): %s", e)
    return False


def publicar(conn: psycopg.Connection, origem: str, *, revalidar_cache: bool = True) -> int:
    """Portão de publicação: invariantes globais e, só se todas passam, revalidate. Devolve 0 (publicado ou nada a publicar) ou
    3 (bloqueado: o cache não é invalidado; o dado gravado aparece só no TTL)."""
    from .jobs.checks import run_checks

    quebradas = run_checks(conn)
    revalidou = False
    motivo = None
    if quebradas:
        motivo = f"{quebradas} invariante(s) quebrada(s): revalidate retido (o dado gravado aparece no TTL de até 1 h)"
        log.error("PUBLICAÇÃO BLOQUEADA: %s", motivo)
    elif revalidar_cache:
        revalidou = revalidar()
    try:
        if tem_portao(conn):
            conn.execute("insert into col_publicacoes (origem, invariantes_quebradas, revalidou, motivo) values (%s, %s, %s, %s)",
                         (origem, quebradas, revalidou, motivo))
        conn.commit()
    except psycopg.Error as e:  # registrar não segura a decisão
        conn.rollback()
        log.warning("col_publicacoes não gravou: %s", e)
    return 3 if quebradas else 0
