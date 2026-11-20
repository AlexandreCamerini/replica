"""F3b · Dicionário de dados (D338.5): etl/cadastro/dicionario/*.toml descreve toda coluna que o `web_reader` lê.

Puros: contrato do TOML, parser de check, cópias geradas (.ts e migração de comentários) e idempotência do gerador.
Com banco (`conn`, migrado): o dicionário confere com o banco e cada regra do ADR falha quando violada (mutação do dicionário em memória).
"""

from __future__ import annotations

import pytest

from civico_etl import dicionario as D


@pytest.fixture(scope="module")
def dic() -> dict[str, D.Tabela]:
    return D.carregar()


@pytest.fixture(scope="module")
def banco(conn) -> dict[str, D.TabelaBanco]:
    b = D.esquema(conn)
    if not b:
        pytest.skip("role web_reader ausente neste cluster")
    return b


def _sem_coluna(t: D.Tabela, nome: str) -> D.Tabela:
    return t.model_copy(update={"coluna": [c for c in t.coluna if c.nome != nome]})


def _troca(t: D.Tabela, nome: str, **campos) -> D.Tabela:
    return t.model_copy(update={"coluna": [c.model_copy(update=campos) if c.nome == nome else c for c in t.coluna]})


def _com(dic: dict[str, D.Tabela], tabela: str, nova: D.Tabela) -> dict[str, D.Tabela]:
    return {**dic, tabela: nova}


# ------------------------------------------------------------------ aceite: o dicionário confere e cada regra falha quando violada


def test_dicionario_confere_com_o_banco(dic, banco):
    assert D.validar(dic, banco) == []


def test_falha_com_coluna_lida_pelo_web_reader_sem_entrada(dic, banco):
    probs = D.validar(_com(dic, "votes", _sem_coluna(dic["votes"], "person_id")), banco)
    assert any("votes.person_id" in p and "sem entrada" in p for p in probs), probs


def test_falha_com_tabela_lida_pelo_web_reader_sem_arquivo(dic, banco):
    sem = {k: v for k, v in dic.items() if k != "votes"}
    assert any(p.startswith("votes: tabela lida por web_reader sem dicionário") for p in D.validar(sem, banco))


def test_falha_com_dominio_divergente_do_check_constraint(dic, banco):
    c = next(c for c in dic["votes"].coluna if c.nome == "value")
    assert c.dominio, "votes.value tem check constraint de lista: o dicionário tem de declará-lo"
    for errado in (c.dominio + ["inventado"], c.dominio[:-1], None):
        probs = D.validar(_com(dic, "votes", _troca(dic["votes"], "value", dominio=errado)), banco)
        assert any("votes.value" in p and "domínio diverge do check constraint" in p for p in probs), (errado, probs)


def test_falha_com_dominio_declarado_sem_check(dic, banco):
    probs = D.validar(_com(dic, "votes", _troca(dic["votes"], "person_id", dominio=["a", "b"])), banco)
    assert any("votes.person_id" in p and "não tem check constraint" in p for p in probs), probs


def test_falha_com_coluna_monetaria_sem_unidade(dic, banco):
    t = dic["expenses"]
    assert next(c for c in t.coluna if c.nome == "amount_cents").unidade == "centavos_brl"
    probs = D.validar(_com(dic, "expenses", _troca(t, "amount_cents", unidade=None)), banco)
    assert any("expenses.amount_cents" in p and "sem unidade" in p for p in probs), probs
    # o nome força a unidade mesmo que o tipo de negócio seja disfarçado
    probs = D.validar(_com(dic, "expenses", _troca(t, "amount_cents", unidade=None, tipo_negocio="texto")), banco)
    assert any("expenses.amount_cents" in p and "sem unidade" in p for p in probs), probs


def test_falha_com_coluna_de_contagem_sem_unidade(dic, banco):
    probs = D.validar(_com(dic, "voting_events", _troca(dic["voting_events"], "yes_count", unidade=None)), banco)
    assert any("voting_events.yes_count" in p and "sem unidade" in p for p in probs), probs
    probs = D.validar(_com(dic, "candidacies", _troca(dic["candidacies"], "votes", unidade=None)), banco)
    assert any("candidacies.votes" in p and "sem unidade" in p for p in probs), probs


def test_falha_com_coluna_sensivel_legivel_pelo_web_reader(dic, banco):
    assert banco["people"].colunas["civil_name"].legivel
    probs = D.validar(_com(dic, "people", _troca(dic["people"], "civil_name", sensivel=True)), banco)
    assert any("people.civil_name" in p and "sensivel legível" in p for p in probs), probs


def test_coluna_sensivel_nao_legivel_e_aceita(dic, banco):
    """Sensível e fora do alcance do web_reader (grant retirado) é o estado desejado: documentada, não exposta."""
    from dataclasses import replace

    t = banco["people"]
    fechado = {**banco, "people": D.TabelaBanco(t.nome, t.objeto, {**t.colunas, "civil_name": replace(t.colunas["civil_name"], legivel=False)})}
    probs = D.validar(_com(dic, "people", _troca(dic["people"], "civil_name", sensivel=True)), fechado)
    assert not any("sensivel" in p for p in probs), probs


def test_projetar_recusa_coluna_sensivel_legivel(dic, rw):
    if rw.execute("select to_regclass('public.cad_colunas') is null as x").fetchone()["x"]:
        pytest.skip("migração 0180 pendente")
    with pytest.raises(D.DicionarioInvalido):
        D.projetar(rw, _com(dic, "people", _troca(dic["people"], "civil_name", sensivel=True)))


def test_gerar_sem_flag_nao_reescreve_migracao_vigente(dic, tmp_path, monkeypatch):
    monkeypatch.setattr(D, "TS_GERADO", tmp_path / "d.ts")
    monkeypatch.setattr(D, "MIGRACOES", tmp_path)
    D.gerar(dic)
    vigente = tmp_path / D.MIGRACAO_PADRAO
    antes = vigente.read_text(encoding="utf-8")
    mudado = _com(dic, "votes", _troca(dic["votes"], "person_id", regra="regra nova"))
    with pytest.raises(D.DicionarioInvalido):
        D.gerar(mudado)
    assert vigente.read_text(encoding="utf-8") == antes
    D.gerar(mudado, "0186_dicionario_v2.sql")
    assert vigente.read_text(encoding="utf-8") == antes and D.divergentes(mudado) == []


def test_nenhuma_coluna_sensivel_do_dicionario_e_legivel(dic, banco):
    for nome, t in dic.items():
        for c in t.coluna:
            if c.sensivel:
                assert not banco[nome].colunas[c.nome].legivel, f"{nome}.{c.nome}"


def test_falha_com_entrada_de_coluna_inexistente_ou_nulavel_trocado(dic, banco):
    t = dic["votes"]
    extra = t.model_copy(update={"coluna": [*t.coluna, t.coluna[0].model_copy(update={"nome": "fantasma"})]})
    assert any("votes.fantasma" in p and "não existe" in p for p in D.validar(_com(dic, "votes", extra), banco))
    c = next(c for c in t.coluna if c.nome == "person_id")
    probs = D.validar(_com(dic, "votes", _troca(t, "person_id", nulavel=not c.nulavel)), banco)
    assert any("votes.person_id" in p and "nulavel" in p for p in probs), probs


# ------------------------------------------------------------------ gerador, cópias, contrato do TOML


def test_gerador_rodado_duas_vezes_nao_produz_diff(dic, tmp_path, monkeypatch):
    monkeypatch.setattr(D, "TS_GERADO", tmp_path / "dicionario-gerado.ts")
    monkeypatch.setattr(D, "MIGRACOES", tmp_path)
    assert len(D.gerar(dic)) == 2
    ts = (tmp_path / "dicionario-gerado.ts").read_text(encoding="utf-8")
    sql = (tmp_path / D.MIGRACAO_PADRAO).read_text(encoding="utf-8")
    assert D.gerar(dic) == []
    assert D.divergentes(dic) == []
    assert (tmp_path / "dicionario-gerado.ts").read_text(encoding="utf-8") == ts
    assert (tmp_path / D.MIGRACAO_PADRAO).read_text(encoding="utf-8") == sql


def test_copias_geradas_do_repositorio_conferem_com_o_dicionario(dic):
    assert D.divergentes(dic) == [], "rode: python -m civico_etl.dicionario gerar"


def test_migracao_nova_vira_a_vigente(dic, tmp_path, monkeypatch):
    monkeypatch.setattr(D, "TS_GERADO", tmp_path / "d.ts")
    monkeypatch.setattr(D, "MIGRACOES", tmp_path)
    D.gerar(dic)
    D.gerar(dic, "0186_dicionario_v2.sql")
    assert D.migracao_gerada_atual().name == "0186_dicionario_v2.sql"
    assert D.divergentes(dic) == []


def test_ts_gerado_nao_tem_logica():
    t = D.TS_GERADO.read_text(encoding="utf-8")
    for proibido in ("function ", "=>", "import ", "if (", "for ("):
        assert proibido not in t


def test_todo_arquivo_tem_nome_igual_a_tabela(dic):
    assert dic, "dicionário vazio"
    for nome in dic:
        assert (D.DICIONARIO / f"{nome}.toml").is_file()


def test_contrato_do_toml_recusa_campo_estranho_tipo_fora_da_lista_e_dominio_vazio(tmp_path):
    base = 'tabela = "x"\ndescricao = "d"\n[[coluna]]\nnome = "a"\ntipo_negocio = "texto"\nnulavel = true\nregra = "r"\n'
    ruins = (base + "extra = 1\n", base.replace('"texto"', '"qualquer"'), base + "dominio = []\n", base.replace("nulavel = true\n", ""),
             base.replace('regra = "r"', 'regra = ""'), base + 'unidade = "furlongs"\n')
    for ruim in ruins:
        (tmp_path / "x.toml").write_text(ruim, encoding="utf-8")
        with pytest.raises(D.DicionarioInvalido):
            D.carregar(tmp_path)
    (tmp_path / "x.toml").write_text(base, encoding="utf-8")
    assert "x" in D.carregar(tmp_path)
    (tmp_path / "y.toml").write_text(base, encoding="utf-8")  # `tabela` diferente do nome do arquivo
    with pytest.raises(D.DicionarioInvalido):
        D.carregar(tmp_path)


@pytest.mark.parametrize("definicao,esperado", [
    ("CHECK ((kind = ANY (ARRAY['voto'::text, 'proposta'::text])))", ("kind", {"voto", "proposta"})),
    ("CHECK ((round = ANY (ARRAY[1, 2])))", ("round", {"1", "2"})),
    ("CHECK ((x = ANY (ARRAY[1.5, 2])))", ("x", {"1.5", "2"})),
    ("CHECK ((match_method = 'nome_parlamentar_mandato'::text))", ("match_method", {"nome_parlamentar_mandato"})),
    ("CHECK (((month >= 1) AND (month <= 12)))", None),
    ("CHECK (((kind = ANY (ARRAY['pais'::text, 'regiao'::text])) OR (uf IS NOT NULL)))", None),
    ("CHECK ((donor_doc ~ '^[0-9]{14}$'::text))", None),
])
def test_parser_do_check(definicao, esperado):
    r = D.dominio_do_check(definicao)
    assert (None if r is None else (r[0], set(r[1]))) == esperado


def test_regra_de_unidade_por_nome():
    for n in ("amount_cents", "amount", "yes_count", "votes", "votes_registered", "events_total", "n_items", "rows_loaded", "pct_counted", "population"):
        assert D.unidade_exigida(n, "texto"), n
    for n in ("number", "slug", "voting_event_id", "value", "year"):
        assert not D.unidade_exigida(n, "texto"), n
    assert D.unidade_exigida("qualquer", "moeda") and D.unidade_exigida("qualquer", "contagem")


# ------------------------------------------------------------------ banco: comentários e projeção


def test_comentarios_do_banco_vem_do_dicionario(dic, conn):
    esperado = D.comentario_coluna(next(c for c in dic["votes"].coluna if c.nome == "value"))
    atual = conn.execute("select col_description('public.votes'::regclass, a.attnum) as c from pg_attribute a "
                         "where a.attrelid = 'public.votes'::regclass and a.attname = 'value'").fetchone()["c"]
    if atual is None:
        pytest.skip("migração 0181 pendente")
    assert atual == esperado
    assert conn.execute("select obj_description('public.votes'::regclass, 'pg_class') as c").fetchone()["c"] == dic["votes"].descricao


def test_projecao_em_cad_colunas_e_idempotente(dic, rw):
    if rw.execute("select to_regclass('public.cad_colunas') is null as x").fetchone()["x"]:
        pytest.skip("migração 0180 pendente")
    rw.execute("delete from cad_colunas")  # transação desfeita no fim
    a = D.projetar(rw, dic)
    assert a["inseridos"] == sum(len(t.coluna) for t in dic.values()) and a["alterados"] == 0
    b = D.projetar(rw, dic)
    assert b["inseridos"] == 0 and b["alterados"] == 0 and b["orfas"] == []
    assert rw.execute("select unidade from cad_colunas where tabela = 'expenses' and coluna = 'amount_cents'").fetchone()["unidade"] == "centavos_brl"
    assert rw.execute("select count(*) as n from cad_colunas where sensivel and legivel_publico").fetchone()["n"] == 0
