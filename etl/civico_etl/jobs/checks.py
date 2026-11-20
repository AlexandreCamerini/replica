"""civico-etl check: invariantes do banco depois de uma carga. Falha (exit 1) se alguma quebrar.

É o teste de regressão do ETL: BUG-001 (carreira multiplicada), BUG-002 (zero onde a fonte não carregou),
duplicatas de pessoa por cadeira e neutralidade estrutural (nenhuma ordenação por métrica é feita aqui, só checagem).
"""

from __future__ import annotations

import logging

import psycopg

from .. import schedule  # BUG-055: a régua do carimbo vem da cadência de cada tarefa
from .checks_identity import run_identity_checks  # BUG-032 (D212)
from .derive_stats import party_obs_tiebreak  # D201: mesmo desempate do PARTY_SQL

log = logging.getLogger("etl.check")

# D338.5 / F3a: o dado de referência (governo por UF, totais do TSE, cota por deputado, exceções de prefeito, governador e vereador,
# faixas de vereador) mora nas tabelas ref_* (migrações 0170-0171), cada linha com url_evidencia, conferido_em e valido_ate. Aqui só há
# SQL que lê essas tabelas. Para mudar uma referência: atualizar a linha (e conferido_em/valido_ate) por migração ou pelo cadastro;
# o texto antigo das constantes está no histórico do git (antes do commit D338.5). Referência vencida abre alerta em adm_alertas_referencia.
REF_TABELAS = ("ref_governo_uf", "ref_governador_excecao", "ref_prefeito_excecao", "ref_presidente_tse", "ref_cota_deputado",
               "ref_vereador_faixa", "ref_vereador_excecao")
REFERENCIA_PADRAO_DIAS = 90  # prazo de conferência que a migração grava em valido_ate (conferido_em + 90)

_EXC = "(select ibge_code from ref_prefeito_excecao)"
_GOV_EXC = "(select uf from ref_governador_excecao)"
_PRES_VALUES = "select ano, turno, votos_validos, aptos from ref_presidente_tse"
_PRES_TETO = "(select (max(aptos) * 11 / 10) from ref_presidente_tse)"  # ano fora da tabela: maior eleitorado conhecido + 10%
_GOV_VALUES = ("select uf, 'governador', governador_slug from ref_governo_uf "
               "union all select uf, 'vice_governador', vice_slug from ref_governo_uf")
_COTA_VALUES = "select deputado_id, ano, centavos from ref_cota_deputado"
_VER_FAIXAS = "select populacao_ate, cadeiras from ref_vereador_faixa"
_VER_EXC = "select ibge_code, cadeiras from ref_vereador_excecao"
_GOVERNADORES_POR_UF = """
    select pl.uf, (select count(*) from mandates m join offices o on o.id = m.office_id
                   where m.place_id = pl.id and o.slug = 'governador' and m.role = 'titular' and m.status = 'em_exercicio'
                     and m.started_on <= current_date and m.ends_on > current_date) as n
    from places pl where pl.kind = 'uf'"""


def stamp_regua_h(tasks=None) -> dict[str, int]:
    """BUG-055: prefixo de dataset -> horas até o carimbo vencer, para as tarefas com cadência maior que 48 h (cadência +
    STAMP_FOLGA_H). Só prefixos fixos (as famílias por ano do TSE têm a régua própria de 60 dias). O resto fica em 48 h."""
    out: dict[str, int] = {}
    for t in schedule.TASKS if tasks is None else tasks:
        if t.every_h > STAMP_DIARIO_H and not callable(t.prefixes):
            for p in t.prefixes:
                out[p] = max(out.get(p, 0), t.every_h + STAMP_FOLGA_H)
    return out


STAMP_DIARIO_H = 48  # régua das famílias diárias (votações, deputados, presença, despesas): não muda
STAMP_FOLGA_H = 48  # folga sobre a cadência da tarefa: uma falha, a nova tentativa (retry de 24 h) e a próxima chamada
_STAMP_REGUA_VALUES = ", ".join(f"('{p}', {h})" for p, h in sorted(stamp_regua_h().items())) or "(null, null)"

_PREFEITOS_POR_MUNICIPIO = f"""
    select pl.ibge_code, (select count(*) from mandates m join offices o on o.id = m.office_id
                          where m.place_id = pl.id and o.slug = 'prefeito' and m.role = 'titular' and m.status = 'em_exercicio'
                            and m.started_on <= current_date and m.ends_on > current_date) as n
    from places pl where pl.kind = 'municipio'"""

# BUG-049 / D251: vereadores em exercício por município <= cadeiras da CF art. 29, IV (EC 58/2009), pela população do IBGE; faixas e
# exceções (com motivo e evidência) em ref_vereador_faixa e ref_vereador_excecao.
_cache_ref: dict | None = None


def carregar_referencia(conn: psycopg.Connection) -> dict:
    """Lê as tabelas ref_* para as estruturas que o código e os testes usam (mesmo formato das antigas constantes)."""
    q = lambda sql: [tuple(r.values()) if hasattr(r, "values") else tuple(r) for r in conn.execute(sql).fetchall()]
    return {
        "GOVERNO_POR_UF": {uf: (g, v, f) for uf, g, v, f in q("select uf, governador_slug, vice_slug, url_evidencia from ref_governo_uf")},
        "GOVERNADOR_EXCECOES": dict(q("select uf, motivo from ref_governador_excecao")),
        "PREFEITO_EXCECOES": dict(q("select ibge_code, motivo from ref_prefeito_excecao")),
        "PRESIDENTE_TSE": {(y, t): (v, a) for y, t, v, a in q("select ano, turno, votos_validos, aptos from ref_presidente_tse")},
        "COTA_REFERENCIA": {(d, y): c for d, y, c in q("select deputado_id, ano, centavos from ref_cota_deputado")},
        "VEREADOR_FAIXAS": q("select populacao_ate, cadeiras from ref_vereador_faixa order by populacao_ate"),
        "VEREADOR_EXCECOES": {k: (n, m) for k, n, m in q("select ibge_code, cadeiras, motivo from ref_vereador_excecao")},
    }


def __getattr__(name: str):
    """Compatibilidade: as antigas constantes de módulo (GOVERNO_POR_UF etc.) agora vêm do banco, na primeira leitura (cache por processo).
    Conecta por ETL_DATABASE_URL/DATABASE_URL; sem eles, usa o banco local de desenvolvimento (porta 54329) SEM gravar no ambiente.
    Sem banco, levanta AttributeError (hasattr dá False). O código de produção não usa isto: run_checks lê pela própria conexão."""
    global _cache_ref
    if name not in ("GOVERNO_POR_UF", "GOVERNADOR_EXCECOES", "PREFEITO_EXCECOES", "PRESIDENTE_TSE", "COTA_REFERENCIA", "VEREADOR_FAIXAS", "VEREADOR_EXCECOES"):
        raise AttributeError(name)
    if _cache_ref is None:
        import os

        from psycopg.rows import dict_row

        url = os.environ.get("ETL_DATABASE_URL") or os.environ.get("DATABASE_URL") or "postgres://postgres@localhost:54329/civico"
        try:
            with psycopg.connect(url, row_factory=dict_row, connect_timeout=5) as c:
                _cache_ref = carregar_referencia(c)
        except psycopg.Error as e:
            raise AttributeError(f"{name}: referência indisponível ({type(e).__name__})") from e
    return _cache_ref[name]


def vereador_seats(population: int, faixas: list[tuple[int, int]] | None = None) -> int:
    """Cadeiras máximas de vereador pela população (CF art. 29, IV), das faixas em ref_vereador_faixa (`faixas` = já lidas pela conexão do check)."""
    return next(s for lim, s in (faixas if faixas is not None else __getattr__("VEREADOR_FAIXAS")) if population <= lim)


VEREADORES_ACIMA_DO_TETO = f"""
    with f(lim, seats) as ({_VER_FAIXAS}),
         exc(ibge_code, seats) as ({_VER_EXC}),
         cad as (select pl.id, pl.ibge_code, coalesce(x.seats, (select min(f.seats) from f where pl.population <= f.lim)) seats
                 from places pl left join exc x on x.ibge_code = pl.ibge_code where pl.kind = 'municipio' and pl.population is not null),
         ex as (select m.place_id, count(*) n from mandates m join offices o on o.id = m.office_id and o.slug = 'vereador'
                where m.status = 'em_exercicio' and m.started_on <= current_date and m.ends_on > current_date group by 1)
    select cad.ibge_code, cad.seats, ex.n from cad join ex on ex.place_id = cad.id where ex.n > cad.seats"""

CHECKS: list[tuple[str, str]] = [
    (
        # BUG-019: presidente contado 2x (…_BRASIL.csv + …_BR.csv). O diretório tem só parte dos candidatos, então a soma
        # das candidaturas carregadas nunca passa do total de válidos do TSE (nem do eleitorado, em ano fora da tabela);
        # nenhuma candidatura passa do total; e a soma por município nunca passa do voto da candidatura (exterior fica fora).
        "presidente: votos por turno <= votos válidos do TSE (ou eleitorado) e votos por município <= total da candidatura",
        f"""with tse (year, round, validos, aptos) as ({_PRES_VALUES}),
           s as (select e.year, e.round, sum(c.votes) as soma, max(c.votes) as maior
                 from candidacies c join elections e on e.id = c.election_id join contests ct on ct.id = c.contest_id
                 join offices o on o.id = ct.office_id
                 where o.slug = 'presidente' and c.votes is not null group by 1, 2),
           p as (select c.id, c.votes, (select sum(v.votes) from candidacy_place_votes v where v.candidacy_id = c.id) as por_mun
                 from candidacies c join contests ct on ct.id = c.contest_id join offices o on o.id = ct.office_id
                 where o.slug = 'presidente' and c.votes is not null)
           select (select count(*) from s left join tse t using (year, round)
                   where s.soma > coalesce(t.validos, {_PRES_TETO}) or s.maior > coalesce(t.validos, {_PRES_TETO}))
                + (select count(*) from p where p.por_mun > p.votes)""",
    ),
    (
        # BUG-001: carreira multiplicada pelo join com os anos. Compara com a contagem direta na fonte (não com a soma das linhas
        # de ano: a carreira inclui anos sem mandato no banco, p.ex. matérias de senador antes de 2019, e lançamentos com data fora do mandato)
        "carreira = total direto da fonte (propostas, votos, gastos) e nunca menor que a soma dos anos",
        """with d as (
             select c.person_id, c.proposals_principal, c.votes_registered, c.expenses_cents,
                    (select count(*) from proposal_authors pa where pa.person_id = c.person_id and pa.role = 'principal') as p_direct,
                    (select count(*) from votes v where v.person_id = c.person_id and v.value <> 'nao_votou') as v_direct,
                    (select sum(amount_cents) from expenses e where e.person_id = c.person_id) as e_direct,
                    (select sum(y.proposals_principal) from person_period_stats y where y.person_id = c.person_id and y.period <> 'career') as p_years,
                    (select sum(y.votes_registered) from person_period_stats y where y.person_id = c.person_id and y.period <> 'career') as v_years
             from person_period_stats c where c.period = 'career')
           select count(*) from d
           where (proposals_principal is not null and proposals_principal <> p_direct)
              or (votes_registered is not null and votes_registered <> v_direct)
              or (expenses_cents is not null and expenses_cents <> coalesce(e_direct, 0))
              or coalesce(proposals_principal, 0) < coalesce(p_years, 0)
              or coalesce(votes_registered, 0) < coalesce(v_years, 0)""",
    ),
    (
        "nenhum zero em ano sem carga da fonte",
        """select count(*) from person_period_stats s
           where s.period <> 'career' and 'propostas' = any (s.missing_datasets) and s.proposals_principal is not null""",
    ),
    (
        # BUG-021: /partidos somava 512; o banco tem de ter as 513 cadeiras (e cada uma com partido vigente)
        "câmara: exatamente 513 em exercício, todos com partido vigente",
        """select abs(count(*) - 513) + count(*) filter (where cp.party_id is null)
           from mandates m join offices o on o.id = m.office_id left join person_current_party cp on cp.person_id = m.person_id
           where o.slug = 'deputado_federal' and m.status = 'em_exercicio'""",
    ),
    (
        "senado: exatamente 81 em exercício, todos com partido vigente",
        """select abs(count(*) - 81) + count(*) filter (where cp.party_id is null)
           from mandates m join offices o on o.id = m.office_id left join person_current_party cp on cp.person_id = m.person_id
           where o.slug = 'senador' and m.status = 'em_exercicio'""",
    ),
    (
        # BUG-022 / D182: em exercício na casa, o partido vigente é o da última observação da casa (não a candidatura do TSE)
        "câmara/senado: partido vigente de quem está em exercício = última observação da própria casa",
        """with h as (
             select distinct on (m.person_id) m.person_id, po.party_id
             from mandates m join legislative_bodies b on b.id = m.body_id and b.kind in ('camara_deputados','senado')
             join party_observations po on po.person_id = m.person_id and po.observed_on <= current_date
                  and po.source = case b.kind when 'camara_deputados' then 'camara' else 'senado' end
             where m.status = 'em_exercicio' and m.started_on <= current_date and m.ends_on > current_date
             order by m.person_id, po.observed_on desc, """ + party_obs_tiebreak("po") + """)
           select count(*) from h left join person_current_party cp on cp.person_id = h.person_id
           where cp.party_id is distinct from h.party_id""",
    ),
    (
        "cota: amostra fixa de deputados e anos = total da Câmara (±0,5%)",
        f"""with ref (dep, year, cents) as ({_COTA_VALUES}),
           d as (select r.dep, r.year, r.cents,
                        (select coalesce(sum(x.amount_cents), 0) from expenses x
                         join legislative_bodies b on b.id = x.body_id and b.kind = 'camara_deputados'
                         where x.person_id = (select e.person_id from person_external_ids e join sources s on s.id = e.source_id and s.slug = 'camara'
                                              where e.external_id = r.dep)
                           and x.occurred_on >= make_date(r.year, 1, 1) and x.occurred_on < make_date(r.year + 1, 1, 1)) as banco
                 from ref r where r.dep is not null)
           select count(*) from d where abs(banco - cents) > abs(cents) * 0.005""",
    ),
    (
        # BUG-030 / D200: lançamento administrativo sem documento fiscal (complementação do auxílio-moradia, missão oficial) é
        # gasto: a Câmara publica o líquido com sinal trocado e a página soma. Estorno legítimo tem documento e outra subcota.
        "cota: complementação do auxílio-moradia e passagem de missão oficial nunca negativas",
        """select count(*) from expenses x join legislative_bodies b on b.id = x.body_id and b.kind = 'camara_deputados'
           where x.amount_cents < 0 and (x.category ilike 'complementação do auxílio-moradia%' or x.category ilike 'passagem aérea - missão oficial%')""",
    ),
    (
        # BUG-020: chave por linha da fonte; o formato antigo (só ideDocumento) não pode voltar
        "cota da Câmara: toda linha com chave por linha da fonte (cotaAAAA: ou cotaapiAAAA:)",
        """select count(*) from expenses x join legislative_bodies b on b.id = x.body_id and b.kind = 'camara_deputados'
           where x.source_key !~ '^cota(api)?[0-9]{4}:'""",
    ),
    (
        # BUG-025 / D186: deputados estaduais. Os titulares eleitos da legislatura têm de fechar com as cadeiras da CF art. 27
        # (3x a bancada federal até 36; acima, +1 por deputado federal além de 12), e em exercício nunca passa das cadeiras.
        # Em exercício abaixo das cadeiras é esperado: suplente que assumiu não está em fonte aberta lida (ver D186).
        "assembleia: titulares eleitos da legislatura = cadeiras da CF art. 27, e em exercício <= cadeiras (por UF)",
        """with fed as (select pl.uf, count(*) n from mandates m join offices o on o.id = m.office_id and o.slug = 'deputado_federal'
                        join places pl on pl.id = m.place_id where m.status = 'em_exercicio' group by 1),
           cad as (select uf, case when n * 3 <= 36 then n * 3 else 36 + (n - 12) end as seats from fed where uf <> 'DF'),
           ini as (select max(m.started_on) d from mandates m join offices o on o.id = m.office_id and o.slug = 'deputado_estadual'
                   where m.role = 'titular' and m.started_on <= current_date and to_char(m.started_on, 'MM-DD') = '02-01'),
           leg as (select pl.uf,
                          count(distinct m.person_id) filter (where m.role = 'titular' and m.started_on = (select d from ini)) as tit,
                          count(*) filter (where m.status = 'em_exercicio' and m.started_on <= current_date and m.ends_on > current_date) as ex
                   from mandates m join offices o on o.id = m.office_id and o.slug = 'deputado_estadual' join places pl on pl.id = m.place_id
                   group by 1)
           select count(*) from cad c left join leg l using (uf) where l.tit is distinct from c.seats or coalesce(l.ex, 0) > c.seats""",
    ),
    (
        "UF: exatamente 1 governador titular em exercício (salvo exceção listada com motivo)",
        f"select count(*) from ({_GOVERNADORES_POR_UF}) x where x.n <> 1 and x.uf not in {_GOV_EXC}",
    ),
    (
        # BUG-031 / D203: contar linhas não basta (DF, RJ e RR passavam com quem já tinha saído). Cada UF: a pessoa em exercício
        # é a da lista conferida na fonte (GOVERNO_POR_UF), para governador e para vice; sem ninguém, o último mandato que deixou
        # o cargo explica a vaga (vacancy_note), e a UF sem governador tem de estar em GOVERNADOR_EXCECOES.
        "UF: governador e vice em exercício = lista conferida na fonte oficial (GOVERNO_POR_UF), e vaga com motivo",
        f"""with ref (uf, cargo, slug) as ({_GOV_VALUES}),
           ex as (select pl.uf, o.slug as cargo, string_agg(p.slug, ',' order by p.slug) as slugs
                  from mandates m join offices o on o.id = m.office_id join places pl on pl.id = m.place_id join people p on p.id = m.person_id
                  where pl.kind = 'uf' and o.slug in ('governador', 'vice_governador') and m.status = 'em_exercicio'
                    and m.started_on <= current_date and m.ends_on > current_date
                  group by 1, 2),
           ult as (select distinct on (pl.uf, o.slug) pl.uf, o.slug as cargo, m.vacancy_note
                   from mandates m join offices o on o.id = m.office_id join places pl on pl.id = m.place_id
                   where pl.kind = 'uf' and o.slug in ('governador', 'vice_governador') and m.status not in ('em_exercicio', 'eleito_aguardando_posse')
                   order by pl.uf, o.slug, m.started_on desc)
           select (select count(*) from ref r left join ex e using (uf, cargo) where e.slugs is distinct from r.slug)
                + (select count(*) from ref r left join ult u using (uf, cargo) where r.slug is null and u.vacancy_note is null)
                + (select count(*) from ref r where r.cargo = 'governador' and r.slug is null and r.uf not in {_GOV_EXC})
                + (select count(*) from (select distinct uf from ref) u where u.uf not in (select uf from places where kind = 'uf'))
                + abs((select count(*) from places where kind = 'uf') - (select count(distinct uf) from ref))""",
    ),
    (
        # BUG-031 / D203: quem renunciou, foi cassado ou encerrou não segue no cargo: mandato fechado acaba até hoje, e a mesma
        # pessoa não fica em exercício no mesmo cargo e lugar depois da própria saída
        "executivo: mandato com renúncia/cassação/encerramento termina até hoje e a pessoa não segue em exercício no mesmo cargo",
        """select (select count(*) from mandates m join offices o on o.id = m.office_id
                   where o.slug in ('presidente','vice_presidente','governador','vice_governador','prefeito','vice_prefeito')
                     and m.status in ('renunciou','cassado','encerrado') and m.ends_on > current_date)
                + (select count(*) from mandates a join mandates b on b.person_id = a.person_id and b.office_id = a.office_id and b.place_id = a.place_id
                   join offices o on o.id = a.office_id
                   where o.slug in ('governador','vice_governador') and a.status in ('renunciou','cassado')
                     and b.status = 'em_exercicio' and b.started_on >= a.ends_on and b.started_on <= current_date and b.ends_on > current_date)""",
    ),
    (
        "executivo: um titular em exercício por lugar e cargo",
        """select count(*) from (
             select m.office_id, m.place_id from mandates m join offices o on o.id = m.office_id
             where o.slug in ('presidente','governador','prefeito') and m.status = 'em_exercicio'
             group by 1, 2 having count(*) > 1) d""",
    ),
    (
        # D92 / BUG-014: a regressão de cassação "com recurso" tirou o prefeito de 7 cidades e nenhum check pegou
        "município: exatamente 1 prefeito titular em exercício (salvo exceção listada com motivo)",
        f"select count(*) from ({_PREFEITOS_POR_MUNICIPIO}) x where x.n <> 1 and x.ibge_code not in {_EXC}",
    ),
    (
        "mesma pessoa com dois mandatos sobrepostos no mesmo cargo (deveria ser impossível pela exclusão)",
        """select count(*) from mandates a join mandates b on b.person_id = a.person_id and b.office_id = a.office_id and b.id > a.id
           and daterange(a.started_on, a.ends_on, '[)') && daterange(b.started_on, b.ends_on, '[)')""",
    ),
    (
        "pessoa duplicada na mesma cadeira (nome parlamentar igual, TSE x casa)",
        """select count(*) from mandates ma join people a on a.id = ma.person_id
           join mandates mb on mb.office_id = ma.office_id and mb.place_id = ma.place_id and mb.started_on = ma.started_on and mb.person_id <> ma.person_id
           join people b on b.id = mb.person_id
           where ma.status_source = 'tse' and mb.status_source <> 'tse'
             and regexp_replace(f_unaccent(lower(a.display_name)), '[^a-z0-9]', '', 'g') = regexp_replace(f_unaccent(lower(b.display_name)), '[^a-z0-9]', '', 'g')""",
    ),
    (
        "voto sem evento nominal",
        "select count(*) from votes v join voting_events e on e.id = v.voting_event_id where not e.is_nominal",
    ),
    (
        "presença maior que o total",
        "select count(*) from person_period_stats where presence_present > presence_total",
    ),
    (
        # W3-B / D120: salário acumulado do Congresso cobre todo mês de mandato desde 2015 (DL 276/2014 em diante)
        "salário: todo mês de mandato federal (deputado/senador) desde 02/2015 tem subsídio publicado vigente",
        """select count(*) from mandates m join offices o on o.id = m.office_id
           cross join lateral generate_series(date_trunc('month', greatest(m.started_on, date '2015-02-01')),
                                              date_trunc('month', least(m.ends_on - 1, current_date)), interval '1 month') gs
           where o.slug in ('deputado_federal', 'senador') and m.status <> 'eleito_aguardando_posse'
             and not exists (select 1 from salaries s where s.office_id = m.office_id and s.place_id is null and not s.is_ceiling
                             and s.valid_from <= gs::date)""",
    ),
    (
        # D123: secreta vem da fonte (votacaoSecreta); secreta nunca tem voto individual gravado
        "senado: votação sem is_secret da fonte, ou secreta com voto individual",
        """select count(*) from voting_events e join legislative_bodies b on b.id = e.body_id and b.kind = 'senado'
           where e.is_secret is null or (e.is_secret and exists (select 1 from votes v where v.voting_event_id = e.id))""",
    ),
    (
        # D125: pauta só liga proposta da mesma casa
        "agenda: item de pauta ligado a proposta de outra casa",
        """select count(*) from agenda_items i join agenda_events a on a.id = i.agenda_event_id join proposals p on p.id = i.proposal_id
           where p.body_id <> a.body_id""",
    ),
    (
        # D132: sanção só aponta para pessoa com método e confiança registrados
        "sanções: vínculo com pessoa sem método de casamento",
        "select count(*) from sanctions where person_id is not null and (match_method is null or match_confidence is null)",
    ),
    (
        # catálogo D03: CGU (CEIS/CNEP) só vincula com órgão estadual/municipal (a UF do DTO é a do órgão) e todo não-vínculo tem motivo
        "sanções CGU: vínculo com órgão federal, ou não-vínculo sem motivo gravado",
        """select count(*) from sanctions where left(source, 4) = 'cgu_'
             and ((person_id is not null and lower(coalesce(body_sphere, '')) not in ('estadual', 'municipal'))
               or (person_id is null and match_note is null))""",
    ),
    (
        # catálogo D02 / D290: o Portal publica pago do ano acima do empenhado do ano quando há resto a pagar inscrito (Bancada do PR 2024,
        # 202471170016: empenhado 408 mil, pago 2,76 mi, inscrito 6,85 mi). Número da fonte, não erro de carga: a régua passa a ser
        # pago <= empenhado + resto inscrito. Acima disso o número não tem explicação na própria linha e o check quebra.
        "emendas: pago maior que empenhado mais resto a pagar inscrito",
        """select count(*) from amendments where paid_cents is not null and committed_cents is not null
             and paid_cents > committed_cents + coalesce(resto_inscrito_cents, 0)""",
    ),
    (
        # catálogo D02: emenda coletiva não tem autor individual; vínculo com pessoa só com método e confiança registrados
        "emendas: vínculo com pessoa sem método de casamento, ou emenda de bancada/comissão/relator ligada a uma pessoa",
        """select count(*) from amendments where person_id is not null
             and (match_method is null or match_confidence is null or kind in ('bancada', 'comissao', 'relator'))""",
    ),
    (
        # catálogo D11: a soma das origens de campanha é o total arrecadado do TSE (por construção; aqui, conferido no banco)
        "contas de campanha: soma das origens diferente do total arrecadado",
        """select count(*) from (select o.candidacy_id from campaign_finance_by_origin o join candidacies c on c.id = o.candidacy_id
                                 where c.raised_cents is not null group by o.candidacy_id, c.raised_cents
                                 having sum(o.amount_cents) <> c.raised_cents) x""",
    ),
    (
        # D128: vereador do SAPL casado só com pessoa que tem mandato de vereador naquele município.
        # D09: parlamentar de Assembleia com SAPL (casa = UF) casado só com deputado estadual da mesma UF.
        "SAPL: parlamentar casado com pessoa sem mandato do cargo certo na casa (vereador no município; deputado estadual na UF)",
        """select count(*) from sapl_parlamentares sp join sapl_houses h on h.id = sp.house_id join places hp on hp.id = h.place_id
           where sp.person_id is not null and (sp.match_status <> 'casado' or not exists (
             select 1 from mandates m join offices o on o.id = m.office_id join places mp on mp.id = m.place_id
             where m.person_id = sp.person_id
               and ((hp.kind = 'municipio' and o.slug = 'vereador' and m.place_id = h.place_id)
                 or (hp.kind = 'uf' and o.slug = 'deputado_estadual' and mp.uf = hp.uf))))""",
    ),
    (
        # D291: por família de dataset (sufixo de ano, mês ou período tirado). Ano/mês passado não é relido por desenho
        # (camara.votacoes.2019, agenda.senado.202501); cada um sozinho dava "vencido" para sempre (73 em 09/11/2026).
        # A família vence quando nem o carimbo mais novo dela está no prazo.
        # BUG-055: família de tarefa com cadência maior que 48 h (camara.equipe e parlamento.extras, semanais) vence na
        # cadência da própria tarefa + STAMP_FOLGA_H, tirada de schedule.TASKS (fonte única). As diárias seguem em 48 h.
        "stamp vencido: Câmara/Senado há mais de 48 h, TSE há mais de 60 dias (carimbo mais novo de cada família de dataset)",
        f"""select count(*) from (
             select s.slug, regexp_replace(ds.dataset, '\\.[0-9]{{4,8}}(-[0-9]{{8}})?$', '') as familia, max(ds.refreshed_at) as ultimo
               from dataset_stamps ds join sources s on s.id = ds.source_id
              where s.slug in ('camara', 'senado', 'tse')
                and ds.dataset not like '%.noturna%'  -- 2ª leitura só ter–sáb (D06): segunda de manhã já passa de 48 h
                and ds.dataset not like 'tse.fix%'    -- reparos pontuais, não são carga periódica
              group by 1, 2) f
           where (f.slug in ('camara','senado') and f.ultimo < now() - make_interval(hours => coalesce(
                    (select max(r.horas) from (values {_STAMP_REGUA_VALUES}) r(prefixo, horas)
                      where r.prefixo is not null and f.familia like r.prefixo || '%'), 48)))
              or (f.slug = 'tse' and f.ultimo < now() - interval '60 days')""",
    ),
    (
        "pauta: última leitura de cada Casa há mais de 24 h (o número da entrada estaria velho)",
        """select count(*) from (select distinct on (body_id) read_at from pauta_reads order by body_id, read_at desc) x
           where x.read_at < now() - interval '24 hours'""",
    ),
    (
        "pauta: regra vigente com tema que não existe em topics",
        """select count(*) from (select unnest(topic_slugs) s from pocket_rules order by version desc limit 1) r
           where not exists (select 1 from topics t where t.slug = r.s)""",
    ),
    # W3-A (Assembleias): o casamento com o TSE nunca põe dado de uma casa estadual no crachá de quem não tem mandato nela
    (
        "assembleia: todo vínculo de deputado estadual aponta para pessoa com mandato de deputado estadual/distrital na mesma UF",
        """select count(*) from person_external_ids e join sources s on s.id = e.source_id
           join legislative_bodies b on b.adapter = 'ale_custom' and b.open_data_url = s.url
           where not exists (select 1 from mandates m join offices o on o.id = m.office_id
                             where m.person_id = e.person_id and m.place_id = b.place_id and o.slug in ('deputado_estadual','deputado_distrital'))""",
    ),
    (
        "assembleia: um id da casa por pessoa e por tipo de id (ninguém casado com dois deputados da mesma Assembleia)",
        """select count(*) from (
             select e.person_id, e.source_id, split_part(e.external_id, ':', 1) from person_external_ids e
             join sources s on s.id = e.source_id join legislative_bodies b on b.adapter = 'ale_custom' and b.open_data_url = s.url
             group by 1, 2, 3 having count(*) > 1) d""",
    ),
    (
        "assembleia: autoria e gasto de Assembleia só em pessoa com mandato estadual/distrital naquela UF",
        """select (select count(*) from proposal_authors pa join proposals p on p.id = pa.proposal_id
                   join legislative_bodies b on b.id = p.body_id and b.kind in ('assembleia','camara_legislativa_df')
                   where not exists (select 1 from mandates m join offices o on o.id = m.office_id
                                     where m.person_id = pa.person_id and m.place_id = b.place_id and o.slug in ('deputado_estadual','deputado_distrital')))
                + (select count(*) from expenses x join legislative_bodies b on b.id = x.body_id and b.kind in ('assembleia','camara_legislativa_df')
                   where not exists (select 1 from mandates m join offices o on o.id = m.office_id
                                     where m.person_id = x.person_id and m.place_id = b.place_id and o.slug in ('deputado_estadual','deputado_distrital')))""",
    ),
    (
        "assembleia: deputado estadual de UF sem adaptador não tem número de propostas nem de gastos (\"—\", nunca 0)",
        """select count(*) from person_period_stats s
           where (s.proposals_principal is not null or s.expenses_cents is not null)
             and exists (select 1 from mandates m join offices o on o.id = m.office_id join legislative_bodies b on b.id = m.body_id
                         where m.person_id = s.person_id and o.slug in ('deputado_estadual','deputado_distrital') and b.adapter <> 'ale_custom')
             and not exists (select 1 from mandates m join legislative_bodies b on b.id = m.body_id
                             where m.person_id = s.person_id and b.adapter in ('camara_api','senado_api','ale_custom'))""",
    ),
    (
        # BUG-049 / D251: retotalização do TSE rebaixou eleitos e o loader criou os novos sem encerrar os antigos (Tapauá: 14 de 11)
        "vereador: em exercício por município <= cadeiras da CF art. 29, IV (exceções em VEREADOR_EXCECOES, com motivo)",
        f"select count(*) from ({VEREADORES_ACIMA_DO_TETO}) x",
    ),
]


def _alertas_referencia(conn: psycopg.Connection) -> list[dict]:
    """Referência vencida (valido_ate < hoje) em qualquer ref_*: abre alerta em adm_alertas_referencia, fecha o que foi reconferido.
    Não afeta o resultado do check (só o log). Grava por conexão própria (o check não comita a dele); falha ao gravar degrada para aviso."""
    union = " union all ".join(
        f"select '{t}' as tabela, {chave} as chave, {motivo} as motivo, url_evidencia, conferido_em, valido_ate from {t} where valido_ate < current_date"
        for t, chave, motivo in (
            ("ref_governo_uf", "uf", "'governo e vice da UF'"),
            ("ref_governador_excecao", "uf", "motivo"),
            ("ref_prefeito_excecao", "ibge_code", "motivo"),
            ("ref_presidente_tse", "ano::text || '/' || turno::text", "'totais do TSE (presidente)'"),
            ("ref_cota_deputado", "deputado_id || '/' || ano::text", "'cota parlamentar da amostra'"),
            ("ref_vereador_faixa", "populacao_ate::text", "'faixa de cadeiras de vereador (CF art. 29)'"),
            ("ref_vereador_excecao", "ibge_code", "motivo"),
        )
    )
    vencidas = list(conn.execute(f"select * from ({union}) v order by tabela, chave"))
    try:
        from .. import db

        w = db.connect()
        try:
            w.execute("set lock_timeout = '5s'")  # não trava o check por causa de um lock alheio: estourou, vira aviso
            w.execute("set statement_timeout = '30s'")
            w.execute("create temp table _venc (tabela text, chave text, motivo text, url_evidencia text, conferido_em date, valido_ate date) on commit drop")
            with w.cursor() as cur:
                cur.executemany("insert into _venc values (%s, %s, %s, %s, %s, %s)",
                                [(r["tabela"], r["chave"], r["motivo"], r["url_evidencia"], r["conferido_em"], r["valido_ate"]) for r in vencidas])
            w.execute("""insert into adm_alertas_referencia (tabela, chave, motivo, url_evidencia, conferido_em, valido_ate)
                         select tabela, chave, motivo, url_evidencia, conferido_em, valido_ate from _venc
                         on conflict (tabela, chave) where resolvido_em is null do nothing""")
            w.execute("""update adm_alertas_referencia a set resolvido_em = now()
                         where a.resolvido_em is null and not exists (select 1 from _venc v where v.tabela = a.tabela and v.chave = a.chave)""")
            w.commit()
        finally:
            w.close()
    except (Exception, SystemExit) as e:
        log.warning("referência vencida: não consegui gravar adm_alertas_referencia (%s: %s)", type(e).__name__, e)
    return vencidas


def run_checks(conn: psycopg.Connection) -> int:
    failed = 0
    for name, q in CHECKS:
        n = list(conn.execute(q).fetchone().values())[0]
        if n:
            failed += 1
            log.error("FALHOU: %s (%s)", name, n)
        else:
            log.info("ok: %s", name)
    stale = [r["ibge_code"] for r in conn.execute(f"select ibge_code from ({_PREFEITOS_POR_MUNICIPIO}) x where x.n = 1 and x.ibge_code in {_EXC}")]
    if stale:
        log.warning("exceção vencida (o município já tem prefeito; tirar de PREFEITO_EXCECOES): %s", ", ".join(sorted(stale)))
    log.info("prefeito: %d município(s) em exceção listada (PREFEITO_EXCECOES, com motivo)", conn.execute("select count(*) n from ref_prefeito_excecao").fetchone()["n"])
    faixas = [(r["populacao_ate"], r["cadeiras"]) for r in conn.execute("select populacao_ate, cadeiras from ref_vereador_faixa order by populacao_ate")]
    sobra = [r["ibge_code"] for r in conn.execute(
        """select pl.ibge_code, pl.population, (select count(*) from mandates m join offices o on o.id = m.office_id and o.slug = 'vereador'
                  where m.place_id = pl.id and m.status = 'em_exercicio' and m.started_on <= current_date and m.ends_on > current_date) n
           from places pl where pl.kind = 'municipio' and pl.ibge_code in (select ibge_code from ref_vereador_excecao)""")
             if r["population"] is not None and r["n"] <= vereador_seats(r["population"], faixas)]
    if sobra:
        log.warning("exceção de vereador vencida (o município já cabe no teto pela população; tirar de VEREADOR_EXCECOES): %s", ", ".join(sorted(sobra)))
    venc = _alertas_referencia(conn)
    if venc:
        log.warning("referência vencida (valido_ate < hoje; alerta em adm_alertas_referencia): %s",
                    "; ".join(f"{r['tabela']}:{r['chave']} (até {r['valido_ate']})" for r in venc[:20]) + (f" e mais {len(venc) - 20}" if len(venc) > 20 else ""))
    failed += run_identity_checks(conn)
    if failed:
        log.error("%d invariante(s) quebrada(s)", failed)
    return failed
