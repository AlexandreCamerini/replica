// SQL do Dicionário (D338.5 / F5b). SÓ LEITURA, lida pelo role admin_central (cad_colunas, cad_conjuntos, cad_referencias, adm_alertas_referencia).
// Parâmetros sempre com cast explícito. O que vem da URL (aba de referências) passa por lista fechada em dicionario.ts ANTES de virar parâmetro.
// `cad_referencias` é a vista da migração 0190: o admin_central não lê as ref_* (0173), só ela. Datas puras saem como texto ISO (sem fuso); dominio sai como jsonb.

export const SQL_DIC_COLUNAS = `
select tabela, coluna, ordem, objeto, tipo_negocio, to_jsonb(dominio) as dominio, unidade, nulavel, regra, sensivel, legivel_publico
from cad_colunas
order by tabela, ordem, coluna`;

// Conjuntos cuja tabela_destino está declarada: origem (conjunto + fonte) e regras de normalização versionadas de cada tabela.
export const SQL_DIC_CONJUNTOS = `
select tabela_destino as tabela, dataset, fonte_slug, regras_normalizacao
from cad_conjuntos
where tabela_destino is not null
order by tabela_destino, dataset`;

// Resumo das referências (sem filtro): alimenta a contagem de vencidas na navegação por abas.
export const SQL_DIC_REF_RESUMO = `
select count(*)::int as total,
       count(*) filter (where vencida)::int as vencidas,
       count(*) filter (where not vencida and (valido_ate - current_date) <= 30)::int as vencem
from cad_referencias`;

// Referências, vencidas primeiro e depois por validade (ordem fixa). $1 = tabela ('' = todas), $2 = situação ('' | vencida | vence | em_dia). O relógio é o do banco.
export const SQL_DIC_REFERENCIAS = `
select tabela, chave, valor, url_evidencia, conferido_em::text as conferido_em, valido_ate::text as valido_ate, vencida, (valido_ate - current_date)::int as dias
from cad_referencias
where ($1::text = '' or tabela = $1::text)
  and ($2::text = ''
       or ($2::text = 'vencida' and vencida)
       or ($2::text = 'vence' and not vencida and (valido_ate - current_date) <= 30)
       or ($2::text = 'em_dia' and (valido_ate - current_date) > 30))
order by vencida desc, valido_ate asc, tabela asc, chave asc
limit 500`;

export const SQL_DIC_ALERTAS = `
select tabela, chave, motivo, valido_ate::text as valido_ate, aberto_em
from adm_alertas_referencia
where resolvido_em is null
order by valido_ate asc, tabela asc, chave asc
limit 200`;

export const CONSULTAS_DICIONARIO = { SQL_DIC_COLUNAS, SQL_DIC_CONJUNTOS, SQL_DIC_REF_RESUMO, SQL_DIC_REFERENCIAS, SQL_DIC_ALERTAS } as const;
