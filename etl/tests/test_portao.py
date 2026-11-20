"""D338.3 (replica/adr-d338-coletor.md): portão de carga (trava de proporção do delete e contrato de volume) e portão de publicação.

Os testes de job rodam no banco isolado (db.run faz commit). Os de contrato de volume usam datasets `zz.portao.*` e limpam o que gravam.
"""

from __future__ import annotations

import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest
from banco_isolado import banco_isolado  # noqa: F401

from civico_etl import cli, portao
from civico_etl import db as D
from civico_etl.jobs import camara_equipe as E
from civico_etl.jobs import checks as K

CAB = "nome;cargo;grupo;uriLotacao;ponto\n"


def _iso(url):
    import psycopg
    from psycopg.rows import dict_row

    c = psycopg.connect(url, row_factory=dict_row, autocommit=False)
    c.execute("set search_path = public, extensions")
    return c


def _equipe_base(c, n=20) -> str:
    """Deputado com id externo da Câmara e n secretários gravados. Devolve o id externo."""
    src = c.execute("select id from sources where slug = 'camara'").fetchone()["id"]
    # o banco isolado é da sessão: cada teste recomeça do mesmo estado
    c.execute("delete from staff_members where source_key like 'camara:%%'")
    c.execute("delete from person_external_ids where source_id = %s and external_id = '999001'", (src,))
    c.execute("delete from people where slug = 'zz-portao-dep'")
    pid = c.execute("insert into people (slug, display_name) values ('zz-portao-dep', 'Deputado Portão') returning id").fetchone()["id"]
    c.execute("insert into person_external_ids (person_id, source_id, external_id, match_method, match_confidence) values (%s, %s, '999001', 'exact_id', 1.0)", (pid, src))
    for i in range(n):
        c.execute("insert into staff_members (person_id, name, role, currency, as_of, source_key) values (%s, %s, 'Secretário parlamentar', 'BRL', current_date, %s)",
                  (pid, f"Pessoa {i}", f"camara:zz{i}"))
    c.commit()
    return "999001"


def _csv(tmp_path: Path, linhas: list[str], cab: str = CAB) -> SimpleNamespace:
    p = tmp_path / f"func-{uuid.uuid4().hex[:6]}.csv"
    p.write_text(cab + "".join(linhas), encoding="utf-8")
    return SimpleNamespace(path=str(p), checksum=uuid.uuid4().hex)


def _linha(i: int, dep: str = "999001") -> str:
    return f"Pessoa {i};Assessor;Secretário Parlamentar;https://dadosabertos.camara.leg.br/api/v2/deputados/{dep};zz{i}\n"


def _ultimo_run(c, dataset):
    return c.execute("select * from ingest_runs where dataset = %s order by started_at desc, created_at desc limit 1", (dataset,)).fetchone()


def _staff(c) -> int:
    return c.execute("select count(*) as n from staff_members where source_key like 'camara:%%'").fetchone()["n"]


# ------------------------------------------------------------------ trava de proporção (fluxo-de-dados.md 10.3)


def test_portao_equipe_vazia(banco_isolado, monkeypatch, tmp_path):
    """CSV vazio em camara.equipe não apaga staff_members: o run fica `bloqueado` e a contagem anterior permanece."""
    c = _iso(banco_isolado)
    try:
        _equipe_base(c)
        monkeypatch.setattr(E, "fetch", lambda url: _csv(tmp_path, []))
        with pytest.raises(portao.PortaoReprovado):
            E.run_equipe(c)
        assert _staff(c) == 20
        run = _ultimo_run(c, "camara.equipe")
        assert run["status"] == "bloqueado"
        delta = c.execute("select * from col_deltas where run_id = %s", (run["id"],)).fetchone()
        assert delta["bloqueado"] and delta["apagadas"] == 20 and delta["denominador"] == 20
        assert c.execute("select 1 from dataset_stamps where dataset = 'camara.equipe'").fetchone() is None  # carimbo não anda
    finally:
        c.close()


def test_portao_equipe_cabecalho_trocado(banco_isolado, monkeypatch, tmp_path):
    """Cabeçalho sem a coluna `grupo`: nenhuma linha passa o filtro, e o efeito é o mesmo do arquivo vazio."""
    c = _iso(banco_isolado)
    try:
        _equipe_base(c)
        monkeypatch.setattr(E, "fetch", lambda url: _csv(tmp_path, [_linha(i).replace("Secretário Parlamentar;", "") for i in range(20)],
                                                         cab="nome;cargo;uriLotacao;ponto\n"))
        with pytest.raises(portao.PortaoReprovado):
            E.run_equipe(c)
        assert _staff(c) == 20
        assert _ultimo_run(c, "camara.equipe")["status"] == "bloqueado"
    finally:
        c.close()


def test_portao_delete_legitimo_registra_chaves(banco_isolado, monkeypatch, tmp_path):
    """Saiu 1 de 20 (5%, abaixo do limite): apaga, registra a chave em col_deltas e preenche rows_deleted."""
    c = _iso(banco_isolado)
    try:
        _equipe_base(c)
        monkeypatch.setattr(E, "fetch", lambda url: _csv(tmp_path, [_linha(i) for i in range(19)]))
        E.run_equipe(c)
        assert _staff(c) == 19
        run = _ultimo_run(c, "camara.equipe")
        assert run["status"] == "succeeded" and run["rows_deleted"] == 1
        vol = c.execute("select medido from col_etapas where run_id = %s and regra = 'volume'", (run["id"],)).fetchone()
        assert vol["medido"] == 19
        delta = c.execute("select * from col_deltas where run_id = %s", (run["id"],)).fetchone()
        assert delta["chaves_apagadas"] == ["camara:zz19"] and not delta["bloqueado"]
    finally:
        c.close()


def test_portao_forcar_delete_com_justificativa_passa(banco_isolado, monkeypatch, tmp_path):
    """Com 5 runs de base o contrato de volume já vale: forçar o delete de um conjunto também aceita o tamanho novo dele."""
    c = _iso(banco_isolado)
    try:
        _equipe_base(c)
        src = c.execute("select id from sources where slug = 'camara'").fetchone()["id"]
        c.execute("delete from ingest_runs where dataset = 'camara.equipe'")
        for _ in range(5):  # base do contrato de volume: 5 runs succeeded com 20 linhas
            rid = c.execute("insert into ingest_runs (source_id, dataset, status, finished_at) values (%s, 'camara.equipe', 'succeeded', now()) returning id", (src,)).fetchone()["id"]
            c.execute("insert into col_etapas (run_id, etapa, situacao, regra, medido) values (%s, 'portao_carga', 'ok', 'volume', 20)", (rid,))
        c.commit()
        monkeypatch.setattr(E, "fetch", lambda url: _csv(tmp_path, [_linha(0)]))
        monkeypatch.setenv(portao.ENV_FORCAR, "Câmara trocou o gabinete inteiro na posse")
        monkeypatch.setenv(portao.ENV_FORCAR_DATASET, "camara.equipe")
        E.run_equipe(c)
        assert _staff(c) == 1
        run = _ultimo_run(c, "camara.equipe")
        delta = c.execute("select * from col_deltas where run_id = %s", (run["id"],)).fetchone()
        assert delta["forcado_justificativa"].startswith("Câmara trocou")
    finally:
        c.close()


def test_forcar_delete_sem_dataset_ou_justificativa_e_recusado(monkeypatch):
    monkeypatch.delenv(portao.ENV_FORCAR, raising=False)
    assert cli.main(["camara.equipe", "--forcar-delete"]) == 1
    assert cli.main(["camara.equipe", "--forcar-delete", "camara.equipe"]) == 1
    assert cli.main(["camara.equipe", "--forcar-delete", "camara.equipe", "curta"]) == 1
    assert cli.main(["camara.equipe", "--forcar-delete", "Uma justificativa longa sem dataset"]) == 1


def test_forcar_delete_so_vale_para_o_dataset_nomeado(banco_isolado, monkeypatch, tmp_path):
    """Pela CLI, de ponta a ponta: forçar outro dataset não libera camara.equipe (sai 3, bloqueado); forçar o certo passa; o
    ambiente volta ao que era depois de cada chamada (o executor chama cli.main em processo)."""
    import os

    c = _iso(banco_isolado)
    try:
        _equipe_base(c)
        monkeypatch.setenv("ETL_DATABASE_URL", banco_isolado)
        monkeypatch.setattr(E, "fetch", lambda url: _csv(tmp_path, [_linha(0)]))
        monkeypatch.delenv(portao.ENV_FORCAR, raising=False)
        monkeypatch.delenv(portao.ENV_FORCAR_DATASET, raising=False)
        assert cli.main(["camara.equipe", "--forcar-delete", "camara.diario", "Justificativa para outro conjunto"]) == 3
        assert _staff(c) == 20 and _ultimo_run(c, "camara.equipe")["status"] == "bloqueado"
        assert portao.ENV_FORCAR not in os.environ and portao.ENV_FORCAR_DATASET not in os.environ
        assert cli.main(["camara.equipe", "--forcar-delete", "camara.equipe", "Câmara trocou o gabinete inteiro na posse"]) == 0
        assert _staff(c) == 1
        assert portao.ENV_FORCAR not in os.environ and portao.ENV_FORCAR_DATASET not in os.environ
    finally:
        c.close()


def test_volume_aceito_por_pessoa_passa_e_entra_na_mediana(rw, monkeypatch, vol):
    for _ in range(5):
        _carga(rw, vol, 100)
    monkeypatch.setenv(portao.ENV_ACEITAR_VOLUME, "A fonte passou a publicar o histórico inteiro")
    monkeypatch.setenv(portao.ENV_ACEITAR_DATASET, vol)
    _carga(rw, vol, 1000)
    run = _ultimo_run(rw, vol)
    assert run["status"] == "succeeded"
    e = rw.execute("select * from col_etapas where run_id = %s and regra = 'volume'", (run["id"],)).fetchone()
    assert e["situacao"] == "ok" and e["motivo"].startswith("aceito por pessoa")


def test_volume_do_ano_corrente_nao_cobra_pico():
    from datetime import date

    assert portao._incremental(f"camara.despesas.{date.today().year}")
    assert not portao._incremental(f"camara.despesas.{date.today().year - 1}")
    assert portao._incremental("x.2026", hoje=date(2026, 5, 1)) and not portao._incremental("x.2025", hoje=date(2026, 5, 1))


def test_delta_de_run_que_falhou_fica_marcado_como_desfeito(banco_isolado, monkeypatch, tmp_path):
    """Delete legítimo seguido de falha no mesmo run: o rollback desfaz o delete e col_deltas diz `desfeito`."""
    c = _iso(banco_isolado)
    try:
        _equipe_base(c)
        monkeypatch.setattr(E, "fetch", lambda url: _csv(tmp_path, [_linha(i) for i in range(19)]))

        def quebra(*a, **k):
            raise RuntimeError("falha depois do delete")

        monkeypatch.setattr(E, "upsert", quebra)
        with pytest.raises(RuntimeError):
            E.run_equipe(c)
        assert _staff(c) == 20
        run = _ultimo_run(c, "camara.equipe")
        assert run["status"] == "failed"
        d = c.execute("select * from col_deltas where run_id = %s", (run["id"],)).fetchone()
        assert d["apagadas"] == 1 and d["desfeito"] and not d["bloqueado"]
    finally:
        c.close()


# ------------------------------------------------------------------ contrato de volume


SRC = "zz-portao"


@pytest.fixture
def vol(rw):
    rw.execute("insert into sources (slug, name, url) values (%s, 'Teste do portão', 'https://example.invalid/') on conflict (slug) do nothing", (SRC,))
    rw.commit()
    ds = f"zz.portao.{uuid.uuid4().hex[:10]}"
    yield ds
    rw.rollback()
    rw.execute("delete from dataset_stamps where dataset like 'zz.portao.%'")
    rw.execute("delete from ingest_runs where dataset like 'zz.portao.%'")
    rw.execute("delete from sources where slug = %s", (SRC,))
    rw.commit()


def _carga(rw, ds, tamanho):
    with D.run(rw, ds, SRC) as r:
        r.tamanho_conjunto = tamanho


def test_volume_sem_base_so_registra(rw, vol):
    for t in (100, 10, 1000):  # menos de 5 runs: nada bloqueia, por mais que varie
        _carga(rw, vol, t)
    run = _ultimo_run(rw, vol)
    assert run["status"] == "succeeded"
    assert rw.execute("select situacao from col_etapas where run_id = %s", (run["id"],)).fetchone()["situacao"] == "registrada"


def test_volume_queda_de_50_bloqueia_e_alta_de_20_passa(rw, vol):
    for _ in range(5):
        _carga(rw, vol, 100)
    with pytest.raises(portao.PortaoReprovado):
        _carga(rw, vol, 50)
    run = _ultimo_run(rw, vol)
    assert run["status"] == "bloqueado"
    e = rw.execute("select * from col_etapas where run_id = %s", (run["id"],)).fetchone()
    assert (e["regra"], e["situacao"], e["medido"], e["esperado_min"]) == ("volume", "reprovada", 50, 70)
    _carga(rw, vol, 120)
    assert _ultimo_run(rw, vol)["status"] == "succeeded"


def test_volume_incremental_nao_cobra_pico(rw, monkeypatch, vol):
    monkeypatch.setattr(portao, "INCREMENTAIS", ("zz.portao.",))
    for _ in range(5):
        _carga(rw, vol, 100)
    _carga(rw, vol, 10_000)
    assert _ultimo_run(rw, vol)["status"] == "succeeded"


# ------------------------------------------------------------------ portão de publicação (fluxo-de-dados.md 10.1)


def _sem_post(*a, **k):
    raise AssertionError("revalidate não pode ser chamado com invariante quebrada")


def test_publicar_com_invariante_quebrada_nao_revalida(rw, monkeypatch):
    monkeypatch.setenv("REVALIDATE_URL", "https://example.invalid/api/revalidate")
    monkeypatch.setenv("REVALIDATE_SECRET", "x")
    monkeypatch.setattr(K, "run_checks", lambda conn: 1)
    monkeypatch.setattr(portao.httpx, "post", _sem_post)
    assert portao.publicar(rw, "teste") == 3
    pub = rw.execute("select * from col_publicacoes order by id desc limit 1").fetchone()
    assert pub["invariantes_quebradas"] == 1 and not pub["revalidou"]
    rw.execute("delete from col_publicacoes where origem = 'teste'")
    rw.commit()


def test_publicar_com_tudo_ok_revalida(rw, monkeypatch):
    chamadas = []
    monkeypatch.setenv("REVALIDATE_URL", "https://example.invalid/api/revalidate")
    monkeypatch.setenv("REVALIDATE_SECRET", "x")
    monkeypatch.setattr(K, "run_checks", lambda conn: 0)
    monkeypatch.setattr(portao.httpx, "post", lambda *a, **k: chamadas.append(a) or SimpleNamespace(status_code=200, text="ok"))
    assert portao.publicar(rw, "teste") == 0
    assert len(chamadas) == 1
    rw.execute("delete from col_publicacoes where origem = 'teste'")
    rw.commit()


def test_cli_derive_com_invariante_quebrada_nao_revalida_e_sai_0(banco_isolado, monkeypatch):
    """Caminho da CLI direta e do executor da central (catalogo/contrato.py chama cli.main). D338.9: a carga boa sai 0; a retenção fica
    em col_publicacoes; quem sai 3 é `civico-etl publicar`."""
    from civico_etl.jobs import derive_stats as ds

    monkeypatch.setenv("ETL_DATABASE_URL", banco_isolado)  # cli.main comita em col_publicacoes: nunca no banco da suíte
    monkeypatch.delenv(portao.ENV_ADIADO, raising=False)
    monkeypatch.setenv("REVALIDATE_URL", "https://example.invalid/api/revalidate")
    monkeypatch.setenv("REVALIDATE_SECRET", "x")
    monkeypatch.setattr(ds, "run_derive", lambda c: None)
    monkeypatch.setattr(K, "run_checks", lambda c: 2)
    monkeypatch.setattr(portao.httpx, "post", _sem_post)
    assert cli.main(["derive.stats"]) == 0
    assert cli.main(["publicar"]) == 3


def test_cli_derive_adiado_nao_publica(banco_isolado, monkeypatch):
    """No run-due as tarefas não publicam: a agenda publica uma vez no fim."""
    from civico_etl.jobs import derive_stats as ds

    monkeypatch.setenv("ETL_DATABASE_URL", banco_isolado)
    monkeypatch.setenv(portao.ENV_ADIADO, "1")
    monkeypatch.setattr(ds, "run_derive", lambda c: None)
    monkeypatch.setattr(K, "run_checks", lambda c: (_ for _ in ()).throw(AssertionError("não deveria checar")))
    assert cli.main(["derive.stats"]) == 0


def test_run_derive_nao_revalida_mais(banco_isolado, monkeypatch):
    """O revalidate saiu de run_derive (derive_stats.py): nada de POST mesmo com as variáveis definidas."""
    from civico_etl.jobs import derive_stats as ds

    monkeypatch.setenv("REVALIDATE_URL", "https://example.invalid/api/revalidate")
    monkeypatch.setenv("REVALIDATE_SECRET", "x")
    monkeypatch.setattr(ds.httpx, "post", _sem_post)
    monkeypatch.setattr(portao.httpx, "post", _sem_post)
    c = _iso(banco_isolado)
    try:
        ds.run_derive(c)  # faz commit: só no banco isolado
    finally:
        c.close()


def test_job_que_engole_o_portao_nao_fecha_como_succeeded(rw, vol):
    """Um `except Exception` do job em volta de `apagar` não pode esconder o bloqueio: o run fecha `bloqueado`, não `succeeded`."""
    rw.execute("create temp table zz_engole (k text)")
    rw.execute("insert into zz_engole select g::text from generate_series(1, 50) g")
    with pytest.raises(portao.PortaoReprovado):
        with D.run(rw, vol, SRC) as r:
            try:
                portao.apagar(rw, "zz_engole", escopo="true", alvo="true", chave="k", r=r)
            except Exception:  # noqa: BLE001 (o job ruim)
                pass
    assert _ultimo_run(rw, vol)["status"] == "bloqueado"


def test_gravar_quebrado_nao_deixa_o_run_running_nem_troca_o_erro(rw, vol, monkeypatch):
    """Etapa ou delta que falha ao gravar não pode deixar o run órfão nem mascarar o erro do job."""
    def quebra(*a, **k):
        raise RuntimeError("gravar quebrou")

    monkeypatch.setattr(portao, "gravar", quebra)
    with pytest.raises(ZeroDivisionError):
        with D.run(rw, vol, SRC) as r:
            r.etapas.append(portao.Etapa("portao_carga", "ok", "volume", 1))
            1 / 0
    assert _ultimo_run(rw, vol)["status"] == "failed"
    with D.run(rw, vol, SRC) as r:  # e uma carga boa com gravar quebrado também fecha succeeded
        r.tamanho_conjunto = 1
    assert _ultimo_run(rw, vol)["status"] == "succeeded"


def test_substitui_escopo_nao_guarda_chaves(rw, vol):
    rw.execute("create temp table zz_subst (k text)")
    rw.execute("insert into zz_subst select g::text from generate_series(1, 30) g")
    with D.run(rw, vol, SRC) as r:
        n = portao.apagar(rw, "zz_subst", escopo="true", alvo="true", limite=None, r=r)
        assert n == 30 and r.deltas[0].chaves == [] and r.deltas[0].apagadas == 30
