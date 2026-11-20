"""D338.6: avaliação da fonte. Gancho de fechamento de run que degrada e reativa fontes de forma automática.

`ao_fechar(conn, dataset)` roda no `finally` de db.run, depois do último rollback e antes de soltar o advisory lock do dataset. NUNCA levanta: banco sem as
migrações 0165/0185, role sem permissão, lock ocupado ou timeout viram `log.warning` (ou saída silenciosa) e a carga segue como estava.

Ligação run -> fonte: `ingest_runs.dataset` (instância concreta, `camara.votacoes.2025`) -> `cad_conjuntos.dataset` (padrão, `camara.votacoes.{ano}`) ->
`cad_fontes.slug`. O casamento é o da função SQL `cad_conjunto_de` (0185); `conjunto_de` é o espelho em Python e o teste confere que concordam.

Regras (ADR D338.6, emendas da F4):
  run finalizado = status <> 'running'. Ruim = failed ou bloqueado. Limpo = succeeded ou skipped_unchanged, sem etapa `reprovada` em col_etapas.
  Conjunto territorial = padrão com {ibge} ou {uf}: milhares de instâncias, então uma instância ruim não degrada a fonte; vale a proporção.
  Stream: nos conjuntos não territoriais (literais, {ano}, {YYYYMM*}) o stream é o PADRÃO inteiro, em ordem de tempo (a virada de ano ou de janela de agenda
  não esconde 2 falhas seguidas, e uma instância velha que nunca mais roda não trava a volta); nos territoriais, cada instância é um stream.
  ativa -> degradada: (a) conjunto não territorial: último run finalizado do stream é bloqueado, ou os 2 últimos são failed; (b) territorial: o último run
      do dataset é ruim (mesma regra) E a proporção de instâncias em problema na janela de 30 dias é >= 20% com >= 2 instâncias em problema; (c) SLA vencido.
  degradada -> ativa: (i) os 2 últimos runs do stream do padrão são limpos e posteriores ao último evento de estado; (ii) toda instância com run na janela
      está ok (territorial: < 20% ou < 2 instâncias não-ok); (iii) SLA não vencido.
  suspensa e aposentada: nunca saem por aqui (só por pedido de pessoa).
"""

from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Iterable, Sequence

log = logging.getLogger("etl.avaliacao")

JANELA_DIAS = 30
LIMIAR_TERRITORIAL = 0.20  # proporção de instâncias em problema (>=) que degrada; reativa só com proporção de não-ok abaixo disto
MIN_INSTANCIAS_EM_PROBLEMA = 2
VARREDURA_SLA_A_CADA_S = 60.0

PLACEHOLDERS = {
    "ano": "[0-9]{4}",
    "ibge": "[0-9]+",
    "uf": "[A-Za-z]{2}",
    "YYYYMMDD": "[0-9]{8}",
    "YYYYMM": "[0-9]{6}",
}
TERRITORIAIS = ("ibge", "uf")
_FORMA = re.compile(r"^(?:[^{}]*\{[A-Za-z]+\})*[^{}]*$")

# instante (monotônico) da última varredura de SLA deste processo; None = nunca rodou. Os testes reiniciam.
_ultima_varredura: float | None = None


# --------------------------------------------------------------------------------------------------------------------------------------------
# casamento dataset -> conjunto (espelho de cad_conjunto_de, 0185)
# --------------------------------------------------------------------------------------------------------------------------------------------
def padrao_regex(padrao: str) -> re.Pattern[str]:
    """Regex ancorada de um padrão de conjunto. Placeholder desconhecido ou chave mal formada levanta ValueError (o SQL devolve regex que nunca casa)."""
    if not _FORMA.match(padrao):
        raise ValueError(f"padrão de conjunto mal formado: {padrao!r}")
    partes = re.split(r"[{}]", padrao)
    saida = []
    for i, p in enumerate(partes):
        if i % 2 == 0:
            saida.append(re.escape(p))
        elif p in PLACEHOLDERS:
            saida.append(PLACEHOLDERS[p])
        else:
            raise ValueError(f"placeholder desconhecido {{{p}}} no padrão {padrao!r}")
    return re.compile("".join(saida))


def n_placeholders(padrao: str) -> int:
    return padrao.count("{")


def e_territorial(padrao: str) -> bool:
    return any(f"{{{t}}}" in padrao for t in TERRITORIAIS)


def conjunto_de(dataset: str, padroes: Iterable[str]) -> str | None:
    """Padrão de `padroes` a que o dataset pertence. Vários casando: o mais específico (menos placeholders; depois o mais longo; depois ordem alfabética)."""
    achados = []
    for p in padroes:
        try:
            rx = padrao_regex(p)
        except ValueError:
            continue  # o SQL também não casa; o teste do cadastro reprova o padrão
        if rx.fullmatch(dataset):
            achados.append(p)
    if not achados:
        return None
    return min(achados, key=lambda p: (n_placeholders(p), -len(p), p))


# --------------------------------------------------------------------------------------------------------------------------------------------
# decisão pura (sem banco)
# --------------------------------------------------------------------------------------------------------------------------------------------
@dataclass
class Inst:
    """Uma instância de dataset com run finalizado na janela."""

    dataset: str
    padrao: str
    ultimos: list[tuple[str, bool]] = field(default_factory=list)  # (status, limpo) dos 2 últimos finalizados, o mais recente primeiro
    ruim_na_janela: bool = False

    @property
    def territorial(self) -> bool:
        return e_territorial(self.padrao)

    @property
    def em_problema(self) -> bool:
        if not self.ultimos:
            return False
        if self.ultimos[0][0] == "bloqueado":
            return True
        return len(self.ultimos) >= 2 and self.ultimos[0][0] == "failed" and self.ultimos[1][0] == "failed"

    @property
    def ok(self) -> bool:
        if not self.ultimos or not self.ultimos[0][1]:
            return False
        return (not self.ruim_na_janela) or (len(self.ultimos) >= 2 and self.ultimos[1][1])


def regra_do_problema(i: Inst) -> str:
    return "run bloqueado" if i.ultimos and i.ultimos[0][0] == "bloqueado" else "2 runs failed seguidos"


def decidir(estado: str, d: Inst, instancias: Sequence[Inst], *, sla_vencido: bool, stream_limpo: bool) -> tuple[str, str] | None:
    """(novo_estado, regra) ou None. `instancias` = todas as da fonte com run na janela (inclui `d`); `stream_limpo` = item (i) da recuperação."""
    if estado == "ativa":
        if d.em_problema:
            if not d.territorial:
                return "degradada", regra_do_problema(d)
            irmas = [i for i in instancias if i.padrao == d.padrao]
            ruins = sum(1 for i in irmas if i.em_problema)
            if ruins >= MIN_INSTANCIAS_EM_PROBLEMA and ruins / len(irmas) >= LIMIAR_TERRITORIAL:
                return "degradada", f"{ruins} de {len(irmas)} instâncias em problema"
        if sla_vencido:
            return "degradada", "SLA vencido"
        return None
    if estado == "degradada":
        if sla_vencido or not stream_limpo or not instancias:
            return None
        por_padrao: dict[str, list[Inst]] = {}
        for i in instancias:
            por_padrao.setdefault(i.padrao, []).append(i)
        for padrao, grupo in por_padrao.items():
            nao_ok = sum(1 for i in grupo if not i.ok)
            if e_territorial(padrao):
                if nao_ok >= MIN_INSTANCIAS_EM_PROBLEMA and nao_ok / len(grupo) >= LIMIAR_TERRITORIAL:
                    return None
            elif nao_ok:
                return None
        return "ativa", "2 runs limpos seguidos"
    return None


# --------------------------------------------------------------------------------------------------------------------------------------------
# acesso ao banco
# --------------------------------------------------------------------------------------------------------------------------------------------
SQL_PRONTO = "select to_regclass('public.cad_fonte_estado') is not null and to_regprocedure('public.cad_conjunto_de(text)') is not null as ok"

SQL_PADROES = "select dataset, fonte_slug from cad_conjuntos"

SQL_DATASETS_DA_JANELA = """select distinct dataset from ingest_runs where status <> 'running' and started_at >= now() - make_interval(days => %(dias)s)"""

# `m` = (dataset, k): k é a chave do stream (o padrão, nos conjuntos não territoriais; o próprio dataset, nos territoriais). O casamento dataset -> padrão
# é feito em Python: chamar `cad_conjunto_de` linha a linha no SQL custava ~8 s com 5000 instâncias SAPL.
SQL_INSTANCIAS = """
with runs as (
  select m.k, i.status,
         i.status in ('succeeded', 'skipped_unchanged') and not exists (select 1 from col_etapas e where e.run_id = i.id and e.situacao = 'reprovada') as limpo,
         bool_or(i.status in ('failed', 'bloqueado')) over (partition by m.k) as ruim_na_janela,
         row_number() over (partition by m.k order by coalesce(i.finished_at, i.started_at) desc, i.started_at desc, i.created_at desc) as rn
  from (select unnest(%(datasets)s::text[]) as dataset, unnest(%(chaves)s::text[]) as k) m
  join ingest_runs i on i.dataset = m.dataset
  where i.status <> 'running' and i.started_at >= now() - make_interval(days => %(dias)s)
)
select k, status, limpo, rn, ruim_na_janela from runs where rn <= 2 order by k, rn
"""

SQL_STREAM = """
select r.status in ('succeeded', 'skipped_unchanged')
         and not exists (select 1 from col_etapas e where e.run_id = r.id and e.situacao = 'reprovada') as limpo,
       coalesce(r.finished_at, r.started_at) as fim
from ingest_runs r
where r.dataset = any(%s) and r.status <> 'running'
order by coalesce(r.finished_at, r.started_at) desc, r.started_at desc, r.created_at desc
limit 2
"""

SQL_ULTIMO_EVENTO = "select max(em) as em from cad_fonte_eventos where fonte_slug = %s and tipo = 'estado'"

SQL_SLA_VENCIDAS = """
select e.fonte_slug
from cad_fonte_estado e
join cad_fontes f on f.slug = e.fonte_slug
where e.fonte_slug = any(%s)
  and coalesce(e.sla_horas_efetivo, f.sla_horas) is not null
  and (select max(ds.refreshed_at) from dataset_stamps ds join sources s on s.id = ds.source_id where s.slug = e.fonte_slug)
        < now() - make_interval(hours => coalesce(e.sla_horas_efetivo, f.sla_horas))
"""


def conjuntos_do_banco(conn: Any) -> dict[str, str]:
    """padrão -> slug da fonte."""
    return {r["dataset"]: r["fonte_slug"] for r in conn.execute(SQL_PADROES).fetchall()}


def _chaves(conn: Any, fonte: str, mapa: dict[str, str], so: str | None = None) -> dict[str, tuple[str, str]]:
    """dataset -> (padrão, chave do stream) para os datasets da janela que pertencem à fonte. Chave = padrão (conjunto não territorial: o stream do conjunto
    inteiro, para que a virada de ano ou de janela de agenda não esconda 2 falhas seguidas) ou o dataset (territorial: instância)."""
    padroes = [p for p, f in mapa.items() if f == fonte]
    datasets = [r["dataset"] for r in conn.execute(SQL_DATASETS_DA_JANELA, {"dias": JANELA_DIAS}).fetchall()]
    p_so = conjunto_de(so, padroes) if so is not None else None
    out: dict[str, tuple[str, str]] = {}
    for ds in datasets:
        p = conjunto_de(ds, padroes)
        if p is None or mapa.get(p) != fonte:
            continue
        if so is not None and not (ds == so or (not e_territorial(p) and p == p_so)):
            continue  # caminho barato: o stream do dataset fechado (o padrão inteiro nos não territoriais; só a instância nos territoriais)
        out[ds] = (p, ds if e_territorial(p) else p)
    return out


def instancias_da_fonte(conn: Any, fonte: str, mapa: dict[str, str] | None = None, so: str | None = None) -> list[Inst]:
    """`Inst` por chave de stream da fonte com run finalizado na janela. `so` limita ao dataset dado (caminho barato do fechamento)."""
    mapa = mapa if mapa is not None else conjuntos_do_banco(conn)
    chaves = _chaves(conn, fonte, mapa, so)
    if not chaves:
        return []
    padrao_de = {k: p for p, k in chaves.values()}
    por: dict[str, Inst] = {}
    rows = conn.execute(SQL_INSTANCIAS, {"datasets": list(chaves), "chaves": [k for _, k in chaves.values()], "dias": JANELA_DIAS}).fetchall()
    for r in rows:
        i = por.setdefault(r["k"], Inst(r["k"], padrao_de[r["k"]], [], bool(r["ruim_na_janela"])))
        i.ultimos.append((r["status"], bool(r["limpo"])))
    return list(por.values())


def sla_vencidas(conn: Any, fontes: Sequence[str]) -> set[str]:
    """Fontes (entre as dadas) com SLA vigente vencido: o carimbo mais recente da fonte é mais velho que o SLA. Sem carimbo ou sem SLA: não vence."""
    if not fontes:
        return set()
    return {r["fonte_slug"] for r in conn.execute(SQL_SLA_VENCIDAS, (list(fontes),)).fetchall()}


def stream_limpo(conn: Any, datasets: Sequence[str], fonte: str) -> bool:
    """Os 2 últimos runs finalizados do stream são limpos e ambos terminaram DEPOIS do último evento de estado da fonte."""
    if not datasets:
        return False
    evento = conn.execute(SQL_ULTIMO_EVENTO, (fonte,)).fetchone()["em"]
    runs = conn.execute(SQL_STREAM, (list(datasets),)).fetchall()
    if len(runs) < 2:
        return False
    return all(r["limpo"] and (evento is None or _depois(r["fim"], evento)) for r in runs)


def _depois(a: datetime, b: datetime) -> bool:
    return a > b


def _definir_motivo(conn: Any, motivo: str) -> None:
    conn.execute("select set_config('civico.motivo_estado', %s, true)", (motivo[:500],))


def _mudar_estado(conn: Any, fonte: str, de: str, para: str, motivo: str) -> bool:
    """Define o motivo imediatamente antes do update (o gatilho da 0185 o grava no evento) e o limpa depois. Condicional ao estado lido."""
    _definir_motivo(conn, motivo)
    n = conn.execute("update cad_fonte_estado set estado = %s, atualizado_em = now() where fonte_slug = %s and estado = %s", (para, fonte, de)).rowcount
    _definir_motivo(conn, "")
    return n == 1


def _limites(conn: Any) -> None:
    conn.execute("set local lock_timeout = '2s'")
    conn.execute("set local statement_timeout = '15s'")


def _travar(conn: Any, fonte: str, *, esperar: bool = False) -> bool:
    """Trava de avaliação da fonte (duas chaves: não colide com a de dataset). `esperar`: bloqueia sob o lock_timeout de 2 s e levanta se estourar (o
    `ao_fechar` registra o warning: a transição não se perde em silêncio)."""
    if esperar:
        conn.execute("select pg_advisory_xact_lock(hashtext('avaliacao'), hashtext(%s))", (fonte,))
        return True
    return bool(conn.execute("select pg_try_advisory_xact_lock(hashtext('avaliacao'), hashtext(%s)) as ok", (fonte,)).fetchone()["ok"])


# --------------------------------------------------------------------------------------------------------------------------------------------
# gancho
# --------------------------------------------------------------------------------------------------------------------------------------------
def _avaliar(conn: Any, dataset: str) -> None:
    if not conn.execute(SQL_PRONTO).fetchone()["ok"]:
        return  # banco sem 0165/0185
    mapa = conjuntos_do_banco(conn)
    padrao = conjunto_de(dataset, mapa)
    if padrao is None:
        log.debug("avaliação: %s não pertence a conjunto cadastrado; ignorado", dataset)
        return
    fonte = mapa[padrao]
    _limites(conn)
    _travar(conn, fonte, esperar=True)
    lido = conn.execute("select estado from cad_fonte_estado where fonte_slug = %s for update", (fonte,)).fetchone()
    if lido is None or lido["estado"] not in ("ativa", "degradada"):
        return  # sem linha de estado, suspensa ou aposentada: transição automática nunca sai daí
    estado = lido["estado"]
    territorial = e_territorial(padrao)
    chave = dataset if territorial else padrao
    # caminho barato (fonte ativa, o caso comum): só o stream do dataset fechado; a fonte inteira só entra quando a proporção territorial é necessária
    insts = instancias_da_fonte(conn, fonte, mapa, so=dataset if estado == "ativa" else None)
    d = next((i for i in insts if i.dataset == chave), None)
    if d is None:
        return  # sem run finalizado na janela (não deveria acontecer logo após o fechamento)
    if estado == "ativa" and d.em_problema and territorial:
        insts = instancias_da_fonte(conn, fonte, mapa)
    vencido = fonte in sla_vencidas(conn, [fonte])
    limpo = False
    if estado == "degradada":
        stream = [ds for ds, (p, _k) in _chaves(conn, fonte, mapa).items() if p == padrao]
        limpo = stream_limpo(conn, stream, fonte)
    res = decidir(estado, d, insts, sla_vencido=vencido, stream_limpo=limpo)
    if res is None:
        return
    novo, regra = res
    if _mudar_estado(conn, fonte, estado, novo, f"automática: {regra}: {dataset}"):
        log.warning("avaliação: fonte %s %s -> %s (%s: %s)", fonte, estado, novo, regra, dataset)


def varrer_sla(conn: Any, fontes: Sequence[str] | None = None, *, forcar: bool = False) -> None:
    """Degrada toda fonte ativa com SLA vencido (cobre a fonte que nenhum run fecha). No máximo uma execução por 60 s por processo."""
    global _ultima_varredura
    agora = time.monotonic()
    if not forcar and _ultima_varredura is not None and agora - _ultima_varredura < VARREDURA_SLA_A_CADA_S:
        return
    _ultima_varredura = agora
    if not conn.execute(SQL_PRONTO).fetchone()["ok"]:
        return
    _limites(conn)
    if fontes is None:
        fontes = [r["fonte_slug"] for r in conn.execute("select fonte_slug from cad_fonte_estado where estado = 'ativa' order by fonte_slug").fetchall()]
    for fonte in sorted(sla_vencidas(conn, fontes)):
        if not _travar(conn, fonte):
            continue
        lido = conn.execute("select estado from cad_fonte_estado where fonte_slug = %s for update", (fonte,)).fetchone()
        if lido is None or lido["estado"] != "ativa":
            continue
        if _mudar_estado(conn, fonte, "ativa", "degradada", f"automática: SLA vencido: {fonte}"):
            log.warning("avaliação: fonte %s ativa -> degradada (SLA vencido)", fonte)


def ao_fechar(conn: Any, dataset: str) -> None:
    """Avalia a fonte do dataset que acabou de fechar e muda o estado dela, se as regras mandarem. Nunca levanta."""
    for etapa, f in (("avaliação", lambda: _avaliar(conn, dataset)), ("varredura de SLA", lambda: _varrer_apos(conn, dataset))):
        try:
            f()
            conn.commit()
        except Exception as e:  # noqa: BLE001 - a avaliação nunca derruba nem muda a carga
            log.warning("%s de %s falhou: %s: %s", etapa, dataset, type(e).__name__, e)
            try:
                conn.rollback()
            except Exception:  # noqa: BLE001
                pass


def _varrer_apos(conn: Any, dataset: str) -> None:
    """Só varre quando o dataset pertence a um conjunto cadastrado: run de teste ou de dataset fora do cadastro não mexe em estado de fonte."""
    if not conn.execute(SQL_PRONTO).fetchone()["ok"]:
        return
    if conjunto_de(dataset, conjuntos_do_banco(conn)) is None:
        return
    varrer_sla(conn)
