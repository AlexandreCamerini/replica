"""F6 · Normalização declarada (D338.5): regras nomeadas e versionadas, declaração no dicionário e col_amostras_brutas.

Puros: as quatro regras (casos de borda), idempotência, registro e validação do dicionário.
Com banco (`conn`): col_amostras_brutas recebe amostras, respeita o limite de 20 e a central só lê.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal

import pytest

from civico_etl import dicionario as D
from civico_etl import normalizar as N
from civico_etl.util import BRT, titlecase_pt


def A(ref, v):
    return N.aplicar(ref, v)


# ------------------------------------------------------------------ nome_proprio@1


@pytest.mark.parametrize(
    "bruto,esperado",
    [
        ("JOSÉ DA SILVA JR", "José da Silva Jr"),
        ("ÁTILA DE MELO LIRA", "Átila de Melo Lira"),
        ("JOÃO D'ÁVILA", "João D'Ávila"),
        ("SÁ-PEREIRA", "Sá-Pereira"),
        ("MARIA DA SILVA II", "Maria da Silva II"),
        ("  ana   paula  ", "Ana Paula"),
        ("DE SOUZA", "De Souza"),  # partícula na 1ª posição vira maiúscula
        (None, ""),
        ("", ""),
        ("   ", ""),
    ],
)
def test_nome_proprio_casos_de_borda(bruto, esperado):
    assert A("nome_proprio@1", bruto) == esperado


def test_nome_proprio_v1_igual_ao_titlecase_atual():
    for s in ("RAFAEL DE SOUZA E SILVA", "CARLOS ALBERTO PINTO", "joão carlos paolilo bacelar filho", "ADRIANO ELI CORRÊA"):
        assert A("nome_proprio@1", s) == titlecase_pt(s)


# ------------------------------------------------------------------ uf@1


@pytest.mark.parametrize(
    "bruto,esperado",
    [("SP", "SP"), ("sp", "SP"), (" sp ", "SP"), ("BR", "BR"), ("ZZ", "ZZ"), ("S P", None), ("Brasil", None), ("#NULO#", None), ("-1", None), ("", None), ("  ", None), (None, None), ("S", None)],
)
def test_uf_casos_de_borda(bruto, esperado):
    assert A("uf@1", bruto) == esperado


# ------------------------------------------------------------------ moeda_centavos@1


@pytest.mark.parametrize(
    "bruto,esperado",
    [
        ("1.234,56", 123456),
        ("1234,56", 123456),
        ("133165371,2", 13316537120),
        ("91.155.798", 9115579800),  # ponto de milhar sem vírgula (jun/2023 da Receita)
        ("-1.234,56", -123456),
        ("0,00", 0),
        ("0,005", 0),  # half-even
        ("0,015", 2),
        ("  10 ", 1000),
        (" 10,00 ", 1000),  # NBSP nas bordas
        ("", None),
        ("   ", None),
        (None, None),
    ],
)
def test_moeda_casos_de_borda(bruto, esperado):
    assert A("moeda_centavos@1", bruto) == esperado


@pytest.mark.parametrize("ruim", ["1234.56", "1.23", "1.2345,6", "#NULO#", "R$ 1,00", "abc", "1 234,56", 12, 1.5, True, Decimal("1"), "1e3", "1_000", "NaN", "Infinity", "\u0663"])
def test_moeda_estrita_falha_alto(ruim):
    with pytest.raises(N.ValorInvalido):
        A("moeda_centavos@1", ruim)
    assert issubclass(N.ValorInvalido, ValueError)  # o contrato de parse_reais


# ------------------------------------------------------------------ data_fuso_brasilia@1


def test_data_sem_fuso_e_hora_de_brasilia():
    d = A("data_fuso_brasilia@1", "2024-03-10T14:34:00")
    assert d.isoformat() == "2024-03-10T14:34:00-03:00"
    assert A("data_fuso_brasilia@1", "10/03/2024 14:34") == d


def test_data_so_dia_e_meia_noite_de_brasilia():
    assert A("data_fuso_brasilia@1", "2012-10-07").isoformat() == "2012-10-07T00:00:00-03:00"
    assert A("data_fuso_brasilia@1", "07/10/2012").isoformat() == "2012-10-07T00:00:00-03:00"
    assert A("data_fuso_brasilia@1", date(2012, 10, 7)).isoformat() == "2012-10-07T00:00:00-03:00"


def test_data_virada_de_dia_com_fuso_explicito():
    assert A("data_fuso_brasilia@1", "2024-03-11T02:30:00Z").isoformat() == "2024-03-10T23:30:00-03:00"  # UTC no dia seguinte, Brasília no anterior
    assert A("data_fuso_brasilia@1", "2024-03-10T23:30:00-03:00").isoformat() == "2024-03-10T23:30:00-03:00"
    assert A("data_fuso_brasilia@1", "2024-03-10T23:59:59").day == 10


def test_data_horario_de_verao():
    # 2018-02-16: horário de verão (-02:00); 2018-07-01: padrão (-03:00); 2019-02-16 23:30 é hora ambígua (fold=0 = primeira ocorrência, ainda -02:00)
    assert A("data_fuso_brasilia@1", "2018-02-16T12:00:00").utcoffset() == timedelta(hours=-2)
    assert A("data_fuso_brasilia@1", "2018-07-01T12:00:00").utcoffset() == timedelta(hours=-3)
    assert A("data_fuso_brasilia@1", "2019-02-16T23:30:00").utcoffset() == timedelta(hours=-2)
    # hora inexistente (início do verão, 2018-11-04 00:30): vale o relógio de parede com o offset de antes da virada (-03:00), sem exceção
    assert A("data_fuso_brasilia@1", "2018-11-04T00:30:00").isoformat() == "2018-11-04T00:30:00-03:00"


def test_data_aware_naive_datetime_e_vazios():
    n = datetime(2024, 3, 10, 14, 34)
    assert A("data_fuso_brasilia@1", n).isoformat() == "2024-03-10T14:34:00-03:00"
    assert A("data_fuso_brasilia@1", n.replace(tzinfo=BRT)) == A("data_fuso_brasilia@1", n)
    for v in (None, "", "  ", "#NULO#", "-1", "ontem", "31/02/2024", "2024-13-01"):
        assert A("data_fuso_brasilia@1", v) is None
    with pytest.raises(N.ValorInvalido):
        A("data_fuso_brasilia@1", 20240310)


def test_receita_descarta_linha_antiga_antes_de_olhar_a_uf():
    """Regressão da revisão: 2000–2007 vêm sujos; UF ilegível de ano < 2013 não pode derrubar o job."""
    from civico_etl.jobs.receita_arrecadacao import parse

    texto = "ANO;MES;UF;IPI\n2005;Janeiro;;1,00\n2005;Janeiro;Exterior;1,00\n2023;Janeiro;sp;1,00\n"
    dados, _ = parse(texto)
    assert dados == {(2023, 1, "SP", "IPI"): 100}
    with pytest.raises(SystemExit, match="UF ilegível"):
        parse("ANO;MES;UF;IPI\n2023;Janeiro;;1,00\n")


# ------------------------------------------------------------------ idempotência


@pytest.mark.parametrize("v", ["JOSÉ DA SILVA JR", "d'ávila", "MARIA II", "x", "de", "Sá-Pereira", "", None, "  João  de  Deus  "])
def test_idempotencia_nome_proprio(v):
    uma = A("nome_proprio@1", v)
    assert A("nome_proprio@1", uma) == uma


@pytest.mark.parametrize("v", ["sp", " Sp ", "BR", "xx9", "", None])
def test_idempotencia_uf(v):
    uma = A("uf@1", v)
    assert A("uf@1", uma) == uma


@pytest.mark.parametrize("v", ["2024-03-11T02:30:00Z", "2018-02-16T12:00:00", "2019-02-16T23:30:00", "2018-11-04T00:30:00", "07/10/2012", None])
def test_idempotencia_data(v):
    uma = A("data_fuso_brasilia@1", v)
    dois = A("data_fuso_brasilia@1", uma)
    assert dois == uma and (uma is None or dois.utcoffset() == uma.utcoffset())


@pytest.mark.parametrize("v", ["1.234,56", "0,01", "-5", "91.155.798", "", None])
def test_idempotencia_moeda(v):
    """A saída é int (centavos), a entrada é texto em reais: o ponto fixo é a reescrita da saída em reais."""
    uma = A("moeda_centavos@1", v)
    assert N.ja_normalizado_moeda(uma)
    if uma is not None:
        reais = f"{abs(uma) // 100},{abs(uma) % 100:02d}"
        assert A("moeda_centavos@1", ("-" if uma < 0 else "") + reais) == uma


# ------------------------------------------------------------------ registro e dicionário


def test_registro_tem_as_quatro_regras_na_v1():
    assert {"nome_proprio@1", "uf@1", "moeda_centavos@1", "data_fuso_brasilia@1"} <= set(N.REGRAS)


@pytest.mark.parametrize("ref,trecho", [("uf@9", "versão desconhecida"), ("inventada@1", "regra inexistente"), ("uf", "mal formada"), ("uf@0", "mal formada"), ("UF@1", "mal formada")])
def test_resolver_falha_com_regra_ou_versao_inexistente(ref, trecho):
    with pytest.raises(N.RegraDesconhecida, match=trecho):
        N.resolver(ref)
    with pytest.raises(N.RegraDesconhecida):
        A(ref, "x")


def _toml(tmp_path, normalizacao, tipo="nome", extra=""):
    (tmp_path / "t.toml").write_text(
        f'tabela = "t"\ndescricao = "d"\n[[coluna]]\nnome = "c"\ntipo_negocio = "{tipo}"\nnulavel = true\nregra = "r"\n{extra}normalizacao = "{normalizacao}"\n', encoding="utf-8"
    )
    return D.carregar(tmp_path)


def test_dicionario_aceita_regra_valida(tmp_path):
    assert _toml(tmp_path, "nome_proprio@1")["t"].coluna[0].normalizacao == "nome_proprio@1"


@pytest.mark.parametrize("ref", ["inventada@1", "nome_proprio@7", "nome_proprio"])
def test_dicionario_falha_com_regra_inexistente_ou_versao_desconhecida(tmp_path, ref):
    with pytest.raises(D.DicionarioInvalido, match="normalizacao"):
        _toml(tmp_path, ref)


def test_dicionario_falha_com_regra_incompativel_com_o_tipo(tmp_path):
    with pytest.raises(D.DicionarioInvalido, match="combina com tipo_negocio"):
        _toml(tmp_path, "uf@1", tipo="nome")
    with pytest.raises(D.DicionarioInvalido, match="exige unidade"):
        _toml(tmp_path, "moeda_centavos@1", tipo="moeda", extra='unidade = "reais_brl"\n')


def test_dicionario_falha_com_regra_em_coluna_sensivel(tmp_path):
    with pytest.raises(D.DicionarioInvalido, match="sensivel"):
        _toml(tmp_path, "nome_proprio@1", extra="sensivel = true\n")


def test_adocao_declarada_no_dicionario_real():
    dic = D.carregar()
    decl = {(t, c.nome): c.normalizacao for t, tb in dic.items() for c in tb.coluna if c.normalizacao}
    assert decl == {("staff_members", "name"): "nome_proprio@1", ("w4_tax_revenue", "uf"): "uf@1", ("w4_tax_revenue", "amount_cents"): "moeda_centavos@1"}


def test_gerador_idempotente_com_normalizacao():
    dic = D.carregar()
    assert D.divergentes(dic) == []
    assert "normalização nome_proprio@1" in D.render_migracao(dic)


# ------------------------------------------------------------------ amostras (puro)


def test_amostras_limite_e_prioridade_para_o_que_mudou():
    a = N.Amostras()
    for i in range(30):  # 30 inalterados
        a.registrar("staff_members", "name", "uf@1", f"S{i}", f"S{i}")
    for i in range(5):  # 5 alterados entram no lugar de inalterados
        a.registrar("staff_members", "name", "uf@1", f"s{i}", f"S{i}")
    lista = a.itens[("staff_members", "name", "uf@1")]
    assert len(lista) == N.LIMITE_AMOSTRAS == 20
    assert sum(1 for x in lista if x[2]) == 5
    a.registrar("staff_members", "name", "uf@1", "s0", "S0")  # repetido não duplica
    assert len(a.itens[("staff_members", "name", "uf@1")]) == 20


def test_amostras_ignoram_coluna_sensivel(monkeypatch):
    monkeypatch.setattr(N, "_sensivel", lambda t, c: True)
    a = N.Amostras()
    a.registrar("t", "c", "uf@1", "sp", "SP")
    assert a.itens == {}


# ------------------------------------------------------------------ col_amostras_brutas (banco)


@pytest.fixture
def run_id(conn):
    r = conn.execute("insert into ingest_runs (dataset, status, source_id) values ('teste.normalizar', 'running', (select id from sources where slug = 'camara')) returning id").fetchone()["id"]
    yield r
    conn.execute("delete from ingest_runs where id = %s", (r,))  # cascade limpa as amostras


def _tem_tabela(conn) -> bool:
    return bool(conn.execute("select to_regclass('public.col_amostras_brutas') is not null as ok").fetchone()["ok"])


def test_col_amostras_brutas_recebe_amostras_e_respeita_limite(conn, run_id):
    if not _tem_tabela(conn):
        pytest.skip("migração 0195 pendente")
    a = N.Amostras()
    for i in range(50):
        a.registrar("staff_members", "name", "nome_proprio@1", f"NOME {i}", f"Nome {i}")
    a.registrar("w4_tax_revenue", "uf", "uf@1", "sp", "SP")
    assert a.gravar(conn, run_id) == 21
    n = conn.execute("select tabela, coluna, count(*) as n from col_amostras_brutas where run_id = %s group by 1, 2 order by 1", (run_id,)).fetchall()
    assert [(x["tabela"], x["coluna"], x["n"]) for x in n] == [("staff_members", "name", 20), ("w4_tax_revenue", "uf", 1)]
    row = conn.execute("select bruto, normalizado, regra from col_amostras_brutas where run_id = %s and coluna = 'uf'", (run_id,)).fetchone()
    assert (row["bruto"], row["normalizado"], row["regra"]) == ("sp", "SP", "uf@1")


def test_amostras_degradam_sem_derrubar(conn):
    a = N.Amostras()
    a.registrar("staff_members", "name", "nome_proprio@1", "X", "x")
    assert a.gravar(conn, uuid.uuid4()) == 0  # FK inexistente: avisa e segue, sem exceção


def test_aplicar_so_amostra_ligado_e_com_run(monkeypatch, conn, run_id):
    from civico_etl import portao

    class R:
        id = run_id

    monkeypatch.delenv("ETL_AMOSTRAS_BRUTAS", raising=False)
    tok = portao.RUN_ATUAL.set(R())
    try:
        assert N.aplicar("uf@1", "sp", campo=("w4_tax_revenue", "uf")) == "SP"
        assert N.gravar_amostras(conn) == 0  # desligado por padrão
        monkeypatch.setenv("ETL_AMOSTRAS_BRUTAS", "1")
        N.aplicar("uf@1", "sp", campo=("w4_tax_revenue", "uf"))
        if _tem_tabela(conn):
            assert N.gravar_amostras(conn) == 1
    finally:
        portao.RUN_ATUAL.reset(tok)
