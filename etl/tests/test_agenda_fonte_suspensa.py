"""D338.6 (F4): a agenda não roda a tarefa de uma fonte que uma pessoa suspendeu ou aposentou (cad_fonte_estado)."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

from civico_etl import schedule as S

NOW = datetime(2026, 11, 20, 12, tzinfo=timezone.utc)


def _plano(rw, nome):
    due, skipped = S.plan(rw, NOW, [nome], True, False)
    return [t.name for t, _ in due], skipped


def test_tarefa_de_fonte_suspensa_e_pulada_mesmo_com_force(rw):
    antes, _ = _plano(rw, "sancoes.tcu")
    assert antes == ["sancoes.tcu"]
    try:
        rw.execute("update cad_fonte_estado set estado = 'suspensa' where fonte_slug = 'tcu'")
        due, skipped = _plano(rw, "sancoes.tcu")
        assert due == [] and "tcu suspensa ou aposentada" in skipped[0]["why"]
    finally:
        rw.rollback()
    assert _plano(rw, "sancoes.tcu")[0] == ["sancoes.tcu"]


def test_fonte_degradada_continua_rodando(rw):
    try:
        rw.execute("update cad_fonte_estado set estado = 'degradada' where fonte_slug = 'tcu'")
        assert _plano(rw, "sancoes.tcu")[0] == ["sancoes.tcu"]
    finally:
        rw.rollback()


def test_tarefa_que_serve_duas_fontes_com_uma_suspensa_continua(rw):
    """ale.todas carimba alesp e alemg: suspender só uma não a para."""
    try:
        rw.execute("update cad_fonte_estado set estado = 'suspensa' where fonte_slug = 'alesp'")
        assert _plano(rw, "ale.todas")[0] == ["ale.todas"]
        rw.execute("update cad_fonte_estado set estado = 'suspensa' where fonte_slug = 'alemg'")
        due, skipped = _plano(rw, "ale.todas")
        assert due == [] and "alemg" in skipped[0]["why"] and "alesp" in skipped[0]["why"]
    finally:
        rw.rollback()


def test_sem_cadastro_nada_e_pulado():
    """Banco sem a 0165: estado_dos_conjuntos devolve vazio e a tarefa não é pulada."""
    class Conn:
        def execute(self, *_a, **_k):
            import psycopg

            raise psycopg.errors.UndefinedTable("sem cad_conjuntos")

        def rollback(self):
            pass

    assert S.estado_dos_conjuntos(Conn()) == []
    assert S.fonte_inativa(next(t for t in S.TASKS if t.name == "sancoes.tcu"), NOW.date(), []) is None
