"""Regrava etl/tests/fixtures/pauta/*.json a partir do cache HTTP do ETL (respostas reais, reduzidas a poucos itens).

Uso: python tests/fixtures/regravar.py [diretório do cache; padrão etl/.cache ou ETL_CACHE_DIR]
Rode depois de `civico-etl pauta` (que enche o cache). Só lê o cache: não faz chamada de rede.
A fixture de emendas (emendas/pagina.json) NÃO sai daqui: a API do Portal da Transparência pede chave e a resposta não é guardada;
ela é montada à mão com os campos do ConsultaEmendasDTO (OpenAPI v3) e está marcada como sintética no próprio arquivo.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).parent
KEEP = 6


def newest(cache: Path, host: str, needle: str, ok) -> tuple[str, dict]:
    best = None
    for meta in (cache / host).glob("*.meta.json"):
        m = json.loads(meta.read_text())
        if needle not in m["url"]:
            continue
        try:
            body = json.loads(meta.with_name(meta.name.replace(".meta.json", ".body")).read_text())
        except (OSError, ValueError):
            continue
        if ok(body) and (best is None or m["fetched_at"] > best[0]):
            best = (m["fetched_at"], m["url"], body)
    if best is None:
        raise SystemExit(f"nada no cache de {host} com '{needle}' e conteúdo útil: rode `civico-etl pauta` antes")
    return best[1], best[2]


def first(items: list, pred, n: int = KEEP) -> list:
    """Os `n` primeiros, garantindo pelo menos um que satisfaz `pred` (o caso que o parser usa)."""
    head = items[:n]
    if not any(pred(x) for x in head):
        head = [x for x in items if pred(x)][:1] + head[: n - 1]
    return head


def sem_descricao(items: list) -> list:
    """`descricao` dos eventos traz nomes de convidados e homenageados (gente que não é parlamentar): fora da fixture. O parser não a lê."""
    return [{**e, "descricao": "(removida da fixture)"} if "descricao" in e else e for e in items]


def main() -> None:
    cache = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("ETL_CACHE_DIR", HERE.parents[1] / ".cache"))
    out = HERE / "pauta"
    out.mkdir(exist_ok=True)

    url, d = newest(cache, "dadosabertos.camara.leg.br", "/eventos?dataInicio", lambda b: len(b.get("dados", [])) > 3)
    d = {"dados": sem_descricao(first(d["dados"], lambda e: "Deliberativa" in (e.get("descricaoTipo") or "") and "Não" not in e["descricaoTipo"])), "links": []}
    (out / "camara_eventos.json").write_text(json.dumps({"_fonte": url, **d}, ensure_ascii=False, indent=1) + "\n")

    url, d = newest(cache, "dadosabertos.camara.leg.br", "/pauta", lambda b: any((i.get("proposicao_") or {}).get("siglaTipo") for i in b.get("dados", [])))
    (out / "camara_pauta.json").write_text(json.dumps({"_fonte": url, "dados": d["dados"][:KEEP]}, ensure_ascii=False, indent=1) + "\n")

    def sess(b):
        return ((b.get("AgendaPlenario") or {}).get("Sessoes") or {}).get("Sessao") or []

    url, d = newest(cache, "legis.senado.leg.br", "/plenario/agenda/mes/", lambda b: isinstance(sess(b), list) and any(s.get("Materias") for s in sess(b)))
    d["AgendaPlenario"]["Sessoes"]["Sessao"] = first(sess(d), lambda s: bool(s.get("Materias")), 4)
    (out / "senado_plenario.json").write_text(json.dumps({"_fonte": url, **d}, ensure_ascii=False, indent=1) + "\n")

    def reun(b):
        return ((b.get("AgendaReuniao") or {}).get("reunioes") or {}).get("reuniao") or []

    url, d = newest(cache, "legis.senado.leg.br", "/comissao/agenda/", lambda b: isinstance(reun(b), list) and len(reun(b)) > 0)
    d["AgendaReuniao"]["reunioes"]["reuniao"] = first(reun(d), lambda x: bool(x.get("partes")), 3)
    (out / "senado_comissoes.json").write_text(json.dumps({"_fonte": url, **d}, ensure_ascii=False, indent=1) + "\n")
    for f in sorted(out.glob("*.json")):
        print(f"{f.name}: {f.stat().st_size} bytes")


if __name__ == "__main__":
    main()
