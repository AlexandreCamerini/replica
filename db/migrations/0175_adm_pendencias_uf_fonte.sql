-- D338 · F5a: filtros por UF e por fonte na fila de revisão (coletor-ux-spec.md §0 e §3.4).
-- Aditiva: duas colunas anuláveis e dois índices parciais em adm_pendencias. Nenhuma coluna, política ou grant existente muda;
-- a ordem fixa da fila (restrição 7, índice adm_pendencias_fila_idx) não é tocada, e nenhuma coluna aqui permite ordenar por pessoa, partido ou popularidade.
--   uf          sigla da UF do território da pendência (2 letras maiúsculas), ou null quando a pendência não tem território.
--   fonte_slug  slug da fonte da evidência (mesmo domínio de adm_propostas.fonte_slug), ou null quando não há proposta com fonte.
-- Quem grava novas pendências (ETL, fora da F5a) passa a preencher as duas colunas; a tela trata null como "sem UF" / "sem fonte" e só filtra pelo que existe.
-- Reabrir ou decidir continua regido por adm_pendencias_guard (só `status` é validado): o preenchimento abaixo não muda status.
-- Para desfazer: drop index adm_pendencias_uf_idx, adm_pendencias_fonte_idx; alter table adm_pendencias drop column uf, drop column fonte_slug;

alter table adm_pendencias
  add column if not exists uf char(2) check (uf is null or uf ~ '^[A-Z]{2}$'),
  add column if not exists fonte_slug text check (fonte_slug is null or btrim(fonte_slug) <> '');

-- Preenchimento do que já existe, só onde a origem é inequívoca.
-- cobertura: a chave é '<ibge>:<dataset>' e o território é um lugar de `places`.
update adm_pendencias p
   set uf = pl.uf
  from places pl
 where p.classe = 'cobertura'
   and p.uf is null
   and pl.ibge_code = split_part(p.registro_chave, ':', 1)
   and pl.uf is not null;

-- fonte: a da proposta mais antiga ligada à pendência, quando ela declara uma.
update adm_pendencias p
   set fonte_slug = x.fonte_slug
  from (
    select distinct on (pp.pendencia_id) pp.pendencia_id, pr.fonte_slug
      from adm_pendencia_propostas pp
      join adm_propostas pr on pr.id = pp.proposta_id
     where pr.fonte_slug is not null and btrim(pr.fonte_slug) <> ''
     order by pp.pendencia_id, pr.criada_em, pr.id
  ) x
 where p.id = x.pendencia_id
   and p.fonte_slug is null;

-- Filtros da fila (só pendências abertas, como o índice da ordem fixa).
create index if not exists adm_pendencias_uf_idx on adm_pendencias (uf) where status = 'aberta' and uf is not null;
create index if not exists adm_pendencias_fonte_idx on adm_pendencias (fonte_slug) where status = 'aberta' and fonte_slug is not null;
