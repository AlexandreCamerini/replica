# F3b · Dicionário de dados: evidências

Banco: `d338_f3b_2` (migrações 0001-0182 do zero, `civico-etl seed`, `tests/fixtures/base.sql`).

## Comandos
- `python -m civico_etl.dicionario gerar` (2ª rodada: "nada mudou"); `conferir` -> "cópias geradas conferem com o dicionário".
- `python -m civico_etl.dicionario validar` -> "dicionário confere com o banco (82 tabelas)".
- `python -m civico_etl.dicionario projetar` 1ª: inseridos=846; 2ª: inseridos=0 alterados=0 órfãs=0.
- `pytest tests/test_dicionario.py` -> 27 passed.

## Aceite -> teste
- coluna lida sem entrada: `test_falha_com_coluna_lida_pelo_web_reader_sem_entrada`, `test_falha_com_tabela_lida_pelo_web_reader_sem_arquivo`
- domínio x check: `test_falha_com_dominio_divergente_do_check_constraint`, `test_falha_com_dominio_declarado_sem_check`
- unidade: `test_falha_com_coluna_monetaria_sem_unidade`, `test_falha_com_coluna_de_contagem_sem_unidade`, `test_regra_de_unidade_por_nome`
- sensível legível: `test_falha_com_coluna_sensivel_legivel_pelo_web_reader`, `test_nenhuma_coluna_sensivel_do_dicionario_e_legivel`
- gerador sem diff: `test_gerador_rodado_duas_vezes_nao_produz_diff`, `test_copias_geradas_do_repositorio_conferem_com_o_dicionario`
- suíte inteira: ver o fim deste arquivo.
