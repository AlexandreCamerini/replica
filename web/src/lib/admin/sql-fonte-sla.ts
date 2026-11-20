// SLA da fonte calculada NA HORA pelo console (D338.F4.d: a varredura do ETL só roda quando algum run fecha; com o ETL parado nada degrada sozinho).
// Texto puro, só leitura, sem Next e sem banco: importável pelos testes e por qualquer consulta da central (Fontes e Visão geral usam a MESMA regra).
// Regra espelho de `SQL_SLA_VENCIDAS` (etl/civico_etl/avaliacao.py): última leitura boa = max(dataset_stamps.refreshed_at) das linhas da fonte (sources.slug = cad_fontes.slug);
// SLA vigente = coalesce(cad_fonte_estado.sla_horas_efetivo, cad_fontes.sla_horas); vencida = agora > última leitura boa + SLA. Diferença deliberada: fonte `suspensa` ou
// `aposentada` não é "SLA vencida" (a pessoa a parou; o alerta dela é o do estado) e fonte sem SLA ou sem leitura boa nunca é marcada (não há prazo a medir).

/** CTE reutilizável: `with fonte_sla as (...), fonte_sla_calc as (...)`; colunas de fonte_sla_calc: fonte_slug, estado, sla_horas, ultima_boa, proxima_prevista, sla_vencida. Sem parâmetros. */
export const CTE_FONTE_SLA = `fonte_sla as (
  select f.slug as fonte_slug,
         coalesce(e.estado, 'ativa') as estado,
         coalesce(e.sla_horas_efetivo, f.sla_horas) as sla_horas,
         (select max(ds.refreshed_at) from dataset_stamps ds join sources s on s.id = ds.source_id where s.slug = f.slug) as ultima_boa
  from cad_fontes f left join cad_fonte_estado e on e.fonte_slug = f.slug
), fonte_sla_calc as (
  select fonte_slug, estado, sla_horas, ultima_boa,
         case when sla_horas is not null and ultima_boa is not null then ultima_boa + make_interval(hours => sla_horas) end as proxima_prevista,
         (estado in ('ativa', 'degradada') and sla_horas is not null and ultima_boa is not null and now() > ultima_boa + make_interval(hours => sla_horas)) as sla_vencida
  from fonte_sla
)`;

/** Fontes com SLA vencida agora (só leitura). Colunas: fonte_slug, estado, sla_horas, ultima_boa, proxima_prevista. */
export const SQL_FONTES_SLA_VENCIDA = `with ${CTE_FONTE_SLA}
select fonte_slug, estado, sla_horas, ultima_boa, proxima_prevista from fonte_sla_calc where sla_vencida order by proxima_prevista, fonte_slug
`;

/** Mesma regra em TypeScript, para a tela e para os testes: `agora` e `ultimaBoa` em ISO ou Date; sem SLA ou sem leitura boa = false; só `ativa` e `degradada`. */
export function slaVencida(p: { estado: string; slaHoras: number | null; ultimaBoa: string | Date | null; agora: string | Date }): boolean {
  if (p.estado !== "ativa" && p.estado !== "degradada") return false;
  if (p.slaHoras === null || !Number.isFinite(p.slaHoras) || p.slaHoras <= 0 || p.ultimaBoa === null) return false;
  const boa = new Date(p.ultimaBoa).getTime();
  const agora = new Date(p.agora).getTime();
  if (Number.isNaN(boa) || Number.isNaN(agora)) return false;
  return agora > boa + p.slaHoras * 3_600_000;
}
