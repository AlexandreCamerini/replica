# F3a · Referência (D338.5) — evidências (2026-11-20)

Banco: `d338_f3a` no socket `/tmp/claude/pgs:54329` (migrações 0001–0158 + `seed` + `tests/fixtures/base.sql`; depois 0170–0172).

## Entrega
- `db/migrations/0170_ref_tabelas.sql`: 7 tabelas `ref_*` (governo_uf, governador_excecao, prefeito_excecao, presidente_tse, cota_deputado, vereador_faixa, vereador_excecao), todas com `url_evidencia` (https), `conferido_em`, `valido_ate`; RLS ligada, sem policy e sem grant.
- `db/migrations/0171_ref_carga.sql`: carga gerada das constantes do `checks.py` anterior (valores idênticos). `conferido_em` = data do comentário do código (03/11/2026; vereador 04/11/2026); `valido_ate` = `conferido_em + 90`.
- `db/migrations/0172_adm_alertas_referencia.sql`: tabela de alertas; `select` + policy `admin_central_le` para `admin_central`; nenhuma escrita.
- `etl/civico_etl/jobs/checks.py`: o SQL dos checks lê `ref_*` (nenhum `values (...)` de dado); `carregar_referencia(conn)`; `_alertas_referencia(conn)` abre/fecha alertas por conexão própria (o `check` não comita a dele; falha de gravação vira aviso e não muda o resultado).
- Compatibilidade: `GOVERNO_POR_UF`, `PRESIDENTE_TSE` etc. continuam importáveis de `checks` (testes antigos os importam) via `__getattr__` de módulo, que lê o banco na 1ª vez (ETL_DATABASE_URL/DATABASE_URL; sem eles, o banco local 54329). `vereador_seats` usa `ref_vereador_faixa`.
- `etl/tests/test_referencia.py`: 14 testes (sem dado literal no código; contagens e evidência; `carregar_referencia` reproduz as constantes; vencida gera alerta, é idempotente e fecha ao reconferir, sem mudar o resultado do check; grants).

## Aceite
1. `grep -n "GOVERNO_POR_UF\|PRESIDENTE_TSE" etl/civico_etl/jobs/checks.py`: só nomes (loader, `__getattr__`, texto de log/nome de check). Nenhum dado literal; o teste `test_checks_py_nao_tem_dado_literal` trava.
2. `civico-etl check` antes/depois no mesmo banco: `f3a-check-antes.txt`, `f3a-check-depois.txt`, `f3a-check-diff.txt` (diff vazio, sem o carimbo de hora; 5 invariantes quebradas nos dois por falta de carga no banco de teste).
3. Referência vencida gera alerta: `test_referencia_vencida_gera_alerta_e_reconferencia_fecha`.
4. Suíte do ETL: 1113 passed, 8 failed, 178 errors, 33 skipped. Ver abaixo.

## Suíte: o que não está verde e por quê
- **Ambiente (não é da F3a):** `ModuleNotFoundError: anthropic` no venv do repo (sem rede no sandbox para instalar): test_contrato_cadeia, test_admin_pedidos/parecer/chaves/endurece (fixtures), test_rascunho_batch, test_verificar_*, test_verificacao_eval, test_drafting.
- **Causado por esta frente, em arquivo que não é dela (pendência de integração):** qualquer tabela `adm_*` nova quebra testes de expectativa exata:
  - `tests/test_admin_grants.py` (4): incluir `adm_alertas_referencia` em `ADM` (`select` + policy `admin_central_le`).
  - `tests/test_admin_migracao.py` (2): incluir `adm_alertas_referencia` em `TABELAS_ADM`.
  Não editei (regra de arquivos exclusivos; F5a e F1 também podem acrescentar `adm_*` e mexer nas mesmas linhas). A integração deve somar as tabelas de todas as frentes uma vez.

## Pendências registradas
- `derive_stats.EXECUTIVO_FORA_DO_TSE` (F1) ainda duplica a lista de governo (o comentário do `GOVERNO_POR_UF` antigo pedia manter as duas em sincronia).
- `stamp_regua_h`/`STAMP_*` ficam em `checks.py`: derivam de `schedule.TASKS`, não são dado de referência.
- Console (F5a) lê `adm_alertas_referencia`; não há UI nesta frente.
