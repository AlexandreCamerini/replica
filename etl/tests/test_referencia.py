"""D338.5 / F3a: dado de referência do `check` mora em ref_* (migrações 0170-0172), não em checks.py.

Banco isolado da sessão (`banco_isolado`): o teste de alerta altera `valido_ate` e roda `run_checks`, que grava `adm_alertas_referencia`
por conexão própria (ETL_DATABASE_URL), então o teste aponta essa variável para o banco isolado.
"""

from __future__ import annotations

import re
from pathlib import Path

import psycopg
import pytest
from banco_isolado import banco_isolado  # noqa: F401
from psycopg import errors as pe
from psycopg.rows import dict_row

from civico_etl.jobs import checks

CHECKS_PY = Path(checks.__file__)
REF = checks.REF_TABELAS
# contagens conferidas contra as constantes de antes da migração (checks.py no commit anterior a D338.5)
CONTAGEM = {"ref_governo_uf": 27, "ref_governador_excecao": 2, "ref_prefeito_excecao": 16, "ref_presidente_tse": 6,
            "ref_cota_deputado": 20, "ref_vereador_faixa": 24, "ref_vereador_excecao": 25}


@pytest.fixture(scope="module")
def su(banco_isolado):  # noqa: F811
    c = psycopg.connect(banco_isolado, row_factory=dict_row, autocommit=True)
    try:
        yield c
    finally:
        c.close()


def test_checks_py_nao_tem_dado_literal():
    src = CHECKS_PY.read_text()
    for lit in ("'mailza'", "107_050_749", "5300108", "6_712_529", "Manacapuru", "'204528'", "(15_000, 9)"):
        assert lit not in src, f"dado literal voltou para checks.py: {lit}"
    assert "https://" not in src  # nenhuma URL de evidência no código


def test_tabelas_carregadas_com_evidencia(su):
    assert set(REF) == set(CONTAGEM)
    for t, n in CONTAGEM.items():
        r = su.execute(f"select count(*) n, count(*) filter (where url_evidencia ~ '^https://' and conferido_em is not null and valido_ate >= conferido_em) ok from {t}").fetchone()
        assert (r["n"], r["ok"]) == (n, n), t


def test_carregar_referencia_reproduz_as_constantes(su):
    ref = checks.carregar_referencia(su)
    assert len(ref["GOVERNO_POR_UF"]) == 27 and all(f.startswith("https://") for _, _, f in ref["GOVERNO_POR_UF"].values())
    assert ref["GOVERNO_POR_UF"]["RJ"][:2] == (None, None) and ref["GOVERNO_POR_UF"]["AM"][:2] == ("roberto-cidade", "serafim-correa")
    assert set(ref["GOVERNADOR_EXCECOES"]) == {"RJ", "RR"}
    assert ref["PRESIDENTE_TSE"][(2022, 1)] == (118_229_719, 156_454_011)
    assert ref["COTA_REFERENCIA"][("220616", 2024)] == 51_637_469 and ("132504", 2020) not in ref["COTA_REFERENCIA"]
    assert ref["VEREADOR_EXCECOES"]["1302504"][0] == 21
    assert ref["VEREADOR_FAIXAS"][0] == (15_000, 9) and ref["VEREADOR_FAIXAS"][-1] == (2_147_483_647, 55)
    assert "5300108" in ref["PREFEITO_EXCECOES"]


def test_referencia_vencida_gera_alerta_e_reconferencia_fecha(su, monkeypatch, banco_isolado):  # noqa: F811
    monkeypatch.setenv("ETL_DATABASE_URL", banco_isolado)
    su.execute("delete from adm_alertas_referencia")
    base = checks.run_checks(su)
    assert su.execute("select count(*) n from adm_alertas_referencia").fetchone()["n"] == 0, "nada vencido: nenhum alerta"
    su.execute("update ref_prefeito_excecao set conferido_em = date '2020-01-01', valido_ate = current_date - 1 where ibge_code = '5300108'")
    su.execute("update ref_presidente_tse set conferido_em = date '2020-01-01', valido_ate = current_date - 5 where (ano, turno) = (2018, 1)")
    try:
        assert checks.run_checks(su) == base, "referência vencida alerta, não reprova o check"
        assert checks.run_checks(su) == base  # idempotente: o 2º run não duplica
        rows = su.execute("select tabela, chave, resolvido_em from adm_alertas_referencia order by tabela").fetchall()
        assert [(r["tabela"], r["chave"]) for r in rows] == [("ref_prefeito_excecao", "5300108"), ("ref_presidente_tse", "2018/1")]
        assert all(r["resolvido_em"] is None for r in rows)
        su.execute("update ref_prefeito_excecao set valido_ate = current_date + 90, conferido_em = current_date where ibge_code = '5300108'")
        checks.run_checks(su)
        abertos = su.execute("select chave from adm_alertas_referencia where resolvido_em is null").fetchall()
        assert [r["chave"] for r in abertos] == ["2018/1"], "reconferida: o alerta fecha"
    finally:
        su.execute("update ref_prefeito_excecao set conferido_em = date '2026-11-03', valido_ate = date '2026-11-03' + 90 where ibge_code = '5300108'")
        su.execute("update ref_presidente_tse set conferido_em = date '2026-11-03', valido_ate = date '2026-11-03' + 90 where (ano, turno) = (2018, 1)")
        su.execute("delete from adm_alertas_referencia")


def test_check_le_a_tabela_nao_o_codigo(su):
    """Município sem prefeito: reprova o check; com exceção em ref_prefeito_excecao, passa. Prova que o SQL lê a tabela."""
    sql = dict(checks.CHECKS)["município: exatamente 1 prefeito titular em exercício (salvo exceção listada com motivo)"]
    with su.transaction(force_rollback=True):
        su.execute("insert into places (kind, slug, name, ibge_code, uf) values ('municipio', 'sem-prefeito-teste', 'Sem Prefeito Teste', '9999999', 'SP')")
        assert su.execute(sql).fetchone()["count"] >= 1
        su.execute("insert into ref_prefeito_excecao (ibge_code, motivo, url_evidencia, conferido_em, valido_ate) values ('9999999', 'teste', 'https://x.test', current_date, current_date + 90)")
        assert su.execute(sql).fetchone()["count"] == 0


def test_falha_ao_gravar_alerta_vira_aviso(su, monkeypatch, caplog):
    monkeypatch.setenv("ETL_DATABASE_URL", "postgresql://postgres@localhost:1/inexistente")
    su.execute("update ref_prefeito_excecao set conferido_em = date '2020-01-01', valido_ate = current_date - 1 where ibge_code = '5300108'")
    try:
        with caplog.at_level("WARNING", logger="etl.check"):
            checks.run_checks(su)
        assert "não consegui gravar adm_alertas_referencia" in caplog.text
    finally:
        su.execute("update ref_prefeito_excecao set conferido_em = date '2026-11-03', valido_ate = date '2026-11-03' + 90 where ibge_code = '5300108'")


def test_import_sem_ambiente_nao_grava_variavel(monkeypatch):
    import os

    monkeypatch.delenv("ETL_DATABASE_URL", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setattr(checks, "_cache_ref", None)
    try:
        checks.__getattr__("PREFEITO_EXCECOES")
    except AttributeError:
        pass
    assert "ETL_DATABASE_URL" not in os.environ and "DATABASE_URL" not in os.environ


# ------------------------------------------------------------------ grants


def _como(c, role, q):
    try:
        with c.transaction(force_rollback=True):
            c.execute(f"set local role {role}")
            c.execute(q)
        return None
    except psycopg.Error as e:
        return e


def test_grants_admin_central_so_le_alertas(su):
    assert _como(su, "admin_central", "select count(*) from adm_alertas_referencia") is None
    for q in ("insert into adm_alertas_referencia (tabela, chave, motivo, valido_ate) values ('ref_x', 'k', 'm', current_date)",
              "update adm_alertas_referencia set motivo = 'x'", "delete from adm_alertas_referencia"):
        assert isinstance(_como(su, "admin_central", q), pe.InsufficientPrivilege), q
    privs = su.execute("""select grantee, privilege_type from information_schema.role_table_grants
                          where table_schema = 'public' and table_name = 'adm_alertas_referencia' and grantee in ('admin_central', 'web_reader', 'web_writer', 'anon', 'authenticated')""").fetchall()
    assert {(r["grantee"], r["privilege_type"]) for r in privs} == {("admin_central", "SELECT")}


@pytest.mark.parametrize("tabela", REF)
def test_ref_sem_grant_para_ninguem_alem_do_dono(su, tabela):
    privs = su.execute("""select grantee, privilege_type from information_schema.role_table_grants
                          where table_schema = 'public' and table_name = %s and grantee in ('admin_central', 'web_reader', 'web_writer', 'anon', 'authenticated', 'public')""", (tabela,)).fetchall()
    assert privs == []
    assert su.execute("select relrowsecurity from pg_class where oid = %s::regclass", (tabela,)).fetchone()["relrowsecurity"]
    for role in ("admin_central", "web_reader"):
        assert isinstance(_como(su, role, f"select 1 from {tabela}"), pe.InsufficientPrivilege), (role, tabela)


def test_alerta_so_aceita_tabela_ref(su):
    with pytest.raises(psycopg.errors.CheckViolation):
        with su.transaction():
            su.execute("insert into adm_alertas_referencia (tabela, chave, motivo, valido_ate) values ('places', 'k', 'm', current_date)")
