// GERADO por `python -m civico_etl.dicionario gerar` a partir de etl/cadastro/dicionario/*.toml. NÃO EDITE: edite o dicionário e gere de novo.
// Dado puro, sem lógica. test_dicionario.py falha se este arquivo divergir do dicionário.

export type TipoNegocio = "identificador" | "referencia" | "identificador_externo" | "categoria" | "nome" | "texto" | "codigo" | "url" | "documento" | "contato" | "data" | "instante" | "ano" | "moeda" | "contagem" | "percentual" | "medida" | "indicador" | "estrutura" | "hash" | "ordem" | "geografia";
export type Unidade = "centavos_brl" | "reais_brl" | "contagem" | "votos" | "habitantes" | "percentual_0_100" | "fracao_0_1" | "dias" | "segundos" | "variavel";

export interface ColunaDicionario {
  nome: string;
  tipo: TipoNegocio;
  dominio: string[] | null;
  unidade: Unidade | null;
  nulavel: boolean;
  regra: string;
  sensivel: boolean;
}

export interface TabelaDicionario {
  tabela: string;
  objeto: "tabela" | "visao";
  descricao: string;
  colunas: ColunaDicionario[];
}

export const DICIONARIO: TabelaDicionario[] = [
  {
    "tabela": "activity_events",
    "objeto": "tabela",
    "descricao": "Linha do feed de atividade de uma pessoa: um fato público (voto, proposta, lei, gasto, discurso, mandato, patrimônio ou partido). Escritor previsto: derive.stats, ainda não implementado.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Sequencial da linha do feed (identity).",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Pessoa dona do fato (people.id); apagada em cascata junto com a pessoa.",
        "sensivel": false
      },
      {
        "nome": "kind",
        "tipo": "categoria",
        "dominio": [
          "discurso",
          "gasto",
          "lei",
          "mandato",
          "partido",
          "patrimonio",
          "proposta",
          "voto"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo do fato (voto, proposta, lei, gasto, discurso, mandato, patrimonio ou partido), conjunto fechado pelo check constraint.",
        "sensivel": false
      },
      {
        "nome": "occurred_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento do fato na fonte (votação, apresentação, publicação ou lançamento); ordena o feed junto com person_id.",
        "sensivel": false
      },
      {
        "nome": "title",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Rótulo curto do fato para exibir no feed.",
        "sensivel": false
      },
      {
        "nome": "ref_table",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome da tabela de origem do fato; com ref_id localiza o registro que o originou.",
        "sensivel": false
      },
      {
        "nome": "ref_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave do registro de origem dentro de ref_table, em texto para aceitar qualquer tipo de chave.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi gravada pela primeira vez no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco; atualizado por trigger a cada UPDATE.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "agenda_events",
    "objeto": "tabela",
    "descricao": "Evento da agenda do plenário (sessão ou pauta marcada) de Câmara, Senado ou sessão do Congresso, lido das fontes oficiais e ligado à sessão realizada quando o código bate.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da linha, gerada pelo banco (identidade sequencial).",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa legislativa que publica o evento (legislative_bodies.id), conforme a fonte indicada em house.",
        "sensivel": false
      },
      {
        "nome": "house",
        "tipo": "categoria",
        "dominio": [
          "camara",
          "congresso",
          "senado"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Origem do evento: Câmara (API de eventos, órgão 180), Senado (agenda de plenário) ou congresso (sessão do CN listada pelo Senado).",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Código do evento na fonte: id do evento na Câmara ou CodigoSessao no Senado. Par com house é único.",
        "sensivel": false
      },
      {
        "nome": "session_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sessão realizada (sessions.id) ligada quando o código da fonte bate com sessions.source_key; nulo enquanto não houver sessão correspondente.",
        "sensivel": false
      },
      {
        "nome": "starts_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Início do evento, convertido para instante a partir do horário de Brasília publicado pela fonte.",
        "sensivel": false
      },
      {
        "nome": "kind",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo do evento como a fonte escreve (ex.: Sessão Deliberativa Ordinária), sem normalização.",
        "sensivel": false
      },
      {
        "nome": "title",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Título do evento como publicado pela fonte; nulo quando a fonte não traz título.",
        "sensivel": false
      },
      {
        "nome": "status",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Situação como a fonte escreve (Convocada, Encerrada, Sessão não realizada...), sem normalização.",
        "sensivel": false
      },
      {
        "nome": "location",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Local do evento como publicado pela fonte (plenário, comissão ou sala); nulo quando a fonte não informa.",
        "sensivel": false
      },
      {
        "nome": "official_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Página oficial do evento na Câmara ou no Senado; nulo quando a fonte não publica página.",
        "sensivel": false
      },
      {
        "nome": "source_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Endereço do dado de origem consultado pelo ETL para gravar esta linha.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi criada no banco (default now()).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha, mantido pelo trigger set_updated_at.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "agenda_items",
    "objeto": "tabela",
    "descricao": "Item de pauta de um evento da agenda (sessão ou reunião da Câmara ou do Senado), na ordem em que a fonte o publica.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria do item, gerada pelo banco (identidade).",
        "sensivel": false
      },
      {
        "nome": "agenda_event_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Evento da agenda a que o item pertence; apagado junto com o evento.",
        "sensivel": false
      },
      {
        "nome": "position",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Posição do item dentro do evento, na ordem da pauta publicada pela fonte; única por evento.",
        "sensivel": false
      },
      {
        "nome": "proposal_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Proposição ligada ao item; preenchida só quando a matéria já existe em proposals, senão nulo.",
        "sensivel": false
      },
      {
        "nome": "proposal_type",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Tipo da proposição (PL, PEC, PLP, REQ etc.) lido da fonte; com número e ano identifica a matéria.",
        "sensivel": false
      },
      {
        "nome": "proposal_number",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Número da proposição na casa de origem, dentro do tipo e do ano.",
        "sensivel": false
      },
      {
        "nome": "proposal_year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Ano da proposição na casa de origem.",
        "sensivel": false
      },
      {
        "nome": "source_proposal_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Código da matéria na fonte: id da proposição na Câmara ou CodigoMateria no Senado.",
        "sensivel": false
      },
      {
        "nome": "title",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificação do item como a fonte escreve, por exemplo PL 3099/2019.",
        "sensivel": false
      },
      {
        "nome": "summary",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Ementa da matéria, como a fonte a publica.",
        "sensivel": false
      },
      {
        "nome": "topic",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Câmara: tópico da pauta. Senado: tipo de pauta (Ordem do Dia, Extrapauta). Como a fonte escreve.",
        "sensivel": false
      },
      {
        "nome": "regime",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Câmara: regime de tramitação. Senado: tipo de apreciação. Como a fonte escreve.",
        "sensivel": false
      },
      {
        "nome": "rapporteur",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Relator ou relatora do item, conforme a pauta publicada pela fonte.",
        "sensivel": false
      },
      {
        "nome": "outcome_text",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Situação do item como a fonte escreve, sem normalizar.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha; atualizada por trigger a cada UPDATE.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "amendments",
    "objeto": "tabela",
    "descricao": "Emenda parlamentar (individual, de bancada, de comissão ou de relator) por ano, com estágios de gasto; vem do Portal da Transparência (API de emendas), a partir de 2023.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da linha (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Autor individual vinculado a people. Nulo em emenda de bancada, comissão ou relator, e quando o nome não casa com um único parlamentar (ver match_note).",
        "sensivel": false
      },
      {
        "nome": "author_label",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome do autor como a fonte escreve (nomeAutor do Portal da Transparência), sem tratamento; é o rótulo exibido quando person_id é nulo.",
        "sensivel": false
      },
      {
        "nome": "year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ano de exercício da emenda (campo ano da API do Portal da Transparência; a carga começa em 2023).",
        "sensivel": false
      },
      {
        "nome": "kind",
        "tipo": "categoria",
        "dominio": [
          "bancada",
          "comissao",
          "individual",
          "individual_pix",
          "outro",
          "relator"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo da emenda, mapeado por palavra-chave do tipoEmenda da fonte (relator, bancada, comissao, individual, individual_pix); o resto vira outro. Mapeamento não validado contra a fonte.",
        "sensivel": false
      },
      {
        "nome": "area",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Função orçamentária da despesa (campo funcao da API do Portal da Transparência); nula quando a fonte não traz função.",
        "sensivel": false
      },
      {
        "nome": "budget_action",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Gravada com a subfunção da fonte, o mesmo valor de subfunction; a 0001 previa ação orçamentária, que a API não publica. Duplicação a corrigir.",
        "sensivel": false
      },
      {
        "nome": "beneficiary_place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Município beneficiário (places), casado por nome e UF de localidadeDoGasto com um único município do IBGE; nulo quando não é inequívoco (place_note diz o motivo).",
        "sensivel": false
      },
      {
        "nome": "beneficiary_kind",
        "tipo": "categoria",
        "dominio": [
          "entidade",
          "governo_estadual",
          "hospital",
          "outro",
          "prefeitura"
        ],
        "unidade": null,
        "nulavel": true,
        "regra": "Tipo do beneficiário. A carga atual não grava esta coluna (fora de COLS em transparencia_emendas.py), então fica sempre nula.",
        "sensivel": false
      },
      {
        "nome": "committed_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Valor empenhado em centavos de real (valorEmpenhado da API). Nulo quando a fonte não publica; nunca zero por falta de dado.",
        "sensivel": false
      },
      {
        "nome": "paid_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Valor pago no ano da emenda, em centavos de real (valorPago da API; nunca valorRestoPago). Nulo quando a fonte não publica.",
        "sensivel": false
      },
      {
        "nome": "currency",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Código da moeda da linha. A carga grava sempre BRL.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave de deduplicação da carga, montada com o código da emenda e localidade, função e subfunção como a fonte escreve (prefixo tr:). Idempotente entre rodadas.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi inserida no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha pela carga.",
        "sensivel": false
      },
      {
        "nome": "liquidated_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Valor liquidado no ano da emenda, em centavos de real (valorLiquidado da API). Nulo quando a fonte não publica.",
        "sensivel": false
      },
      {
        "nome": "resto_inscrito_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Restos a pagar inscritos, em centavos de real (valorRestoInscrito da API). Nulo quando a fonte não publica.",
        "sensivel": false
      },
      {
        "nome": "resto_cancelado_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Restos a pagar cancelados, em centavos de real (valorRestoCancelado da API). Nulo quando a fonte não publica.",
        "sensivel": false
      },
      {
        "nome": "resto_pago_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Restos a pagar pagos, em centavos de real (valorRestoPago da API). Fica fora de paid_cents, que é só do ano da emenda.",
        "sensivel": false
      },
      {
        "nome": "api_code",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Código da emenda na fonte (codigoEmenda do Portal da Transparência).",
        "sensivel": false
      },
      {
        "nome": "number",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Número da emenda como a fonte publica (numeroEmenda do Portal da Transparência).",
        "sensivel": false
      },
      {
        "nome": "kind_label",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Tipo da emenda como a fonte escreve (tipoEmenda), antes do mapeamento feito em kind.",
        "sensivel": false
      },
      {
        "nome": "subfunction",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Subfunção orçamentária da despesa (campo subfuncao da API do Portal da Transparência).",
        "sensivel": false
      },
      {
        "nome": "locality_label",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Localidade do gasto como a fonte escreve (localidadeDoGasto), no formato NOME - UF; o texto é guardado como veio.",
        "sensivel": false
      },
      {
        "nome": "beneficiary_uf",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "UF do beneficiário, extraída de localidadeDoGasto; nula quando a localidade não tem UF.",
        "sensivel": false
      },
      {
        "nome": "place_note",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Motivo de não haver município vinculado (nacional, estadual, multimunicipal, nome ambíguo ou fora do IBGE); nulo quando beneficiary_place_id está preenchido.",
        "sensivel": false
      },
      {
        "nome": "match_method",
        "tipo": "categoria",
        "dominio": [
          "nome_parlamentar_mandato"
        ],
        "unidade": null,
        "nulavel": true,
        "regra": "Método do vínculo com person_id: nome parlamentar igual, único no banco, com mandato federal no ano e UF do autor compatível.",
        "sensivel": false
      },
      {
        "nome": "match_confidence",
        "tipo": "percentual",
        "dominio": null,
        "unidade": "fracao_0_1",
        "nulavel": true,
        "regra": "Confiança do vínculo com a pessoa, de 0 a 1. Só há vínculo com confiança de pelo menos 0,9 (D132); abaixo disso person_id fica nulo.",
        "sensivel": false
      },
      {
        "nome": "match_note",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Motivo do vínculo ou do não vínculo com a pessoa, sempre preenchido pela carga.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "answer_drafts",
    "objeto": "tabela",
    "descricao": "Rascunho de resposta da IA sobre uma proposta, com trechos e páginas do inteiro teor; só vai ao público o que foi aprovado por pessoa ou por agentes.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria do rascunho. Cada linha é uma versão do texto da IA sobre a proposta; publicar não copia a linha, só muda o status.",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa legislativa da proposta (legislative_bodies). Com tipo, número e ano identifica a proposta; só pode haver uma versão publicada por proposta.",
        "sensivel": false
      },
      {
        "nome": "prop_type",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Sigla do tipo da proposição como consta no inteiro teor (ex.: PL, PEC). Compõe a identificação da proposta junto com número e ano.",
        "sensivel": false
      },
      {
        "nome": "prop_number",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Número da proposição na casa, conforme o inteiro teor publicado pela Câmara.",
        "sensivel": false
      },
      {
        "nome": "prop_year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ano de apresentação da proposição, conforme o inteiro teor publicado pela Câmara.",
        "sensivel": false
      },
      {
        "nome": "source_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Endereço do PDF do inteiro teor que o modelo leu para gerar o rascunho; prova de onde saiu o texto.",
        "sensivel": false
      },
      {
        "nome": "answers",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Respostas por campo em JSON: diz, frase, trecho e pagina, e direcao nos campos de dinheiro. Os trechos são conferidos contra o PDF pela validação automática.",
        "sensivel": false
      },
      {
        "nome": "status",
        "tipo": "categoria",
        "dominio": [
          "barrado",
          "publicado",
          "rascunho",
          "reprovado",
          "retirado",
          "substituido"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Estado do rascunho. Só publicado, substituido e retirado aparecem ao público; as transições são fixadas pelo trigger da migração 0130.",
        "sensivel": false
      },
      {
        "nome": "reviewed_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Momento da decisão de publicar ou reprovar, por pessoa (revisar) ou por agentes (verificar). Obrigatório quando o status é publicado (check da migração 0080).",
        "sensivel": false
      },
      {
        "nome": "replaces_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Rascunho publicado que esta linha corrige e substitui. Exige correction_note preenchido (check da migração 0080).",
        "sensivel": false
      },
      {
        "nome": "correction_note",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Motivo público da correção, exibido na página de correções. Obrigatório quando replaces_id está preenchido.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que o job de rascunho gravou a linha (etl/civico_etl/jobs/rascunho.py).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha; atualizada por trigger set_updated_at a cada UPDATE.",
        "sensivel": false
      },
      {
        "nome": "verified_by",
        "tipo": "categoria",
        "dominio": [
          "agentes",
          "pessoa"
        ],
        "unidade": null,
        "nulavel": true,
        "regra": "Quem conferiu: agentes (comando verificar, com relatório) ou pessoa (comando revisar). Obrigatório para publicado, substituido e retirado.",
        "sensivel": false
      },
      {
        "nome": "withdrawn_note",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Motivo público da retirada do ar. Gravado só junto com o status retirado e não muda depois (trigger). Obrigatório para retirado.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "asset_declarations",
    "objeto": "tabela",
    "descricao": "Total de bens declarados por uma candidatura no registro do TSE: uma declaração por candidatura, com o ano da eleição.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da linha, gerada pelo banco (uuid).",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Pessoa do cadastro (people.id) dona dos bens declarados na candidatura.",
        "sensivel": false
      },
      {
        "nome": "candidacy_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Candidatura (candidacies.id) à qual a declaração pertence; única por candidatura, a partir do arquivo de bens do TSE.",
        "sensivel": false
      },
      {
        "nome": "year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ano da eleição da declaração, conforme o arquivo de bens candidatos do TSE (bem_candidato).",
        "sensivel": false
      },
      {
        "nome": "total_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": false,
        "regra": "Soma dos bens declarados na candidatura, em centavos de real, como informado no registro do TSE.",
        "sensivel": false
      },
      {
        "nome": "currency",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Código da moeda (ISO 4217); BRL em todas as cargas, por padrão da tabela.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi criada no banco (default now()).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha, mantido pelo trigger set_updated_at.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "asset_items",
    "objeto": "tabela",
    "descricao": "Bem individual de uma declaração de patrimônio (asset_declarations), com o valor declarado. Sem escritor no repositório: a carga ainda não existe no ETL.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria do bem declarado.",
        "sensivel": false
      },
      {
        "nome": "declaration_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Declaração de patrimônio a que o bem pertence (asset_declarations). Apagado junto com a declaração (cascata).",
        "sensivel": false
      },
      {
        "nome": "kind",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Classe do bem como vem da declaração. Não há lista fechada no banco nem escritor no repositório: os valores não estão verificados.",
        "sensivel": false
      },
      {
        "nome": "description",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Descrição livre do bem, como declarada ao TSE e sem tratamento. Nula quando a fonte não traz texto.",
        "sensivel": false
      },
      {
        "nome": "value_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": false,
        "regra": "Valor do bem em centavos de real, como informado na declaração (valor declarado, não cotação atual).",
        "sensivel": false
      },
      {
        "nome": "currency",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Moeda ISO 4217 do valor; BRL por padrão.",
        "sensivel": false
      },
      {
        "nome": "position",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Posição do bem dentro da declaração; única por declaração (unique com declaration_id).",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "attendance",
    "objeto": "tabela",
    "descricao": "Presença de cada parlamentar em cada sessão, vinda da Câmara e do Senado; uma linha por par sessão e pessoa.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave sequencial gerada pelo banco (identity); não existe na fonte.",
        "sensivel": false
      },
      {
        "nome": "session_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Sessão de sessions a que a presença se refere; apagada em cascata quando a sessão sai.",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Parlamentar de people; o par (session_id, person_id) é único.",
        "sensivel": false
      },
      {
        "nome": "status",
        "tipo": "categoria",
        "dominio": [
          "ausencia_justificada",
          "ausente",
          "fora_do_exercicio",
          "presente"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Situação na sessão segundo a fonte: presente, ausente, ausência justificada ou fora do exercício do mandato.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que o ETL gravou a linha pela primeira vez.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última gravação pelo ETL, por exemplo quando a carga corrige o status.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "bloc_members",
    "objeto": "tabela",
    "descricao": "Partido que integra um bloco parlamentar usado como ator de orientação de votação; a carga atual não grava esta tabela (sem gravador no ETL).",
    "colunas": [
      {
        "nome": "actor_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ator de orientação (orientation_actors) do tipo bloco, que a Câmara publica em votações. Sem gravador no ETL atual: a composição não é carregada.",
        "sensivel": false
      },
      {
        "nome": "party_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Partido (parties) que integra o bloco indicado por actor_id.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi inserida no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "campaign_finance_by_origin",
    "objeto": "tabela",
    "descricao": "Receita de campanha de cada candidatura somada por origem (sete categorias fechadas); a soma das origens é o total arrecadado. Vem da prestação de contas do TSE.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave sequencial da linha (identity), sem significado externo.",
        "sensivel": false
      },
      {
        "nome": "candidacy_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Candidatura (candidacies.id) cuja receita foi somada; apagada em cascata com ela.",
        "sensivel": false
      },
      {
        "nome": "origin",
        "tipo": "categoria",
        "dominio": [
          "fefc",
          "financiamento_coletivo",
          "fundo_partidario",
          "outros",
          "partido",
          "pessoa_fisica",
          "recursos_proprios"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Origem da receita, uma das sete categorias do catálogo D11, pela função bucket_receita (tse_votos_contas.py). Fundo público vence a origem; o não reconhecido vira outros.",
        "sensivel": false
      },
      {
        "nome": "amount_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": false,
        "regra": "Soma em centavos das receitas desta origem na prestação de contas do TSE (VR_RECEITA), sem nome de doador.",
        "sensivel": false
      },
      {
        "nome": "lines",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": false,
        "regra": "Quantidade de linhas de receita da prestação de contas do TSE que compõem a origem.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave no formato tse:ANO:SQ:origem, única; a leitura de um ano apaga as linhas tse:ANO: que não reaparecem.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da primeira gravação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha (trigger set_updated_at).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "campaign_finance_donors",
    "objeto": "tabela",
    "descricao": "Receita de campanha de partido ou pessoa jurídica para uma candidatura, por origem (TSE, prestação de contas). Pessoa física nunca entra nesta tabela.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Sequencial da linha (identity).",
        "sensivel": false
      },
      {
        "nome": "candidacy_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Candidatura que recebeu a receita (candidacies.id); apagada em cascata com a candidatura.",
        "sensivel": false
      },
      {
        "nome": "origin",
        "tipo": "categoria",
        "dominio": [
          "fefc",
          "fundo_partidario",
          "outros",
          "partido"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Origem da receita pela classificação do TSE: partido, fefc, fundo_partidario ou outros. Fundo público prevalece sobre a origem declarada.",
        "sensivel": false
      },
      {
        "nome": "donor_kind",
        "tipo": "categoria",
        "dominio": [
          "partido",
          "pessoa_juridica"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo do doador: partido político ou pessoa jurídica (CNPJ). Pessoa física não entra nesta tabela.",
        "sensivel": false
      },
      {
        "nome": "donor_name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome do doador como a prestação de contas traz; se o mesmo CNPJ tem grafias diferentes, vale a de maior valor.",
        "sensivel": false
      },
      {
        "nome": "donor_doc",
        "tipo": "documento",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "CNPJ do doador (14 dígitos, check constraint); nulo quando o doador não tem documento. Nunca CPF.",
        "sensivel": false
      },
      {
        "nome": "amount_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": false,
        "regra": "Soma em centavos das receitas do doador nesta candidatura e origem (VR_RECEITA da prestação de contas do TSE).",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave de idempotência tse:ANO:prestador:origem:tipo:identificador do doador; única no banco.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi gravada pela primeira vez no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco; atualizado por trigger a cada UPDATE.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "campaign_finance_entries",
    "objeto": "tabela",
    "descricao": "Lançamento agregado de receita ou despesa de campanha de uma candidatura, por categoria oficial, lido da prestação de contas do TSE.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da linha, gerada pelo banco (identidade sequencial).",
        "sensivel": false
      },
      {
        "nome": "candidacy_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Candidatura (candidacies.id) que recebeu ou gastou o valor, conforme a prestação de contas do TSE.",
        "sensivel": false
      },
      {
        "nome": "direction",
        "tipo": "categoria",
        "dominio": [
          "despesa",
          "receita"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Sentido do lançamento na prestação de contas do TSE: receita (arrecadação) ou despesa (gasto pago).",
        "sensivel": false
      },
      {
        "nome": "category",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Categoria oficial do lançamento como o TSE publica (origem da receita, como fundo partidário ou FEFC, ou tipo de despesa).",
        "sensivel": false
      },
      {
        "nome": "counterpart_name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Nome da contraparte (doador ou fornecedor). Hoje nulo na carga agregada; doadores nomeados ficam em campaign_finance_donors.",
        "sensivel": false
      },
      {
        "nome": "counterpart_doc",
        "tipo": "documento",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Documento da contraparte (a 0001 prevê CNPJ ou CPF mascarado); hoje a carga agregada grava nulo e nenhum check impede CPF: exposição em aberto se um escritor futuro o gravar.",
        "sensivel": false
      },
      {
        "nome": "amount_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": false,
        "regra": "Valor do lançamento em centavos de real, somado a partir das receitas ou despesas pagas da prestação de contas do TSE.",
        "sensivel": false
      },
      {
        "nome": "currency",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Código da moeda (ISO 4217); BRL em todas as cargas, por padrão da tabela.",
        "sensivel": false
      },
      {
        "nome": "occurred_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data do lançamento quando a fonte publica; nula nas entradas agregadas por categoria.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave de deduplicação da carga (tse:ano:candidatura:sentido:categoria); única por lançamento.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi criada no banco (default now()).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha, mantido pelo trigger set_updated_at.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "candidacies",
    "objeto": "tabela",
    "descricao": "Candidatura de uma pessoa a um cargo em uma eleição, com resultado e totais de votos e de dinheiro de campanha, a partir dos arquivos do TSE.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador interno da candidatura (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "contest_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Disputa (cargo e circunscrição) da candidatura; com election_id, aponta para contests e garante a eleição correta.",
        "sensivel": false
      },
      {
        "nome": "election_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Eleição da candidatura; desnormalizada para garantir uma candidatura por pessoa por eleição (unique person_id, election_id).",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Pessoa candidata (people); pode mudar por correção de identidade feita pelo ETL.",
        "sensivel": false
      },
      {
        "nome": "party_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Partido pelo qual concorre, conforme o registro do TSE; nulo quando a fonte não informa partido.",
        "sensivel": false
      },
      {
        "nome": "tse_sequencial",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "SQ_CANDIDATO do TSE (consulta_cand); com contest_id forma a chave natural da candidatura.",
        "sensivel": false
      },
      {
        "nome": "ballot_name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome de urna do candidato, como aparece na urna (NM_URNA_CANDIDATO do TSE).",
        "sensivel": false
      },
      {
        "nome": "ballot_number",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Número do candidato na urna (NR_CANDIDATO do TSE); nulo quando a fonte não traz número.",
        "sensivel": false
      },
      {
        "nome": "coalition_name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Nome da coligação informado ao TSE (NM_COLIGACAO); nulo quando não há coligação na fonte.",
        "sensivel": false
      },
      {
        "nome": "result",
        "tipo": "categoria",
        "dominio": [
          "eleito",
          "eleito_media",
          "eleito_qp",
          "indeferido",
          "nao_eleito",
          "renuncia",
          "segundo_turno",
          "suplente"
        ],
        "unidade": null,
        "nulavel": true,
        "regra": "Resultado final no TSE (DS_SIT_TOT_TURNO) no vocabulário do site: eleito e variantes, suplente, não eleito, segundo turno, indeferido ou renúncia.",
        "sensivel": false
      },
      {
        "nome": "votes",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "votos",
        "nulavel": true,
        "regra": "Votos nominais válidos da candidatura, somados por turno da votação do TSE (QT_VOTOS_NOMINAIS_VALIDOS desde 2024); nulo se a fonte não traz, nunca zero por falta de dado.",
        "sensivel": false
      },
      {
        "nome": "raised_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Total de receitas de campanha em centavos, somado de VR_RECEITA da prestação de contas do TSE; nulo se a fonte não traz.",
        "sensivel": false
      },
      {
        "nome": "spent_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Total de despesas pagas de campanha em centavos, somado de VR_PAGTO_DESPESA da prestação de contas do TSE; nulo se a fonte não traz.",
        "sensivel": false
      },
      {
        "nome": "currency",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Moeda dos valores em código ISO 4217; BRL em todos os casos hoje (default do banco).",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da criação da linha no banco (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da última alteração da linha pelo ETL (timestamptz, UTC).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "candidacy_place_votes",
    "objeto": "tabela",
    "descricao": "Votos nominais de uma candidatura em cada município, base de 'mais votados na sua cidade', agregados das zonas eleitorais do arquivo de votação do TSE.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador sequencial da linha (bigint gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "candidacy_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Candidatura (candidacies) cujos votos são detalhados por município; apagada em cascata junto com ela.",
        "sensivel": false
      },
      {
        "nome": "place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Município (places) onde os votos foram apurados, somando as zonas eleitorais do município.",
        "sensivel": false
      },
      {
        "nome": "votes",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "votos",
        "nulavel": false,
        "regra": "Votos nominais válidos da candidatura no município, somados das zonas (TSE, votacao_candidato_munzona); nunca negativo.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da criação da linha no banco (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da última alteração da linha pelo ETL (timestamptz, UTC).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "committee_memberships",
    "objeto": "tabela",
    "descricao": "Participação de uma pessoa em comissão permanente da Câmara ou do Senado, com papel e período; histórico com datas vindo das APIs de dados abertos de cada casa.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da linha (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "committee_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Comissão (committees) de que a pessoa participa, na casa indicada pelo órgão.",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Parlamentar participante, vinculado a people.",
        "sensivel": false
      },
      {
        "nome": "role",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Papel na comissão como a fonte rotula (DescricaoParticipacao da Câmara e do Senado, ex.: titular, suplente, presidente); sem rótulo na fonte, grava Membro.",
        "sensivel": false
      },
      {
        "nome": "from_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data de início da participação, informada pela fonte (/deputados/{id}/orgaos ou /senador/{cod}/comissoes).",
        "sensivel": false
      },
      {
        "nome": "to_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data de fim da participação, informada pela fonte; nula enquanto a participação está em curso.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi inserida no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha pela carga.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "committees",
    "objeto": "tabela",
    "descricao": "Comissão de uma casa legislativa, carregada a partir da fonte oficial da casa (Câmara, Senado ou assembleia).",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da comissão, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa legislativa à qual a comissão pertence; apagada junto com a casa.",
        "sensivel": false
      },
      {
        "nome": "acronym",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sigla da comissão como a fonte publica; nulo quando a fonte não traz. Atualizada a cada carga.",
        "sensivel": false
      },
      {
        "nome": "name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome oficial da comissão como a fonte publica; atualizado a cada carga.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave da comissão na fonte, única por casa; com body_id é a chave de upsert do ETL.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "contests",
    "objeto": "tabela",
    "descricao": "Disputa de um cargo em um lugar numa eleição (cargo x lugar x eleição), base das candidaturas e da apuração ao vivo.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da linha, gerada pelo banco (uuid).",
        "sensivel": false
      },
      {
        "nome": "election_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Eleição da disputa (elections.id), carregada a partir dos candidatos registrados no TSE.",
        "sensivel": false
      },
      {
        "nome": "office_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Cargo disputado (offices.id), como o TSE o classifica no registro de candidaturas.",
        "sensivel": false
      },
      {
        "nome": "place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Lugar da disputa (places.id): país, UF ou município, conforme o cargo. Trinca election_id, office_id e place_id é única.",
        "sensivel": false
      },
      {
        "nome": "seats",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": true,
        "regra": "Número de vagas da disputa, quando a fonte publica; nulo quando não informado, nunca zero.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi criada no banco (default now()).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha, mantido pelo trigger set_updated_at.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "corporate_card_expenses",
    "objeto": "tabela",
    "descricao": "Gasto individual do cartão corporativo do governo federal, com data, categoria e fornecedor, ligado ao período de governo quando a data casa. Sem escritor no repositório.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave sequencial da linha, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "government_term_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Período de governo (government_terms) em que o gasto ocorreu. Nulo quando a data não casa com nenhum período.",
        "sensivel": false
      },
      {
        "nome": "occurred_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data em que o gasto ocorreu, conforme a fonte.",
        "sensivel": false
      },
      {
        "nome": "category",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Categoria do gasto como informada pela fonte; nula quando a fonte não traz. Não há lista fechada no banco.",
        "sensivel": false
      },
      {
        "nome": "supplier_name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Nome do fornecedor como informado pela fonte; nulo quando a fonte não traz.",
        "sensivel": false
      },
      {
        "nome": "amount_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": false,
        "regra": "Valor do gasto em centavos de real, como informado pela fonte.",
        "sensivel": false
      },
      {
        "nome": "currency",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Moeda ISO 4217 do valor; BRL por padrão.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave do registro na fonte, única; impede que a mesma linha de origem entre duas vezes.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "corrections",
    "objeto": "tabela",
    "descricao": "Correção pública de um dado do site, com o que mudou, o motivo e a fonte oficial que a justifica; aparece em /atualizacoes e no crachá da pessoa.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador da correção (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Pessoa afetada pela correção (people); nulo quando a correção não é de uma pessoa, e vira nulo se a pessoa for apagada.",
        "sensivel": false
      },
      {
        "nome": "entity_table",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome da tabela do banco alterada pela correção, como candidacies.",
        "sensivel": false
      },
      {
        "nome": "entity_ref",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Referência textual à linha alterada na tabela indicada (id ou chave natural, conforme a tabela).",
        "sensivel": false
      },
      {
        "nome": "field",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome do campo alterado dentro da linha de entity_table.",
        "sensivel": false
      },
      {
        "nome": "before_value",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Valor anterior em texto, como estava publicado; nulo quando não havia valor antes da correção.",
        "sensivel": false
      },
      {
        "nome": "after_value",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Valor novo em texto depois da correção; nulo quando a correção apaga o valor.",
        "sensivel": false
      },
      {
        "nome": "reason",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Justificativa da correção, escrita pela curadoria ao aprovar a decisão.",
        "sensivel": false
      },
      {
        "nome": "evidence_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Fonte oficial que justifica a correção (proposição ou documento ligado à pendência); obrigatória.",
        "sensivel": false
      },
      {
        "nome": "suggestion_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sugestão de origem (suggestions) quando a correção veio de uma decisão da curadoria; nulo em correção direta.",
        "sensivel": false
      },
      {
        "nome": "published_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora em que a correção ficou pública no site; ordena a página /atualizacoes.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da criação da linha no banco (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da última alteração da linha (timestamptz, UTC).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "data_coverage",
    "objeto": "tabela",
    "descricao": "O que o site afirma sobre cada conjunto de dados de cada lugar: se a casa publica, não publica ou ainda não foi conferida, com evidência e data da conferência.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave uuid gerada pelo banco; a chave de negócio é (place_id, dataset).",
        "sensivel": false
      },
      {
        "nome": "place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Lugar (município ou UF) a que a conferência se refere, de places; apagada em cascata com o lugar.",
        "sensivel": false
      },
      {
        "nome": "dataset",
        "tipo": "categoria",
        "dominio": [
          "comissoes",
          "contato",
          "discursos",
          "emendas",
          "equipe",
          "gastos_gabinete",
          "presenca",
          "propostas",
          "salario_deputados_estaduais",
          "salario_prefeito",
          "salario_vereadores",
          "viagens",
          "votos"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Conjunto de dados conferido, como salários, presença, votos ou gastos de gabinete; conjunto fechado do check da 0001.",
        "sensivel": false
      },
      {
        "nome": "status",
        "tipo": "categoria",
        "dominio": [
          "carregando",
          "desconhecido",
          "nao_publica",
          "no_site",
          "so_portal"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Resultado da conferência: no_site, so_portal, nao_publica, carregando ou desconhecido; o que a casa publica segundo o site dela.",
        "sensivel": false
      },
      {
        "nome": "reason",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Explicação curta, mostrada ao leitor junto da situação, do motivo de publicar ou não publicar o conjunto.",
        "sensivel": false
      },
      {
        "nome": "evidence_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Página da casa ou do portal usada como prova da situação; nula quando não há página pública que a comprove.",
        "sensivel": false
      },
      {
        "nome": "checked_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Dia da última conferência da situação; o ETL grava current_date na rodada que a confirmou.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi criada pelo ETL.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha, por job de carga ou por override da administração.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "dataset_stamps",
    "objeto": "tabela",
    "descricao": "Carimbo de atualização de cada conjunto de dados que o ETL carrega, com a data que a fonte declara e a que o ETL confirmou.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria do carimbo, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "dataset",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome do conjunto no padrão familia.recorte (ex.: governos.bcb); único, é a chave do carimbo.",
        "sensivel": false
      },
      {
        "nome": "source_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Fonte do conjunto (tabela sources); a fonte com carimbo não pode ser apagada.",
        "sensivel": false
      },
      {
        "nome": "source_updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data de atualização que a própria fonte declara; nulo quando a fonte não informa.",
        "sensivel": false
      },
      {
        "nome": "refreshed_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Quando o ETL confirmou o conjunto, inclusive quando a carga foi pulada por não ter mudado; base da idade do dado.",
        "sensivel": false
      },
      {
        "nome": "last_run_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Run de ingestão que gravou o carimbo por último; nulo quando o carimbo foi gravado sem run (ex.: à mão).",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "elections",
    "objeto": "tabela",
    "descricao": "Eleição das candidaturas do TSE (ano, turno, tipo e data da votação); uma linha por pleito e turno, carregada do cadastro de candidaturas.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave da eleição, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ano do pleito, lido do cadastro de candidaturas do TSE (tse_candidatos.py).",
        "sensivel": false
      },
      {
        "nome": "round",
        "tipo": "categoria",
        "dominio": [
          "1",
          "2"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Turno da votação: 1 ou 2, conforme o campo de turno do cadastro do TSE.",
        "sensivel": false
      },
      {
        "nome": "kind",
        "tipo": "categoria",
        "dominio": [
          "geral",
          "municipal",
          "suplementar"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo do pleito (geral, municipal ou suplementar), conforme o cadastro do TSE.",
        "sensivel": false
      },
      {
        "nome": "held_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data da votação do turno, conforme o cadastro do TSE; com ano, turno e tipo forma a chave única.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da primeira gravação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "expenses",
    "objeto": "tabela",
    "descricao": "Despesa de cota parlamentar ou verba de gabinete publicada pela Câmara, pelo Senado ou por assembleia; uma linha por documento de gasto, com estornos negativos.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave sequencial gerada pelo banco (identity); a chave de negócio é (body_id, source_key).",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Parlamentar que usou a cota, de people; toda despesa é atribuída a uma pessoa.",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa legislativa da despesa, de legislative_bodies; a cota pertence ao órgão de origem.",
        "sensivel": false
      },
      {
        "nome": "occurred_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data da despesa como a fonte publica, em geral a emissão do documento fiscal (datEmissao na Câmara).",
        "sensivel": false
      },
      {
        "nome": "category",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Rótulo da despesa como a fonte o descreve (subcota da Câmara, tipo do CEAPS), com inicial maiúscula; não é conjunto fechado.",
        "sensivel": false
      },
      {
        "nome": "supplier_name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Nome do fornecedor como a fonte grava, razão social ou nome da pessoa (pode ser MEI com CPF no nome); nulo quando a fonte não informa.",
        "sensivel": false
      },
      {
        "nome": "supplier_doc",
        "tipo": "documento",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "CNPJ ou CPF do fornecedor como a fonte publica; pode ser CPF de pessoa física e é legível pelo web_reader; o MCP (mcp/src/tools.ts) a lê e só aproveita CNPJ de 14 dígitos. Exposição em aberto: D338.F3b.d.",
        "sensivel": false
      },
      {
        "nome": "amount_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": false,
        "regra": "Valor da despesa em centavos de real; negativo quando é estorno ou glosa, como a fonte publica.",
        "sensivel": false
      },
      {
        "nome": "currency",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Moeda da despesa (ISO 4217, char(3)); BRL em todas as cargas, pois as fontes publicam em real.",
        "sensivel": false
      },
      {
        "nome": "receipt_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Link do documento fiscal ou comprovante na fonte; nulo quando a fonte não publica o arquivo.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave do registro na fonte (cota ano:id, ceaps:id), única por casa; impede carregar o mesmo gasto duas vezes.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que o ETL gravou o gasto pela primeira vez.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última gravação pelo ETL, quando a fonte corrige o valor ou o documento.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "gov_plan_excerpts",
    "objeto": "tabela",
    "descricao": "Trecho literal do plano de governo registrado no TSE por candidatura, classificado por tema, com página e documento de origem. Sem carga automática no ETL nesta versão.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da linha, gerada pelo banco (uuid).",
        "sensivel": false
      },
      {
        "nome": "candidacy_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Candidatura (candidacies.id) que registrou o plano de governo de onde o trecho foi copiado.",
        "sensivel": false
      },
      {
        "nome": "topic_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Tema do produto (topics.id) em que o trecho foi classificado pela regra por palavra-chave vigente.",
        "sensivel": false
      },
      {
        "nome": "excerpt",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Trecho copiado literalmente do plano de governo registrado no TSE, sem reescrita.",
        "sensivel": false
      },
      {
        "nome": "page",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Página do documento de origem em que o trecho aparece; nula quando a fonte não indica a página.",
        "sensivel": false
      },
      {
        "nome": "document_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Endereço do documento do plano de governo registrado no TSE de onde o trecho foi extraído.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "hash",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Hash de candidatura, página e trecho; chave de deduplicação da carga, única no banco.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi criada no banco (default now()).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha, mantido pelo trigger set_updated_at.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "government_terms",
    "objeto": "tabela",
    "descricao": "Período de chefia do Executivo de uma pessoa (titular, interino ou em exercício) em uma esfera e um lugar. Nenhum job do ETL deste repositório grava esta tabela.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave do período, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "sphere",
        "tipo": "categoria",
        "dominio": [
          "estadual",
          "federal",
          "municipal"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Esfera do Executivo: federal, estadual ou municipal. Com lugar, pessoa, papel e início, forma a chave única.",
        "sensivel": false
      },
      {
        "nome": "place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Lugar (places.id) do governo. Titulares não se sobrepõem no mesmo lugar e esfera, e os demais papéis também não (restrições de exclusão).",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Pessoa (people.id) que exerceu a chefia no período.",
        "sensivel": false
      },
      {
        "nome": "party_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Partido (parties.id) da pessoa no período; nulo quando não registrado.",
        "sensivel": false
      },
      {
        "nome": "role",
        "tipo": "categoria",
        "dominio": [
          "em_exercicio",
          "interino",
          "titular"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Papel: titular; interino (substitui o titular em período interrompido); em_exercicio (vice ou presidente da Câmara durante viagem do titular).",
        "sensivel": false
      },
      {
        "nome": "started_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data de início do período no cargo, inclusiva.",
        "sensivel": false
      },
      {
        "nome": "ended_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data de fim do período, exclusiva (intervalo [início, fim)); nula quando o período segue em aberto.",
        "sensivel": false
      },
      {
        "nome": "interrupted",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Verdadeiro quando o período terminou antes do fim natural; o motivo fica em end_reason.",
        "sensivel": false
      },
      {
        "nome": "end_reason",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Motivo do término do período, em texto livre; nulo quando o período segue em aberto ou o motivo não foi registrado.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da primeira gravação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "laws",
    "objeto": "tabela",
    "descricao": "Norma jurídica sancionada (número, data, ementa e link) por esfera e lugar; hoje só federal, lida de despachos de proposições da Câmara.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave da norma, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "sphere",
        "tipo": "categoria",
        "dominio": [
          "estadual",
          "federal",
          "municipal"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Esfera da norma: federal, estadual ou municipal. A carga atual da Câmara grava só federal.",
        "sensivel": false
      },
      {
        "nome": "place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Lugar (places.id) que editou a norma; na carga da Câmara é o Brasil (ibge_code BR).",
        "sensivel": false
      },
      {
        "nome": "number",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Norma no formato 'Lei 15.172/2025', extraída do despacho (camara_diario.py); com esfera e lugar, é única.",
        "sensivel": false
      },
      {
        "nome": "sanctioned_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data da publicação no DOU citada no despacho; se ausente, a data do último andamento da proposição.",
        "sensivel": false
      },
      {
        "nome": "summary",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ementa da proposição que deu origem à norma (até 4000 caracteres); '(sem ementa)' quando a Câmara não publica.",
        "sensivel": false
      },
      {
        "nome": "url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Link do texto da norma no Planalto, montado pelo tipo e pelo ano; nulo quando o tipo não tem endereço conhecido.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da primeira gravação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "legislative_bodies",
    "objeto": "tabela",
    "descricao": "Casa legislativa acompanhada pelo produto (Câmara, Senado, assembleia, Câmara Legislativa do DF ou câmara municipal), com o adaptador que a lê.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da linha, gerada pelo banco (uuid).",
        "sensivel": false
      },
      {
        "nome": "kind",
        "tipo": "categoria",
        "dominio": [
          "assembleia",
          "camara_deputados",
          "camara_legislativa_df",
          "camara_municipal",
          "senado"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo da casa: Câmara dos Deputados, Senado, assembleia estadual, Câmara Legislativa do DF ou câmara municipal. Par com place_id é único.",
        "sensivel": false
      },
      {
        "nome": "place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Lugar da casa (places.id): país para Câmara e Senado, UF para assembleia e Câmara Legislativa do DF, município para câmara municipal.",
        "sensivel": false
      },
      {
        "nome": "name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome da casa legislativa, como publicado pela fonte ou definido na curadoria do ETL.",
        "sensivel": false
      },
      {
        "nome": "adapter",
        "tipo": "categoria",
        "dominio": [
          "ale_custom",
          "camara_api",
          "none",
          "sapl",
          "senado_api"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Módulo do ETL que lê a casa: API da Câmara, API do Senado, SAPL, adaptador próprio de assembleia ou none (sem leitura automática).",
        "sensivel": false
      },
      {
        "nome": "open_data_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Endereço dos dados abertos da casa usados pelo adaptador; nulo quando a casa não publica ou não há leitura automática.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi criada no banco (default now()).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha, mantido pelo trigger set_updated_at.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "live_count_snapshots",
    "objeto": "tabela",
    "descricao": "Foto da apuração ao vivo de uma disputa num instante: percentual apurado e votos por candidatura. Escritor previsto: etl.tse.apuracao, ainda não implementado.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador interno da foto (uuid).",
        "sensivel": false
      },
      {
        "nome": "contest_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Disputa apurada (contests.id); apagada em cascata com a disputa.",
        "sensivel": false
      },
      {
        "nome": "captured_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a foto foi tirada da fonte oficial de apuração.",
        "sensivel": false
      },
      {
        "nome": "pct_counted",
        "tipo": "percentual",
        "dominio": null,
        "unidade": "percentual_0_100",
        "nulavel": false,
        "regra": "Percentual apurado no instante da foto, de 0 a 100 (check constraint).",
        "sensivel": false
      },
      {
        "nome": "payload",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Votos por candidatura no instante, como lista de objetos com candidacy_id e votes, em jsonb.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi gravada pela primeira vez no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco; atualizado por trigger a cada UPDATE.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "mandate_contacts",
    "objeto": "tabela",
    "descricao": "Canal de contato público de um mandato (e-mail, telefone, gabinete, site ou rede social), publicado pela Casa ou corrigido por curadoria.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave do contato, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "mandate_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Mandato (mandates.id) ao qual o contato pertence; apagado em cascata com ele.",
        "sensivel": false
      },
      {
        "nome": "kind",
        "tipo": "categoria",
        "dominio": [
          "email",
          "facebook",
          "gabinete",
          "instagram",
          "outra_rede",
          "site",
          "telefone",
          "tiktok",
          "x",
          "youtube"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo do canal, conjunto fechado; cada rede social tem valor próprio e outra_rede cobre as demais.",
        "sensivel": false
      },
      {
        "nome": "value",
        "tipo": "contato",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Valor do canal publicado pela Casa (camara, senado) ou corrigido por curadoria; único com mandato e tipo.",
        "sensivel": false
      },
      {
        "nome": "source_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Fonte (sources.id) do contato, por exemplo camara, senado ou curadoria; a fonte não pode ser apagada enquanto houver contato.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da primeira gravação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha.",
        "sensivel": false
      },
      {
        "nome": "ingest_run_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Run de ingestão (ingest_runs.id) que gravou a linha por último; nulo até o job passar a preencher (D338.4, F1).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "mandate_periods",
    "objeto": "tabela",
    "descricao": "Período de um mandato em que o titular está em exercício, licenciado, afastado ou suspenso, com datas; a carga atual não grava esta tabela (sem gravador no ETL).",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da linha (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "mandate_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Mandato (mandates) ao qual o período pertence.",
        "sensivel": false
      },
      {
        "nome": "status",
        "tipo": "categoria",
        "dominio": [
          "afastado",
          "em_exercicio",
          "licenciado",
          "suspenso"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Situação do titular no período. Sem gravador no ETL atual; a fonte que alimentaria esta tabela não está definida no código.",
        "sensivel": false
      },
      {
        "nome": "reason",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Motivo do afastamento como a fonte informa (ex.: licença para cargo no Executivo, saúde, decisão judicial); nulo quando não informado.",
        "sensivel": false
      },
      {
        "nome": "from_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data de início do período.",
        "sensivel": false
      },
      {
        "nome": "to_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data de fim do período; nula enquanto o período está em curso. Não pode sobrepor outro período do mesmo mandato (constraint).",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave da fonte que originou o período, para a carga não duplicar a mesma situação.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi inserida no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "mandates",
    "objeto": "tabela",
    "descricao": "Mandato de uma pessoa em um cargo e lugar, com período, partido de início e situação atual (cópia do último período).",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria do mandato, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Pessoa que ocupa o mandato; a mesma pessoa não ocupa o mesmo cargo em períodos sobrepostos.",
        "sensivel": false
      },
      {
        "nome": "office_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Cargo ocupado, conforme a tabela offices.",
        "sensivel": false
      },
      {
        "nome": "place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Lugar (município ou UF) onde o cargo é exercido, conforme a tabela places.",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Casa legislativa do mandato; nulo quando o cargo não é de uma casa (ex.: Executivo).",
        "sensivel": false
      },
      {
        "nome": "party_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Partido no início do mandato; a filiação atual e as trocas ficam em party_memberships.",
        "sensivel": false
      },
      {
        "nome": "candidacy_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Candidatura TSE que originou o mandato; nulo quando não há correspondência ou a candidatura foi apagada.",
        "sensivel": false
      },
      {
        "nome": "role",
        "tipo": "categoria",
        "dominio": [
          "suplente_em_exercicio",
          "titular"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Titular eleito ou suplente em exercício; padrão titular, conforme o check da tabela.",
        "sensivel": false
      },
      {
        "nome": "status",
        "tipo": "categoria",
        "dominio": [
          "afastado",
          "cassado",
          "eleito_aguardando_posse",
          "em_exercicio",
          "encerrado",
          "licenciado",
          "renunciou"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Situação atual do mandato, cópia do último período em mandate_periods; o histórico completo fica lá.",
        "sensivel": false
      },
      {
        "nome": "started_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Início do mandato; com person_id, office_id e place_id forma a chave de upsert do ETL.",
        "sensivel": false
      },
      {
        "nome": "ends_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Fim previsto do mandato, sempre posterior ao início (restrição mandate_order).",
        "sensivel": false
      },
      {
        "nome": "elected_by",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Forma de chegada ao cargo quando não é a eleição direta comum (ex.: sucessão, eleição indireta), em texto livre; nulo quando não se aplica.",
        "sensivel": false
      },
      {
        "nome": "status_source",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Fonte que informa a situação do mandato (ex.: tse, camara, cldf).",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco.",
        "sensivel": false
      },
      {
        "nome": "vacancy_note",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Motivo da vaga, com fonte, exibido no lugar de quem exerce o cargo; preenchido pela lista curada EXECUTIVO_FORA_DO_TSE (derive_stats).",
        "sensivel": false
      },
      {
        "nome": "ingest_run_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Run de ingestão que gravou a linha por último; nulo enquanto o job não passar a preencher.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "offices",
    "objeto": "tabela",
    "descricao": "Cargo eletivo do sistema político, do presidente ao vereador, com nomes no masculino e no feminino. Dimensão fixa semeada pela migração inicial.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria do cargo.",
        "sensivel": false
      },
      {
        "nome": "slug",
        "tipo": "codigo",
        "dominio": [
          "deputado_distrital",
          "deputado_estadual",
          "deputado_federal",
          "governador",
          "prefeito",
          "presidente",
          "senador",
          "vereador",
          "vice_governador",
          "vice_prefeito",
          "vice_presidente"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador estável do cargo, usado nas URLs e nos dados. O conjunto de valores é fechado pela restrição check da migração inicial.",
        "sensivel": false
      },
      {
        "nome": "name_m",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome do cargo no masculino, para exibição (ex.: senador, prefeito).",
        "sensivel": false
      },
      {
        "nome": "name_f",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome do cargo no feminino, para exibição (ex.: senadora, prefeita).",
        "sensivel": false
      },
      {
        "nome": "level",
        "tipo": "categoria",
        "dominio": [
          "estadual",
          "federal",
          "municipal"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Esfera do cargo: federal, estadual ou municipal, pela restrição check da migração inicial.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "orientation_actors",
    "objeto": "tabela",
    "descricao": "Ator que orienta votos numa casa legislativa (partido, bloco, governo, maioria, minoria ou oposição), como a Câmara rotula em cada votação.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave uuid gerada pelo banco; a chave de negócio é (body_id, label).",
        "sensivel": false
      },
      {
        "nome": "kind",
        "tipo": "categoria",
        "dominio": [
          "bloco",
          "governo",
          "maioria",
          "minoria",
          "oposicao",
          "partido"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo do ator: partido, bloco, governo, maioria, minoria ou oposição; só kind = partido exige party_id (check da 0001).",
        "sensivel": false
      },
      {
        "nome": "party_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Partido de parties; preenchido só quando kind = partido, nulo nos demais tipos.",
        "sensivel": false
      },
      {
        "nome": "label",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Rótulo como a fonte escreve, por exemplo 'Bloco PP, UNIÃO' ou 'Governo'; é a chave pela qual o ETL reencontra o ator.",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa legislativa a que o ator pertence, de legislative_bodies; o rótulo é único dentro da casa.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que o ETL criou o ator pela primeira vez.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última gravação pelo ETL do ator, de sua ligação ao partido ou ao rótulo.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "page_view_hourly",
    "objeto": "tabela",
    "descricao": "Visualizações e visitantes únicos por hora e por entidade (pessoa, lugar, partido, comparador ou seção), agregados de page_views sem dado pessoal.",
    "colunas": [
      {
        "nome": "hour",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Início da hora do agregado (timestamptz, UTC); compõe a chave primária com entity_kind e entity_key.",
        "sensivel": false
      },
      {
        "nome": "entity_kind",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo da página: person, place, party, compare ou section, o mesmo conjunto de page_views.entity_kind (sem check nesta tabela).",
        "sensivel": false
      },
      {
        "nome": "entity_key",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave da entidade: slug de pessoa ou partido, código IBGE de lugar ou slugs ordenados do comparador.",
        "sensivel": false
      },
      {
        "nome": "views",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": false,
        "regra": "Número de visualizações da entidade naquela hora, contado de page_views.",
        "sensivel": false
      },
      {
        "nome": "visitors",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": false,
        "regra": "Visitantes únicos naquela hora pelo visitor_hash diário; não identifica quem visitou.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da criação da linha no banco (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da última alteração da linha (timestamptz, UTC).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "parties",
    "objeto": "tabela",
    "descricao": "Partido político por sigla canônica e vigência; renomeações ficam em party_aliases e fusões ou incorporações não são fundidas. Fontes: Câmara, TSE e curadoria própria.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador interno do registro partidário (uuid).",
        "sensivel": false
      },
      {
        "nome": "acronym",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Sigla canônica (ex.: PCdoB). A mesma sigla pode voltar em outro período, por isso a unicidade é sigla mais valid_from.",
        "sensivel": false
      },
      {
        "nome": "name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome completo do partido, como a fonte de cadastro traz.",
        "sensivel": false
      },
      {
        "nome": "tse_number",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Número eleitoral do partido no TSE; nulo quando a fonte não traz. Números também são reutilizados por partidos diferentes.",
        "sensivel": false
      },
      {
        "nome": "valid_from",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Início da vigência desta sigla; partidos antigos usam 20/12/1979 (Lei 6.767/1979), data mínima comum.",
        "sensivel": false
      },
      {
        "nome": "valid_to",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Fim da vigência da sigla; nulo enquanto ativa. Não se sobrepõe a outro registro da mesma sigla.",
        "sensivel": false
      },
      {
        "nome": "spectrum",
        "tipo": "categoria",
        "dominio": [
          "centro",
          "direita",
          "esquerda"
        ],
        "unidade": null,
        "nulavel": true,
        "regra": "Posição no espectro político (esquerda, centro ou direita); nulo sem classificação, com fonte em spectrum_source_url.",
        "sensivel": false
      },
      {
        "nome": "spectrum_order",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Ordem do partido no hemiciclo, conforme a fonte em spectrum_source_url; nulo sem classificação.",
        "sensivel": false
      },
      {
        "nome": "spectrum_source_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Endereço da fonte que embasa spectrum e spectrum_order.",
        "sensivel": false
      },
      {
        "nome": "president_name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Nome de quem preside o partido, como a fonte publica.",
        "sensivel": false
      },
      {
        "nome": "hq_place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sede do partido (places.id); volta a nulo se o lugar for apagado.",
        "sensivel": false
      },
      {
        "nome": "founded_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data de fundação do partido, quando conhecida.",
        "sensivel": false
      },
      {
        "nome": "extinct_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data em que o partido deixou de existir (extinção ou incorporação); nulo enquanto ativo.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi gravada pela primeira vez no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco; atualizado por trigger a cada UPDATE.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "party_aliases",
    "objeto": "tabela",
    "descricao": "Grafia que as fontes usam para um partido (ex.: PC do B, PCDOB, PR) e o partido canônico que ela designa; não funde partido sucessor, que fica em parties.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da linha (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "alias",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Grafia crua da sigla como a fonte escreve. Uma grafia não pode apontar para dois partidos na mesma data (constraint de sobreposição).",
        "sensivel": false
      },
      {
        "nome": "party_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Partido canônico (parties) que a grafia designa.",
        "sensivel": false
      },
      {
        "nome": "valid_from",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Início da vigência da grafia. A carga atual grava sempre 1979-12-20 (VALID_FROM em parties.py), não a data da renomeação.",
        "sensivel": false
      },
      {
        "nome": "valid_to",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Fim da vigência da grafia; nulo quando ainda vigente. A carga atual não preenche (sempre nulo).",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi inserida no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "party_memberships",
    "objeto": "tabela",
    "descricao": "Período de filiação de uma pessoa a um partido, em linha do tempo sem sobreposição; reconstruído a partir de fontes datadas.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da filiação, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Pessoa filiada ao partido; só um partido por vez.",
        "sensivel": false
      },
      {
        "nome": "party_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Partido da filiação, conforme a tabela parties; partido com filiação não pode ser apagado.",
        "sensivel": false
      },
      {
        "nome": "from_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Início da filiação; a linha do tempo vem de observações datadas (Câmara, Senado, candidaturas TSE) reconstruídas no derive_stats.",
        "sensivel": false
      },
      {
        "nome": "to_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Fim da filiação, exclusivo no intervalo [from_on, to_on); nulo quando a filiação está vigente.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "party_orientations",
    "objeto": "tabela",
    "descricao": "Orientação declarada por partido, bloco, governo, maioria, minoria ou oposição em cada votação nominal da Câmara, a partir do CSV votacoesOrientacoes.",
    "colunas": [
      {
        "nome": "voting_event_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Votação (voting_events) à qual a orientação se refere; apagada em cascata junto com a votação.",
        "sensivel": false
      },
      {
        "nome": "actor_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ator que orienta (orientation_actors): partido, bloco, governo, maioria, minoria ou oposição, como na fonte da Câmara.",
        "sensivel": false
      },
      {
        "nome": "orientation",
        "tipo": "categoria",
        "dominio": [
          "abstencao",
          "liberado",
          "nao",
          "obstrucao",
          "sim"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Orientação dada na votação, como publicada pela Câmara (votacoesOrientacoes): sim, não, abstenção, obstrução ou liberado.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da criação da linha no banco (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da última alteração da linha pelo ETL (timestamptz, UTC).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "pauta_bolso",
    "objeto": "visao",
    "descricao": "Itens da pauta da última leitura de cada Casa que passam na Regra 1 de 'No seu bolso', com o termo casado e os temas oficiais da proposição.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Identificador do item de pauta (pauta_items.id) na leitura mais recente da Casa.",
        "sensivel": false
      },
      {
        "nome": "read_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Leitura da pauta (pauta_reads.id) de onde veio o item.",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Casa legislativa do item (legislative_bodies.id).",
        "sensivel": false
      },
      {
        "nome": "proposal_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Proposição resolvida (proposals.id); nula quando o item não casa com uma proposição do banco.",
        "sensivel": false
      },
      {
        "nome": "prop_type",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Tipo da proposição como a Casa publica (ex.: PL, PLP, PRL, PAR).",
        "sensivel": false
      },
      {
        "nome": "prop_number",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Número da proposição na Casa; com tipo e ano identifica a proposição.",
        "sensivel": false
      },
      {
        "nome": "prop_year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Ano da proposição, como publicado pela Casa.",
        "sensivel": false
      },
      {
        "nome": "summary_official",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Ementa oficial da proposição; nula quando a pauta não traz (comissões do Senado).",
        "sensivel": false
      },
      {
        "nome": "official_themes",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Temas oficiais da proposição publicados pela Câmara (lista de texto); vazia no Senado, que não publica tema.",
        "sensivel": false
      },
      {
        "nome": "stage",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Fase do item na pauta: plenário ou comissão.",
        "sensivel": false
      },
      {
        "nome": "committee",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sigla da comissão quando stage é comissão; nula no plenário.",
        "sensivel": false
      },
      {
        "nome": "scheduled_for",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data e hora em que o item está marcado para análise ou votação, conforme a pauta publicada.",
        "sensivel": false
      },
      {
        "nome": "regime",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Regime de tramitação como a Casa publica na pauta; nulo quando a pauta não informa.",
        "sensivel": false
      },
      {
        "nome": "rapporteur",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Nome do relator como publicado na pauta; nulo quando a pauta não informa.",
        "sensivel": false
      },
      {
        "nome": "event_ref",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Código do evento (sessão ou reunião) de onde veio o item, no formato da fonte.",
        "sensivel": false
      },
      {
        "nome": "official_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Página oficial da proposição ou do item na Casa; nula quando a fonte não publica.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Momento em que o item de pauta foi criado no banco (herdado de pauta_items).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Momento da última alteração do item de pauta (herdado de pauta_items).",
        "sensivel": false
      },
      {
        "nome": "read_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Momento da leitura da pauta que trouxe o item, sempre a mais recente da Casa.",
        "sensivel": false
      },
      {
        "nome": "read_incomplete",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Verdadeiro quando a leitura teve evento que falhou (events_failed > 0); a tela mostra o total como 'pelo menos N' (D5).",
        "sensivel": false
      },
      {
        "nome": "rule_version",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Versão da Regra 1 (pocket_rules.version) vigente na consulta, usada para decidir a entrada do item.",
        "sensivel": false
      },
      {
        "nome": "matched_themes",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Temas oficiais do item que estão na lista de temas da Regra 1 e nas palavras-chave do tema; nulo quando nenhum casa.",
        "sensivel": false
      },
      {
        "nome": "matched_term",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Termo da Regra 1 que casou com a ementa, em minúsculas e sem acento; nulo quando nenhum termo casa.",
        "sensivel": false
      },
      {
        "nome": "is_camara",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Verdadeiro quando a casa é a Câmara dos Deputados; nesse caso a entrada também exige tema oficial.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "pauta_current",
    "objeto": "visao",
    "descricao": "Itens da última leitura da pauta de cada Casa, com o motivo de entrada pela regra vigente (pocket_rules); base da visão 'No seu bolso'.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Chave do item de pauta (pauta_items.id).",
        "sensivel": false
      },
      {
        "nome": "read_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Leitura da pauta (pauta_reads.id) de onde o item vem; é sempre a última leitura da sua Casa.",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Casa legislativa (legislative_bodies.id) dona da pauta: Câmara dos Deputados ou Senado.",
        "sensivel": false
      },
      {
        "nome": "proposal_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Proposição (proposals.id) resolvida para o item; nula quando não foi possível resolver.",
        "sensivel": false
      },
      {
        "nome": "prop_type",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sigla do tipo da proposição (ex.: PL, PEC, MPV), como publicada pela Casa na pauta.",
        "sensivel": false
      },
      {
        "nome": "prop_number",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Número da proposição na Casa de origem; com tipo e ano, identifica a proposição.",
        "sensivel": false
      },
      {
        "nome": "prop_year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Ano da proposição, como publicado na pauta.",
        "sensivel": false
      },
      {
        "nome": "summary_official",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Ementa publicada na pauta; nula quando a pauta não traz (comissões do Senado).",
        "sensivel": false
      },
      {
        "nome": "official_themes",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Temas oficiais da Câmara (proposicoesTemas) da proposição; lista vazia no Senado.",
        "sensivel": false
      },
      {
        "nome": "stage",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Etapa do item: plenario ou comissao. Quando é comissao, committee traz a sigla.",
        "sensivel": false
      },
      {
        "nome": "committee",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sigla da comissão quando stage é comissao; nula no plenário.",
        "sensivel": false
      },
      {
        "nome": "scheduled_for",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data e hora marcadas para a apreciação do item na pauta.",
        "sensivel": false
      },
      {
        "nome": "regime",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Regime de tramitação publicado na pauta, como a Casa escreve; nulo quando não informado.",
        "sensivel": false
      },
      {
        "nome": "rapporteur",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Nome do relator do item na pauta, como publicado; nulo quando não há relator indicado.",
        "sensivel": false
      },
      {
        "nome": "event_ref",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Identificador do evento (sessão ou reunião) na Casa de origem; é o mesmo event_ref de pauta_items.",
        "sensivel": false
      },
      {
        "nome": "official_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Link oficial do item ou do evento na Casa de origem.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Momento da primeira gravação do item em pauta_items.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Momento da última alteração do item em pauta_items.",
        "sensivel": false
      },
      {
        "nome": "read_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Momento da leitura da pauta de onde o item vem.",
        "sensivel": false
      },
      {
        "nome": "read_incomplete",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Verdadeiro quando algum evento da leitura não carregou (events_failed > 0); a tela então mostra 'pelo menos N'.",
        "sensivel": false
      },
      {
        "nome": "rule_version",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Versão da regra (pocket_rules.version) vigente na leitura que classificou o item.",
        "sensivel": false
      },
      {
        "nome": "matched_themes",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Temas oficiais do item que caem em temas do produto da regra vigente (topics.slug); nulo quando nenhum casa.",
        "sensivel": false
      },
      {
        "nome": "matched_term",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Trecho da ementa, sem acento e em minúsculas, que casou com o padrão term_pattern da regra vigente; nulo quando nenhum casa.",
        "sensivel": false
      },
      {
        "nome": "is_camara",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Verdadeiro quando a Casa é a Câmara dos Deputados; só nela a regra exige tema oficial.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "pauta_events",
    "objeto": "tabela",
    "descricao": "Evento de pauta (sessão ou reunião deliberativa) visto numa leitura, inclusive encerrado ou cancelado. É o que explica a saída de uma proposta da pauta. Fontes: Câmara e Senado.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador interno do evento na leitura (uuid).",
        "sensivel": false
      },
      {
        "nome": "read_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Leitura da pauta que viu o evento (pauta_reads.id); apagada em cascata com a leitura.",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa legislativa do evento (legislative_bodies.id).",
        "sensivel": false
      },
      {
        "nome": "event_ref",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador do evento na fonte, no mesmo formato de pauta_items.event_ref; único por leitura.",
        "sensivel": false
      },
      {
        "nome": "state",
        "tipo": "categoria",
        "dominio": [
          "cancelada",
          "em_andamento",
          "encerrada",
          "marcada"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Estado do evento: marcada, em_andamento, encerrada ou cancelada. Vem da situação oficial pela função event_state.",
        "sensivel": false
      },
      {
        "nome": "official_status",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Situação como a Casa publica (ex.: Convocada, Encerrada (Final), Agendada). Só para conferência; nunca vai para a tela.",
        "sensivel": false
      },
      {
        "nome": "pauta_loaded",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Verdadeiro quando a pauta carregou nesta leitura; falso se falhou ou se não foi pedida (evento encerrado ou cancelado).",
        "sensivel": false
      },
      {
        "nome": "stage",
        "tipo": "categoria",
        "dominio": [
          "comissao",
          "plenario"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Onde ocorre o evento: plenario ou comissao.",
        "sensivel": false
      },
      {
        "nome": "committee",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Nome da comissão, quando o evento é de comissão; nulo no plenário.",
        "sensivel": false
      },
      {
        "nome": "scheduled_for",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data e hora marcadas para o evento; nulo quando a fonte não traz.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi gravada pela primeira vez no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco; atualizado por trigger a cada UPDATE.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "pauta_exits",
    "objeto": "visao",
    "descricao": "Proposição que saiu da pauta entre duas leituras, com o desfecho decidido pelo evento conclusivo seguinte à última vez em que foi vista.",
    "colunas": [
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Casa legislativa (legislative_bodies.id) da pauta de onde a proposição saiu.",
        "sensivel": false
      },
      {
        "nome": "proposal_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Proposição (proposals.id); nula quando a proposição não foi resolvida.",
        "sensivel": false
      },
      {
        "nome": "prop_type",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sigla do tipo da proposição, como publicada na pauta.",
        "sensivel": false
      },
      {
        "nome": "prop_number",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Número da proposição na Casa de origem; com tipo e ano, identifica a proposição.",
        "sensivel": false
      },
      {
        "nome": "prop_year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Ano da proposição.",
        "sensivel": false
      },
      {
        "nome": "summary_official",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Ementa publicada na pauta quando existe; nula para comissões do Senado.",
        "sensivel": false
      },
      {
        "nome": "stage",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Etapa em que estava: plenario ou comissao.",
        "sensivel": false
      },
      {
        "nome": "committee",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sigla da comissão quando a etapa é comissao; nula no plenário.",
        "sensivel": false
      },
      {
        "nome": "scheduled_for",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data e hora marcadas do item na última leitura em que a proposição apareceu.",
        "sensivel": false
      },
      {
        "nome": "event_ref",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Identificador do evento (sessão ou reunião) em que a proposição estava pautada.",
        "sensivel": false
      },
      {
        "nome": "official_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Link oficial do item ou do evento na Casa de origem.",
        "sensivel": false
      },
      {
        "nome": "last_seen_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Última leitura, nos últimos 14 dias, em que a proposição apareceu na pauta.",
        "sensivel": false
      },
      {
        "nome": "decided_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Leitura do primeiro evento conclusivo depois da última vez vista; sem evento, a última leitura da Casa.",
        "sensivel": false
      },
      {
        "nome": "outcome",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Desfecho: saiu_da_pauta (único exibido como 'Saiu da pauta'), reuniao_encerrada, reuniao_cancelada, sem_leitura ou sem_registro (estes dois nunca são saída).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "pauta_items",
    "objeto": "tabela",
    "descricao": "Item da pauta de plenário ou comissão da Câmara e do Senado para os próximos 14 dias, com proposição, ementa, relator e horário previsto, das APIs oficiais.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador do item de pauta (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "read_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Leitura da pauta (pauta_reads) que trouxe o item; cada rodada de leitura gera uma nova.",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa legislativa (legislative_bodies) que pauta o item: plenário ou comissão da Câmara ou do Senado.",
        "sensivel": false
      },
      {
        "nome": "proposal_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Proposição (proposals) à qual o item foi resolvido; nulo enquanto a proposição não for identificada.",
        "sensivel": false
      },
      {
        "nome": "prop_type",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Sigla do tipo da proposição, como PL, PEC ou MPV, conforme a fonte oficial.",
        "sensivel": false
      },
      {
        "nome": "prop_number",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Número da proposição na fonte oficial; com prop_type e prop_year forma a chave de busca.",
        "sensivel": false
      },
      {
        "nome": "prop_year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ano da proposição (por exemplo 2026 em PL 1234/2026).",
        "sensivel": false
      },
      {
        "nome": "summary_official",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Ementa oficial da proposição; nula quando a pauta não traz (comissões do Senado).",
        "sensivel": false
      },
      {
        "nome": "official_themes",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Temas oficiais da proposição informados pela Câmara (lista de textos); vazia no Senado.",
        "sensivel": false
      },
      {
        "nome": "stage",
        "tipo": "categoria",
        "dominio": [
          "comissao",
          "plenario"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Onde o item será deliberado: plenario ou comissao, como vem da pauta oficial.",
        "sensivel": false
      },
      {
        "nome": "committee",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sigla da comissão quando stage é comissao; nulo no plenário.",
        "sensivel": false
      },
      {
        "nome": "scheduled_for",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora previstas para a deliberação do item, conforme a pauta oficial (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "regime",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Regime de tramitação informado pela pauta (por exemplo urgência), em texto livre; nulo quando não informado.",
        "sensivel": false
      },
      {
        "nome": "rapporteur",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Nome do relator ou da relatora do item, como publicado na pauta; nulo quando não há relatoria.",
        "sensivel": false
      },
      {
        "nome": "event_ref",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador do evento na fonte: id da reunião na Câmara ou código da sessão no Senado.",
        "sensivel": false
      },
      {
        "nome": "official_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Link oficial da pauta ou do evento na Câmara ou no Senado; nulo quando a fonte não traz.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da criação da linha no banco (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da última alteração da linha pelo ETL (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "proposal_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Link oficial da proposição na Câmara ou no Senado, copiado da fonte; nulo quando não há.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "pauta_reads",
    "objeto": "tabela",
    "descricao": "Leitura da pauta de uma casa legislativa em uma janela de datas, com contagem de eventos e de falhas de carregamento.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da leitura, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa legislativa cuja pauta foi lida.",
        "sensivel": false
      },
      {
        "nome": "run_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Run de ingestão que fez a leitura; nulo quando a run foi apagada.",
        "sensivel": false
      },
      {
        "nome": "read_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da leitura; a leitura mais recente de cada casa é a que vale para a checagem e a tela.",
        "sensivel": false
      },
      {
        "nome": "window_start",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Primeiro dia da janela de datas consultada na pauta.",
        "sensivel": false
      },
      {
        "nome": "window_end",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Último dia da janela de datas consultada na pauta.",
        "sensivel": false
      },
      {
        "nome": "events_total",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": false,
        "regra": "Total de eventos (sessões e reuniões) encontrados na janela, com ou sem pauta carregada.",
        "sensivel": false
      },
      {
        "nome": "events_failed",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": false,
        "regra": "Eventos cuja pauta não carregou após as retentativas; se maior que zero, a tela mostra 'pelo menos N'.",
        "sensivel": false
      },
      {
        "nome": "failed_refs",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ids dos eventos cuja pauta não carregou, em lista de texto; vazia quando nenhum falhou.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "people",
    "objeto": "tabela",
    "descricao": "Pessoa pública (político) com nome, dados de identificação e foto oficial; identidade vinda do TSE, da Câmara e do Senado, com slug permanente na URL.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da pessoa (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "slug",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador da URL pública da pessoa, permanente após publicado; mudança de nome gera redirect em person_slug_redirects.",
        "sensivel": false
      },
      {
        "nome": "display_name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome de exibição: nome de urna do TSE (NM_URNA_CANDIDATO) ou o nome publicado pela Câmara ou pelo Senado.",
        "sensivel": false
      },
      {
        "nome": "civil_name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Nome civil completo como o TSE publica (NM_CANDIDATO); nulo quando a pessoa não veio do TSE.",
        "sensivel": false
      },
      {
        "nome": "gender",
        "tipo": "categoria",
        "dominio": [
          "f",
          "m"
        ],
        "unidade": null,
        "nulavel": true,
        "regra": "Sexo do TSE (CD_GENERO), usado só para flexionar o cargo (Deputada ou Deputado).",
        "sensivel": false
      },
      {
        "nome": "birth_date",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data de nascimento como o TSE publica (DT_NASCIMENTO); serve para casar a identidade entre fontes.",
        "sensivel": false
      },
      {
        "nome": "birthplace_place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Município de nascimento (places), casado a partir de NM_MUNICIPIO_NASCIMENTO e UF do TSE; nulo quando não casa com um município único.",
        "sensivel": false
      },
      {
        "nome": "education",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Grau de instrução como o TSE publica (DS_GRAU_INSTRUCAO), com só a primeira letra em maiúscula.",
        "sensivel": false
      },
      {
        "nome": "photo_path",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Caminho da foto no Storage do site, só para foto oficial com licença. Nenhum job da carga atual grava esta coluna, então fica sempre nula.",
        "sensivel": false
      },
      {
        "nome": "photo_source_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Link da foto na fonte oficial (urlFoto da Câmara ou foto publicada pelo Senado).",
        "sensivel": false
      },
      {
        "nome": "photo_license",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Crédito da foto: Câmara dos Deputados ou Senado Federal, conforme a fonte que a publicou.",
        "sensivel": false
      },
      {
        "nome": "deceased_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data do falecimento. Nenhum job da carga atual grava esta coluna, então fica nula.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi inserida no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "person_current_party",
    "objeto": "visao",
    "descricao": "Partido de cada pessoa na data de hoje, lido de party_memberships pela vigência (from_on até to_on); base do hemiciclo, do S07 e do crachá.",
    "colunas": [
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Pessoa com filiação vigente hoje (people).",
        "sensivel": false
      },
      {
        "nome": "party_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Partido em que a pessoa está filiada hoje (parties).",
        "sensivel": false
      },
      {
        "nome": "from_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data em que a filiação atual começou (party_memberships.from_on); data civil.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "person_period_stats",
    "objeto": "tabela",
    "descricao": "Totais pré-agregados por pessoa e período (carreira ou ano), calculados pelo derive.stats; alimentam o crachá, o resumo do ano e o comparador.",
    "colunas": [
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Pessoa a que a estatística se refere (people). Apagada junto com a pessoa (cascata).",
        "sensivel": false
      },
      {
        "nome": "period",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Período: career (tudo desde o primeiro mandato) ou o ano AAAA. Compõe a chave com person_id; o ano sem carga fica nulo, nunca zero.",
        "sensivel": false
      },
      {
        "nome": "presence_present",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": true,
        "regra": "Sessões deliberativas do Plenário em que a pessoa esteve presente, pela lista oficial da Câmara. Nulo quando a casa não publica (Senado).",
        "sensivel": false
      },
      {
        "nome": "presence_total",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": true,
        "regra": "Sessões deliberativas em que a pessoa deveria estar (presente, ausente ou ausência justificada), pela lista da Câmara. Nulo quando a casa não publica.",
        "sensivel": false
      },
      {
        "nome": "proposals_principal",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": true,
        "regra": "Proposições em que a pessoa é autora principal no ano da proposição (proposal_authors, papel principal). Nulo sem carga da casa.",
        "sensivel": false
      },
      {
        "nome": "proposals_cosigned",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": true,
        "regra": "Proposições em que a pessoa é coautora (papel diferente de principal) no ano da proposição. Nulo sem carga da casa.",
        "sensivel": false
      },
      {
        "nome": "proposals_law_eligible",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": true,
        "regra": "Proposições da pessoa marcadas com can_become_law (podem virar lei), no ano da proposição. Nulo sem carga da casa.",
        "sensivel": false
      },
      {
        "nome": "laws_from_proposals",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": true,
        "regra": "Proposições da pessoa que viraram lei (became_law_id preenchido), no ano da proposição. Nulo sem carga da casa.",
        "sensivel": false
      },
      {
        "nome": "votes_registered",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "votos",
        "nulavel": true,
        "regra": "Votos da pessoa no período, exceto nao_votou. Inclui abstenção, obstrução e art17. Nulo sem carga de votações da casa.",
        "sensivel": false
      },
      {
        "nome": "party_aligned",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "votos",
        "nulavel": true,
        "regra": "Votos sim ou não iguais à orientação do partido na data do voto, em votações com orientação sim ou não (fidelidade partidária).",
        "sensivel": false
      },
      {
        "nome": "party_alignment_total",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "votos",
        "nulavel": true,
        "regra": "Votos sim ou não da pessoa em votações em que o partido tinha orientação sim ou não. É o denominador de party_aligned.",
        "sensivel": false
      },
      {
        "nome": "speeches",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": true,
        "regra": "Discursos registrados da pessoa no período (tabela speeches). O total de carreira soma todos os anos.",
        "sensivel": false
      },
      {
        "nome": "committees",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": true,
        "regra": "Comissões distintas em que a pessoa é membro hoje (to_on nulo ou futuro). É o mesmo número em todas as linhas da pessoa, não um valor por ano.",
        "sensivel": false
      },
      {
        "nome": "expenses_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Soma da cota parlamentar (tabela expenses) no período, em centavos. Nulo quando a casa não tem despesas carregadas.",
        "sensivel": false
      },
      {
        "nome": "amendments_paid_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Emendas pagas à pessoa, em centavos. Nenhum job grava esta coluna hoje (derive.stats não a preenche), então fica nula.",
        "sensivel": false
      },
      {
        "nome": "salary_received_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Salário recebido pela pessoa no período, em centavos. Nenhum job grava esta coluna hoje (derive.stats não a preenche), então fica nula.",
        "sensivel": false
      },
      {
        "nome": "currency",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Moeda ISO 4217 das colunas monetárias; BRL por padrão.",
        "sensivel": false
      },
      {
        "nome": "top_topics",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Até três temas com mais proposições de autoria ou coautoria no período, em JSON: topic_slug e proposals. O comentário da migração prevê também speeches, que o código não grava.",
        "sensivel": false
      },
      {
        "nome": "missing_datasets",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Lista de conjuntos de dados que a casa não publica ou que não foram carregados para a pessoa. Alimenta o aviso de dados faltantes no site.",
        "sensivel": false
      },
      {
        "nome": "computed_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que o derive.stats calculou a linha.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha; o upsert só grava quando algum valor muda.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "person_slug_redirects",
    "objeto": "tabela",
    "descricao": "Slug antigo de uma pessoa, que passa a redirecionar para a página do slug atual.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria do redirecionamento, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "old_slug",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Slug antigo da pessoa, único; ao ser acessado, redireciona para a pessoa atual.",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Pessoa atual dona do slug antigo; apagada junto com a pessoa.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "places",
    "objeto": "tabela",
    "descricao": "Lugar político e administrativo do país (país, região, UF ou município), com código IBGE, nome, slug, hierarquia e população, da API de Localidades do IBGE.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador do lugar (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "ibge_code",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Código IBGE: 7 dígitos para município, 2 para UF, 1 para região e 'BR' para o país; único quando preenchido.",
        "sensivel": false
      },
      {
        "nome": "kind",
        "tipo": "categoria",
        "dominio": [
          "municipio",
          "pais",
          "regiao",
          "uf"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Nível do lugar: pais, regiao, uf ou municipio, conforme a API de Localidades do IBGE.",
        "sensivel": false
      },
      {
        "nome": "name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome oficial do lugar, como publicado pelo IBGE; ordenado pela collation pt_br.",
        "sensivel": false
      },
      {
        "nome": "slug",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador de URL do lugar, único, derivado do nome.",
        "sensivel": false
      },
      {
        "nome": "uf",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sigla da UF com 2 letras; obrigatória para UF e município, nula para país e região.",
        "sensivel": false
      },
      {
        "nome": "parent_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Lugar de nível acima (município, UF, região ou país); nulo só no país.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da criação da linha no banco (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da última alteração da linha pelo ETL (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "population",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "habitantes",
        "nulavel": true,
        "regra": "Estimativa populacional do município do IBGE (ibge_populacao.py); nula enquanto não carregada.",
        "sensivel": false
      },
      {
        "nome": "population_year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Ano de referência da estimativa de população do município.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "pocket_rules",
    "objeto": "tabela",
    "descricao": "Regra 1 de 'No seu bolso', versionada: temas, termos e padrão de busca na ementa. Cada mudança é uma versão nova, nunca update.",
    "colunas": [
      {
        "nome": "version",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Número da versão da regra e chave própria da linha; a versão 1 foi publicada em 03/11/2026 e a 2 também.",
        "sensivel": false
      },
      {
        "nome": "topic_slugs",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Slugs dos temas do produto (topics.slug) cujos temas oficiais da Câmara contam para a Regra 1.",
        "sensivel": false
      },
      {
        "nome": "terms",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Termos exibidos ao público, com acento, que a Regra 1 reconhece na ementa.",
        "sensivel": false
      },
      {
        "nome": "term_pattern",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Expressão regular aplicada à ementa sem acento e em minúsculas; espelha a lista de terms.",
        "sensivel": false
      },
      {
        "nome": "published_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data de publicação da versão da regra, exibida na página Como escolhemos.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi criada no banco (default now()).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha, mantido pelo trigger set_updated_at.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "pocket_week_count",
    "objeto": "visao",
    "descricao": "Número de propostas distintas com item no plenário na semana corrente (segunda a domingo, horário de Brasília), com a indicação de leitura incompleta.",
    "colunas": [
      {
        "nome": "total",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": true,
        "regra": "Propostas distintas com item de plenário na semana corrente, contadas uma vez por proposição mesmo em mais de uma pauta.",
        "sensivel": false
      },
      {
        "nome": "at_least",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Verdadeiro quando alguma leitura mais recente de Casa teve evento que falhou; o total sai como 'pelo menos N' (D5).",
        "sensivel": false
      },
      {
        "nome": "read_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Leitura mais antiga entre as mais recentes de cada Casa; data até a qual o total é conhecido.",
        "sensivel": false
      },
      {
        "nome": "week_starts",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Início da semana corrente: segunda-feira às 00h no horário de Brasília, como instante.",
        "sensivel": false
      },
      {
        "nome": "week_ends",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Fim da semana corrente, exclusivo: início da semana seguinte no horário de Brasília, como instante.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "proposal_authors",
    "objeto": "tabela",
    "descricao": "Autoria de uma proposição por pessoa, com o papel na autoria e a ordem de assinatura; vem de Câmara, Senado e assembleias estaduais.",
    "colunas": [
      {
        "nome": "proposal_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Proposição (proposals) de que a pessoa é autora.",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Autor, vinculado a people; com proposal_id forma a chave da linha.",
        "sensivel": false
      },
      {
        "nome": "role",
        "tipo": "categoria",
        "dominio": [
          "apoio",
          "coautoria",
          "principal"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Papel na autoria. Câmara: principal é o primeiro subscritor proponente, coautoria os demais proponentes, apoio os não proponentes. Senado: principal ou coautoria.",
        "sensivel": false
      },
      {
        "nome": "sign_order",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Posição de assinatura do autor (ordemAssinatura na Câmara; posição na lista nas assembleias). Nula na carga do Senado, que não traz a ordem.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi inserida no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha pela carga.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "proposal_topics",
    "objeto": "tabela",
    "descricao": "Tema do produto de uma proposição, pela regra de temas oficiais da Câmara (proposicoesTemas); cada tema oficial cai em um só tema do produto.",
    "colunas": [
      {
        "nome": "proposal_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Proposição (proposals.id) classificada; apagada em cascata com ela.",
        "sensivel": false
      },
      {
        "nome": "topic_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Tema do produto (topics.id) para o qual o tema oficial da Câmara foi mapeado (regra v1 em seed.py).",
        "sensivel": false
      },
      {
        "nome": "rule_version",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Versão sequencial da regra de mapeamento (seed.py); mudar a regra gera versão nova e reprocessa a tabela.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da primeira gravação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "proposals",
    "objeto": "tabela",
    "descricao": "Proposição legislativa (PL, PEC, REQ etc.) de uma casa, com ementa oficial, situação e vínculo à lei que originou, quando houver.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da proposição, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa legislativa onde a proposição tramita; com tipo, número e ano é a chave única.",
        "sensivel": false
      },
      {
        "nome": "type",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo da proposição (PL, PLP, PEC, PLS, REQ, INC, EMC etc.), como a casa identifica.",
        "sensivel": false
      },
      {
        "nome": "number",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Número da proposição na casa, dentro do tipo e do ano.",
        "sensivel": false
      },
      {
        "nome": "year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ano da proposição na casa, parte da chave única (body_id, type, number, year).",
        "sensivel": false
      },
      {
        "nome": "summary_official",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ementa oficial como a casa publica, sem edição.",
        "sensivel": false
      },
      {
        "nome": "summary_plain",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Reescrita determinística da ementa, por regras, nunca opinião; nula quando não gerada.",
        "sensivel": false
      },
      {
        "nome": "can_become_law",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Indica se o tipo pode virar lei, pela lista de tipos de cada fonte (jobs camara_diario, senado_diario, assembleias).",
        "sensivel": false
      },
      {
        "nome": "status",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Situação de tramitação conforme a casa, sem normalização; nula quando a fonte não informa.",
        "sensivel": false
      },
      {
        "nome": "presented_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data de apresentação da proposição na casa, quando a fonte informa.",
        "sensivel": false
      },
      {
        "nome": "became_law_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Lei que a proposição originou, quando aprovada; apagar a lei zera o vínculo.",
        "sensivel": false
      },
      {
        "nome": "url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Página oficial da proposição na casa de origem.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "salaries",
    "objeto": "tabela",
    "descricao": "Subsídio pago e teto remuneratório por cargo, lugar e data de vigência, com a norma que o fixa como fonte; o site data a atualização pelo maior updated_at da tabela.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da linha (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "office_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Cargo (offices) a que o valor se aplica.",
        "sensivel": false
      },
      {
        "nome": "place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Lugar do cargo (município ou UF); nulo quando o valor é nacional, como o subsídio federal.",
        "sensivel": false
      },
      {
        "nome": "valid_from",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data de início da vigência do valor.",
        "sensivel": false
      },
      {
        "nome": "amount_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": false,
        "regra": "Valor mensal em centavos de real: subsídio pago (is_ceiling falso) ou teto constitucional (verdadeiro), que deriva do subsídio federal.",
        "sensivel": false
      },
      {
        "nome": "currency",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Código da moeda do valor. A carga grava sempre BRL.",
        "sensivel": false
      },
      {
        "nome": "is_ceiling",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Verdadeiro para o teto constitucional (CF art. 27 par. 2 e art. 29 VI); falso para o valor pago. Cada cargo tem um valor pago e um teto por data.",
        "sensivel": false
      },
      {
        "nome": "source_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Norma que fixa o valor (sources): DL 172/2022 para o subsídio federal, Constituição para os tetos, DL 276/2014 e DL 277/2014 para as datas anteriores.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi inserida no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha; a página mostra o máximo desta coluna como data de atualização.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "sanctions",
    "objeto": "tabela",
    "descricao": "Sanção de pessoa física por órgão de controle (TCU inabilitados; CGU CEIS e CNEP). Vínculo com pessoa só em casamento de alta confiança por nome civil e UF.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Sequencial da linha (identity).",
        "sensivel": false
      },
      {
        "nome": "source",
        "tipo": "categoria",
        "dominio": [
          "cgu_ceis",
          "cgu_cnep",
          "tcu_inabilitados"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Cadastro de origem: tcu_inabilitados (TCU), cgu_ceis ou cgu_cnep (CGU, Portal da Transparência).",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave da fonte: no TCU, processo|deliberação|nome (a fonte não tem id próprio); na CGU, id da sanção na API.",
        "sensivel": false
      },
      {
        "nome": "name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome do sancionado como a fonte escreve. CPF, CNPJ e NIS da fonte nunca são gravados (D131).",
        "sensivel": false
      },
      {
        "nome": "uf",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "UF da sanção como a fonte publica; na CGU é a UF do órgão sancionador, não a da pessoa (ver body_sphere).",
        "sensivel": false
      },
      {
        "nome": "municipality",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Município da sanção, como a fonte publica; nulo quando não traz.",
        "sensivel": false
      },
      {
        "nome": "process",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Número do processo na fonte (TCU); nulo quando não há.",
        "sensivel": false
      },
      {
        "nome": "decision",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Número da deliberação ou acórdão que aplicou a sanção; nulo quando não há.",
        "sensivel": false
      },
      {
        "nome": "decided_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data do acórdão ou da decisão que aplicou a sanção; nulo quando a fonte não traz.",
        "sensivel": false
      },
      {
        "nome": "final_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data do trânsito em julgado, que marca o início da inabilitação; nulo quando não há.",
        "sensivel": false
      },
      {
        "nome": "ends_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Fim da inabilitação ou da sanção; nulo quando a fonte não informa.",
        "sensivel": false
      },
      {
        "nome": "source_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Endereço da página oficial da sanção, para conferência.",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Pessoa em people, só com casamento de alta confiança por nome civil completo e UF (D132); nulo sem vínculo.",
        "sensivel": false
      },
      {
        "nome": "match_method",
        "tipo": "categoria",
        "dominio": [
          "nome_civil_uf"
        ],
        "unidade": null,
        "nulavel": true,
        "regra": "Método do casamento com a pessoa; hoje só nome civil e UF (nome_civil_uf).",
        "sensivel": false
      },
      {
        "nome": "match_confidence",
        "tipo": "percentual",
        "dominio": null,
        "unidade": "fracao_0_1",
        "nulavel": true,
        "regra": "Confiança do casamento com a pessoa, de 0 a 1 (check constraint); nulo sem vínculo.",
        "sensivel": false
      },
      {
        "nome": "match_note",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Motivo do casamento ou da falta de vínculo, em texto curto.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi gravada pela primeira vez no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco; atualizado por trigger a cada UPDATE.",
        "sensivel": false
      },
      {
        "nome": "sanction_kind",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Tipo da sanção na CGU (tipoSancao.descricaoResumida), como a API publica; nulo no TCU.",
        "sensivel": false
      },
      {
        "nome": "body",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Órgão sancionador, como a API da CGU publica (orgaoSancionador.nome); nulo no TCU.",
        "sensivel": false
      },
      {
        "nome": "body_sphere",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Esfera do órgão sancionador (Federal, Estadual ou Municipal). Só órgão estadual ou municipal casa por UF.",
        "sensivel": false
      },
      {
        "nome": "fine_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Valor da multa em centavos (valorMulta); vem só do CNEP, nulo nos demais cadastros.",
        "sensivel": false
      },
      {
        "nome": "ingest_run_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Run do coletor (ingest_runs) que gravou a linha por último (D338.4). Nulo até o job passar a preencher (F1).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "sapl_autorias",
    "objeto": "tabela",
    "descricao": "Autor de matéria legislativa em Câmara Municipal, pelo SAPL (Interlegis). Dado bruto da fonte: não alimenta proposals nem o modelo comum.",
    "colunas": [
      {
        "nome": "house_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Câmara Municipal (sapl_houses.id); apagada em cascata com a casa.",
        "sensivel": false
      },
      {
        "nome": "materia_sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Id da matéria no SAPL da Câmara; com house_id e autor_sapl_id forma a chave da linha.",
        "sensivel": false
      },
      {
        "nome": "autor_sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Id do autor no cadastro de autores do SAPL (vereador, Executivo, Mesa ou comissão).",
        "sensivel": false
      },
      {
        "nome": "autor_nome",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Nome do autor como o SAPL publica; nulo quando a fonte não traz.",
        "sensivel": false
      },
      {
        "nome": "parlamentar_sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Id do parlamentar no SAPL quando o autor é vereador; nulo para Executivo, Mesa ou comissão.",
        "sensivel": false
      },
      {
        "nome": "primeiro_autor",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Verdadeiro quando o autor é o primeiro da matéria, como o SAPL informa; nulo se a fonte não traz.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi gravada pela primeira vez no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco; atualizado por trigger a cada UPDATE.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "sapl_houses",
    "objeto": "tabela",
    "descricao": "Casa legislativa (câmara municipal ou assembleia) que publica seu acervo pelo SAPL do Interlegis: endereço, situação de acesso e legislatura usada pela carga.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave sequencial gerada pelo banco (identity); é a referência das tabelas sapl_* e das pendências do admin.",
        "sensivel": false
      },
      {
        "nome": "place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Lugar a que a casa pertence, de places: município, ou UF no caso de assembleia; uma casa por lugar.",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Órgão de legislative_bodies correspondente; nulo quando a casa ainda não foi ligada a um órgão cadastrado.",
        "sensivel": false
      },
      {
        "nome": "base_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Endereço raiz do SAPL da casa (https://sapl.cidade.uf.leg.br), de onde a carga lê; nulo enquanto não foi achado.",
        "sensivel": false
      },
      {
        "nome": "registry_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Página do registro do Interlegis em que o endereço foi achado, que é a prova do vínculo; nas assembleias, o próprio endereço do SAPL.",
        "sensivel": false
      },
      {
        "nome": "registry_status",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Situação de funcionamento como o Interlegis a publica no registro, por exemplo 'Funcionando', em texto livre.",
        "sensivel": false
      },
      {
        "nome": "status",
        "tipo": "categoria",
        "dominio": [
          "fora_do_ar",
          "ok",
          "robots_bloqueia",
          "sem_api",
          "sem_sapl_no_registro"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Resultado da última checagem: ok, sem_sapl_no_registro, sem_api, fora_do_ar ou robots_bloqueia; só casas ok entram na fila de carga.",
        "sensivel": false
      },
      {
        "nome": "note",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Explicação em texto livre do último resultado, gravada pelo ETL na falha, na ausência de legislatura ou na checagem.",
        "sensivel": false
      },
      {
        "nome": "legislature_number",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Número da legislatura em curso, como o SAPL informa; a carga só vale dentro dela.",
        "sensivel": false
      },
      {
        "nome": "legislature_start",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Início da legislatura em curso, como o SAPL informa; delimita os mandatos carregados.",
        "sensivel": false
      },
      {
        "nome": "legislature_end",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Fim da legislatura em curso, como o SAPL informa; delimita os mandatos carregados.",
        "sensivel": false
      },
      {
        "nome": "checked_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última checagem do endereço e da situação, feita pelo job SAPL ou pela administração.",
        "sensivel": false
      },
      {
        "nome": "loaded_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Momento da última carga completa com sucesso da casa; nulo enquanto a casa nunca carregou.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a casa foi registrada pela primeira vez no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da casa, pela carga ou por override da administração.",
        "sensivel": false
      },
      {
        "nome": "last_attempt_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Momento da última tentativa de carga, com sucesso ou não; a fila atende primeiro a casa com tentativa mais antiga.",
        "sensivel": false
      },
      {
        "nome": "last_outcome",
        "tipo": "categoria",
        "dominio": [
          "carregada",
          "falhou",
          "sem_legislatura"
        ],
        "unidade": null,
        "nulavel": true,
        "regra": "Resultado da última tentativa de carga: carregada, falhou ou sem_legislatura; nulo antes da primeira tentativa.",
        "sensivel": false
      },
      {
        "nome": "fail_count",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "contagem",
        "nulavel": false,
        "regra": "Número de falhas de carga seguidas; zera ao dar certo e aciona o recuo que define retry_after.",
        "sensivel": false
      },
      {
        "nome": "retry_after",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Até quando a fila pula esta casa após falhas seguidas (recuo); nulo quando a casa está liberada.",
        "sensivel": false
      },
      {
        "nome": "last_duration_s",
        "tipo": "medida",
        "dominio": null,
        "unidade": "segundos",
        "nulavel": true,
        "regra": "Duração, em segundos, da última tentativa de carga; dimensiona o orçamento de tempo da fila.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "sapl_mandatos",
    "objeto": "tabela",
    "descricao": "Mandato de parlamentar espelhado do SAPL de uma casa municipal, por legislatura.",
    "colunas": [
      {
        "nome": "house_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa do SAPL (sapl_houses) da qual o mandato foi copiado.",
        "sensivel": false
      },
      {
        "nome": "sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Id do mandato no SAPL; com house_id é a chave da linha.",
        "sensivel": false
      },
      {
        "nome": "parlamentar_sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Id do parlamentar no SAPL a quem o mandato pertence, dentro da mesma casa.",
        "sensivel": false
      },
      {
        "nome": "legislature_number",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Número da legislatura do mandato no SAPL; o ETL usa a legislatura vigente para filtrar.",
        "sensivel": false
      },
      {
        "nome": "started_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Início do mandato no SAPL (data_inicio_mandato).",
        "sensivel": false
      },
      {
        "nome": "ended_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Fim do mandato no SAPL (data_fim_mandato); nulo enquanto vigente.",
        "sensivel": false
      },
      {
        "nome": "titular",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Verdadeiro para titular e falso para suplente, conforme o campo do SAPL; nulo quando a fonte não informa.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "sapl_materias",
    "objeto": "tabela",
    "descricao": "Matéria legislativa de uma câmara municipal no SAPL (projeto, requerimento e outros), por casa e id da fonte. Fica fora de proposals, em sapl_*.",
    "colunas": [
      {
        "nome": "house_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa SAPL de origem (sapl_houses). Apagada junto com a casa (cascata).",
        "sensivel": false
      },
      {
        "nome": "sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Id da matéria no SAPL, único dentro da casa (chave com house_id).",
        "sensivel": false
      },
      {
        "nome": "type_sigla",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Sigla do tipo da matéria como publicada no SAPL da casa.",
        "sensivel": false
      },
      {
        "nome": "type_name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome por extenso do tipo da matéria, como publicado no SAPL da casa.",
        "sensivel": false
      },
      {
        "nome": "number",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Número da matéria dentro do tipo e do ano, como publicado no SAPL.",
        "sensivel": false
      },
      {
        "nome": "year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ano da matéria, como publicado no SAPL.",
        "sensivel": false
      },
      {
        "nome": "presented_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data de apresentação da matéria no SAPL. Nula quando a casa não informa.",
        "sensivel": false
      },
      {
        "nome": "summary",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ementa da matéria como publicada no SAPL.",
        "sensivel": false
      },
      {
        "nome": "in_progress",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Se a matéria está em tramitação no SAPL. Nulo quando a casa não informa o estado.",
        "sensivel": false
      },
      {
        "nome": "url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Página da matéria no SAPL da casa, para conferência na fonte.",
        "sensivel": false
      },
      {
        "nome": "text_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Link do PDF do texto original da matéria, quando a casa publica.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "sapl_parlamentares",
    "objeto": "tabela",
    "descricao": "Vereador ou deputado estadual publicado no SAPL (Interlegis), por casa legislativa, com o resultado do casamento com a pessoa do TSE; não alimenta as tabelas do modelo comum.",
    "colunas": [
      {
        "nome": "house_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa legislativa do SAPL (sapl_houses) a que o parlamentar pertence.",
        "sensivel": false
      },
      {
        "nome": "sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Id do parlamentar no próprio SAPL; é único por casa, junto com house_id.",
        "sensivel": false
      },
      {
        "nome": "nome_parlamentar",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome parlamentar como a casa publica no SAPL; é o primeiro critério do casamento com o TSE.",
        "sensivel": false
      },
      {
        "nome": "nome_completo",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Nome completo informado no SAPL; nulo quando a casa não publica.",
        "sensivel": false
      },
      {
        "nome": "sexo",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Primeira letra do campo sexo do SAPL (M ou F); nulo quando a casa não informa.",
        "sensivel": false
      },
      {
        "nome": "ativo",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Marca do SAPL que indica se o cadastro do parlamentar está ativo; nulo quando a casa não informa.",
        "sensivel": false
      },
      {
        "nome": "foto_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Link da foto no SAPL (campo fotografia), como a casa publica.",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Pessoa do TSE vinculada a esta linha, só com casamento único (match_status casado); nula nos demais casos.",
        "sensivel": false
      },
      {
        "nome": "match_status",
        "tipo": "categoria",
        "dominio": [
          "ambiguo",
          "casado",
          "fora_da_legislatura",
          "nao_tentado",
          "sem_candidato"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Resultado do casamento com os eleitos do TSE na legislatura atual: casado só com um candidato único pelo nome; ambiguo com mais de um; sem_candidato com nenhum.",
        "sensivel": false
      },
      {
        "nome": "match_note",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Motivo do status de casamento, sempre preenchido pela carga.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi inserida no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha pela carga.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "sapl_presencas",
    "objeto": "tabela",
    "descricao": "Registro de presença de um vereador numa sessão plenária de Câmara Municipal, pelo SAPL. Dado bruto da fonte: não alimenta attendance.",
    "colunas": [
      {
        "nome": "house_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Câmara Municipal (sapl_houses.id); apagada em cascata com a casa.",
        "sensivel": false
      },
      {
        "nome": "sessao_sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Id da sessão plenária no SAPL, da mesma casa (sapl_sessoes.sapl_id).",
        "sensivel": false
      },
      {
        "nome": "parlamentar_sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Id do parlamentar presente, no SAPL.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi gravada pela primeira vez no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco; atualizado por trigger a cada UPDATE.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "sapl_sessoes",
    "objeto": "tabela",
    "descricao": "Sessão legislativa espelhada do SAPL de uma casa municipal, com data, nome e situação de encerramento.",
    "colunas": [
      {
        "nome": "house_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa do SAPL (sapl_houses) à qual a sessão pertence.",
        "sensivel": false
      },
      {
        "nome": "sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Id da sessão no SAPL; com house_id é a chave da linha.",
        "sensivel": false
      },
      {
        "nome": "starts_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data da sessão.",
        "sensivel": false
      },
      {
        "nome": "starts_time",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Horário de início como o SAPL envia, em texto; nulo quando a fonte não informa.",
        "sensivel": false
      },
      {
        "nome": "name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome da sessão como o SAPL escreve, por exemplo: 1ª Ordinária da 2ª Sessão Legislativa da 20ª Legislatura.",
        "sensivel": false
      },
      {
        "nome": "type_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Código do tipo da sessão no SAPL; nulo quando não informado.",
        "sensivel": false
      },
      {
        "nome": "finished",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sessão encerrada segundo o SAPL; nulo quando a fonte não informa.",
        "sensivel": false
      },
      {
        "nome": "url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Página da sessão no SAPL.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "sapl_votos",
    "objeto": "tabela",
    "descricao": "Voto nominal de um vereador numa votação de Câmara Municipal, pelo SAPL, como a fonte escreve. Dado bruto: não alimenta votes.",
    "colunas": [
      {
        "nome": "house_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Câmara Municipal (sapl_houses.id); apagada em cascata com a casa.",
        "sensivel": false
      },
      {
        "nome": "sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Id do voto no SAPL; com house_id forma a chave da linha.",
        "sensivel": false
      },
      {
        "nome": "votacao_sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Id da votação no SAPL a que o voto pertence.",
        "sensivel": false
      },
      {
        "nome": "parlamentar_sapl_id",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Id do parlamentar que votou, no SAPL.",
        "sensivel": false
      },
      {
        "nome": "voto",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Voto como o SAPL escreve (ex.: Sim, Não, Abstenção, Não Votou); ? quando a fonte não traz o valor.",
        "sensivel": false
      },
      {
        "nome": "voted_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data e hora do voto (data_hora do SAPL); nulo quando a fonte não traz.",
        "sensivel": false
      },
      {
        "nome": "description",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Descrição da votação montada pela fonte (matéria, sessão e resultado), truncada em 2000 caracteres.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi gravada pela primeira vez no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco; atualizado por trigger a cada UPDATE.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "schema_migrations",
    "objeto": "tabela",
    "descricao": "Migrações SQL já aplicadas ao banco, com o hash do arquivo e o instante da aplicação; o deploy usa para aplicar só o que falta.",
    "colunas": [
      {
        "nome": "filename",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome do arquivo da migração em db/migrations; chave primária, comparada pelo db/migrate.sh e pelo deploy.",
        "sensivel": false
      },
      {
        "nome": "sha256",
        "tipo": "hash",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Hash SHA-256 do arquivo no momento da aplicação; db/migrate.sh compara com o arquivo atual.",
        "sensivel": false
      },
      {
        "nome": "applied_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a migração foi aplicada (padrão now()).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "session_agenda_items",
    "objeto": "tabela",
    "descricao": "Item da pauta de uma sessão (sessions), com posição, título e desfecho, e a proposição quando a pauta a identifica. Sem escritor no repositório.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria do item de pauta.",
        "sensivel": false
      },
      {
        "nome": "session_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Sessão a que o item pertence (sessions). Apagado junto com a sessão (cascata).",
        "sensivel": false
      },
      {
        "nome": "proposal_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Proposição do item, quando a pauta a identifica. Nula se não identifica; volta a nulo se a proposição for apagada.",
        "sensivel": false
      },
      {
        "nome": "position",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Posição do item na pauta da sessão. Única por sessão (unique com session_id).",
        "sensivel": false
      },
      {
        "nome": "title",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Título do item como aparece na pauta.",
        "sensivel": false
      },
      {
        "nome": "outcome",
        "tipo": "categoria",
        "dominio": [
          "adiado",
          "aprovado",
          "nao_votado",
          "rejeitado",
          "retirado"
        ],
        "unidade": null,
        "nulavel": true,
        "regra": "Desfecho do item, pela restrição check da migração inicial. Nulo enquanto não houve desfecho.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "sessions",
    "objeto": "tabela",
    "descricao": "Sessão de uma casa legislativa (deliberativa, solene, extraordinária etc.), com data, situação e o que a fonte publica sobre ela.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave uuid gerada pelo banco; a chave de negócio é (body_id, source_key).",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa legislativa que realizou a sessão, de legislative_bodies.",
        "sensivel": false
      },
      {
        "nome": "kind",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo da sessão como a fonte o nomeia (ordinária, extraordinária, solene etc.); sem check no banco.",
        "sensivel": false
      },
      {
        "nome": "is_deliberative",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Verdadeiro quando a sessão é deliberativa; só essas contam para a presença exibida em /sobre.",
        "sensivel": false
      },
      {
        "nome": "status",
        "tipo": "categoria",
        "dominio": [
          "agendada",
          "cancelada",
          "em_andamento",
          "encerrada"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Situação da sessão: agendada, em_andamento, encerrada ou cancelada, conforme a fonte.",
        "sensivel": false
      },
      {
        "nome": "starts_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora de início da sessão, como a fonte publica.",
        "sensivel": false
      },
      {
        "nome": "video_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Link da transmissão ou gravação da sessão na fonte; nulo quando a casa não publica vídeo.",
        "sensivel": false
      },
      {
        "nome": "official_url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Página oficial da sessão na casa, com pauta ou registro; nula quando a fonte não informa.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Código da sessão na fonte (id da Câmara ou do Senado), único por casa.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que o ETL gravou a sessão pela primeira vez.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última gravação pelo ETL, quando a fonte muda data, situação ou tipo.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "sources",
    "objeto": "tabela",
    "descricao": "Fonte de dados usada pelo produto (TSE, Câmara, Senado, Portal da Transparência, SAPL, curadoria e outras), com slug estável, nome, endereço oficial e licença.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave da fonte, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "slug",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador curto e estável da fonte (ex.: tse, camara, sapl:CODIGO), chave única usada pelos jobs.",
        "sensivel": false
      },
      {
        "nome": "name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome da fonte como aparece no site, conforme o cadastro de fontes (etl/cadastro/fontes.toml).",
        "sensivel": false
      },
      {
        "nome": "url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Endereço oficial da fonte (url_padrao do cadastro); para curadoria, o documento do repositório que registra a decisão.",
        "sensivel": false
      },
      {
        "nome": "license",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Licença ou base legal de uso da fonte (ex.: ODbL, CC0, decreto de dados abertos); nula quando não declarada.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da primeira gravação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "speech_topics",
    "objeto": "tabela",
    "descricao": "Tema atribuído a um discurso pela regra de classificação, em relação muitos para muitos entre speeches e topics. Sem escritor no repositório.",
    "colunas": [
      {
        "nome": "speech_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Discurso classificado (speeches). Apagado junto com o discurso (cascata).",
        "sensivel": false
      },
      {
        "nome": "topic_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Tema atribuído (topics). O tema não pode ser apagado enquanto houver vínculo (restrict).",
        "sensivel": false
      },
      {
        "nome": "rule_version",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Versão da regra que atribuiu o tema. Mudar a regra exige nova versão e reprocessamento, como em proposal_topics.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "speeches",
    "objeto": "tabela",
    "descricao": "Discurso de um parlamentar na Câmara ou no Senado, com resumo oficial e link, sem texto integral; carregado pelo ETL de extras do Parlamento.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave sequencial da linha, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Parlamentar que discursou (people). Não pode ser apagado enquanto tiver discurso (restrict).",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa do discurso (legislative_bodies): Câmara ou Senado.",
        "sensivel": false
      },
      {
        "nome": "occurred_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora do discurso, em UTC. O Senado traz só a data, gravada como meia-noite de Brasília.",
        "sensivel": false
      },
      {
        "nome": "summary",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Tipo do discurso e, quando a fonte traz, o resumo oficial separados por dois-pontos. Nunca o texto integral.",
        "sensivel": false
      },
      {
        "nome": "url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Link do texto ou do vídeo do discurso na fonte. Nulo quando a fonte não traz nenhum dos dois.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave do discurso na fonte, única por casa. A carga é idempotente por ela (unique com body_id).",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "staff_members",
    "objeto": "tabela",
    "descricao": "Servidor lotado em gabinete parlamentar, publicado pela casa (Câmara, via LAI), em snapshot que a carga seguinte substitui para o mesmo parlamentar.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave própria da linha, gerada pelo banco (uuid).",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Parlamentar do cadastro (people.id) em cujo gabinete o servidor está lotado.",
        "sensivel": false
      },
      {
        "nome": "name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome do servidor como a casa publica (lista de funcionários da Câmara), em formato de título pelo ETL.",
        "sensivel": false
      },
      {
        "nome": "role",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Cargo como a casa publica, ex.: Secretário parlamentar (SP01); nulo quando a fonte não informa.",
        "sensivel": false
      },
      {
        "nome": "monthly_salary_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": true,
        "regra": "Salário mensal em centavos de real. Nulo na Câmara, que não publica salário na lista de funcionários; nunca zero no lugar de ausência.",
        "sensivel": false
      },
      {
        "nome": "currency",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Código da moeda (ISO 4217); BRL em todas as cargas, por padrão da tabela.",
        "sensivel": false
      },
      {
        "nome": "as_of",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data da carga que gerou o snapshot; a equipe de hoje substitui a anterior do mesmo parlamentar.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave da fonte no formato camara:ponto funcional do servidor; única por servidor no banco.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi criada no banco (default now()).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha, mantido pelo trigger set_updated_at.",
        "sensivel": false
      },
      {
        "nome": "ingest_run_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Run de ingestão (ingest_runs.id) que gravou a linha por último (D338.4); nulo até o job passar a preencher (F1).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "stf_case_events",
    "objeto": "tabela",
    "descricao": "Movimento de um processo do STF (pauta, julgamento, vista, destaque, adiamento ou decisão), com a data em que ocorreu e o texto da fonte.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave uuid gerada pelo banco; a chave da fonte é source_key.",
        "sensivel": false
      },
      {
        "nome": "case_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Processo do STF a que o evento pertence, de stf_cases; apagado em cascata com o processo.",
        "sensivel": false
      },
      {
        "nome": "occurred_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Dia em que o evento ocorreu no tribunal, conforme o andamento publicado pelo STF.",
        "sensivel": false
      },
      {
        "nome": "kind",
        "tipo": "categoria",
        "dominio": [
          "adiamento",
          "decisao",
          "destaque",
          "julgamento",
          "pauta",
          "vista"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo do evento: pauta, julgamento, vista, destaque, adiamento ou decisão (conjunto fechado do check da 0001).",
        "sensivel": false
      },
      {
        "nome": "description",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Texto do andamento como vem da fonte do STF, em frase curta.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave do andamento na fonte, única na tabela; impede gravar o mesmo evento duas vezes.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que o evento foi gravado pela primeira vez.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última gravação do evento, quando o andamento é corrigido na fonte.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "stf_cases",
    "objeto": "tabela",
    "descricao": "Processo do STF acompanhado pelo site (ADI, ADPF, RE e outras classes), com número, relator, situação do julgamento e link ao portal oficial.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador do processo (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "class",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Classe processual do STF, como ADI, ADPF ou RE.",
        "sensivel": false
      },
      {
        "nome": "number",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Número do processo dentro da classe; com a classe forma a chave única.",
        "sensivel": false
      },
      {
        "nome": "title",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Título ou ementa curta do processo, como publicado pelo STF.",
        "sensivel": false
      },
      {
        "nome": "rapporteur_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Ministro relator (stf_ministers); nulo quando não há relator definido ou o ministro foi apagado.",
        "sensivel": false
      },
      {
        "nome": "status",
        "tipo": "categoria",
        "dominio": [
          "adiado",
          "destaque",
          "em_julgamento",
          "julgado",
          "pautado",
          "sem_data",
          "vista"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Situação do julgamento: pautado, em_julgamento, julgado, vista, destaque, adiado ou sem_data.",
        "sensivel": false
      },
      {
        "nome": "last_event_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data do último andamento conhecido do processo; nula quando não há andamento registrado.",
        "sensivel": false
      },
      {
        "nome": "url",
        "tipo": "url",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Link do processo no portal do STF.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da criação da linha no banco (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da última alteração da linha (timestamptz, UTC).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "stf_ministers",
    "objeto": "tabela",
    "descricao": "Ministro do STF com datas de posse e de saída, mandato presidencial que o indicou e foto; base dos relatores de stf_cases.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador do ministro (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome do ministro como publicado pelo STF; único junto com a data de posse.",
        "sensivel": false
      },
      {
        "nome": "appointed_by_term_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Mandato presidencial (government_terms) que indicou o ministro; nulo quando não mapeado.",
        "sensivel": false
      },
      {
        "nome": "took_office_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data de posse no cargo (data civil).",
        "sensivel": false
      },
      {
        "nome": "left_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Data de saída do cargo (aposentadoria ou outra); nula enquanto o ministro está em exercício.",
        "sensivel": false
      },
      {
        "nome": "photo_path",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Caminho da foto no armazenamento do site; nulo quando não há foto.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da criação da linha no banco (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da última alteração da linha (timestamptz, UTC).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "tax_revenues",
    "objeto": "tabela",
    "descricao": "Arrecadação de tributos por ano, mês, UF e tributo, em centavos de real; tabela da 0001 sem carga no ETL, substituída por w4_tax_revenue.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave uuid gerada pelo banco; a unicidade vem de (year, month, uf, tax).",
        "sensivel": false
      },
      {
        "nome": "year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ano de referência da arrecadação; a tabela está sem carga desde a 0001 (ver descricao).",
        "sensivel": false
      },
      {
        "nome": "month",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Mês de referência da arrecadação, de 1 a 12 (check da 0001).",
        "sensivel": false
      },
      {
        "nome": "uf",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sigla da UF; nulo significa total nacional (comentário da 0001).",
        "sensivel": false
      },
      {
        "nome": "tax",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome do tributo como a Receita o chama; sem conjunto fechado no banco.",
        "sensivel": false
      },
      {
        "nome": "amount_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": false,
        "regra": "Arrecadação em centavos de real, valor nominal sem correção pela inflação.",
        "sensivel": false
      },
      {
        "nome": "currency",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Moeda do valor (ISO 4217, char(3)); BRL, default da 0001.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi criada no banco pela migração 0001.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha; como não há gravação do ETL, o valor é o da criação pela migração 0001.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "topics",
    "objeto": "tabela",
    "descricao": "Tema fixo do produto que agrupa temas oficiais da Câmara; cada tema oficial cai em exatamente um tema do produto. Curadoria própria, regra v1 em jobs/seed.py.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador interno do tema (uuid).",
        "sensivel": false
      },
      {
        "nome": "slug",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador estável do tema, usado em person_period_stats.top_topics e em topic_slugs de pauta.",
        "sensivel": false
      },
      {
        "nome": "name",
        "tipo": "nome",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome do tema exibido ao público, como Saúde ou Segurança pública.",
        "sensivel": false
      },
      {
        "nome": "keywords",
        "tipo": "estrutura",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Temas oficiais da Câmara (proposicoesTemas) que caem neste tema, em texto exato; é a lista que o ETL de proposições casa.",
        "sensivel": false
      },
      {
        "nome": "rule_version",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Versão da regra de casamento (1 na v1); mudar a regra sobe o número e reprocessa proposal_topics.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi gravada pela primeira vez no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha no banco; atualizado por trigger a cada UPDATE.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "trips",
    "objeto": "tabela",
    "descricao": "Viagem oficial de uma pessoa, com datas, destino, motivo e custo. Nenhum job do ETL deste repositório grava esta tabela.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave da viagem, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Pessoa (people.id) que viajou; a exclusão da pessoa é bloqueada enquanto houver viagem.",
        "sensivel": false
      },
      {
        "nome": "starts_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Primeiro dia da viagem.",
        "sensivel": false
      },
      {
        "nome": "ends_on",
        "tipo": "data",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Último dia da viagem; nunca antes de starts_on (restrição trip_order).",
        "sensivel": false
      },
      {
        "nome": "destination",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Destino da viagem, como publicado na fonte.",
        "sensivel": false
      },
      {
        "nome": "purpose",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Motivo declarado da viagem, como publicado na fonte; nulo quando a fonte não informa.",
        "sensivel": false
      },
      {
        "nome": "cost_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "variavel",
        "nulavel": true,
        "regra": "Custo em centavos da moeda de currency (padrão BRL): a unidade depende de currency, por isso não é centavos_brl fixo.",
        "sensivel": false
      },
      {
        "nome": "currency",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Código ISO 4217 de três letras da moeda do custo; padrão BRL.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave do registro na fonte, única; permite localizar a viagem na origem.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da primeira gravação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "votes",
    "objeto": "tabela",
    "descricao": "Voto individual de um parlamentar em uma votação (voting_events), com o partido na data do voto; carregado de Câmara e Senado.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave sequencial da linha, gerada pelo banco.",
        "sensivel": false
      },
      {
        "nome": "voting_event_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Votação a que o voto se refere (voting_events). Apagado junto com a votação (cascata).",
        "sensivel": false
      },
      {
        "nome": "person_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Parlamentar que votou (people). Não pode ser apagado enquanto tiver voto (restrict).",
        "sensivel": false
      },
      {
        "nome": "party_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Partido do parlamentar na data do voto, não o atual (o atual vem de person_current_party). Nulo quando não se conhece.",
        "sensivel": false
      },
      {
        "nome": "value",
        "tipo": "categoria",
        "dominio": [
          "abstencao",
          "art17",
          "nao",
          "nao_votou",
          "obstrucao",
          "sim"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Voto: sim, nao, abstencao, obstrucao, art17 (presidente da sessão, que não vota pelo regimento) ou nao_votou (na Câmara, o rótulo Branco).",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento de criação da linha.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última alteração da linha.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "voting_events",
    "objeto": "tabela",
    "descricao": "Votação de uma casa legislativa (texto, destaque, urgência ou requerimento), com o resultado e as contagens de votos quando a fonte as publica.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Chave uuid gerada pelo banco; a chave de negócio é (body_id, source_key).",
        "sensivel": false
      },
      {
        "nome": "body_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Casa legislativa em que a votação ocorreu, de legislative_bodies.",
        "sensivel": false
      },
      {
        "nome": "session_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Sessão em que a votação foi feita, de sessions; nula quando a fonte não liga a votação a uma sessão.",
        "sensivel": false
      },
      {
        "nome": "proposal_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Proposição votada, de proposals; nula quando a votação não traz proposição identificada.",
        "sensivel": false
      },
      {
        "nome": "occurred_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da votação, como a fonte publica.",
        "sensivel": false
      },
      {
        "nome": "kind",
        "tipo": "categoria",
        "dominio": [
          "destaque",
          "outro",
          "requerimento",
          "texto",
          "urgencia"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Tipo da votação: texto, destaque, urgência, requerimento ou outro (conjunto fechado do check da 0001).",
        "sensivel": false
      },
      {
        "nome": "is_nominal",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Verdadeiro quando há voto individual de cada parlamentar; falso na votação simbólica, que não tem voto por pessoa.",
        "sensivel": false
      },
      {
        "nome": "description",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Descrição da votação em texto livre, como a fonte a apresenta.",
        "sensivel": false
      },
      {
        "nome": "result",
        "tipo": "categoria",
        "dominio": [
          "aprovado",
          "rejeitado"
        ],
        "unidade": null,
        "nulavel": true,
        "regra": "Desfecho da votação, aprovado ou rejeitado; nulo quando a fonte não informa.",
        "sensivel": false
      },
      {
        "nome": "yes_count",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "votos",
        "nulavel": true,
        "regra": "Número de votos sim, quando a fonte publica a contagem; nulo quando não publica.",
        "sensivel": false
      },
      {
        "nome": "no_count",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "votos",
        "nulavel": true,
        "regra": "Número de votos não, quando a fonte publica a contagem; nulo quando não publica.",
        "sensivel": false
      },
      {
        "nome": "abstain_count",
        "tipo": "contagem",
        "dominio": null,
        "unidade": "votos",
        "nulavel": true,
        "regra": "Número de abstenções, quando a fonte publica a contagem; nulo quando não publica.",
        "sensivel": false
      },
      {
        "nome": "source_key",
        "tipo": "identificador_externo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Código da votação na fonte (id da Câmara ou do Senado), único por casa.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que o ETL gravou a votação pela primeira vez.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última gravação pelo ETL, quando a fonte corrige a votação ou as contagens.",
        "sensivel": false
      },
      {
        "nome": "is_secret",
        "tipo": "indicador",
        "dominio": null,
        "unidade": null,
        "nulavel": true,
        "regra": "Votação secreta segundo a fonte: verdadeiro = secreta (Senado: votacaoSecreta = S), falso = aberta, nulo = a fonte não informa.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "w4_tax_revenue",
    "objeto": "tabela",
    "descricao": "Arrecadação federal mensal por UF e tributo, da Receita Federal, em centavos de real nominais (sem correção); alimenta a página /impostos.",
    "colunas": [
      {
        "nome": "year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ano de referência; o ETL grava a partir de 2013, porque antes a fonte não traz a Receita Previdenciária de forma comparável.",
        "sensivel": false
      },
      {
        "nome": "month",
        "tipo": "ordem",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Mês de referência, de 1 a 12 (check da 0040).",
        "sensivel": false
      },
      {
        "nome": "uf",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Sigla da UF; a Receita publica uma linha por UF e mês, e a tabela não guarda o total nacional.",
        "sensivel": false
      },
      {
        "nome": "tax",
        "tipo": "categoria",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Nome da coluna da Receita para o tributo, sem renomear (COFINS, PIS/PASEP, CSLL, Receita Previdenciária etc.).",
        "sensivel": false
      },
      {
        "nome": "amount_cents",
        "tipo": "moeda",
        "dominio": null,
        "unidade": "centavos_brl",
        "nulavel": false,
        "regra": "Arrecadação em centavos de real, valor nominal sem correção; célula vazia na fonte não é gravada, nunca vira zero.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Última gravação pelo ETL da linha, no job de arrecadação federal (arrecadacao-estado.csv).",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "w4_yearly_indicators",
    "objeto": "tabela",
    "descricao": "Indicador econômico nacional por ano (PIB, IPCA, Selic e desemprego) com a série oficial usada, para a página de governos; um valor por indicador e ano.",
    "colunas": [
      {
        "nome": "indicator",
        "tipo": "categoria",
        "dominio": [
          "desemprego_media",
          "ipca_acumulado",
          "pib_variacao",
          "selic_meta_fim_ano"
        ],
        "unidade": null,
        "nulavel": false,
        "regra": "Série publicada: desemprego médio anual, IPCA acumulado em 12 meses, variação do PIB em volume ou Selic meta em 31/12 (regra em governos_indicadores.py).",
        "sensivel": false
      },
      {
        "nome": "year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ano de referência do valor; o ano em andamento não entra na carga.",
        "sensivel": false
      },
      {
        "nome": "value",
        "tipo": "percentual",
        "dominio": null,
        "unidade": "percentual_0_100",
        "nulavel": false,
        "regra": "Valor em por cento (3,0 = 3%); a Selic é % ao ano. Valor ausente na fonte não é gravado, nunca zero.",
        "sensivel": false
      },
      {
        "nome": "unit",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Unidade como a fonte rotula: % para as três séries do IBGE e % a.a. para a Selic (value já está em por cento).",
        "sensivel": false
      },
      {
        "nome": "source_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Fonte oficial da série (sources): IBGE SIDRA para PIB, IPCA e desemprego; Banco Central SGS para a Selic.",
        "sensivel": false
      },
      {
        "nome": "series_ref",
        "tipo": "texto",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Tabela e variável SIDRA ou série SGS usadas, para auditoria (ex.: SIDRA 6784 v9810; SGS 432).",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento em que a linha foi inserida no banco.",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Momento da última alteração da linha pela carga.",
        "sensivel": false
      }
    ]
  },
  {
    "tabela": "yearly_indicators",
    "objeto": "tabela",
    "descricao": "Valor anual de um indicador (PIB, IPCA, desemprego etc.) por lugar e ano, com a unidade e a fonte oficial de cada série.",
    "colunas": [
      {
        "nome": "id",
        "tipo": "identificador",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Identificador da linha (uuid gerado pelo banco).",
        "sensivel": false
      },
      {
        "nome": "place_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Lugar ao qual o indicador se refere (places); apagada em cascata junto com o lugar.",
        "sensivel": false
      },
      {
        "nome": "year",
        "tipo": "ano",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Ano de referência do indicador.",
        "sensivel": false
      },
      {
        "nome": "indicator",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Código do indicador, como pib_real_var, ipca ou desemprego; com place_id e year é único.",
        "sensivel": false
      },
      {
        "nome": "value",
        "tipo": "medida",
        "dominio": null,
        "unidade": "variavel",
        "nulavel": false,
        "regra": "Valor do indicador no ano; a unidade é a da coluna unit (por exemplo % ou R$), não moeda nem contagem fixa.",
        "sensivel": false
      },
      {
        "nome": "unit",
        "tipo": "codigo",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Unidade textual da série, como % ou R$; diz como ler value.",
        "sensivel": false
      },
      {
        "nome": "source_id",
        "tipo": "referencia",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Fonte oficial da série (sources), obrigatória para rastrear o valor.",
        "sensivel": false
      },
      {
        "nome": "created_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da criação da linha no banco (timestamptz, UTC).",
        "sensivel": false
      },
      {
        "nome": "updated_at",
        "tipo": "instante",
        "dominio": null,
        "unidade": null,
        "nulavel": false,
        "regra": "Data e hora da última alteração da linha (timestamptz, UTC).",
        "sensivel": false
      }
    ]
  }
];
