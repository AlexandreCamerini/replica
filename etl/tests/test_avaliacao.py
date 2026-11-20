"""D338.6 (F4 · parte A): avaliação da fonte. Gancho de fechamento (transições automáticas), casamento run -> conjunto e cad_fonte_metricas.

Banco real com a conexão `rw` (o gancho faz commit). Cria uma fonte própria (`zz-av`, órgão, conjuntos, linha de estado) e apaga tudo no fim.
cad_fonte_estado e cad_fonte_eventos não se apagam (gatilhos): a limpeza usa session_replication_role = replica, o que exige superusuário (banco local).
"""

from __future__ import annotations

import time
import tomllib
import uuid
from decimal import Decimal
from pathlib import Path

import pytest

from civico_etl import avaliacao as AV
from civico_etl import db as D

FONTE = "zz-av"
TOML = Path(__file__).resolve().parents[1] / "cadastro" / "conjuntos.toml"
CONJUNTOS = [
    # (padrão, incremental, contrato_entrada)
    ("zz-av.fixo", False, '{"campos": ["a"]}'),
    ("zz-av.ano.{ano}", False, None),
    ("zz-av.mun.{ibge}", True, None),
    ("zz-av.esp.{ano}", False, None),
    ("zz-av.esp.2024", False, None),
    ("zz-av.a+b", False, None),
]


def _limpar(c) -> None:
    c.rollback()
    c.execute("delete from col_etapas where run_id in (select id from ingest_runs where dataset like 'zz-av.%' or dataset like 'zz.teste.av%')")
    c.execute("delete from dataset_stamps where dataset like 'zz-av.%' or dataset like 'zz.teste.av%'")
    c.execute("delete from ingest_runs where dataset like 'zz-av.%' or dataset like 'zz.teste.av%'")
    c.execute("set session_replication_role = replica")
    c.execute("delete from cad_fonte_eventos where fonte_slug = %s", (FONTE,))
    c.execute("delete from cad_fonte_estado where fonte_slug = %s", (FONTE,))
    c.execute("reset session_replication_role")
    c.execute("delete from cad_conjuntos where fonte_slug = %s", (FONTE,))
    c.execute("delete from cad_fontes where slug = %s", (FONTE,))
    c.execute("delete from cad_orgaos where slug = %s", (FONTE,))
    c.execute("delete from sources where slug in (%s, 'zz-teste-run')", (FONTE,))
    c.commit()


@pytest.fixture
def fonte(rw, monkeypatch):
    """Fonte de teste ativa, com SLA de 48 h e os conjuntos de CONJUNTOS. Devolve o id da linha em `sources`."""
    if not rw.execute("select to_regprocedure('public.cad_conjunto_de(text)') is not null as ok").fetchone()["ok"]:
        pytest.skip("banco sem a migração 0185")
    monkeypatch.setattr(AV, "_ultima_varredura", time.monotonic())  # sem varredura de SLA de fundo (ela olharia as fontes reais do banco)
    _limpar(rw)
    rw.execute(
        "insert into cad_orgaos (slug, nome, nome_completo, esfera, descricao) values (%s, 'ZZ', 'ZZ teste', 'interna', 'teste da avaliação')", (FONTE,)
    )
    rw.execute(
        """insert into cad_fontes (slug, orgao_slug, nome, url_padrao, origem, acesso, nivel_confianca, sla_horas)
           values (%s, %s, 'Fonte de teste', 'https://example.invalid/', 'job', 'manual', 'curadoria', 48)""",
        (FONTE, FONTE),
    )
    for padrao, inc, contrato in CONJUNTOS:
        rw.execute(
            "insert into cad_conjuntos (dataset, fonte_slug, territorio, incremental, contrato_entrada) values (%s, %s, 'nenhuma', %s, %s::jsonb)",
            (padrao, FONTE, inc, contrato),
        )
    rw.execute("insert into cad_fonte_estado (fonte_slug) values (%s)", (FONTE,))
    sid = rw.execute("insert into sources (slug, name, url) values (%s, 'Fonte de teste', 'https://example.invalid/') returning id", (FONTE,)).fetchone()["id"]
    rw.commit()
    yield str(sid)
    _limpar(rw)


def mk_run(c, src, dataset, status, ago_h=0.0, *, volume=None, contrato_reprovado=False) -> str:
    """Run finalizado há `ago_h` horas (finished_at). Com `volume`, grava a etapa de volume; com contrato_reprovado, a falha de contrato."""
    row = c.execute(
        """insert into ingest_runs (source_id, dataset, status, started_at, finished_at)
           values (%s, %s, %s, now() - %s::float8 * interval '1 hour' - interval '1 minute',
                   case when %s = 'running' then null else now() - %s::float8 * interval '1 hour' end) returning id""",
        (src, dataset, status, ago_h, status, ago_h),
    ).fetchone()
    rid = row["id"]
    if volume is not None:
        c.execute("insert into col_etapas (run_id, etapa, situacao, regra, medido) values (%s, 'carregar', 'ok', 'volume', %s)", (rid, volume))
    if contrato_reprovado:
        c.execute("insert into col_etapas (run_id, etapa, situacao, regra) values (%s, 'validar_contrato', 'reprovada', 'contrato')", (rid,))
    c.commit()
    return str(rid)


def estado(c) -> str:
    return c.execute("select estado from cad_fonte_estado where fonte_slug = %s", (FONTE,)).fetchone()["estado"]


def set_estado(c, novo: str) -> None:
    c.execute("update cad_fonte_estado set estado = %s where fonte_slug = %s", (novo, FONTE))
    c.commit()


def eventos(c) -> list[dict]:
    return c.execute("select * from cad_fonte_eventos where fonte_slug = %s and tipo = 'estado' order by em, id", (FONTE,)).fetchall()


# --------------------------------------------------------------------------------------------------------------------------------------------
# transições automáticas
# --------------------------------------------------------------------------------------------------------------------------------------------
def test_dois_failed_seguidos_degradam(rw, fonte):
    mk_run(rw, fonte, "zz-av.fixo", "failed", 3)
    AV.ao_fechar(rw, "zz-av.fixo")
    assert estado(rw) == "ativa"  # um failed só não degrada
    mk_run(rw, fonte, "zz-av.fixo", "failed", 2)
    AV.ao_fechar(rw, "zz-av.fixo")
    assert estado(rw) == "degradada"
    (ev,) = eventos(rw)
    assert ev["detalhe"] == "automática: 2 runs failed seguidos: zz-av.fixo"
    assert ev["antes"] == {"estado": "ativa"} and ev["depois"] == {"estado": "degradada"}


def test_failed_intercalado_com_sucesso_nao_degrada(rw, fonte):
    mk_run(rw, fonte, "zz-av.fixo", "failed", 4)
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 3)
    mk_run(rw, fonte, "zz-av.fixo", "failed", 2)
    AV.ao_fechar(rw, "zz-av.fixo")
    assert estado(rw) == "ativa"


def test_dois_runs_limpos_reativam(rw, fonte):
    mk_run(rw, fonte, "zz-av.fixo", "failed", 3)
    mk_run(rw, fonte, "zz-av.fixo", "failed", 2)
    AV.ao_fechar(rw, "zz-av.fixo")
    assert estado(rw) == "degradada"
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 0)
    AV.ao_fechar(rw, "zz-av.fixo")
    assert estado(rw) == "degradada"  # um run limpo só não basta
    mk_run(rw, fonte, "zz-av.fixo", "skipped_unchanged", 0)  # skipped_unchanged também é limpo
    AV.ao_fechar(rw, "zz-av.fixo")
    assert estado(rw) == "ativa"
    ev = eventos(rw)
    assert [e["depois"]["estado"] for e in ev] == ["degradada", "ativa"]
    assert ev[1]["detalhe"] == "automática: 2 runs limpos seguidos: zz-av.fixo"


def test_run_com_contrato_reprovado_nao_conta_como_limpo(rw, fonte):
    set_estado(rw, "degradada")
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 0, contrato_reprovado=True)
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 0)
    AV.ao_fechar(rw, "zz-av.fixo")
    assert estado(rw) == "degradada"


def test_run_bloqueado_degrada(rw, fonte):
    mk_run(rw, fonte, "zz-av.ano.2024", "succeeded", 3)
    mk_run(rw, fonte, "zz-av.ano.2024", "bloqueado", 0)
    AV.ao_fechar(rw, "zz-av.ano.2024")
    assert estado(rw) == "degradada"
    assert eventos(rw)[0]["detalhe"] == "automática: run bloqueado: zz-av.ano.2024"


@pytest.mark.parametrize("final", ["suspensa", "aposentada"])
def test_estado_de_pessoa_nao_sai_por_transicao_automatica(rw, fonte, final):
    if final == "aposentada":
        set_estado(rw, "suspensa")
    set_estado(rw, final)
    antes = len(eventos(rw))
    mk_run(rw, fonte, "zz-av.fixo", "failed", 3)
    mk_run(rw, fonte, "zz-av.fixo", "bloqueado", 2)
    AV.ao_fechar(rw, "zz-av.fixo")
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 1)
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 0)
    AV.ao_fechar(rw, "zz-av.fixo")
    assert estado(rw) == final and len(eventos(rw)) == antes


def test_suspensa_nao_sai_por_transicao_automatica(rw, fonte):
    test_estado_de_pessoa_nao_sai_por_transicao_automatica(rw, fonte, "suspensa")


def test_aposentada_nao_sai_por_transicao_automatica(rw, fonte):
    test_estado_de_pessoa_nao_sai_por_transicao_automatica(rw, fonte, "aposentada")


def test_sla_vencido_degrada(rw, fonte):
    # sem carimbo a fonte nunca carregada não degrada
    AV.varrer_sla(rw, [FONTE], forcar=True)
    rw.commit()
    assert estado(rw) == "ativa"
    run = mk_run(rw, fonte, "zz-av.fixo", "succeeded", 100)
    rw.execute("insert into dataset_stamps (dataset, source_id, refreshed_at, last_run_id) values ('zz-av.fixo', %s, now() - interval '100 hours', %s)", (fonte, run))
    rw.commit()
    rw.execute("update cad_fonte_estado set sla_horas_efetivo = 200 where fonte_slug = %s", (FONTE,))  # override vence o sla_horas = 48 da fonte
    rw.commit()
    AV.varrer_sla(rw, [FONTE], forcar=True)
    rw.commit()
    assert estado(rw) == "ativa"
    rw.execute("update cad_fonte_estado set sla_horas_efetivo = null where fonte_slug = %s", (FONTE,))
    rw.commit()
    AV.varrer_sla(rw, [FONTE], forcar=True)
    rw.commit()
    assert estado(rw) == "degradada"
    assert eventos(rw)[0]["detalhe"] == f"automática: SLA vencido: {FONTE}"


def test_varredura_de_sla_respeita_o_intervalo_de_60s(rw, fonte, monkeypatch):
    run = mk_run(rw, fonte, "zz-av.fixo", "succeeded", 100)
    rw.execute("insert into dataset_stamps (dataset, source_id, refreshed_at, last_run_id) values ('zz-av.fixo', %s, now() - interval '100 hours', %s)", (fonte, run))
    rw.commit()
    monkeypatch.setattr(AV, "_ultima_varredura", time.monotonic())
    AV.varrer_sla(rw, [FONTE])
    rw.commit()
    assert estado(rw) == "ativa"  # varreu há menos de 60 s
    monkeypatch.setattr(AV, "_ultima_varredura", time.monotonic() - 61)
    AV.varrer_sla(rw, [FONTE])
    rw.commit()
    assert estado(rw) == "degradada"


def test_degradada_nao_reativa_com_outro_dataset_em_problema(rw, fonte):
    mk_run(rw, fonte, "zz-av.ano.2020", "failed", 3)
    mk_run(rw, fonte, "zz-av.ano.2020", "failed", 2)
    AV.ao_fechar(rw, "zz-av.ano.2020")
    assert estado(rw) == "degradada"
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 0)
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 0)
    AV.ao_fechar(rw, "zz-av.fixo")
    assert estado(rw) == "degradada"  # o fixo está limpo, mas o 2020 continua quebrado
    mk_run(rw, fonte, "zz-av.ano.2020", "succeeded", 0)
    mk_run(rw, fonte, "zz-av.ano.2020", "succeeded", 0)
    AV.ao_fechar(rw, "zz-av.ano.2020")
    assert estado(rw) == "ativa"


def test_reativacao_exige_dois_runs_depois_do_evento(rw, fonte):
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 5)
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 4)
    set_estado(rw, "degradada")  # evento agora: os dois runs limpos acima são anteriores a ele
    AV.ao_fechar(rw, "zz-av.fixo")
    assert estado(rw) == "degradada"
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 0)
    AV.ao_fechar(rw, "zz-av.fixo")
    assert estado(rw) == "degradada"  # só um run posterior ao evento
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 0)
    AV.ao_fechar(rw, "zz-av.fixo")
    assert estado(rw) == "ativa"


def test_territorial_so_degrada_por_proporcao(rw, fonte):
    municipios = [f"zz-av.mun.{3550000 + i}" for i in range(12)]
    for m in municipios:
        mk_run(rw, fonte, m, "succeeded", 10)

    def quebrar(m):
        mk_run(rw, fonte, m, "failed", 3)
        mk_run(rw, fonte, m, "failed", 2)
        AV.ao_fechar(rw, m)

    quebrar(municipios[0])
    assert estado(rw) == "ativa"  # 1 instância: abaixo do mínimo de 2
    quebrar(municipios[1])
    assert estado(rw) == "ativa"  # 2 de 12 = 16,7%: abaixo de 20%
    AV.ao_fechar(rw, municipios[5])  # instância saudável fechando não degrada
    assert estado(rw) == "ativa"
    quebrar(municipios[2])
    assert estado(rw) == "degradada"  # 3 de 12 = 25%
    assert eventos(rw)[0]["detalhe"].startswith("automática: 3 de 12 instâncias em problema:")


def test_territorial_reativa_pela_proporcao_de_nao_ok(rw, fonte):
    municipios = [f"zz-av.mun.{3550000 + i}" for i in range(12)]
    for m in municipios:
        mk_run(rw, fonte, m, "succeeded", 10)
    for m in municipios[:3]:
        mk_run(rw, fonte, m, "failed", 3)
        mk_run(rw, fonte, m, "failed", 2)
    AV.ao_fechar(rw, municipios[0])
    assert estado(rw) == "degradada"
    # duas instâncias se recuperam; a terceira segue quebrada (1 de 12 não-ok: abaixo de 2 e de 20%)
    for m in municipios[:2]:
        mk_run(rw, fonte, m, "succeeded", 0)
        mk_run(rw, fonte, m, "succeeded", 0)
    AV.ao_fechar(rw, municipios[1])
    assert estado(rw) == "ativa"


# --------------------------------------------------------------------------------------------------------------------------------------------
# robustez do gancho
# --------------------------------------------------------------------------------------------------------------------------------------------
class _ConexaoQuebrada:
    def __init__(self, erro_rollback=False):
        self.erro_rollback = erro_rollback
        self.rollbacks = 0

    def execute(self, *a, **k):
        raise RuntimeError('relation "cad_fonte_estado" does not exist')

    def commit(self):
        raise RuntimeError("commit quebrado")

    def rollback(self):
        self.rollbacks += 1
        if self.erro_rollback:
            raise RuntimeError("rollback quebrado")


@pytest.mark.parametrize("erro_rollback", [False, True])
def test_ao_fechar_nao_levanta_sem_tabela(erro_rollback, rw, monkeypatch):
    c = _ConexaoQuebrada(erro_rollback)
    AV.ao_fechar(c, "camara.votacoes.2025")  # nem a falha da consulta nem a do rollback sobem
    assert c.rollbacks >= 1
    # banco sem as migrações: a checagem de prontidão sai em silêncio e não escreve
    monkeypatch.setattr(AV, "SQL_PRONTO", "select false as ok")
    antes = rw.execute("select fonte_slug, estado, atualizado_em from cad_fonte_estado order by fonte_slug").fetchall()
    AV.ao_fechar(rw, "camara.votacoes.2025")
    rw.rollback()
    assert rw.execute("select fonte_slug, estado, atualizado_em from cad_fonte_estado order by fonte_slug").fetchall() == antes, "sem prontidão nada pode ser escrito"


@pytest.mark.parametrize("excecao", [lambda: D.SkipUnchanged("x"), lambda: SystemExit(3)], ids=["skip", "systemexit"])
def test_ao_fechar_nao_mascara_skipunchanged_nem_prende_lock(rw, excecao, monkeypatch):
    import psycopg

    ds = f"zz.teste.av-{uuid.uuid4().hex[:8]}"
    rw.execute("insert into sources (slug, name, url) values ('zz-teste-run', 'Teste', 'https://example.invalid/') on conflict (slug) do nothing")
    rw.commit()

    def explode(conn, dataset):
        raise RuntimeError("gancho quebrou")

    monkeypatch.setattr(AV, "ao_fechar", explode)
    try:
        with pytest.raises(BaseException) as e:
            with D.run(rw, ds, "zz-teste-run"):
                raise excecao()
        assert isinstance(e.value, (D.SkipUnchanged, SystemExit)), "a exceção do job foi mascarada pela do gancho"
        with psycopg.connect(rw.info.dsn) as outra:
            livre = outra.execute("select pg_try_advisory_lock(hashtext(%s))", (ds,)).fetchone()[0]
            assert livre, "o advisory lock do dataset ficou preso"
            outra.execute("select pg_advisory_unlock(hashtext(%s))", (ds,))
    finally:
        rw.rollback()
        rw.execute("delete from dataset_stamps where dataset = %s", (ds,))
        rw.execute("delete from ingest_runs where dataset = %s", (ds,))
        rw.execute("delete from sources where slug = 'zz-teste-run'")
        rw.commit()


# --------------------------------------------------------------------------------------------------------------------------------------------
# casamento run -> conjunto
# --------------------------------------------------------------------------------------------------------------------------------------------
EXEMPLO = {"ano": "2025", "ibge": "3550308", "uf": "SP", "YYYYMMDD": "20250101", "YYYYMM": "202501"}


def _exemplo(padrao: str) -> str:
    out = padrao
    for k, v in EXEMPLO.items():
        out = out.replace("{" + k + "}", v)
    assert "{" not in out, f"placeholder sem exemplo em {padrao}"
    return out


def test_conjunto_de_casa_padroes(rw, fonte):
    padroes = [c["dataset"] for c in tomllib.loads(TOML.read_text())["conjunto"]]
    assert len(padroes) == len(set(padroes))
    for p in padroes:
        AV.padrao_regex(p)  # placeholder desconhecido ou chave mal formada levanta: o teste falha em vez de silenciar
        ex = _exemplo(p)
        casam = [q for q in padroes if AV.padrao_regex(q).fullmatch(ex)]
        assert casam == [p], f"{ex} deveria casar só com {p}, casou com {casam}"
        assert AV.conjunto_de(ex, padroes) == p
        assert rw.execute("select cad_conjunto_de(%s) as c", (ex,)).fetchone()["c"] == p
    assert {AV.e_territorial(p) for p in padroes} == {True, False}
    assert [p for p in padroes if AV.e_territorial(p)] == ["sapl.{ibge}", "sapl-ale.{uf}"]


def test_conjunto_de_especificidade_ancora_e_escape(rw, fonte):
    todos = [c[0] for c in CONJUNTOS]
    casos = {
        "zz-av.fixo": "zz-av.fixo",
        "zz-avXfixo": None,  # o ponto é literal
        "zz-av.fixoo": None,  # ancorado no fim
        "xzz-av.fixo": None,  # ancorado no começo
        "zz-av.ano.2024": "zz-av.ano.{ano}",
        "zz-av.ano.20245": None,  # {ano} = 4 dígitos
        "zz-av.mun.3550308": "zz-av.mun.{ibge}",
        "zz-av.mun.": None,
        "zz-av.esp.2024": "zz-av.esp.2024",  # literal vence o placeholder
        "zz-av.esp.2023": "zz-av.esp.{ano}",
        "zz-av.a+b": "zz-av.a+b",  # o + é literal
        "zz-av.aab": None,
    }
    for ds, esperado in casos.items():
        assert AV.conjunto_de(ds, todos) == esperado, ds
        assert rw.execute("select cad_conjunto_de(%s) as c", (ds,)).fetchone()["c"] == esperado, ds
    # entre placeholders de mesma quantidade vence o padrão mais longo; em empate, ordem alfabética
    assert AV.conjunto_de("a.2025.x", ["a.{ano}.{uf}", "a.{ano}.x", "a.{ano}.{ibge}"]) == "a.{ano}.x"
    with pytest.raises(ValueError):
        AV.padrao_regex("a.{desconhecido}")
    with pytest.raises(ValueError):
        AV.padrao_regex("a.{ano")


# --------------------------------------------------------------------------------------------------------------------------------------------
# cad_fonte_metricas
# --------------------------------------------------------------------------------------------------------------------------------------------
def metricas(c) -> dict:
    return c.execute("select * from cad_fonte_metricas where fonte_slug = %s", (FONTE,)).fetchone()


def test_metricas_historico_sintetico(rw, fonte):
    ano = rw.execute("select to_char(now(), 'YYYY') as a").fetchone()["a"]
    cur = f"zz-av.ano.{ano}"

    def k(janela: int) -> float:  # meio da janela de SLA `janela` (24 h cada): 24*j + 12 h atrás
        return 24 * janela + 12

    # runs do dataset fixo (com contrato): 3 succeeded, 1 skipped, 1 failed, 1 bloqueado, 1 partial
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", k(9), volume=100)
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", k(8), volume=110)
    mk_run(rw, fonte, "zz-av.fixo", "skipped_unchanged", k(7))
    mk_run(rw, fonte, "zz-av.fixo", "failed", k(6))
    mk_run(rw, fonte, "zz-av.fixo", "bloqueado", k(5))
    mk_run(rw, fonte, "zz-av.fixo", "partial", k(4), volume=120)
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", k(3), contrato_reprovado=True)
    # outro dataset da fonte, volume estável
    mk_run(rw, fonte, "zz-av.ano.2020", "succeeded", k(2), volume=200)
    mk_run(rw, fonte, "zz-av.ano.2020", "succeeded", k(1), volume=200)
    # dataset do ano corrente: conta nos runs, fica fora da estabilidade
    mk_run(rw, fonte, cur, "succeeded", k(0), volume=1)
    mk_run(rw, fonte, cur, "succeeded", k(0) + 1, volume=1000)
    # fora da conta de runs: run em andamento e run de 40 dias atrás (este carimba: é o primeiro da fonte, então as 30 janelas contam)
    mk_run(rw, fonte, "zz-av.fixo", "running", 0)
    mk_run(rw, fonte, "zz-av.fixo", "succeeded", 40 * 24)

    m = metricas(rw)
    assert (m["janela_dias"], m["runs"], m["runs_sucesso"], m["runs_pulados"], m["runs_falha"], m["runs_bloqueado"], m["runs_parcial"]) == (30, 11, 7, 1, 1, 1, 1)
    assert m["bloqueios"] == 1
    assert m["sucesso"] == Decimal("0.7")  # 7 / (11 - 1)
    assert m["conformidade"] == Decimal("0.9091")  # (11 - 1) / 11
    # cv(100, 110, 120) = 10/110; cv(200, 200) = 0; média = 0.04545...
    assert m["estabilidade"] == Decimal("0.0455")
    # SLA vigente 48 h (cad_fontes): 15 janelas de 48 h, todas contadas; cumpridas: as 5 mais recentes (runs até 228 h atrás)
    assert m["pontualidade"] == Decimal("0.3333")  # 5 / 15

    # SLA de 24 h (override): 30 janelas de 24 h, todas contadas (o primeiro carimbo tem 40 dias); cumpridas: k = 0, 1, 2, 3, 4, 7, 8, 9
    rw.execute("update cad_fonte_estado set sla_horas_efetivo = 24 where fonte_slug = %s", (FONTE,))
    rw.commit()
    assert metricas(rw)["pontualidade"] == Decimal("0.2667")  # 8 / 30

    # SLA > 720 h: pontualidade nula. Sem contrato em nenhum conjunto: conformidade nula
    rw.execute("update cad_fonte_estado set sla_horas_efetivo = 800 where fonte_slug = %s", (FONTE,))
    rw.execute("update cad_conjuntos set contrato_entrada = null where fonte_slug = %s", (FONTE,))
    rw.commit()
    m = metricas(rw)
    assert m["pontualidade"] is None and m["conformidade"] is None
    assert (m["runs"], m["sucesso"]) == (11, Decimal("0.7"))


def test_metricas_nulos_sem_historico(rw, fonte):
    m = metricas(rw)
    assert (m["runs"], m["bloqueios"]) == (0, 0)
    assert m["sucesso"] is None and m["conformidade"] is None and m["estabilidade"] is None and m["pontualidade"] is None
    # só skipped_unchanged: denominador do sucesso é 0
    mk_run(rw, fonte, "zz-av.fixo", "skipped_unchanged", 5)
    m = metricas(rw)
    assert (m["runs"], m["runs_pulados"]) == (1, 1) and m["sucesso"] is None
    assert m["conformidade"] == Decimal("1.0000")


# --------------------------------------------------------------------------------------------------------------------------------------------
# gancho real em db.run e evento
# --------------------------------------------------------------------------------------------------------------------------------------------
def test_gancho_em_db_run(rw, fonte):
    for _ in range(2):
        assert estado(rw) == "ativa"
        with pytest.raises(ValueError, match="fonte fora do ar"):
            with D.run(rw, "zz-av.fixo", FONTE):
                raise ValueError("fonte fora do ar")
    assert estado(rw) == "degradada"
    (ev,) = eventos(rw)
    assert ev["detalhe"] == "automática: 2 runs failed seguidos: zz-av.fixo"
    # lock solto e sessão limpa: roda de novo
    with D.run(rw, "zz-av.fixo", FONTE):
        pass
    assert estado(rw) == "degradada"
    # dataset fora do cadastro: o run fecha normal e nada é escrito
    antes = rw.execute("select count(*) as n from cad_fonte_eventos").fetchone()["n"]
    for _ in range(2):
        with pytest.raises(ValueError):
            with D.run(rw, "zz.teste.av-sem-conjunto", FONTE):
                raise ValueError("x")
    assert rw.execute("select count(*) as n from cad_fonte_eventos").fetchone()["n"] == antes
    assert estado(rw) == "degradada"
    assert rw.execute("select count(*) as n from ingest_runs where dataset = 'zz.teste.av-sem-conjunto' and status = 'failed'").fetchone()["n"] == 2


def test_detalhe_do_evento_com_e_sem_motivo(rw, fonte):
    rw.execute("update cad_fonte_estado set estado = 'degradada', anotacao = 'olhar a URL' where fonte_slug = %s", (FONTE,))
    rw.commit()
    rw.execute("select set_config('civico.motivo_estado', 'pedido X', true)")
    rw.execute("update cad_fonte_estado set estado = 'ativa' where fonte_slug = %s", (FONTE,))
    rw.commit()
    sem, com = (e["detalhe"] for e in eventos(rw))
    assert sem == "olhar a URL"  # sem a variável: comportamento da 0165
    assert com == "pedido X | olhar a URL"
    rw.execute("update cad_fonte_estado set estado = 'degradada', anotacao = null where fonte_slug = %s", (FONTE,))
    rw.commit()
    assert eventos(rw)[-1]["detalhe"] is None


def test_view_sem_grant_para_anon_e_web(rw):
    if not rw.execute("select to_regclass('public.cad_fonte_metricas') is not null as ok").fetchone()["ok"]:
        pytest.skip("banco sem a migração 0185")
    priv = "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    for role in ("web_reader", "web_writer", "anon", "authenticated"):
        if rw.execute("select 1 from pg_roles where rolname = %s", (role,)).fetchone():
            assert not rw.execute("select has_table_privilege(%s, 'public.cad_fonte_metricas', %s) as p", (role, priv)).fetchone()["p"], role
    if rw.execute("select 1 from pg_roles where rolname = 'admin_central'").fetchone():
        assert rw.execute("select has_table_privilege('admin_central', 'public.cad_fonte_metricas', 'SELECT') as p").fetchone()["p"]
        assert not rw.execute("select has_table_privilege('admin_central', 'public.cad_fonte_metricas', 'INSERT,UPDATE,DELETE,TRUNCATE') as p").fetchone()["p"]
    opts = rw.execute("select reloptions from pg_class where oid = 'public.cad_fonte_metricas'::regclass").fetchone()["reloptions"]
    assert "security_invoker=true" in opts
    cols = [r["column_name"] for r in rw.execute("select column_name from information_schema.columns where table_name = 'cad_fonte_metricas' order by ordinal_position")]
    assert cols == ["fonte_slug", "janela_dias", "runs", "runs_sucesso", "runs_pulados", "runs_falha", "runs_bloqueado", "runs_parcial", "pontualidade", "sucesso",
                    "estabilidade", "conformidade", "bloqueios"]


# --------------------------------------------------------------------------------------------------------------------------------------------
# verificação independente (Opus): stream do padrão, instância velha, desempenho, lock
# --------------------------------------------------------------------------------------------------------------------------------------------
def test_dois_failed_em_instancias_diferentes_do_mesmo_padrao_degradam(rw, fonte):
    """Virada de ano ({ano}): 2 falhas seguidas do mesmo conjunto em instâncias diferentes contam (D338.6: "do mesmo conjunto")."""
    mk_run(rw, fonte, "zz-av.ano.2024", "failed", 3)
    mk_run(rw, fonte, "zz-av.ano.2025", "failed", 2)
    AV.ao_fechar(rw, "zz-av.ano.2025")
    assert estado(rw) == "degradada"


def test_instancia_velha_que_nao_roda_mais_nao_trava_a_reativacao(rw, fonte):
    mk_run(rw, fonte, "zz-av.ano.2024", "failed", 30)
    mk_run(rw, fonte, "zz-av.ano.2024", "failed", 29)
    AV.ao_fechar(rw, "zz-av.ano.2024")
    assert estado(rw) == "degradada"
    mk_run(rw, fonte, "zz-av.ano.2025", "succeeded", 0)
    mk_run(rw, fonte, "zz-av.ano.2025", "succeeded", 0)
    AV.ao_fechar(rw, "zz-av.ano.2025")
    assert estado(rw) == "ativa"


def test_gancho_com_milhares_de_instancias_territoriais_e_rapido(rw, fonte):
    """5000 instâncias {ibge} com 3 runs: o fechamento tem de ficar em segundos, não em dezenas (casar o padrão linha a linha no SQL custava ~8 s)."""
    rw.execute(
        """insert into ingest_runs (source_id, dataset, status, started_at, finished_at)
           select %s, 'zz-av.mun.' || (1000000 + g), 'succeeded', now() - (r || ' hours')::interval - interval '1 minute', now() - (r || ' hours')::interval
           from generate_series(1, 5000) g cross join generate_series(1, 3) r""", (fonte,))
    rw.commit()
    t0 = time.monotonic()
    AV.ao_fechar(rw, "zz-av.mun.1000001")
    assert time.monotonic() - t0 < 3.0
    assert estado(rw) == "ativa"
    for h in (3, 2):  # a instância fecha com 2 failed seguidos: só ela, 1 de 5000, não degrada a fonte
        mk_run(rw, fonte, "zz-av.mun.1000001", "failed", h - 1.5)
    t0 = time.monotonic()
    AV.ao_fechar(rw, "zz-av.mun.1000001")
    assert time.monotonic() - t0 < 3.0
    assert estado(rw) == "ativa"


def test_trava_de_avaliacao_ocupada_nao_perde_a_transicao_em_silencio(rw, fonte, caplog):
    import logging

    import psycopg

    mk_run(rw, fonte, "zz-av.fixo", "failed", 3)
    mk_run(rw, fonte, "zz-av.fixo", "failed", 2)
    with psycopg.connect(rw.info.dsn, autocommit=True) as outra:
        outra.execute("select pg_advisory_lock(hashtext('avaliacao'), hashtext(%s))", (FONTE,))
        try:
            with caplog.at_level(logging.WARNING, logger="etl.avaliacao"):
                AV.ao_fechar(rw, "zz-av.fixo")
            assert estado(rw) == "ativa"
            assert any("falhou" in r.message for r in caplog.records), "a transição perdida tem de deixar warning"
        finally:
            outra.execute("select pg_advisory_unlock(hashtext('avaliacao'), hashtext(%s))", (FONTE,))
    AV.ao_fechar(rw, "zz-av.fixo")  # o próximo fechamento reavalia
    assert estado(rw) == "degradada"


def test_ao_fechar_real_com_avaliar_quebrado_nao_levanta_e_db_run_propaga_skip(rw, monkeypatch):
    import psycopg

    ds = f"zz.teste.av-{uuid.uuid4().hex[:8]}"
    rw.execute("insert into sources (slug, name, url) values ('zz-teste-run', 'Teste', 'https://example.invalid/') on conflict (slug) do nothing")
    rw.commit()

    def explode(conn, dataset):
        raise RuntimeError("avaliação quebrou")

    monkeypatch.setattr(AV, "_avaliar", explode)  # o ao_fechar REAL roda: é ele que precisa engolir
    try:
        with pytest.raises(D.SkipUnchanged):
            with D.run(rw, ds, "zz-teste-run"):
                raise D.SkipUnchanged(ds)
        with psycopg.connect(rw.info.dsn) as outra:
            assert outra.execute("select pg_try_advisory_lock(hashtext(%s))", (ds,)).fetchone()[0], "o lock do dataset ficou preso"
            outra.execute("select pg_advisory_unlock(hashtext(%s))", (ds,))
    finally:
        rw.rollback()
        rw.execute("delete from dataset_stamps where dataset = %s", (ds,))
        rw.execute("delete from ingest_runs where dataset = %s", (ds,))
        rw.execute("delete from sources where slug = 'zz-teste-run'")
        rw.commit()
