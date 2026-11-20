"""F2 · Cadastro (D338.1, D338.2): o cadastro em etl/cadastro/*.toml é a única fonte das listas de fontes.

Puros (sem banco): carga e validação, cópias geradas, idempotência do gerador, unicidade da fonte (seed, schedule, sources.ts, catalogo.json,
migrações, jobs que gravam `sources`). Com banco (transação desfeita): projeção idempotente, estado operacional preservado, eventos, gatilhos.
"""

from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

import pytest

from civico_etl import cadastro as C
from civico_etl import cadastro_gerado as G
from civico_etl import schedule as S
from civico_etl.jobs import seed

REPO = C.REPO
MIGRACOES = REPO / "db" / "migrations"


@pytest.fixture(scope="module")
def cad() -> C.Cadastro:
    return C.carregar()


@pytest.fixture()
def copia(tmp_path, monkeypatch):
    """Cadastro e cópias geradas num diretório temporário: o teste pode mexer sem tocar o repositório."""
    d = tmp_path / "cadastro"
    shutil.copytree(C.CADASTRO, d, ignore=shutil.ignore_patterns("dicionario"))
    saidas = {}
    for nome, p in (("GERADO_PY", C.GERADO_PY), ("SOURCES_TS", C.SOURCES_TS), ("CATALOGO_JSON", C.CATALOGO_JSON)):
        q = tmp_path / p.name
        shutil.copy(p, q)
        monkeypatch.setattr(C, nome, q)
        saidas[nome] = q
    return d, saidas


def _trocar(dir_: Path, arquivo: str, antes: str, depois: str) -> None:
    p = dir_ / arquivo
    t = p.read_text(encoding="utf-8")
    assert antes in t, antes
    p.write_text(t.replace(antes, depois, 1), encoding="utf-8")


# ------------------------------------------------------------------ carga e validação


def test_cadastro_carrega_e_confere_com_o_catalogo(cad):
    assert C.conferir_catalogo(cad) == []
    assert len({f.slug for f in cad.fontes}) == len(cad.fontes) >= 21
    assert {f.orgao for f in cad.fontes} <= {o.slug for o in cad.orgaos}


def test_cadastro_invalido_diz_todos_os_problemas(copia):
    d, _ = copia
    _trocar(d, "fontes.toml", 'acesso = "api"', 'acesso = "telepatia"')
    _trocar(d, "conjuntos.toml", 'fonte = "camara"', 'fonte = "inexistente"')
    with pytest.raises(C.CadastroInvalido) as e:
        C.carregar(d)
    assert "telepatia" in str(e.value) and "inexistente" in str(e.value)


def test_chave_desconhecida_e_recusada(copia):
    d, _ = copia
    _trocar(d, "fontes.toml", 'formato = "csv"', 'formato = "csv"\nslaa_horas = 1')
    with pytest.raises(C.CadastroInvalido, match="desconhecida"):
        C.carregar(d)


def test_cadastro_sem_rotulo_diverge_do_catalogo(copia):
    d, _ = copia
    _trocar(d, "rotulos.toml", '"camara.equipe" = "Câmara · equipe de gabinete"\n', "")
    assert any("camara.equipe" in p and "rótulo" in p for p in C.conferir_catalogo(C.carregar(d)))


def test_dataset_fora_do_cadastro_diverge_do_catalogo(copia):
    d, _ = copia
    t = (d / "conjuntos.toml").read_text(encoding="utf-8")
    i = t.index('dataset = "camara.equipe"')
    j = t.index("[[conjunto]]", i)
    (d / "conjuntos.toml").write_text(t[: t.rindex("[[conjunto]]", 0, i)] + t[j:], encoding="utf-8")
    assert any("camara.equipe" in p for p in C.conferir_catalogo(C.carregar(d)))


# ------------------------------------------------------------------ cópias geradas


def test_copias_geradas_conferem_com_o_cadastro(cad):
    assert C.divergentes(cad) == []


def test_trocar_um_sla_no_cadastro_deixa_o_teste_vermelho(copia):
    d, saidas = copia
    assert C.divergentes(C.carregar(d)) == []
    _trocar(d, "fontes.toml", "sla_horas = 36\n", "sla_horas = 37\n")
    novo = C.carregar(d)
    div = C.divergentes(novo)
    assert saidas["GERADO_PY"] in div and saidas["SOURCES_TS"] in div
    assert novo.fontes and {f.slug: f.sla_horas for f in novo.fontes}["camara"] == 37
    # e a cópia viva em schedule.py (arquivo da F1) também diverge do cadastro alterado
    assert S.MAX_AGE_H["camara"] != {f.slug: f.sla_horas for f in novo.fontes}["camara"]


def test_gerador_e_idempotente(copia):
    d, saidas = copia
    cad = C.carregar(d)
    assert C.gerar(cad) == []  # já confere: nada a escrever
    _trocar(d, "fontes.toml", "sla_horas = 36\n", "sla_horas = 37\n")
    cad = C.carregar(d)
    primeiro = C.gerar(cad)
    assert saidas["GERADO_PY"] in primeiro and saidas["SOURCES_TS"] in primeiro
    bytes1 = {k: v.read_bytes() for k, v in saidas.items()}
    assert C.gerar(cad) == []  # segunda rodada: nenhum arquivo muda
    assert {k: v.read_bytes() for k, v in saidas.items()} == bytes1
    assert C.divergentes(cad) == []
    assert b"\r" not in b"".join(bytes1.values())


def test_gerar_exige_os_marcadores_no_sources_ts(copia):
    d, saidas = copia
    saidas["SOURCES_TS"].write_text("export const x = 1;\n", encoding="utf-8")
    with pytest.raises(C.CadastroInvalido, match="marcadores"):
        C.gerar(C.carregar(d))


def test_catalogo_json_tem_rotulo_legivel_e_o_mesmo_catalogo(cad):
    from civico_etl.catalogo import COLETORES

    j = json.loads(C.render_catalogo_json(cad))
    assert [c["id"] for c in j["coletores"]] == [c.id for c in COLETORES]
    assert all(c["rotulo"] != c["id"] and c["rotulo"].strip() for c in j["coletores"])
    assert C.catalogo_json() == C.render_catalogo_json(cad)


# ------------------------------------------------------------------ unica fonte


def _sources_de_migracao() -> dict[str, tuple[str, str, str | None, str]]:
    """slug -> (nome, url, licença, arquivo) de todo `insert into sources` das migrações (varredura, não lista fixa)."""
    out = {}
    for p in sorted(MIGRACOES.glob("*.sql")):
        txt = p.read_text(encoding="utf-8")
        for m in re.finditer(r"insert into sources \(slug, name, url, license\) values(.*?)on conflict", txt, re.S | re.I):
            for t in re.finditer(r"\(\s*'([^']*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*(null|'(?:[^']|'')*')\s*\)", m.group(1), re.I):
                lic = None if t.group(4).lower() == "null" else t.group(4)[1:-1].replace("''", "'")
                out[t.group(1)] = (t.group(2).replace("''", "'"), t.group(3).replace("''", "'"), lic, p.name)
    return out


def test_cadastro_unica_fonte(cad):
    fontes = {f.slug: f for f in cad.fontes}
    # seed.py
    assert [list(t) for t in seed.SOURCES] == [list(t) for t in G.SOURCES]
    assert [list(t) for t in seed.SALARY_NORMS] == [list(t) for t in G.SALARY_NORMS]
    esp = [(f.slug, f.nome, f.url_padrao, f.licenca) for f in cad.fontes if (f.origem == "seed" or f.seed_tambem) and f.grupo is None]
    assert list(map(tuple, seed.SOURCES)) == esp
    # schedule.py (cópia à mão da F1 até a troca do import): a mesma régua do cadastro
    assert S.MAX_AGE_H == G.MAX_AGE_H == {f.slug: f.sla_horas for f in cad.fontes if f.sla_horas}
    assert S.SOURCE_ENV == G.SOURCE_ENV == {f.slug: f.exige_chave for f in cad.fontes if f.exige_chave}
    # sources.ts e catalogo.json
    assert C.SOURCES_TS.read_text(encoding="utf-8") == C.render_ts(cad, C.SOURCES_TS.read_text(encoding="utf-8"))
    assert C.CATALOGO_JSON.read_text(encoding="utf-8") == C.render_catalogo_json(cad)
    bloco = C.SOURCES_TS.read_text(encoding="utf-8")
    bloco = bloco[bloco.index(C.MARCA_INI): bloco.index(C.MARCA_FIM)]
    assert re.findall(r'^  "([a-z-]+)": \{', bloco, re.M) == [f.slug for f in sorted((f for f in cad.fontes if f.sla_horas), key=lambda f: f.ordem_site)]
    # migrações: toda linha de `sources` criada por migração está declarada, com o mesmo nome, url e licença
    migradas = _sources_de_migracao()
    assert {"ibge-sidra", "bcb-sgs", "receita-federal", "transparencia", "cgu", "curadoria"} <= set(migradas), set(migradas)  # 0040, 0082, 0150
    for slug, (nome, url, lic, arq) in migradas.items():
        f = fontes.get(slug)
        assert f is not None, f"{arq}: fonte {slug} não declarada no cadastro"
        assert (f.nome, f.url_padrao, f.licenca) == (nome, url, lic), f"{arq}: {slug} diverge do cadastro"
        assert f.origem == "migracao", f"{slug}: nasce em {arq}, o cadastro diz {f.origem}"
    # fontes de origem migração só existem se há migração que as crie
    assert {f.slug for f in cad.fontes if f.origem == "migracao"} == set(migradas)


def test_fontes_que_os_jobs_gravam_batem_com_o_cadastro(cad):
    fontes = {f.slug: f for f in cad.fontes}
    jobs = REPO / "etl" / "civico_etl" / "jobs"
    for arq, slug in (("alesp.py", "alesp"), ("almg.py", "alemg")):
        t = (jobs / arq).read_text(encoding="utf-8")
        m = re.search(r'ASSEMBLY = Assembly\("[A-Z]{2}", "(\w+)", "([^"]+)", "([^"]+)", "([^"]+)"\)', t)
        assert m and m.group(1) == slug, arq
        f = fontes[slug]
        assert (f.nome, f.url_padrao, f.licenca, f.origem) == (m.group(2), m.group(3), m.group(4), "job")
    t = (jobs / "sapl.py").read_text(encoding="utf-8")
    m = re.search(r'\[\(ALE_SOURCE, "([^"]+)", "([^"]+)", (None|"[^"]*")\)\]', t)
    assert m and 'ALE_SOURCE = "sapl-ale"' in t
    f = fontes["sapl-ale"]
    assert (f.nome, f.url_padrao, f.licenca, f.origem) == (m.group(1), m.group(2), None if m.group(3) == "None" else m.group(3)[1:-1], "job")


def test_toda_fonte_de_coletor_esta_declarada(cad):
    from civico_etl.catalogo import COLETORES

    slugs = {f.slug for f in cad.fontes}
    assert {f.slug for c in COLETORES for f in c.fontes} <= slugs


# ------------------------------------------------------------------ banco (transação desfeita)


@pytest.fixture()
def tx(conn):
    """Transação que sempre desfaz: a projeção e os gatilhos rodam de verdade sem sujar o banco da suíte."""
    with conn.transaction(force_rollback=True):
        yield conn


def _tem_cad(conn) -> None:
    if not conn.execute("select to_regclass('public.cad_fontes') is not null as ok").fetchone()["ok"]:
        pytest.skip("banco sem a migração 0165")


def test_projecao_cria_e_e_idempotente(tx, cad):
    _tem_cad(tx)
    r1 = C.projetar(tx, cad)
    assert tx.execute("select count(*) as n from cad_fontes").fetchone()["n"] >= len(cad.fontes)
    antes = {r["slug"]: r["atualizado_em"] for r in tx.execute("select slug, atualizado_em from cad_fontes")}
    ev = tx.execute("select count(*) as n from cad_fonte_eventos").fetchone()["n"]
    r2 = C.projetar(tx, cad)
    assert not r2.mudou(), r2
    assert {r["slug"]: r["atualizado_em"] for r in tx.execute("select slug, atualizado_em from cad_fontes")} == antes
    assert tx.execute("select count(*) as n from cad_fonte_eventos").fetchone()["n"] == ev
    assert r1 is not None and r2.eventos == 0


def test_projecao_confere_sources_e_nao_cria_linha(tx, cad):
    _tem_cad(tx)
    tx.execute("delete from sources where slug = 'curadoria'")
    r = C.projetar(tx, cad)
    assert "curadoria" in r.faltando_em_sources
    assert tx.execute("select 1 from sources where slug = 'curadoria'").fetchone() is None  # a projeção não cria `sources`


def test_estado_operacional_nunca_e_sobrescrito_e_sla_efetivo_fica_nulo(tx, cad):
    _tem_cad(tx)
    C.projetar(tx, cad)
    assert tx.execute("select count(*) as n from cad_fonte_estado where sla_horas_efetivo is not null").fetchone()["n"] == 0
    tx.execute("update cad_fonte_estado set estado = 'degradada', responsavel = 'ana', anotacao = 'em apuração', sla_horas_efetivo = 99 where fonte_slug = 'camara'")
    C.projetar(tx, cad)
    e = tx.execute("select estado, responsavel, anotacao, sla_horas_efetivo from cad_fonte_estado where fonte_slug = 'camara'").fetchone()
    assert (e["estado"], e["responsavel"], e["anotacao"], e["sla_horas_efetivo"]) == ("degradada", "ana", "em apuração", 99)


def test_mudanca_de_url_gera_evento_e_orfa_nao_e_apagada(tx, cad):
    _tem_cad(tx)
    C.projetar(tx, cad)
    tx.execute("update cad_fontes set url_padrao = 'https://antiga.example/' where slug = 'camara'")
    tx.execute("insert into cad_fontes (slug, orgao_slug, nome, url_padrao, origem, acesso, nivel_confianca) values ('fonte-velha', 'camara', 'x', 'https://x.example/', 'job', 'api', 'curadoria')")
    r = C.projetar(tx, cad)
    ev = tx.execute("select tipo, antes, depois from cad_fonte_eventos where fonte_slug = 'camara' and tipo = 'url'").fetchall()
    assert len(ev) == 1 and ev[0]["antes"] == {"url_padrao": "https://antiga.example/"}
    assert r.orfas["cad_fontes"] == ["fonte-velha"]
    assert tx.execute("select 1 from cad_fontes where slug = 'fonte-velha'").fetchone()  # nunca apaga


def test_gatilho_de_transicao_do_estado_e_evento_de_estado(tx, cad):
    _tem_cad(tx)
    import psycopg

    C.projetar(tx, cad)
    tx.execute("update cad_fonte_estado set estado = 'degradada' where fonte_slug = 'tse'")
    tx.execute("update cad_fonte_estado set estado = 'ativa' where fonte_slug = 'tse'")
    tipos = [r["tipo"] for r in tx.execute("select tipo from cad_fonte_eventos where fonte_slug = 'tse' and tipo = 'estado'")]
    assert tipos == ["estado", "estado"]
    tx.execute("update cad_fonte_estado set estado = 'aposentada' where fonte_slug = 'tse'")
    with pytest.raises(psycopg.errors.RaiseException, match="final"):
        with tx.transaction():
            tx.execute("update cad_fonte_estado set estado = 'ativa' where fonte_slug = 'tse'")
    with pytest.raises(psycopg.errors.CheckViolation):
        with tx.transaction():
            tx.execute("update cad_fonte_estado set estado = 'quebrada' where fonte_slug = 'camara'")


def test_log_de_eventos_so_acrescenta(tx, cad):
    _tem_cad(tx)
    import psycopg

    C.projetar(tx, cad)
    for q in ("update cad_fonte_eventos set detalhe = 'x'", "delete from cad_fonte_eventos", "truncate cad_fonte_eventos"):
        with pytest.raises(psycopg.errors.RaiseException, match="só de acréscimo"):
            with tx.transaction():
                tx.execute(q)


def test_ingest_run_id_nas_quatro_tabelas(tx):
    for t in ("mandates", "mandate_contacts", "staff_members", "sanctions"):
        r = tx.execute("select data_type, is_nullable from information_schema.columns where table_name = %s and column_name = 'ingest_run_id'", (t,)).fetchone()
        if r is None:
            pytest.skip("banco sem a migração 0167")
        assert (r["data_type"], r["is_nullable"]) == ("uuid", "YES"), t


def test_seed_projeta_o_cadastro(tx):
    _tem_cad(tx)
    seed._projetar_cadastro(tx)
    assert tx.execute("select count(*) as n from cad_conjuntos").fetchone()["n"] >= 40
    assert tx.execute("select count(*) as n from cad_fonte_estado").fetchone()["n"] >= 21


def test_sources_ts_mantem_o_tipo_fora_do_bloco_gerado():
    t = C.SOURCES_TS.read_text(encoding="utf-8")
    assert "export type SourceMeta" in t[: t.index(C.MARCA_INI)]  # tsc/next build precisam dele; dentro do bloco o gerador o apagaria


def test_seed_sem_diretorio_do_cadastro_nao_quebra(tx, monkeypatch):
    _tem_cad(tx)
    monkeypatch.setattr(C, "CADASTRO", C.CADASTRO / "nao-existe")
    seed._projetar_cadastro(tx)  # imagem do executor: pula com aviso


def test_linha_de_estado_nao_se_apaga(tx, cad):
    _tem_cad(tx)
    import psycopg

    C.projetar(tx, cad)
    for q in ("delete from cad_fonte_estado where fonte_slug = 'tse'", "truncate cad_fonte_estado"):
        with pytest.raises(psycopg.errors.RaiseException, match="não se apaga"):
            with tx.transaction():
                tx.execute(q)
