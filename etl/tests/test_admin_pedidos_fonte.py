"""D338 F4 (parte B; migração 0186): o pedido de estado de fonte, `adm_pedidos_fonte`.

O que se prova: a tabela (idempotência, forma do `valor` por ação, só `insert` na fila para o `admin_central`, identidade do admin, limite de ritmo), o executor (`_fonte`: suspender, reativar,
aposentar, responsavel, sla, anotacao; ação sem efeito falha com motivo; chave forjada recusada; estado só muda por pedido) e a CLI (`admin pedido fonte`).
Tudo no banco isolado (`banco_isolado`). O executor COMITA, então cada teste restaura o que mexeu (`limpo`: estado das fontes, eventos novos de `cad_fonte_eventos` e os pedidos; com
`session_replication_role = replica`, porque o log de eventos é só de acréscimo e a aposentadoria é final). Nada aqui depende da 0185 (a variável de sessão do motivo é inofensiva sem ela).
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone

import psycopg
import pytest
from psycopg import errors as pe
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from test_admin_grants import ADMIN_EMAIL, ADMIN_NOME, banco_isolado, central, su, tentar  # noqa: F401  (fixtures de test_admin_grants)
from test_admin_proponentes import _ambiente  # noqa: F401  (autouse: DATABASE_URL do banco isolado; sem subprocesso de coletor)

from civico_etl import cli
from civico_etl.admin import executor as EX
from civico_etl.admin.saida import ErroAdmin

E_ATIVO, N_ATIVO = "t-fonte-ativo@segueovoto.invalid", "Admin Fonte de Teste"
E_INATIVO, N_INATIVO = "t-fonte-inativo@segueovoto.invalid", "Admin Fonte Inativo de Teste"
SLUG, OUTRA = "camara", "tse"

FON = ("insert into adm_pedidos_fonte (fonte_slug, acao, valor, por_nome, justificativa, chave_idem, por_email{c}) "
       "values ('camara', 'suspender', null, 'Nome Forjado', 'j', %s, %s{v}) returning id, por_nome, por_email, status")


# ------------------------------------------------------------------ fixtures


@pytest.fixture(scope="module")
def admins(su):  # noqa: F811
    with su.transaction():
        su.execute("insert into adm_admins (email, nome) values (%s, %s) on conflict (email) do nothing", (E_ATIVO, N_ATIVO))
        su.execute("insert into adm_admins (email, nome, ativo) values (%s, %s, false) on conflict (email) do nothing", (E_INATIVO, N_INATIVO))
    yield
    with su.transaction():
        su.execute("set local session_replication_role = replica")  # o log de admins é só de acréscimo; o banco é isolado
        su.execute("delete from adm_pedidos_fonte where por_email like 't-fonte-%@segueovoto.invalid'")
        su.execute("delete from adm_admins where email like 't-fonte-%@segueovoto.invalid'")


@pytest.fixture
def limpo(su, admins):  # noqa: F811
    """Fotografa `cad_fonte_estado` e `cad_fonte_eventos`; ao fim (e no início) apaga os pedidos de fonte e restaura as duas tabelas."""
    estados = su.execute("select fonte_slug, estado, responsavel, sla_horas_efetivo, anotacao, atualizado_em from cad_fonte_estado").fetchall()
    eventos = [r["id"] for r in su.execute("select id from cad_fonte_eventos").fetchall()]

    def restaurar():
        with su.transaction():
            su.execute("set local session_replication_role = replica")
            su.execute("delete from adm_pedidos_fonte")
            su.execute("delete from cad_fonte_eventos where id <> all(%s)", (eventos,))
            for r in estados:
                su.execute("update cad_fonte_estado set estado = %s, responsavel = %s, sla_horas_efetivo = %s, anotacao = %s, atualizado_em = %s where fonte_slug = %s",
                           (r["estado"], r["responsavel"], r["sla_horas_efetivo"], r["anotacao"], r["atualizado_em"], r["fonte_slug"]))

    restaurar()
    try:
        yield su
    finally:
        restaurar()


@pytest.fixture
def cx(banco_isolado, limpo):  # noqa: F811
    c = psycopg.connect(banco_isolado, row_factory=dict_row, autocommit=False)
    c.execute("set search_path = public, extensions")
    c.execute("set timezone = 'UTC'")
    c.commit()
    try:
        yield c
    finally:
        c.rollback()
        c.close()


# ------------------------------------------------------------------ apoio


def estado(su, slug: str = SLUG) -> dict:  # noqa: F811
    return su.execute("select estado, responsavel, sla_horas_efetivo, anotacao, atualizado_em from cad_fonte_estado where fonte_slug = %s", (slug,)).fetchone()


def n_eventos(su, slug: str = SLUG) -> int:  # noqa: F811
    return su.execute("select count(*) as n from cad_fonte_eventos where fonte_slug = %s and tipo = 'estado'", (slug,)).fetchone()["n"]


def par(acao: str, valor=None, *, slug: str = SLUG, por: str = N_ATIVO, just: str = "conferi na fonte") -> dict:
    return {"fonte_slug": slug, "acao": acao, "valor": valor, "por_nome": por, "justificativa": just}


def pedir(cx, acao: str, valor=None, **kw) -> tuple[dict, bool]:
    r = EX.pedir(cx, "fonte", par(acao, valor, **kw))
    cx.commit()
    return r


def rodar(cx, pid) -> dict:
    """Executa pedidos até o `pid` ter desfecho (outros pedidos na fila, de outro teste, passariam antes)."""
    for _ in range(10):
        r = EX.executar_um(cx)
        assert r is not None, "a fila esvaziou antes de o pedido ser executado"
        if r["id"] == str(pid):
            cx.rollback()
            return r
    raise AssertionError("o pedido não foi executado em 10 rodadas")


def linha(su, pid) -> dict:  # noqa: F811
    return su.execute("select * from adm_pedidos_fonte where id = %s", (str(pid),)).fetchone()


def como_central(url: str):
    c = psycopg.connect(url, row_factory=dict_row, autocommit=True)
    c.execute("set role admin_central")
    assert c.execute("select current_user as u").fetchone()["u"] == "admin_central"
    return c


def recusado(e, trecho, tipo=pe.InsufficientPrivilege):
    assert isinstance(e, tipo) and "pedido recusado" in str(e) and trecho in str(e), f"{type(e).__name__}: {e}"


def ins_central(central, chave: str, email: str, extra=("", "")):  # noqa: F811
    return tentar(central, FON.format(c=extra[0], v=extra[1]), (chave, email))


# ------------------------------------------------------------------ a tabela: idempotência


def test_pedido_fonte_idempotente_dois_iguais_ativos_dao_um(cx, su):  # noqa: F811
    a, novo_a = pedir(cx, "suspender", por=N_ATIVO, just="primeiro clique")
    b, novo_b = pedir(cx, "suspender", por=N_INATIVO, just="outra justificativa, outra pessoa")  # justificativa e por_nome não entram na chave
    assert (novo_a, novo_b) == (True, False) and a["id"] == b["id"] and a["tabela"] == "adm_pedidos_fonte" and a["status"] == "na_fila"
    assert su.execute("select count(*) as n from adm_pedidos_fonte").fetchone()["n"] == 1
    # parâmetro diferente (outra ação, outro valor, outra fonte) é outro pedido
    c, novo_c = pedir(cx, "sla", 48)
    d, novo_d = pedir(cx, "sla", 72)
    e, novo_e = pedir(cx, "suspender", slug=OUTRA)
    assert (novo_c, novo_d, novo_e) == (True, True, True) and len({a["id"], c["id"], d["id"], e["id"]}) == 4
    # também com o pedido já em execução
    su.execute("update adm_pedidos_fonte set status = 'em_execucao' where id = %s", (a["id"],))
    f, novo_f = pedir(cx, "suspender")
    assert novo_f is False and f["id"] == a["id"] and f["status"] == "em_execucao"


def test_pedido_fonte_pode_repetir_depois_de_concluido(cx, su):  # noqa: F811
    a, _ = pedir(cx, "suspender")
    r = rodar(cx, a["id"])
    assert r["status"] == "concluido" and r["tipo"] == "fonte" and r["tabela"] == "adm_pedidos_fonte", r
    b, novo = pedir(cx, "suspender")
    assert novo is True and b["id"] != a["id"]  # o índice único é parcial: só vale para na_fila e em_execucao
    # falhou e interrompido também liberam a chave
    r = rodar(cx, b["id"])
    assert r["status"] == "falhou"  # já está suspensa
    c, novo = pedir(cx, "suspender")
    assert novo is True and c["id"] not in (a["id"], b["id"])


# ------------------------------------------------------------------ a tabela: identidade e ritmo (como admin_central)


def test_pedido_fonte_recusado_para_admin_inativo(central, admins):  # noqa: F811
    e, _ = ins_central(central, "k-inativo", E_INATIVO)
    recusado(e, "inativo")
    assert e.sqlstate == "42501"


def test_pedido_fonte_recusado_para_email_desconhecido(central, admins):  # noqa: F811
    recusado(ins_central(central, "k-nao-admin", "ninguem@segueovoto.invalid")[0], "não consta em adm_admins")
    for q in ("insert into adm_pedidos_fonte (fonte_slug, acao, por_nome, justificativa, chave_idem) values ('camara', 'suspender', 'F', 'j', %s)",
              "insert into adm_pedidos_fonte (fonte_slug, acao, por_nome, justificativa, chave_idem, por_email) values ('camara', 'suspender', 'F', 'j', %s, '  ')"):
        e, _ = tentar(central, q, ("k-sem-email",))
        recusado(e, "falta o e-mail")


def test_pedido_fonte_gatilho_grava_por_nome_do_admin(central, su, admins):  # noqa: F811
    e, linhas = ins_central(central, "k-nome", E_ATIVO.upper())
    assert e is None and (linhas[0]["por_nome"], linhas[0]["por_email"]) == (N_ATIVO, E_ATIVO)  # o nome vem de adm_admins; o e-mail, em minúsculas
    e, linhas = ins_central(central, "k-nome-local", ADMIN_EMAIL)  # o admin do modo local (db/local/post_0004)
    assert e is None and linhas[0]["por_nome"] == ADMIN_NOME
    # o dono do banco (CLI, executor) passa sem efeito: por_nome fica como veio
    with su.transaction(force_rollback=True):
        r = su.execute("insert into adm_pedidos_fonte (fonte_slug, acao, por_nome, justificativa, chave_idem) values ('camara', 'suspender', 'Quem a CLI disse', 'j', 'k-cli') returning por_nome, por_email").fetchone()
        assert (r["por_nome"], r["por_email"]) == ("Quem a CLI disse", None)


def test_pedido_fonte_limite_20_por_minuto(central, admins):  # noqa: F811
    with central.transaction(force_rollback=True):
        for i in range(20):
            central.execute(FON.format(c="", v=""), (f"k-lim-{i}", E_ATIVO))
        with pytest.raises(pe.ProgramLimitExceeded, match="pedido recusado") as ei:
            with central.transaction():
                central.execute(FON.format(c="", v=""), ("k-lim-21", E_ATIVO))
        assert ei.value.sqlstate == "54000" and "limite: 20" in str(ei.value) and "adm_pedidos_fonte" in str(ei.value)
        central.execute(FON.format(c="", v=""), ("k-lim-outro", ADMIN_EMAIL))  # outro admin não é afetado


def test_pedido_fonte_central_so_insere_na_fila(central, su, admins):  # noqa: F811
    assert ins_central(central, "k-ok", E_ATIVO)[0] is None
    for extra in ((", status", ", 'em_execucao'"), (", status", ", 'concluido'"), (", erro", ", 'x'"), (", iniciado_em", ", now()"), (", batimento_em", ", now()"),
                  (", finalizado_em", ", now()"), (", criado_em", ", now() - interval '10 minutes'"), (", criado_em", ", now() + interval '10 minutes'")):
        e, _ = ins_central(central, "k-x", E_ATIVO, extra)
        assert isinstance(e, pe.InsufficientPrivilege) and "row-level security" in str(e), f"{extra}: {type(e).__name__} {e}"
    for q in ("update adm_pedidos_fonte set status = 'concluido'", "delete from adm_pedidos_fonte", "truncate adm_pedidos_fonte"):
        e, _ = tentar(central, q)
        assert isinstance(e, pe.InsufficientPrivilege), f"{q}: {type(e).__name__} {e}"
    assert tentar(central, "select count(*) as n from adm_pedidos_fonte")[0] is None
    for r in ("web_reader", "web_writer", "anon", "authenticated"):
        if su.execute("select 1 from pg_roles where rolname = %s", (r,)).fetchone():
            with su.transaction(force_rollback=True):
                su.execute(f"set local role {r}")
                with pytest.raises(pe.InsufficientPrivilege):
                    with su.transaction():
                        su.execute("select 1 from adm_pedidos_fonte")


def test_pedido_fonte_forma_do_valor_por_acao(su):  # noqa: F811
    q = "insert into adm_pedidos_fonte (fonte_slug, acao, valor, por_nome, justificativa, chave_idem) values ('camara', %s, %s, 'F', 'j', %s)"
    bons = [("suspender", None), ("reativar", None), ("aposentar", None), ("responsavel", None), ("responsavel", Jsonb("Ana")), ("anotacao", Jsonb("texto")),
            ("sla", None), ("sla", Jsonb(1)), ("sla", Jsonb(48))]
    ruins = [("suspender", Jsonb(1)), ("reativar", Jsonb("x")), ("aposentar", Jsonb(True)), ("responsavel", Jsonb(3)), ("responsavel", Jsonb(["a"])), ("anotacao", Jsonb({"a": 1})),
             ("sla", Jsonb(0)), ("sla", Jsonb(-5)), ("sla", Jsonb(1.5)), ("sla", Jsonb("48")), ("sla", Jsonb(True)), ("sla", Jsonb("abc")), ("sla", Jsonb(99999999999))]
    for i, (a, v) in enumerate(bons):
        with su.transaction(force_rollback=True):
            su.execute(q, (a, v, f"k-bom-{i}"))
    for i, (a, v) in enumerate(ruins):
        with pytest.raises(pe.CheckViolation):
            with su.transaction(force_rollback=True):
                su.execute(q, (a, v, f"k-ruim-{i}"))
    for coluna, valor in (("acao", "'apagar'"), ("status", "'x'"), ("por_nome", "' '"), ("justificativa", "''"), ("chave_idem", "' '")):
        cols = {"fonte_slug": "'camara'", "acao": "'suspender'", "por_nome": "'F'", "justificativa": "'j'", "chave_idem": "'k'", coluna: valor}
        with pytest.raises(pe.CheckViolation):
            with su.transaction(force_rollback=True):
                su.execute(f"insert into adm_pedidos_fonte ({', '.join(cols)}) values ({', '.join(cols.values())})")  # noqa: S608
    with pytest.raises(pe.ForeignKeyViolation):
        with su.transaction(force_rollback=True):
            su.execute("insert into adm_pedidos_fonte (fonte_slug, acao, por_nome, justificativa, chave_idem) values ('nao-existe', 'suspender', 'F', 'j', 'k')")


# ------------------------------------------------------------------ o executor


def test_suspensa_so_por_pedido_de_pessoa(cx, central, su, admins):  # noqa: F811
    assert estado(su)["estado"] == "ativa"
    # nem a central nem os roles do site escrevem em cad_fonte_estado
    e, _ = tentar(central, "update cad_fonte_estado set estado = 'suspensa' where fonte_slug = 'camara'")
    assert isinstance(e, pe.InsufficientPrivilege)
    for r in ("web_reader", "web_writer", "anon", "authenticated"):
        if su.execute("select 1 from pg_roles where rolname = %s", (r,)).fetchone():
            with su.transaction(force_rollback=True):
                su.execute(f"set local role {r}")
                with pytest.raises(pe.InsufficientPrivilege):
                    with su.transaction():
                        su.execute("update cad_fonte_estado set estado = 'suspensa' where fonte_slug = 'camara'")
    assert estado(su)["estado"] == "ativa"
    # o executor aplica o pedido de pessoa
    antes = n_eventos(su)
    p, _ = pedir(cx, "suspender", just="a fonte mudou o layout")
    r = rodar(cx, p["id"])
    assert r["status"] == "concluido" and r["erro"] is None, r
    assert estado(su)["estado"] == "suspensa" and linha(su, p["id"])["status"] == "concluido" and linha(su, p["id"])["finalizado_em"] is not None
    assert n_eventos(su) == antes + 1  # o evento nasce do gatilho de cad_fonte_estado; o executor não escreve em cad_fonte_eventos
    ev = su.execute("select antes, depois from cad_fonte_eventos where fonte_slug = 'camara' and tipo = 'estado' order by em desc, id limit 1").fetchone()
    assert (ev["antes"], ev["depois"]) == ({"estado": "ativa"}, {"estado": "suspensa"})
    # degradada também suspende
    su.execute("update cad_fonte_estado set estado = 'degradada' where fonte_slug = %s", (OUTRA,))
    p, _ = pedir(cx, "suspender", slug=OUTRA)
    assert rodar(cx, p["id"])["status"] == "concluido" and estado(su, OUTRA)["estado"] == "suspensa"


def test_reativar_volta_de_suspensa(cx, su):  # noqa: F811
    p, _ = pedir(cx, "suspender")
    assert rodar(cx, p["id"])["status"] == "concluido"
    p, _ = pedir(cx, "reativar")
    assert rodar(cx, p["id"])["status"] == "concluido" and estado(su)["estado"] == "ativa"
    # degradada -> ativa por pedido de pessoa
    su.execute("update cad_fonte_estado set estado = 'degradada' where fonte_slug = %s", (OUTRA,))
    p, _ = pedir(cx, "reativar", slug=OUTRA)
    assert rodar(cx, p["id"])["status"] == "concluido" and estado(su, OUTRA)["estado"] == "ativa"


def test_aposentar_e_irreversivel(cx, su):  # noqa: F811
    p, _ = pedir(cx, "aposentar", just="órgão extinto")
    assert rodar(cx, p["id"])["status"] == "concluido" and estado(su)["estado"] == "aposentada"
    antes, ev = estado(su), n_eventos(su)
    for acao, valor in (("reativar", None), ("suspender", None), ("aposentar", None), ("responsavel", "Ana"), ("sla", 24), ("anotacao", "nota")):
        p, _ = pedir(cx, acao, valor)
        r = rodar(cx, p["id"])
        assert r["status"] == "falhou" and "aposentada" in r["erro"], (acao, r)
        assert linha(su, p["id"])["status"] == "falhou" and "aposentada" in linha(su, p["id"])["erro"]
    assert estado(su) == antes and n_eventos(su) == ev  # nada mudou
    with pytest.raises(psycopg.Error, match="aposentada é final"):  # nem o dono do banco desfaz
        su.execute("update cad_fonte_estado set estado = 'ativa' where fonte_slug = 'camara'")


def test_acao_sem_efeito_falha_com_motivo(cx, su):  # noqa: F811
    antes, ev = estado(su), n_eventos(su)
    p, _ = pedir(cx, "reativar")  # fonte ativa
    r = rodar(cx, p["id"])
    assert r["status"] == "falhou" and "reativar sem efeito" in r["erro"] and "ativa" in r["erro"], r
    assert estado(su) == antes and n_eventos(su) == ev
    p, _ = pedir(cx, "suspender")
    assert rodar(cx, p["id"])["status"] == "concluido"
    p, _ = pedir(cx, "suspender")  # já suspensa
    r = rodar(cx, p["id"])
    assert r["status"] == "falhou" and "suspender sem efeito" in r["erro"] and "suspensa" in r["erro"], r
    assert estado(su)["estado"] == "suspensa" and n_eventos(su) == ev + 1
    # sla, responsavel e anotacao que não mudam nada também são recusados
    for acao, valor in (("sla", None), ("responsavel", None), ("anotacao", None)):
        p, _ = pedir(cx, acao, valor, slug=OUTRA)
        r = rodar(cx, p["id"])
        assert r["status"] == "falhou" and "sem efeito" in r["erro"], (acao, r)
    # e o desfecho fica na linha do pedido
    assert linha(su, p["id"])["status"] == "falhou" and "sem efeito" in linha(su, p["id"])["erro"]


def test_responsavel_sla_anotacao(cx, su):  # noqa: F811
    antes_ev = n_eventos(su)
    a0 = estado(su)["atualizado_em"]
    p, _ = pedir(cx, "responsavel", "  Ana Souza  ")
    assert rodar(cx, p["id"])["status"] == "concluido"
    e = estado(su)
    assert (e["responsavel"], e["estado"]) == ("Ana Souza", "ativa") and e["atualizado_em"] > a0
    p, _ = pedir(cx, "sla", 48)
    assert rodar(cx, p["id"])["status"] == "concluido" and estado(su)["sla_horas_efetivo"] == 48
    p, _ = pedir(cx, "anotacao", "aguardando resposta do órgão")
    assert rodar(cx, p["id"])["status"] == "concluido" and estado(su)["anotacao"] == "aguardando resposta do órgão"
    # nulo limpa: sla remove o override, responsavel e anotacao voltam a nulo
    for acao in ("sla", "responsavel", "anotacao"):
        p, _ = pedir(cx, acao, None)
        assert rodar(cx, p["id"])["status"] == "concluido", acao
    e = estado(su)
    assert (e["responsavel"], e["sla_horas_efetivo"], e["anotacao"], e["estado"]) == (None, None, None, "ativa")
    assert n_eventos(su) == antes_ev  # só mudança de estado gera evento
    # responsável vazio (só espaços) vira nulo na normalização
    assert EX.parametros_fonte(**par("responsavel", "   "))["valor"] is None


@pytest.mark.parametrize("acao,valor,trecho", [
    ("suspender", "x", "não leva valor"), ("reativar", 1, "não leva valor"), ("aposentar", {"a": 1}, "não leva valor"),
    ("responsavel", "a" * 121, "máximo 120"), ("responsavel", 5, "esperado texto"), ("anotacao", "a" * 2001, "máximo 2000"), ("anotacao", ["x"], "esperado texto"),
    ("sla", 0, "maior que zero"), ("sla", -3, "maior que zero"), ("sla", True, "maior que zero"), ("sla", "48", "maior que zero"), ("sla", 1.5, "maior que zero"),
])
def test_parametros_de_fonte_invalidos_sao_recusados_antes_de_gravar(cx, su, acao, valor, trecho):  # noqa: F811
    with pytest.raises(ErroAdmin, match=trecho):
        EX.pedir(cx, "fonte", par(acao, valor))
    cx.rollback()
    assert su.execute("select count(*) as n from adm_pedidos_fonte").fetchone()["n"] == 0
    assert EX.parametros_fonte(**par("responsavel", "a" * 120))["valor"] == "a" * 120  # no limite, passa
    assert EX.parametros_fonte(**par("anotacao", "a" * 2000))["valor"] == "a" * 2000


@pytest.mark.parametrize("kw,trecho", [
    ({"slug": "Camara"}, "fonte inválida"), ({"slug": "ca mara"}, "fonte inválida"), ({"slug": ""}, "fonte inválida"), ({"slug": "nao-existe"}, "fonte inexistente"),
    ({"por": "  "}, "nome de quem pediu"), ({"just": " "}, "justificativa vazia"),
])
def test_pedir_fonte_recusa_slug_nome_e_justificativa_invalidos(cx, kw, trecho):  # noqa: F811
    with pytest.raises(ErroAdmin, match=trecho):
        EX.pedir(cx, "fonte", par("suspender", **kw))
    cx.rollback()
    with pytest.raises(ErroAdmin, match="ação inválida"):
        EX.pedir(cx, "fonte", par("apagar"))
    with pytest.raises(ErroAdmin, match="chave desconhecida"):
        EX.pedir(cx, "fonte", {**par("suspender"), "extra": 1})


def test_chave_forjada_recusada(cx, banco_isolado, su):  # noqa: F811
    antes, ev = estado(su), n_eventos(su)
    with como_central(banco_isolado) as c:
        forjado = c.execute(FON.format(c="", v="").replace("returning id, por_nome, por_email, status", "returning id"), ("forjada-0123", E_ATIVO)).fetchone()["id"]
    r = rodar(cx, forjado)
    assert r["status"] == "falhou" and r["erro"] == "chave_idem não confere com os parâmetros", r
    assert linha(su, forjado)["status"] == "falhou" and estado(su) == antes and n_eventos(su) == ev
    # a chave certa, inserida pela central, passa pela checagem (e pelo gatilho de identidade) e executa
    chave = EX.chave_idem("fonte", {"fonte_slug": SLUG, "acao": "suspender", "valor": None})
    with como_central(banco_isolado) as c:
        certo = c.execute(FON.format(c="", v="").replace("returning id, por_nome, por_email, status", "returning id"), (chave, E_ATIVO)).fetchone()["id"]
    r = rodar(cx, certo)
    assert r["status"] == "concluido", r
    assert estado(su)["estado"] == "suspensa"
    assert linha(su, certo)["por_nome"] == N_ATIVO  # gravado pelo gatilho
    # chave forjada em pedido de `sla`: a que vale é a do valor
    with como_central(banco_isolado) as c:
        c.execute("insert into adm_pedidos_fonte (fonte_slug, acao, valor, por_nome, justificativa, chave_idem, por_email) values ('camara', 'sla', '99'::jsonb, 'x', 'j', %s, %s)",
                  (EX.chave_idem("fonte", {"fonte_slug": SLUG, "acao": "sla", "valor": 48}), E_ATIVO))
    r = EX.executar_um(cx)
    cx.rollback()
    assert r["status"] == "falhou" and r["erro"] == EX.MOTIVO_CHAVE and estado(su)["sla_horas_efetivo"] is None


def test_pedido_de_quem_nao_e_admin_ativo_falha_sem_mudar_nada(cx, su):  # noqa: F811
    antes = estado(su)
    p, _ = pedir(cx, "suspender", por="Ninguém Cadastrado")  # gravado pela CLI (dono do banco): o gatilho não age; o executor confere o nome
    r = rodar(cx, p["id"])
    assert r["status"] == "falhou" and r["erro"] == EX.MOTIVO_SEM_ADMIN_FONTE and estado(su) == antes
    p, _ = pedir(cx, "suspender", por=N_INATIVO)  # admin inativo
    r = rodar(cx, p["id"])
    assert r["status"] == "falhou" and r["erro"] == EX.MOTIVO_SEM_ADMIN_FONTE and estado(su) == antes


def test_pedido_perdido_desfaz_a_mudanca(cx, su, monkeypatch):  # noqa: F811
    """Se outro executor já declarou o pedido interrompido (`_finalizar` devolve False), a mudança de estado não fica."""
    antes, ev = estado(su), n_eventos(su)
    p, _ = pedir(cx, "suspender")
    monkeypatch.setattr(EX, "_finalizar", lambda *a, **k: False)
    r = rodar(cx, p["id"])
    assert r["finalizacao_perdida"] is True and estado(su) == antes and n_eventos(su) == ev


def test_orfao_de_pedido_fonte_vira_interrompido(cx, su):  # noqa: F811
    p, _ = pedir(cx, "suspender")
    su.execute("update adm_pedidos_fonte set status = 'em_execucao', iniciado_em = now() - interval '10 minutes', batimento_em = now() - interval '10 minutes' where id = %s", (p["id"],))
    assert EX.executar_um(cx) is None  # limpa os órfãos antes de pegar; não há pedido na fila
    cx.rollback()
    ln = linha(su, p["id"])
    assert ln["status"] == "interrompido" and "executor ausente" in ln["erro"] and estado(su)["estado"] == "ativa"


# ------------------------------------------------------------------ vetores, CLI e estado


def test_vetores_de_ouro_fonte():
    de_fonte = [v for v in EX.VETORES_DE_OURO if v[0] == "fonte"]
    assert len(de_fonte) == 2
    for tipo, p, esperado in de_fonte:
        independente = hashlib.sha256(json.dumps({"tipo": "fonte", "parametros": {k: p[k] for k in ("fonte_slug", "acao", "valor")}}, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()
        assert EX.chave_idem(tipo, p) == esperado == independente
        # justificativa e por_nome não entram na chave
        assert EX.chave_idem(tipo, {**p, "por_nome": "Maria", "justificativa": "qualquer"}) == esperado
    # os literais ficam fixados aqui: mudar a chave sem querer quebra a central (que a reimplementa)
    assert [v[2] for v in de_fonte] == ["504875e92e6062dbf9e6c9ba02acd003089a6efdff41f2dc3f5fdd36922e9169", "2a8ed00878f5648251b3330c924d281c31034fb8d6dd3b8d447b18cef0a30ed3"]
    assert [v[1]["valor"] for v in de_fonte] == [None, 48]
    # valor e ação entram
    base = {"fonte_slug": "camara", "acao": "sla", "valor": 48}
    assert len({EX.chave_idem("fonte", b) for b in (base, {**base, "valor": 49}, {**base, "valor": None}, {**base, "acao": "responsavel"}, {**base, "fonte_slug": "tse"})}) == 5


def test_cli_pedido_fonte(cx, su, capsys):  # noqa: F811
    argv = ["admin", "pedido", "fonte", SLUG, "--acao", "suspender", "--por", N_ATIVO, "--justificativa", "layout mudou", "--json"]
    assert cli.main(argv) == 0
    a = json.loads(capsys.readouterr().out)
    assert cli.main(argv) == 0
    b = json.loads(capsys.readouterr().out)
    assert a["pedido_id"] == b["pedido_id"] and (a["novo"], b["novo"]) == (True, False) and a["tabela"] == "adm_pedidos_fonte" and a["tipo"] == "fonte" and a["status"] == "na_fila"
    assert a["chave_idem"] == EX.chave_idem("fonte", {"fonte_slug": SLUG, "acao": "suspender", "valor": None})
    assert su.execute("select count(*) as n from adm_pedidos_fonte").fetchone()["n"] == 1
    assert cli.main(["admin", "pedido", "estado"]) == 0
    assert "adm_pedidos_fonte" in capsys.readouterr().out
    assert cli.main(["admin", "executor", "--uma-vez"]) == 0
    assert "fonte" in capsys.readouterr().out and estado(su)["estado"] == "suspensa"
    # valor: JSON por ação
    assert cli.main(["admin", "pedido", "fonte", SLUG, "--acao", "sla", "--valor", "72", "--por", N_ATIVO, "--justificativa", "órgão é lento", "--json"]) == 0
    capsys.readouterr()
    assert cli.main(["admin", "pedido", "fonte", SLUG, "--acao", "responsavel", "--valor", '"Ana"', "--por", N_ATIVO, "--justificativa", "nova dona", "--json"]) == 0
    capsys.readouterr()
    assert cli.main(["admin", "executor", "--uma-vez"]) == 0 and cli.main(["admin", "executor", "--uma-vez"]) == 0
    capsys.readouterr()
    e = estado(su)
    assert (e["sla_horas_efetivo"], e["responsavel"]) == (72, "Ana")
    # pedido sem efeito: o executor sai com 1
    assert cli.main(["admin", "pedido", "fonte", SLUG, "--acao", "suspender", "--por", N_ATIVO, "--justificativa", "de novo"]) == 0
    capsys.readouterr()
    assert cli.main(["admin", "executor", "--uma-vez"]) == 1
    capsys.readouterr()
    # erros de uso e de validação
    assert cli.main(["admin", "pedido", "fonte", SLUG, "--acao", "sla", "--valor", "abc", "--por", "F", "--justificativa", "j"]) == 2 and "JSON" in capsys.readouterr().err
    assert cli.main(["admin", "pedido", "fonte", SLUG, "--acao", "sla", "--valor", "0", "--por", "F", "--justificativa", "j"]) == 1 and "maior que zero" in capsys.readouterr().err
    assert cli.main(["admin", "pedido", "fonte", "nao-existe", "--acao", "suspender", "--por", "F", "--justificativa", "j"]) == 1 and "fonte inexistente" in capsys.readouterr().err
    assert cli.main(["admin", "pedido", "fonte", SLUG, "--acao", "suspender", "--por", "F", "--justificativa", "  "]) == 1 and "justificativa vazia" in capsys.readouterr().err
    assert cli.main(["admin", "pedido", "fonte", SLUG, "--acao", "apagar", "--por", "F", "--justificativa", "j"]) == 2
    assert "invalid choice" in capsys.readouterr().err
    assert cli.main(["admin", "pedido"]) == 2 and "fonte" in capsys.readouterr().err


def test_executor_conta_pedido_fonte_em_estado(cx, su):  # noqa: F811
    p, _ = pedir(cx, "suspender")
    est = EX.estado_dos_pedidos(cx)
    cx.rollback()
    assert est["contagens"]["adm_pedidos_fonte"] == {"na_fila": 1}
    ativos = [a for a in est["ativos"] if a["tabela"] == "adm_pedidos_fonte"]
    assert len(ativos) == 1 and ativos[0]["id"] == p["id"] and ativos[0]["tipo"] == "fonte" and ativos[0]["status"] == "na_fila" and ativos[0]["rodada_id"] is None and ativos[0]["decisao_id"] is None
    assert est["executor_parado"]["sim"] is False
    # a regra do executor parado enxerga o pedido de fonte na fila há mais de 60 s
    futuro = datetime.now(timezone.utc) + timedelta(minutes=5)
    parado = EX.estado_dos_pedidos(cx, agora=futuro)["executor_parado"]
    cx.rollback()
    assert parado["sim"] is True and parado["motivo"] == "fila_velha" and parado["n_fila_velha"] >= 1
    # em execução com batimento em dia: executor ocupado
    su.execute("update adm_pedidos_fonte set status = 'em_execucao', iniciado_em = clock_timestamp(), batimento_em = clock_timestamp() where id = %s", (p["id"],))
    assert EX.estado_dos_pedidos(cx)["executor_parado"]["executor_ocupado"] is True
    cx.rollback()
    su.execute("update adm_pedidos_fonte set status = 'concluido', finalizado_em = now() where id = %s", (p["id"],))
    est = EX.estado_dos_pedidos(cx)
    cx.rollback()
    assert est["contagens"]["adm_pedidos_fonte"] == {"concluido": 1} and [a for a in est["ativos"] if a["tabela"] == "adm_pedidos_fonte"] == []
