# F3b · Dicionário de dados: evidências

Banco: `d338_f3b_3` (migrações 0001-0181 do zero, `civico-etl seed`, `tests/fixtures/base.sql`).

## Comandos
- `python -m civico_etl.dicionario gerar --migracao 0181_dicionario_comentarios.sql` (2ª rodada: "nada mudou"; sem a flag, com a migração divergente, recusa); `conferir` -> "cópias geradas conferem com o dicionário".
- `python -m civico_etl.dicionario validar` -> "dicionário confere com o banco (82 tabelas)".
- `python -m civico_etl.dicionario projetar` 1ª: inseridos=846; 2ª: inseridos=0 alterados=0 órfãs=0.
- `pytest tests/test_dicionario.py` -> 29 passed.

## Aceite -> teste
- coluna lida sem entrada: `test_falha_com_coluna_lida_pelo_web_reader_sem_entrada`, `test_falha_com_tabela_lida_pelo_web_reader_sem_arquivo`
- domínio x check: `test_falha_com_dominio_divergente_do_check_constraint`, `test_falha_com_dominio_declarado_sem_check`
- unidade: `test_falha_com_coluna_monetaria_sem_unidade`, `test_falha_com_coluna_de_contagem_sem_unidade`, `test_regra_de_unidade_por_nome`
- sensível legível: `test_falha_com_coluna_sensivel_legivel_pelo_web_reader`, `test_nenhuma_coluna_sensivel_do_dicionario_e_legivel`
- gerador sem diff: `test_gerar_sem_flag_nao_reescreve_migracao_vigente`, `test_gerador_rodado_duas_vezes_nao_produz_diff`, `test_copias_geradas_do_repositorio_conferem_com_o_dicionario`
- suíte inteira: ver o fim deste arquivo.

## Verificação Opus independente (resumo)
Refutou um ponto: a 0182 (revogar `expenses.supplier_doc` do `web_reader`) derrubava a ferramenta de fornecedores do MCP (`mcp/src/tools.ts:432`; reproduzido com `set local role web_reader`). Corrigido: 0182 removida, achado registrado em D338.F3b.d como exposição em aberto. Também confirmou e corrigi: `gerar` sem flag reescrevia a migração vigente (agora recusa); `projetar` abortava o seed quando sensível era legível (agora erro tratado); parser de check partia decimais (corrigido, com teste); identificadores sem aspas e matview no gerador (corrigidos). Não refutou: testes 1 a 4 não são vazios; 61 checks de coluna única legíveis (50 de lista, todos parseados; 11 faixa/regex); nenhuma coluna legível sem entrada; nenhuma contagem ou valor sem unidade; `cad_colunas` ilegível para os roles do site.
Latentes aceitos: forma varchar/`IS NULL OR` do check de lista não é reconhecida pelo parser (nenhum caso legível hoje); coluna nova em tabela com grant por coluna fica invisível sem o validador acusar (hoje nenhuma tabela usa grant por coluna além de `answer_drafts`).

## Suíte inteira do ETL (banco d338_f3b_3)
- URL `postgresql://postgres@/d338_f3b_3?host=/tmp/claude/pgs&port=54329`: `2 failed, 1591 passed, 33 skipped, 4 xfailed in 203.73s`. As 2 falhas são de `tests/test_caracterizacao.py` (test_camara_equipe, test_parlamento_extras): o assert `iso.rsplit("/", 1)[-1].startswith(...)` não aceita URL com query string (artefato do ambiente local por socket Unix, sem relação com a F3b).
- Mesmo banco, URL `postgresql:///d338_f3b_3` com PGHOST/PGPORT/PGUSER no ambiente: `tests/test_caracterizacao.py` -> `7 passed`.
- Com essa segunda URL, 23 testes de outros arquivos falham por tentarem TCP em localhost:5432 (também ambiente). Em CI (TCP localhost) as duas formas coincidem.
