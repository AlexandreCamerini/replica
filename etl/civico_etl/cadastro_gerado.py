"""GERADO por `python -m civico_etl.cadastro gerar` a partir de etl/cadastro/*.toml. NÃO EDITE: edite o cadastro e gere de novo.

test_cadastro*.py falha se este arquivo divergir do cadastro. `schedule.py` ainda tem cópias próprias de MAX_AGE_H e SOURCE_ENV (arquivo da F1);
a troca por `from .cadastro_gerado import MAX_AGE_H, SOURCE_ENV` é a pendência registrada em replica/prompts/evidencias/coletor-v2/f2.md.
"""

SOURCES = [
    ("tse", "TSE · Dados Abertos", "https://dadosabertos.tse.jus.br/", "ODbL / Lei 12.527"),
    ("tse-titulo", "TSE · título de eleitor (chave interna de identidade)", "https://dadosabertos.tse.jus.br/", None),
    ("camara", "Câmara dos Deputados · Dados Abertos", "https://dadosabertos.camara.leg.br/", "CC0"),
    ("senado", "Senado Federal · Dados Abertos", "https://www12.senado.leg.br/dados-abertos", "Lei 12.527"),
    ("ibge", "IBGE · API de Localidades", "https://servicodados.ibge.gov.br/api/docs/localidades", "CC BY 4.0"),
    ("norma", "Norma publicada (DOU)", "https://www.in.gov.br/", None),
    ("tcu", "TCU · Dados abertos (inabilitados para função pública)", "https://sites.tcu.gov.br/dados-abertos/inidoneos-irregulares/", None),
    ("transparencia", "Portal da Transparência · API de dados (emendas parlamentares)", "https://portaldatransparencia.gov.br/api-de-dados", "Decreto 8.777/2016"),
    ("cgu", "CGU · CEIS e CNEP (Portal da Transparência)", "https://portaldatransparencia.gov.br/sancoes", "Decreto 8.777/2016"),
    ("sapl", "SAPL das Câmaras Municipais (Interlegis/Senado Federal)", "https://www12.senado.leg.br/interlegis/produtos/sapl", None),
    ("constituicao", "Constituição Federal: art. 27 §2º (deputado estadual), art. 32 §3º (distrital), art. 29 VI (vereador)", "https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm", None),
]

# normas que fundamentam os subsídios (grupo norma_salarial): também linhas de `sources`
SALARY_NORMS = [
    ("dl-276-2014", "Decreto Legislativo nº 276/2014 (subsídio dos membros do Congresso Nacional)", "https://www2.camara.leg.br/legin/fed/decleg/2014/decretolegislativo-276-18-dezembro-2014-779806-publicacaooriginal-145682-pl.html", None),
    ("dl-277-2014", "Decreto Legislativo nº 277/2014 (subsídio de Presidente, Vice-Presidente e Ministros)", "https://www2.camara.leg.br/legin/fed/decleg/2014/decretolegislativo-277-18-dezembro-2014-779807-publicacaooriginal-145683-pl.html", None),
    ("dl-172-2022", "Decreto Legislativo nº 172/2022 (subsídios federais escalonados 2023–2025)", "https://www2.camara.leg.br/legin/fed/decleg/2022/decretolegislativo-172-21-dezembro-2022-793529-publicacaooriginal-166604-pl.html", None),
]

# prazo do site por fonte, em horas (fonte publicada = com sla_horas)
MAX_AGE_H = {
    "camara": 36,
    "senado": 36,
    "tse": 1440,
    "ibge": 9600,
    "alesp": 192,
    "sapl": 192,
    "sapl-ale": 192,
    "tcu": 840,
    "alemg": 192,
    "ibge-sidra": 2880,
    "bcb-sgs": 2880,
    "receita-federal": 1440,
    "transparencia": 336,
    "cgu": 336,
}

# cadência da agenda por fonte, em horas (everyHours do site)
EVERY_H = {
    "camara": 20,
    "senado": 20,
    "tse": 168,
    "ibge": 8760,
    "alesp": 144,
    "sapl": 20,
    "sapl-ale": 20,
    "tcu": 672,
    "alemg": 144,
    "ibge-sidra": 1920,
    "bcb-sgs": 1920,
    "receita-federal": 672,
    "transparencia": 168,
    "cgu": 168,
}

# fonte -> variável de ambiente sem a qual a carga não roda (só o nome)
SOURCE_ENV = {
    "transparencia": "TRANSPARENCIA_API_KEY",
    "cgu": "TRANSPARENCIA_API_KEY",
}

# id do coletor -> nome legível
ROTULOS_COLETOR = {
    "camara.equipe": "Câmara · equipe de gabinete",
    "sapl.camaras": "Câmaras Municipais (SAPL)",
    "camara.diario": "Câmara · carga diária",
    "camara.noturna": "Câmara · conferência noturna",
    "tse.candidatos": "TSE · candidaturas e eleitos",
    "tse.votos": "TSE · votos por município",
    "tse.contas": "TSE · contas de campanha",
    "sancoes.tcu": "TCU · inabilitados",
    "sancoes.cgu": "CGU · sanções (CEIS e CNEP)",
    "transparencia.emendas": "Portal da Transparência · emendas",
    "ale.custom": "Assembleias · SP e MG (adaptador próprio)",
    "sapl.assembleias": "Assembleias (SAPL)",
    "senado.diario": "Senado · carga diária",
    "senado.noturna": "Senado · conferência noturna",
    "senado.secretas": "Senado · votações secretas",
    "agenda.congresso": "Congresso · agenda",
    "pauta": "Congresso · pauta",
    "parlamento.extras": "Parlamento · contatos, comissões e discursos",
    "camara.presenca": "Câmara · presença em sessão",
    "ibge.places": "IBGE · territórios",
    "ibge.populacao": "IBGE · população",
    "ibge.malhas": "IBGE · malhas",
    "governos.indicadores": "Indicadores de governo (SIDRA e BCB)",
    "receita.arrecadacao": "Receita Federal · arrecadação",
}
