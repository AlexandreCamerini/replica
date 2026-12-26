"""Contrato de entrada (pipeline/contract.py) e seu uso em emendas e pauta (auditoria A1 e A2).

Fixtures: tests/fixtures/pauta/*.json são respostas reais reduzidas (regravar.py); tests/fixtures/emendas/pagina.json é sintética (a API pede chave).
"""

from __future__ import annotations

import json
import uuid
from contextlib import contextmanager
from datetime import date
from pathlib import Path

import pytest

from civico_etl import db as D
from civico_etl.jobs import pauta as P
from civico_etl.jobs import transparencia_emendas as E
from civico_etl.pipeline import contract as C

FIX = Path(__file__).parent / "fixtures"
SRC = "zz-teste-contrato"


def fx(name: str) -> dict:
    return json.loads((FIX / name).read_text())


def renamed(items: list[dict], old: str, new: str) -> list[dict]:
    return [{(new if k == old else k): v for k, v in it.items()} for it in items]


# ---- regras puras

def test_campo_renomeado_some_de_todos_os_itens_e_viola():
    c = C.Contract(required=("id", "valor"))
    itens = [{"id": i, "valor": "1,00"} for i in range(10)]
    assert C.shape_problems(itens, None, c) == []
    (p,) = C.shape_problems(renamed(itens, "valor", "valorTotal"), None, c)
    assert "'valor' presente em 0 de 10" in p


def test_campo_que_a_fonte_omite_quando_nulo_nao_derruba():
    c = C.Contract(required=("id", "valor"))
    itens = [{"id": i, **({"valor": "1"} if i < 6 else {})} for i in range(10)]  # 60% com a chave
    assert C.shape_problems(itens, None, c) == []
    assert C.shape_problems(itens[2:], None, c) == []  # 4 de 8: exatamente 50% passa
    assert len(C.shape_problems(itens[3:], None, c)) == 1  # 3 de 7: abaixo do mínimo


def test_teto_de_nulos_por_coluna():
    c = C.Contract(max_null_ratio={"committed": 0.1}, slack=0)
    linhas = [{"committed": None if i < n else 1} for n in (1,) for i in range(10)]
    assert C.shape_problems([], linhas, c) == []  # 10% = no teto
    (p,) = C.shape_problems([], [{"committed": None}, {"committed": None}, *linhas[2:]], c)
    assert "'committed' nula em 2 de 10" in p


def test_folga_absoluta_em_lote_pequeno():
    c = C.Contract(max_null_ratio={"v": 0.02}, max_reject_ratio=0.02)  # slack padrão = 2
    assert C.shape_problems([{}] * 8, [{"v": None}, {"v": None}, *[{"v": 1}] * 6], c) == []  # 2 nulos em 8: dentro da folga
    assert len(C.shape_problems([{}] * 8, [{"v": None}] * 3 + [{"v": 1}] * 5, c)) == 1
    assert C.shape_problems([{}] * 10, [{"v": 1}] * 8, c) == []  # 2 rejeitados em 10: dentro da folga
    (p,) = C.shape_problems([{}] * 10, [{"v": 1}] * 7, c)
    assert "3 de 10 itens da fonte rejeitados" in p


def test_campo_presente_mas_nulo_em_todos_viola_non_null():
    c = C.Contract(required=("tipo",), non_null=("tipo",))
    (p,) = C.shape_problems([{"tipo": None}] * 5, None, c)
    assert "'tipo' preenchido em 0 de 5" in p
    assert C.shape_problems([{"tipo": "x"}] * 5, None, c) == []


def test_rebaixar_para_aviso_por_variavel_de_ambiente():
    assert not C.downgraded("transparencia.emendas.2026", {})
    assert C.downgraded("transparencia.emendas.2026", {"ETL_CONTRACT_WARN": "pauta., transparencia.emendas.2026"})
    assert C.downgraded("pauta.camara", {"ETL_CONTRACT_WARN": "*"})
    assert not C.downgraded("pauta.camara", {"ETL_CONTRACT_WARN": "transparencia."})


def test_lote_vazio_nao_viola_forma():
    assert C.shape_problems([], [], C.Contract(required=("id",), max_null_ratio={"x": 0.0})) == []


def test_expect_desce_o_envelope_e_acusa_a_chave_que_falta():
    assert C.expect({"a": {"b": [1]}}, ("a", "b"), "x") == [1]
    with pytest.raises(C.ContractViolation, match=r"falta a chave 'a\.b'.*veio: \['c'\]"):
        C.expect({"a": {"c": 1}}, ("a", "b"), "agenda")
    with pytest.raises(C.ContractViolation, match="falta a chave 'a.b'"):
        C.expect({"a": None}, ("a", "b"), "agenda")


def test_modo_invalido_e_erro_de_programacao():
    with pytest.raises(ValueError):
        C.Contract(mode="avisa")


# ---- com run de verdade: volume contra o histórico, falha sem carimbo

@pytest.fixture
def ds(rw):
    for q in ("delete from dataset_stamps where dataset like 'zz.contrato.%'", "delete from ingest_runs where dataset like 'zz.contrato.%'",
              "delete from sources where slug like 'zz-teste-contrato%'"):  # sobra de execução interrompida (stamps antes: FK restrict)
        rw.execute(q)
    rw.execute("insert into sources (slug, name, url) values (%s, 'Teste do contrato de entrada', 'https://example.invalid/') on conflict (slug) do nothing", (SRC,))
    rw.commit()
    yield f"zz.contrato.{uuid.uuid4().hex[:12]}"
    rw.rollback()
    rw.execute("delete from dataset_stamps where dataset like 'zz.contrato.%'")
    rw.execute("delete from ingest_runs where dataset like 'zz.contrato.%'")
    rw.execute("delete from sources where slug like 'zz-teste-contrato%'")
    rw.commit()


def _historico(rw, ds, leituras):
    for n in leituras:
        with D.run(rw, ds, SRC) as r:
            r.read(n)


VOL = C.Contract(min_rows_vs_history=0.5)


def test_volume_abaixo_da_metade_da_mediana_falha_o_run_sem_carimbar(rw, ds):
    _historico(rw, ds, [100, 90, 110])
    antes = rw.execute("select refreshed_at, last_run_id from dataset_stamps where dataset = %s", (ds,)).fetchone()
    with pytest.raises(C.ContractViolation, match="40 itens lidos, menos que 50% da mediana dos últimos 3 runs \\(100\\)"):
        with D.run(rw, ds, SRC) as r:
            r.check([{}] * 40, None, VOL)
            rw.execute("insert into sources (slug, name, url) values ('zz-teste-contrato-lixo', 'x', 'https://example.invalid/')")  # nunca chega aqui
    ultimo = rw.execute("select status, error, rows_read from ingest_runs where dataset = %s order by started_at desc, created_at desc limit 1", (ds,)).fetchone()
    assert ultimo["status"] == "failed" and ultimo["error"].startswith("ContractViolation") and ultimo["rows_read"] == 40
    assert rw.execute("select refreshed_at, last_run_id from dataset_stamps where dataset = %s", (ds,)).fetchone() == antes
    assert rw.execute("select 1 from sources where slug = 'zz-teste-contrato-lixo'").fetchone() is None


def test_volume_na_faixa_passa_e_registra_a_leitura(rw, ds):
    _historico(rw, ds, [100, 90, 110])
    with D.run(rw, ds, SRC) as r:
        r.check([{}] * 50, None, VOL)  # exatamente a metade passa
    assert rw.execute("select rows_read, status from ingest_runs where dataset = %s order by started_at desc, created_at desc limit 1", (ds,)).fetchone() == {"rows_read": 50, "status": "succeeded"}


def test_run_que_falhou_ou_nao_informou_leitura_nao_entra_na_mediana(rw, ds):
    _historico(rw, ds, [100, 100, 100])
    with D.run(rw, ds, SRC):  # sucesso sem r.read: fora
        pass
    for _ in range(3):  # leituras truncadas que falharam: não puxam a mediana para baixo
        with pytest.raises(C.ContractViolation):
            with D.run(rw, ds, SRC) as r:
                r.check([{}] * 10, None, VOL)
    assert C.history_median(rw, ds, 8) == (100.0, 3)


def test_sem_historico_suficiente_passa_com_nota(rw, ds):
    _historico(rw, ds, [100, 100])
    with D.run(rw, ds, SRC) as r:
        r.check([], None, VOL)
    notas = rw.execute("select notes from ingest_runs where dataset = %s order by started_at desc, created_at desc limit 1", (ds,)).fetchone()["notes"]
    assert "sem histórico (2 de 3 runs" in notas


def test_historico_por_familia_quando_o_nome_do_dataset_varia(rw, ds):
    for i, n in enumerate([100, 100, 100]):
        with D.run(rw, f"{ds}.{i}", SRC) as r:
            r.read(n)
    with pytest.raises(C.ContractViolation):
        with D.run(rw, f"{ds}.novo", SRC) as r:
            r.check([{}] * 10, None, VOL, history=ds + ".%")


def test_queda_legitima_de_volume_destrava_com_ETL_CONTRACT_WARN(rw, ds, monkeypatch):
    _historico(rw, ds, [100, 100, 100])
    for _ in range(2):  # sem a saída, falha para sempre: run falho não entra na mediana
        with pytest.raises(C.ContractViolation, match=f"ETL_CONTRACT_WARN={ds}"):
            with D.run(rw, ds, SRC) as r:
                r.check([{}] * 20, None, VOL)
    monkeypatch.setenv("ETL_CONTRACT_WARN", ds)
    for _ in range(5):  # em modo aviso grava, fecha succeeded e a mediana anda
        with D.run(rw, ds, SRC) as r:
            r.check([{}] * 20, None, VOL)
    monkeypatch.delenv("ETL_CONTRACT_WARN")
    assert C.history_median(rw, ds, 8) == (20.0, 8)
    with D.run(rw, ds, SRC) as r:  # e o contrato volta a valer no novo patamar
        r.check([{}] * 20, None, VOL)
    with pytest.raises(C.ContractViolation):
        with D.run(rw, ds, SRC) as r:
            r.check([{}] * 5, None, VOL)


def test_modo_warn_so_anota(rw, ds):
    _historico(rw, ds, [100, 100, 100])
    with D.run(rw, ds, SRC) as r:
        r.check([{"x": 1}] * 10, [{"v": None}] * 10, C.Contract(required=("id",), max_null_ratio={"v": 0.0}, min_rows_vs_history=0.5, mode="warn"))
    row = rw.execute("select status, notes from ingest_runs where dataset = %s order by started_at desc, created_at desc limit 1", (ds,)).fetchone()
    assert row["status"] == "succeeded" and row["notes"].count("contrato (aviso, não aplicado)") == 3


# ---- emendas (A1): campo de valor renomeado não grava NULL por cima do valor bom

ANO = 1901


@pytest.fixture
def emendas_1901(rw):
    rw.execute("delete from dataset_stamps where dataset = %s", (f"transparencia.emendas.{ANO}",))
    rw.execute("delete from ingest_runs where dataset = %s", (f"transparencia.emendas.{ANO}",))
    rw.commit()
    yield
    rw.rollback()
    rw.execute("delete from dataset_stamps where dataset = %s", (f"transparencia.emendas.{ANO}",))
    rw.execute("delete from ingest_runs where dataset = %s", (f"transparencia.emendas.{ANO}",))
    rw.commit()


def test_emendas_sem_valorEmpenhado_falha_sem_carimbo_e_sem_tocar_amendments(rw, emendas_1901, monkeypatch):
    if not rw.execute("select 1 from sources where slug = 'transparencia'").fetchone():
        pytest.skip("banco sem a fonte transparencia (seed)")
    gravou = []
    monkeypatch.setattr(E, "upsert", lambda *a, **k: gravou.append(a) or [])
    itens = renamed([dict(i, ano=ANO) for i in fx("emendas/pagina.json")["itens"]], "valorEmpenhado", "valorEmpenho")
    antes = rw.execute("select count(*) as n from amendments").fetchone()["n"]
    with pytest.raises(C.ContractViolation, match="campo 'valorEmpenhado' presente em 0 de 8"):
        E.run_emendas(rw, years=[ANO], pages=lambda y: [itens])
    row = rw.execute("select status, error from ingest_runs where dataset = %s", (f"transparencia.emendas.{ANO}",)).fetchone()
    assert row["status"] == "failed" and "coluna 'committed' nula em 8 de 8" in row["error"]  # as duas regras acusam
    assert rw.execute("select 1 from dataset_stamps where dataset = %s", (f"transparencia.emendas.{ANO}",)).fetchone() is None
    assert gravou == [] and rw.execute("select count(*) as n from amendments").fetchone()["n"] == antes


def test_emendas_formato_de_numero_que_o_parse_nao_le_tambem_falha():
    itens = [dict(i, valorPago="R$ ?") for i in fx("emendas/pagina.json")["itens"]]
    parsed = [E.parse_emenda(i) for i in itens]
    (p,) = C.shape_problems(itens, parsed, E.CONTRACT)
    assert "'paid' nula em 8 de 8" in p


def test_emendas_ano_que_virou_texto_rejeita_tudo_e_viola_em_vez_de_fechar_verde():
    itens = [dict(i, ano=str(i["ano"])) for i in fx("emendas/pagina.json")["itens"]]
    parsed = [p for i in itens if (p := E.parse_emenda(i))]
    assert parsed == []
    (p,) = C.shape_problems(itens, parsed, E.CONTRACT)
    assert "8 de 8 itens da fonte rejeitados" in p


def test_emendas_fixture_integra_cumpre_o_contrato():
    itens = fx("emendas/pagina.json")["itens"]
    assert C.shape_problems(itens, [E.parse_emenda(i) for i in itens], E.CONTRACT) == []


def test_emendas_ano_fora_do_contrato_nao_interrompe_os_outros(monkeypatch):
    abertos, gravados = [], []

    @contextmanager
    def fake_run(conn, dataset, source, **kw):
        abertos.append(dataset)
        yield D.Run(conn, dataset, source)

    class Conn:
        def execute(self, *a, **k):
            class R:
                def fetchone(self_):
                    return {"n": 0}

                def fetchall(self_):
                    return []
            return R()

    monkeypatch.setattr(E, "run", fake_run)
    monkeypatch.setattr(E, "upsert", lambda *a, **k: gravados.append(a) or [])
    monkeypatch.setattr(E.PeopleIndex, "load", classmethod(lambda cls, conn: E.PeopleIndex()))
    monkeypatch.setattr(E, "_place_lookup", lambda conn: (lambda uf, n: None))
    bons = fx("emendas/pagina.json")["itens"]
    paginas = {2023: [renamed(bons, "valorPago", "pago")], 2024: [bons]}
    with pytest.raises(C.ContractViolation, match="2023"):
        E.run_emendas(Conn(), years=[2023, 2024], pages=lambda y: paginas[y])
    assert abertos == ["transparencia.emendas.2023", "transparencia.emendas.2024"] and len(gravados) == 1


# ---- pauta (A2): chave renomeada não vira leitura vazia

@pytest.fixture
def pauta(monkeypatch):
    """Roda _camara/_senado com a rede trocada pelas fixtures e sem banco: devolve o que chegaria a _save."""
    salvo: list[dict] = []
    resp: dict[str, object] = {}

    @contextmanager
    def fake_run(conn, dataset, source, **kw):
        yield D.Run(conn, dataset, source)

    def fetch_json(url, **kw):
        if "eventos?dataInicio" in url:
            return resp.get("__envelope__") or {"dados": resp["__eventos__"], "links": []}
        for needle, body in resp.items():
            if needle in url:
                return body
        return {"dados": []}  # temas da proposição

    monkeypatch.setattr(P, "run", fake_run)
    monkeypatch.setattr(P, "fetch_json", fetch_json)
    monkeypatch.setattr(P, "_save", lambda conn, r, body, start, end, events, failed, items: salvo.append({"events": events, "failed": failed, "items": items, "read": r.rows_read}))
    return resp, salvo


def test_pauta_camara_fixture_real_passa_e_chega_ao_save(pauta):
    resp, salvo = pauta
    resp["__eventos__"] = fx("pauta/camara_eventos.json")["dados"]
    resp["/pauta"] = fx("pauta/camara_pauta.json")
    P._camara(None, "body", date(2026, 11, 10), date(2026, 11, 24))
    (s,) = salvo
    assert s["read"] == len(resp["__eventos__"]) and len(s["events"]) >= 1 and s["failed"] == []


def test_pauta_camara_descricaoTipo_renomeado_falha_em_vez_de_gravar_leitura_vazia(pauta):
    resp, salvo = pauta
    resp["__eventos__"] = renamed(fx("pauta/camara_eventos.json")["dados"], "descricaoTipo", "tipoEvento")
    with pytest.raises(C.ContractViolation, match="campo 'descricaoTipo' presente em 0 de"):
        P._camara(None, "body", date(2026, 11, 10), date(2026, 11, 24))
    assert salvo == []


def test_pauta_camara_envelope_dados_renomeado_falha(pauta):
    resp, salvo = pauta
    resp["__envelope__"] = {"itens": fx("pauta/camara_eventos.json")["dados"], "links": []}
    with pytest.raises(C.ContractViolation, match="eventos da Câmara: falta a chave 'dados'"):
        P._camara(None, "body", date(2026, 11, 10), date(2026, 11, 24))
    assert salvo == []


def test_pauta_camara_envelope_da_pauta_do_evento_renomeado_falha(pauta):
    resp, salvo = pauta
    resp["__eventos__"] = fx("pauta/camara_eventos.json")["dados"]
    resp["/pauta"] = {"itens": fx("pauta/camara_pauta.json")["dados"]}
    with pytest.raises(C.ContractViolation, match="pauta do evento .*: falta a chave 'dados'"):
        P._camara(None, "body", date(2026, 11, 10), date(2026, 11, 24))
    assert salvo == []


def test_pauta_camara_item_sem_a_chave_da_proposicao_falha_em_vez_de_gravar_evento_sem_itens(pauta):
    resp, salvo = pauta
    resp["__eventos__"] = fx("pauta/camara_eventos.json")["dados"]
    resp["/pauta"] = {"dados": [{k: v for k, v in i.items() if not k.startswith("proposicao")} | {"proposicao": i["proposicao_"]} for i in fx("pauta/camara_pauta.json")["dados"]]}
    with pytest.raises(C.ContractViolation, match="campo 'proposicao_' presente em 0 de"):
        P._camara(None, "body", date(2026, 11, 10), date(2026, 11, 24))
    assert salvo == []


def test_pauta_uma_casa_fora_do_contrato_nao_segura_a_outra(monkeypatch):
    rodou = []

    def camara(conn, body, a, b):
        rodou.append("camara")
        raise C.ContractViolation("câmara mudou")

    monkeypatch.setattr(P, "_camara", camara)
    monkeypatch.setattr(P, "_senado", lambda conn, body, a, b: rodou.append("senado"))

    class Conn:
        def execute(self, *a, **k):
            return [{"kind": "camara_deputados", "id": 1}, {"kind": "senado", "id": 2}]

    with pytest.raises(C.ContractViolation, match="câmara mudou"):
        P.run_pauta(Conn(), today=date(2026, 11, 10))
    assert rodou == ["camara", "senado"]


def test_pauta_camara_janela_sem_evento_e_leitura_vazia_legitima(pauta):
    resp, salvo = pauta
    resp["__eventos__"] = []
    P._camara(None, "body", date(2027, 1, 5), date(2027, 1, 19))
    assert salvo[0]["events"] == [] and salvo[0]["read"] == 0


def _senado_fixtures(resp):
    plen = fx("pauta/senado_plenario.json")
    resp["/plenario/agenda/mes/"] = plen
    resp["/comissao/agenda/"] = fx("pauta/senado_comissoes.json")
    com_materia = next(s for s in plen["AgendaPlenario"]["Sessoes"]["Sessao"] if s.get("Materias"))
    com_materia["SituacaoSessao"] = "Agendada"  # na fixture está encerrada, e o job só lê matéria de sessão marcada ou em andamento
    dia = date.fromisoformat(com_materia["Data"])
    return dia, dia  # janela de um dia dentro do mês da fixture: um mês só é consultado


def test_pauta_senado_fixture_real_passa(pauta):
    resp, salvo = pauta
    ini, fim = _senado_fixtures(resp)
    P._senado(None, "body", ini, fim)
    (s,) = salvo
    n_sess = len(resp["/plenario/agenda/mes/"]["AgendaPlenario"]["Sessoes"]["Sessao"])
    n_reun = len(resp["/comissao/agenda/"]["AgendaReuniao"]["reunioes"]["reuniao"])
    assert s["read"] == n_sess + n_reun and s["failed"] == [] and len(s["events"]) >= 1


@pytest.mark.parametrize("quebra, erro", [
    (lambda r: r["/plenario/agenda/mes/"]["AgendaPlenario"].__setitem__("Sessões", r["/plenario/agenda/mes/"]["AgendaPlenario"].pop("Sessoes")), "sem `Sessoes` e com \\['Sessões'\\] no lugar"),
    (lambda r: r.__setitem__("/plenario/agenda/mes/", {"Agenda": r["/plenario/agenda/mes/"]["AgendaPlenario"]}), "falta a chave 'AgendaPlenario'"),
    (lambda r: r["/plenario/agenda/mes/"]["AgendaPlenario"]["Sessoes"].__setitem__("Sessao", renamed(r["/plenario/agenda/mes/"]["AgendaPlenario"]["Sessoes"]["Sessao"], "TipoSessao", "Tipo")), "campo 'TipoSessao' presente em 0 de"),
    (lambda r: [s.__setitem__("Materias", {"Materia": renamed(P._list(s["Materias"]["Materia"]), "SiglaMateria", "Sigla")}) for s in r["/plenario/agenda/mes/"]["AgendaPlenario"]["Sessoes"]["Sessao"] if s.get("Materias")], "campo 'SiglaMateria' presente em 0 de"),
    (lambda r: r["/comissao/agenda/"]["AgendaReuniao"].__setitem__("reunioesAgendadas", r["/comissao/agenda/"]["AgendaReuniao"].pop("reunioes")), "falta a chave 'AgendaReuniao.reunioes'"),
    (lambda r: r["/comissao/agenda/"]["AgendaReuniao"]["reunioes"].__setitem__("reuniao", renamed(r["/comissao/agenda/"]["AgendaReuniao"]["reunioes"]["reuniao"], "situacao", "status")), "campo 'situacao' presente em 0 de"),
])
def test_pauta_senado_chave_renomeada_falha_em_vez_de_gravar_leitura_vazia(pauta, quebra, erro):
    resp, salvo = pauta
    ini, fim = _senado_fixtures(resp)
    quebra(resp)
    with pytest.raises(C.ContractViolation, match=erro):
        P._senado(None, "body", ini, fim)
    assert salvo == []


def test_pauta_senado_mes_sem_sessao_vem_so_com_metadados_e_e_vazio_legitimo(pauta):
    resp, salvo = pauta
    # formato real de jan/2026, mais uma chave nova de valor simples: aditivo inofensivo não derruba a pauta
    resp["/plenario/agenda/mes/"] = {"AgendaPlenario": {"noNamespaceSchemaLocation": "x", "Metadados": {"Versao": "x"}, "Observacao": "recesso"}}
    resp["/comissao/agenda/"] = {"AgendaReuniao": {"Metadados": {}, "reunioes": {"reuniao": []}}}
    P._senado(None, "body", date(2026, 1, 5), date(2026, 1, 12))
    assert salvo[0]["events"] == [] and salvo[0]["read"] == 0
