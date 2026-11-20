# F1 · Classificação dos 26 `delete from` dos jobs (D338.3a)

Origem: `grep -rn "delete from" etl/civico_etl/jobs/*.py` em `376cdfc`. A classificação foi feita por um subagente e conferida por amostragem na sessão orquestradora.

Política adotada:
- **AUSENTES**: passa pelo `portao.apagar` com trava de proporção (padrão 10% do denominador).
- **SUBSTITUI_ESCOPO**: passa pelo `portao.apagar` só para registro (`limite=None`). O encolhimento é pego pelo contrato de volume (`portao.medir`).
- **REPARO_OU_LIMPEZA**: fica como está.

| arquivo:linha | classe | tabela | escopo (denominador) | dataset |
|---|---|---|---|---|
| camara_equipe.py:52 | AUSENTES | staff_members | `source_key like 'camara:%'` | camara.equipe |
| camara_diario.py:898 | AUSENTES | expenses | `body_id` + prefixo `cota{ano}` / `cotaapi{ano}` | camara.despesas.{ano}, camara.despesasapi.{ano} |
| agenda_congresso.py:190 | AUSENTES | agenda_items | itens dos eventos relidos | agenda.camara.*, agenda.senado.* |
| assembleias.py:429 | AUSENTES | expenses | `body_id` + ano | alemg/alesp.despesas.{y} |
| tse_votos_contas.py:438 | AUSENTES | campaign_finance_by_origin, campaign_finance_donors | `source_key like 'tse:{ano}:%'` | tse.contas.{ano} |
| sancoes.py:176 | AUSENTES | sanctions | `source='tcu_inabilitados'` | sancoes.tcu_inabilitados |
| sancoes.py:281 | AUSENTES (já tinha trava própria `len*2 < have`) | sanctions | `source=%s` | cgu.ceis, cgu.cnep |
| assembleias.py:409 | SUBSTITUI_ESCOPO | proposal_authors | `body_id` + ano | alemg/alesp.proposicoes.{y} |
| camara_presenca.py:154 | SUBSTITUI_ESCOPO | attendance | `body_id` + ano | camara.presenca.{ano} |
| parlamento_extras.py:125 | SUBSTITUI_ESCOPO | mandate_contacts | mandatos lidos, fonte camara/senado | parlamento.extras |
| derive_stats.py:196 | AUSENTES sobre dado derivado, fora de `run` | party_memberships | tabela inteira (reconstrução) | — (fica como está; F4 ou F6) |
| camara_diario.py:953, identity_bug038.py:281, tse_bug032.py:243/247/274/353, seed.py:121/128, tse_bug035.py:121, tse_candidatos.py:438/542/543/544, identity_bug033.py:208, senado_extras.py:33 | REPARO_OU_LIMPEZA | — | — | — |

Casos esquisitos:
- `assembleias.py:429` filtra só por casa e ano, sem prefixo de chave.
- `agenda_congresso.py:190` apaga todos os itens de um evento cuja pauta voltou 404.
- `camara_diario.py:898` no prefixo `cotaapi`, onde lista vazia é legítima com denominador 0.
