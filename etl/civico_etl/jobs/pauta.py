"""etl.pauta: pauta do plenário e das comissões da Câmara e do Senado, de hoje até hoje + 14 dias.

Fontes (testadas em 03/11/2026, ver canvas "No seu bolso" › B2):
  Câmara  /api/v2/eventos?dataInicio&dataFim        -> reuniões deliberativas (PLEN = plenário)
          /api/v2/eventos/{id}/pauta                -> itens; parecer (PRL/PAR) sobe para a proposição relacionada
          /api/v2/proposicoes/{id}/temas            -> temas oficiais, para a Regra 1 (pocket_rules)
  Senado  /dadosabertos/plenario/agenda/mes/{AAAAMMDD} -> sessões e matérias com ementa
          /dadosabertos/comissao/agenda/{ini}/{fim}    -> itens de comissão (sem ementa; fora do número, D1)
A pauta da Câmara falha com frequência (504, leitura incompleta). Cada evento que não carrega depois das
retentativas de http.fetch entra em pauta_reads.failed_refs; a tela mostra "pelo menos N" (D5). Nada é inventado.
Todo evento deliberativo da janela vai para pauta_events, inclusive encerrado e cancelado: é o que separa
"saiu da pauta" de "a reunião aconteceu" (view pauta_exits). Itens só vêm de evento marcado ou em andamento.
"""

from __future__ import annotations

import logging
import re
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import psycopg

from ..db import run, upsert
from ..pipeline.contract import Contract, ContractViolation, expect
from ..http import fetch_json
from ..util import nz, parse_ts
from .camara_diario import LAW_TYPES

log = logging.getLogger("etl.pauta")
CAMARA = "https://dadosabertos.camara.leg.br/api/v2"
SENADO = "https://legis.senado.leg.br/dadosabertos"
BRT = ZoneInfo("America/Sao_Paulo")
WINDOW_DAYS = 14
NAME_RE = re.compile(r"^\s*(?:\d+\s*-\s*)?([A-Z]{2,4})\s+(\d+)/(\d{4})\b")


# Contrato de entrada (auditoria A2). Sem ele, uma chave renomeada no envelope (`Sessoes`, `reunioes`) ou no item (`descricaoTipo`)
# virava leitura vazia com run verde, e a tela passava a dizer "nada na pauta". Agora o run falha e a leitura anterior fica no ar.
# Sem contrato de volume: janela de 14 dias sem reunião deliberativa é legítima (recesso).
# Presença medida na API em 10/11/2026: 100% em todos os campos abaixo (84 eventos, 18 sessões, 19 reuniões, 20 matérias).
CAMARA_EVENTO = Contract(required=("id", "descricaoTipo", "dataHoraInicio", "situacao", "orgaos"), non_null=("id", "descricaoTipo", "dataHoraInicio"))
CAMARA_ITEM = Contract(required=("proposicao_", "proposicaoRelacionada_"))  # nulo é legítimo (item sem proposição); a chave sumir, não
SENADO_SESSAO = Contract(required=("Data", "TipoSessao", "CodigoSessao", "SituacaoSessao"), non_null=("Data", "TipoSessao", "CodigoSessao"))
SENADO_MATERIA = Contract(required=("SiglaMateria", "NumeroMateria", "AnoMateria", "CodigoMateria"), non_null=("SiglaMateria", "NumeroMateria", "AnoMateria"))
SENADO_REUNIAO = Contract(required=("codigo", "dataInicio", "situacao"), non_null=("codigo",))


def _list(x: Any) -> list[Any]:
    return x if isinstance(x, list) else ([x] if x else [])


def _brt(ts: datetime | None) -> datetime | None:
    return ts.replace(tzinfo=BRT) if ts and ts.tzinfo is None else ts


def event_state(status: str | None) -> str:
    """Situação oficial -> estado de pauta_events. Câmara: Convocada, Em Andamento, Suspensa, Encerrada (Final)...;
    Senado: Agendada, Em andamento, Realizada, Cancelada. Sem situação = marcada."""
    s = (status or "").lower()
    if s.startswith("cancel"):
        return "cancelada"
    if s.startswith(("encerrad", "realizad")):
        return "encerrada"
    if "andamento" in s or s.startswith("suspens"):
        return "em_andamento"
    return "marcada"


def _event(ref: str, status: str | None, stage: str, committee: str | None, when: datetime | None) -> dict[str, Any]:
    st = event_state(status)
    return {"event_ref": ref, "state": st, "official_status": nz(status), "loaded": st in ("marcada", "em_andamento"),
            "stage": stage, "committee": committee, "scheduled_for": when}


def resolve_camara_item(it: dict[str, Any]) -> dict[str, Any] | None:
    """Item de pauta -> a proposição que vira lei. Parecer (PRL, PAR) e requerimento sobre lei sobem para a relacionada."""
    for k in ("proposicao_", "proposicaoRelacionada_"):
        p = it.get(k) or {}
        if p.get("siglaTipo") in LAW_TYPES:
            return p
    return None


def parse_senado_name(name: str | None) -> tuple[str, int, int] | None:
    """'6 - PL 5861/2025' -> ('PL', 5861, 2025). Outros formatos (REQ com comissão, ofícios) -> None se não for lei."""
    m = NAME_RE.match(name or "")
    if not m or m.group(1) not in LAW_TYPES:
        return None
    return m.group(1), int(m.group(2)), int(m.group(3))


def run_pauta(conn: psycopg.Connection, *, today: date | None = None) -> None:
    today = today or datetime.now(BRT).date()
    end = today + timedelta(days=WINDOW_DAYS)
    bodies = {r["kind"]: str(r["id"]) for r in conn.execute("select kind, id from legislative_bodies where kind in ('camara_deputados','senado')")}
    # Uma Casa fora do contrato não segura a leitura da outra: as duas rodam e a violação sobe no fim.
    broken: list[str] = []
    for fn, kind in ((_camara, "camara_deputados"), (_senado, "senado")):
        try:
            fn(conn, bodies[kind], today, end)
        except ContractViolation as e:
            log.error("pauta de %s descartada: %s", kind, e)
            broken.append(str(e))
    if broken:
        raise ContractViolation("; ".join(broken))


def _camara_eventos(url: str) -> list[Any]:
    """Todas as páginas de /eventos. O envelope `dados` é obrigatório: http.paginate_camara usa `.get("dados", [])`, e com a chave
    renomeada a janela inteira viraria leitura vazia."""
    out: list[Any] = []
    while url:
        d = fetch_json(url)
        out += _list(expect(d, ("dados",), "eventos da Câmara"))
        url = next((l["href"] for l in d.get("links", []) if l.get("rel") == "next"), None)
    return out


def _save(conn: psycopg.Connection, r, body_id: str, start: date, end: date, events: list[dict[str, Any]], failed: list[str],
          items: list[dict[str, Any]]) -> None:
    total = sum(1 for e in events if e["state"] in ("marcada", "em_andamento"))
    read_id = str(
        conn.execute(
            """insert into pauta_reads (body_id, run_id, window_start, window_end, events_total, events_failed, failed_refs)
               values (%s, %s, %s, %s, %s, %s, %s) returning id""",
            (body_id, r.id, start, end, total, len(failed), failed),
        ).fetchone()["id"]
    )
    props = {
        (x["type"], x["number"], x["year"]): str(x["id"])
        for x in conn.execute("select type, number, year, id from proposals where body_id = %s", (body_id,))
    }
    rows = [
        (
            read_id, body_id, props.get((i["prop_type"], i["prop_number"], i["prop_year"])), i["prop_type"], i["prop_number"], i["prop_year"],
            i.get("summary"), i.get("themes") or [], i["stage"], i.get("committee"), i["scheduled_for"], i.get("regime"),
            i.get("rapporteur"), i["event_ref"], i.get("url"), i.get("proposal_url"),
        )
        for i in items
    ]
    upsert(
        conn, "pauta_items",
        ["read_id", "body_id", "proposal_id", "prop_type", "prop_number", "prop_year", "summary_official", "official_themes", "stage",
         "committee", "scheduled_for", "regime", "rapporteur", "event_ref", "official_url", "proposal_url"],
        rows, ["read_id", "prop_type", "prop_number", "prop_year", "event_ref"],
    )
    upsert(
        conn, "pauta_events",
        ["read_id", "body_id", "event_ref", "state", "official_status", "pauta_loaded", "stage", "committee", "scheduled_for"],
        [(read_id, body_id, e["event_ref"], e["state"], e["official_status"], e["loaded"] and e["event_ref"] not in failed,
          e["stage"], e["committee"], e["scheduled_for"]) for e in events],
        ["read_id", "event_ref"],
    )
    r.add(len(rows))
    if failed:
        r.notes.append(f"{len(failed)} de {total} pautas não carregaram: {', '.join(failed[:20])}")


def _camara(conn: psycopg.Connection, body_id: str, start: date, end: date) -> None:
    with run(conn, "pauta.camara", "camara") as r:
        raw = _camara_eventos(f"{CAMARA}/eventos?dataInicio={start}&dataFim={end}&itens=100&ordem=ASC&ordenarPor=dataHoraInicio")
        r.check(raw, None, CAMARA_EVENTO)
        events = [e for e in raw if "Deliberativa" in (e.get("descricaoTipo") or "") and "Não Deliberativa" not in e["descricaoTipo"]]
        failed: list[str] = []
        items: list[dict[str, Any]] = []
        seen: list[dict[str, Any]] = []
        themes: dict[int, list[str]] = {}
        raw_items: list[Any] = []
        for e in events:
            orgs = [o.get("sigla") for o in e.get("orgaos") or []]
            plen = "PLEN" in orgs
            ev = _event(str(e["id"]), e.get("situacao"), "plenario" if plen else "comissao", None if plen else (orgs[0] if orgs else None),
                        _brt(parse_ts(e.get("dataHoraInicio"))))
            seen.append(ev)
            if not ev["loaded"]:
                continue
            try:
                resp = fetch_json(f"{CAMARA}/eventos/{e['id']}/pauta")
            except (httpx.HTTPError, ValueError, FileNotFoundError) as x:
                log.warning("pauta do evento %s não carregou: %s", e["id"], x)
                failed.append(str(e["id"]))
                continue
            pauta = _list(expect(resp, ("dados",), f"pauta do evento {e['id']}"))
            raw_items += pauta
            for it in pauta:
                p = resolve_camara_item(it)
                if not p:
                    continue
                pid = int(p["id"])
                if pid not in themes:
                    try:
                        themes[pid] = [t["tema"] for t in fetch_json(f"{CAMARA}/proposicoes/{pid}/temas", max_age=7 * 86400).get("dados", [])]
                    except (httpx.HTTPError, ValueError, FileNotFoundError) as x:
                        log.warning("temas da proposição %s não carregaram: %s", pid, x)
                        themes[pid] = []
                items.append({
                    "prop_type": p["siglaTipo"], "prop_number": int(p["numero"]), "prop_year": int(p["ano"]),
                    "summary": nz(p.get("ementa")), "themes": themes[pid],
                    "stage": "plenario" if plen else "comissao", "committee": None if plen else (orgs[0] if orgs else None),
                    "scheduled_for": _brt(parse_ts(e["dataHoraInicio"])), "regime": nz(it.get("regime")),
                    "rapporteur": (it.get("relator") or {}).get("nome"), "event_ref": str(e["id"]),
                    "url": f"https://www.camara.leg.br/evento-legislativo/{e['id']}",
                    "proposal_url": f"https://www.camara.leg.br/proposicoesWeb/fichadetramitacao?idProposicao={pid}",
                })
        r.check(raw_items, None, CAMARA_ITEM)
        _save(conn, r, body_id, start, end, seen, failed, items)


def _senado_sessoes(payload: Any, what: str) -> list[Any]:
    """Sessões do mês. Mês sem sessão vem só com `Metadados`, sem `Sessoes` (conferido na API em 10/11/2026: jan/2026, jan/2027 e
    jul/2027): é lista vazia legítima. Sem `Sessoes` e com outra chave que carrega objeto ou lista com conteúdo é o contêiner renomeado:
    contrato quebrado. Chave nova de valor simples (um aviso, uma data) não derruba."""
    root = expect(payload, ("AgendaPlenario",), what)
    if not isinstance(root, dict):
        raise ContractViolation(f"{what}: `AgendaPlenario` não é objeto ({type(root).__name__}); a fonte mudou de formato?")
    if "Sessoes" not in root:
        outros = sorted(k for k, v in root.items() if k != "Metadados" and isinstance(v, (dict, list)) and v)
        if outros:
            raise ContractViolation(f"{what}: `AgendaPlenario` sem `Sessoes` e com {outros} no lugar; a fonte mudou de formato?")
        return []
    return _list(expect(payload, ("AgendaPlenario", "Sessoes", "Sessao"), what))


def _senado_reunioes(payload: Any, what: str) -> list[Any]:
    """Reuniões da janela. O envelope `reunioes.reuniao` vem sempre, vazio quando não há reunião (conferido em 10/11/2026)."""
    return _list(expect(payload, ("AgendaReuniao", "reunioes", "reuniao"), what))


def _senado(conn: psycopg.Connection, body_id: str, start: date, end: date) -> None:
    with run(conn, "pauta.senado", "senado") as r:
        failed: list[str] = []
        items: list[dict[str, Any]] = []
        seen: list[dict[str, Any]] = []
        raw_mats: list[Any] = []
        months = sorted({start.replace(day=1), end.replace(day=1)})
        for m in months:
            try:
                payload = fetch_json(f"{SENADO}/plenario/agenda/mes/{m:%Y%m%d}.json")
            except (httpx.HTTPError, ValueError, FileNotFoundError) as x:
                log.warning("agenda do plenário %s não carregou: %s", m, x)
                failed.append(f"plenario:{m:%Y-%m}")
                continue
            sess = _senado_sessoes(payload, f"agenda do plenário de {m:%Y-%m}")
            r.read(len(sess))
            r.check(sess, None, SENADO_SESSAO)
            for s in sess:
                d = date.fromisoformat(s["Data"])
                if not (start <= d <= end) or "DELIBERATIVA" not in (s.get("TipoSessao") or "") or "NÃO DELIBERATIVA" in s["TipoSessao"]:
                    continue
                when = _brt(datetime.fromisoformat(f"{s['Data']}T{(s.get('Hora') or '00:00').strip()}"))
                ev = _event(str(s["CodigoSessao"]), s.get("SituacaoSessao"), "plenario", None, when)
                seen.append(ev)
                if not ev["loaded"]:
                    continue
                mats = _list((s.get("Materias") or {}).get("Materia"))
                raw_mats += mats
                for mt in mats:
                    if mt.get("SiglaMateria") not in LAW_TYPES:
                        continue
                    items.append({
                        "prop_type": mt["SiglaMateria"], "prop_number": int(mt["NumeroMateria"]), "prop_year": int(mt["AnoMateria"]),
                        "summary": nz(mt.get("Ementa")), "stage": "plenario", "scheduled_for": when,
                        "regime": nz(mt.get("Apreciacao")), "event_ref": str(s["CodigoSessao"]),
                        "url": f"https://www25.senado.leg.br/web/atividade/materias/-/materia/{mt['CodigoMateria']}",
                        "proposal_url": f"https://www25.senado.leg.br/web/atividade/materias/-/materia/{mt['CodigoMateria']}",
                    })
        try:
            payload = fetch_json(f"{SENADO}/comissao/agenda/{start:%Y%m%d}/{end:%Y%m%d}.json")
        except (httpx.HTTPError, ValueError, FileNotFoundError) as x:
            log.warning("agenda das comissões não carregou: %s", x)
            failed.append("comissoes")
            reunioes = None
        else:
            reunioes = _senado_reunioes(payload, "agenda das comissões")
            r.read(len(reunioes))
            r.check(reunioes, None, SENADO_REUNIAO)
        r.check(raw_mats, None, SENADO_MATERIA)
        for re_ in reunioes or []:
            sigla = (re_.get("colegiadoCriador") or {}).get("sigla")
            when = _brt(parse_ts(re_.get("dataInicio")))
            ev = _event(f"reuniao:{re_['codigo']}", re_.get("situacao"), "comissao", sigla, when)
            seen.append(ev)
            if not ev["loaded"]:
                continue
            for pt in _list(re_.get("partes")):
                for it in _list(pt.get("itens") if isinstance(pt, dict) else None):
                    key = parse_senado_name(it.get("nome")) if isinstance(it, dict) else None
                    if not key or not when:
                        continue
                    items.append({
                        "prop_type": key[0], "prop_number": key[1], "prop_year": key[2], "stage": "comissao", "committee": sigla,
                        "scheduled_for": when, "event_ref": f"reuniao:{re_['codigo']}",
                    })
        _save(conn, r, body_id, start, end, seen, failed, items)
