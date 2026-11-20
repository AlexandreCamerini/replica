// SQL da tela de Revisão (F5a). SÓ leitura, SEM texto em português dentro das strings (o teste de "nenhuma consulta escreve" varre palavras do SQL).
// Pura: sem server-only, sem Next. Quem executa é consultas-revisao.ts.
//
// ORDEM FIXA: a do `SQL_FILA` do ETL (sql.ts), letra por letra: classe, tipo, vencimento, cobertura do recorte, id (restrição 7). Nenhum filtro nem ordem por pessoa, partido ou popularidade.
// PAGINAÇÃO POR CURSOR (sem corte fixo): o cursor é o id de uma linha de referência; a posição é a tupla de ordenação dessa linha, lida da própria tabela (sem estado no servidor).
// A tupla troca cada `nulls last` por um indicador de nulo mais o valor com sentinela, o que ordena igual e permite comparar linha a linha:
//   (posição da classe, posição do tipo, vence_em é nulo, vence_em ou -infinity, cobertura é nula, cobertura ou 0, id)
// Os instantes ficam em timestamptz no banco (microssegundos); nada passa por Date do JavaScript.

const CLASSES_SQL = "array['vinculo_sapl', 'cobertura', 'contato_mandato', 'identidade']::text[]";
const TIPOS_SQL = "array['divergencia', 'mudanca', 'duplicata', 'confirmacao']::text[]";

const COLUNAS_CHAVE = (a: string): string =>
  `array_position(${CLASSES_SQL}, ${a}classe), array_position(${TIPOS_SQL}, ${a}tipo), ${a}vence_em is null, coalesce(${a}vence_em, '-infinity'::timestamptz), ${a}cobertura_recorte is null, coalesce(${a}cobertura_recorte, 0), ${a}id`;
const CHAVE = (a: string): string => `(${COLUNAS_CHAVE(a)})`;

/** Mesma ordem de SQL_FILA. */
export const ORDEM_FILA_SQL = `order by array_position(${CLASSES_SQL}, classe),
         array_position(${TIPOS_SQL}, tipo),
         vence_em asc nulls last,
         cobertura_recorte asc nulls last,
         id`;

/** Ordem inversa exata (para ler a página ANTERIOR; o resultado é revertido no código). */
export const ORDEM_FILA_INVERSA_SQL = `order by array_position(${CLASSES_SQL}, classe) desc,
         array_position(${TIPOS_SQL}, tipo) desc,
         vence_em desc nulls first,
         cobertura_recorte desc nulls first,
         id desc`;

// Filtros: $1 classe, $2 tipo de pendência, $3 vencimento, $4 só reabertas (boolean), $5 UF ('sem' = sem UF), $6 fonte ('sem' = sem fonte), $7 prefixo do campo (a parte antes do primeiro dois-pontos, ou o campo inteiro; nunca o valor).
// Vencimento: vencidas / 24 h / 7 dias / sem prazo, em faixas que não se sobrepõem.
const FILTROS = `where status = 'aberta'
  and ($1::text is null or classe = $1::text)
  and ($2::text is null or tipo = $2::text)
  and ($3::text is null
       or ($3::text = 'vencidas' and vence_em < now())
       or ($3::text = '24h' and vence_em >= now() and vence_em < now() + interval '24 hours')
       or ($3::text = 'semana' and vence_em >= now() and vence_em < now() + interval '7 days')
       or ($3::text = 'sem_prazo' and vence_em is null))
  and ($4::boolean is not true or reaberta)
  and ($5::text is null or ($5::text = 'sem' and uf is null) or uf::text = $5::text)
  and ($6::text is null or ($6::text = 'sem' and fonte_slug is null) or fonte_slug = $6::text)
  and ($7::text is null or split_part(campo, ':', 1) = $7::text)`;

// `id`, `vence_em` e `cobertura_recorte` saem SEM alias nem cast: um alias com o mesmo nome faria o `order by` valer para a coluna de saída (texto, float) e não para a de origem.
const COLUNAS = `id, classe, registro_chave, campo, tipo, pergunta, reaberta, motivo_reabertura, vence_em, cobertura_recorte, uf::text as uf, fonte_slug,
       exists (select 1 from adm_pedidos_decisao pd where pd.pendencia_id = adm_pendencias.id and pd.status in ('na_fila', 'em_execucao')) as pedido_ativo`;

/** Página para a FRENTE. $8 = id de referência (null = do começo), $9 = limite (use tamanho + 1 para saber se há próxima). */
export const SQL_REVISAO_PAGINA = `select ${COLUNAS}
from adm_pendencias
${FILTROS}
  and ($8::text is null or ${CHAVE("")} > (select ${COLUNAS_CHAVE("r.")} from adm_pendencias r where r.id = $8::text::uuid))
${ORDEM_FILA_SQL}
limit $9::int
`;

/** Página ANTERIOR à referência $8 (lida em ordem inversa). */
export const SQL_REVISAO_PAGINA_ANTES = `select ${COLUNAS}
from adm_pendencias
${FILTROS}
  and ${CHAVE("")} < (select ${COLUNAS_CHAVE("r.")} from adm_pendencias r where r.id = $8::text::uuid)
${ORDEM_FILA_INVERSA_SQL}
limit $9::int
`;

/** Quantas pendências abertas há com estes filtros (parâmetros $1 a $7). */
export const SQL_REVISAO_CONTAGEM = `select count(*)::int as total
from adm_pendencias
${FILTROS}
`;

/** Fontes que existem em pendências abertas (opções do filtro). */
export const SQL_REVISAO_FONTES = `select distinct fonte_slug from adm_pendencias where status = 'aberta' and fonte_slug is not null order by fonte_slug
`;

/** Prefixos de campo que existem em pendências abertas (opções do filtro "Campo"): sem o valor que `contato_mandato` guarda depois do dois-pontos. */
export const SQL_REVISAO_CAMPOS = `select distinct split_part(campo, ':', 1) as prefixo from adm_pendencias where status = 'aberta' order by 1
`;

/** Uma pendência pelo id ($1): onde ela está (classe, registro, campo) e se segue aberta. */
export const SQL_REVISAO_PENDENCIA = `select id::text as id, classe, registro_chave, campo, tipo, status from adm_pendencias where id = $1::text::uuid
`;

/** A primeira pendência aberta de um registro (classe $1, chave $2), na ordem do campo: a que o painel seleciona quando se chega pelo registro. */
export const SQL_REVISAO_PENDENCIA_DO_REGISTRO = `select id::text as id from adm_pendencias where classe = $1::text and registro_chave = $2::text and status = 'aberta' order by campo, id limit 1
`;

/** Ações de decisão ainda ativas (na fila ou executando) para um conjunto de pendências ($1 = JSON de uuids): quais já têm decisão a caminho. */
export const SQL_REVISAO_PEDIDOS_ATIVOS = `select pendencia_id::text as pendencia_id, acao, status from adm_pedidos_decisao
where status in ('na_fila', 'em_execucao') and pendencia_id in (select x::uuid from jsonb_array_elements_text($1::text::jsonb) as x)
`;

export const CONSULTAS_REVISAO: Readonly<Record<string, string>> = {
  SQL_REVISAO_PAGINA,
  SQL_REVISAO_PAGINA_ANTES,
  SQL_REVISAO_CONTAGEM,
  SQL_REVISAO_FONTES,
  SQL_REVISAO_CAMPOS,
  SQL_REVISAO_PENDENCIA,
  SQL_REVISAO_PENDENCIA_DO_REGISTRO,
  SQL_REVISAO_PEDIDOS_ATIVOS,
};
