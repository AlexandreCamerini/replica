# Prompt de execução · redesenho do coletor (D338)

Alvo: Claude Code, sessão agêntica no repositório `replica`, em worktree novo. Cole o bloco abaixo inteiro.

```
<contexto>
Projeto Segue o Voto (repo replica). Você implementa o ADR D338 do coletor. Leia antes de tudo, nesta ordem, e não repita o conteúdo deles no seu trabalho:
1. replica/adr-d338-coletor.md (decisões D338.1 a D338.6 e fases F1 a F6). É a fonte de verdade.
2. replica/coletor-diagnostico.md (evidências com arquivo:linha).
3. replica/coletor-ux-spec.md (só na F5).
4. replica/admin-coleta.md, seções "Parte C" 1 e 2 (contrato AC-19, pedidos, executor).
Explore o código sob demanda (grep e leitura pontual). Investigação larga vai para subagente Explore no tier sonnet.
</contexto>

<pre_condicao>
ANTES de qualquer edição:
- Rode `git cat-file -e main:db/migrations/0159_login_passkey.sql`.
- Se falhar, siga (D338.8): use só a faixa de migrações da sua frente em replica/coletor-execucao.md e não toque em web/src/app/(admin)/admin/entrar/.
- Leia replica/coletor-execucao.md: execute SÓ a sua frente e edite SÓ os arquivos dela.
- Antes da F1, capture a linha de base: `python3 -I replica/tools/fluxo_confere.py > replica/prompts/evidencias/coletor-v2/fluxo-base.txt` e a saída da suíte do ETL.
- Migrações novas começam no próximo número livre a partir de 0160. Migração publicada NUNCA é editada (db/migrate.sh falha por checksum).
</pre_condicao>

<restricoes>
MUST:
- Executar UMA fase por vez, na ordem F1 → F2 → F3 → F4 → F5 → F6, cada uma num commit próprio (ou numa série curta de commits) no branch desta sessão, só depois de o critério de aceite da fase passar.
- Manter AC-19: a central só grava pedido e o executor aplica. O role admin_central continua sem update e sem delete.
- Manter a fila sem ordenação nem filtro por pessoa, partido ou popularidade.
- Manter Coleta e Revisão nunca somadas, a regra "nunca casar por nome sozinho" e a acessibilidade atual.
- Escrever toda decisão nova como D338.x no replica/decisions.md e marcar o item de ação correspondente no ADR.
- Usar texto de interface em PT-BR de operador, com o vocabulário da seção 1 da UX spec.

NEVER:
- Push, PR, merge, deploy, aplicar migração em Railway ou Vercel, apagar arquivo ou banco. Isso é do dono: registre como pendência.
- Adicionar pacote novo ao lock. O pydantic já está no lock (transitivo) e só passa a ser declarado em etl/pyproject.toml. O dicionário é TOML lido pelo tomllib da stdlib.
- Introduzir orquestrador ou framework externo (Dagster, dbt, Great Expectations): o ADR rejeitou.
- Ler .env, chaves ou segredos.
- Mudar comportamento observável de coletor fora do que a fase pede. A restrição 5a está revogada só no que o ADR D338.7 lista. Os retratos em etl/tests/retratos/ só mudam com justificativa escrita no commit.
- Alterar check constraint de adm_pedidos ou adm_pendencias. Use as tabelas novas do D338.7 (adm_pedidos_fonte, adm_alertas_referencia).
</restricoes>

<fases>
F1 · Portões (D338.3a, D338.3b, D338.4, D338.7)
Entrega:
- col_etapas e col_deltas;
- status `bloqueado` (ramo novo em db.run e ingest_runs_status_check alterada) e saída 3;
- classificação dos 26 `delete from` dos jobs, gravada em replica/prompts/evidencias/coletor-v2/deletes.md;
- helper apagar_ausentes com denominador, r.deleted() e limite, aplicado a todo delete de ausentes;
- contrato de volume pelo tamanho do conjunto (count pela chave natural), com faixa por conjunto e sem bloqueio com menos de 5 runs; conjuntos incrementais medidos só por queda;
- revalidate retirado de run_derive (derive_stats.py:521) e passo `publicar` comum a run-due e cli.main;
- portão de publicação com as invariantes de checks.py, depois da derivação.
Aceite (todos executáveis):
- teste test_portao_equipe_vazia: CSV vazio em camara.equipe não apaga staff_members, o run fica `bloqueado` e a contagem anterior permanece;
- teste: cabeçalho trocado em camara.equipe (sem a coluna `grupo`) tem o mesmo efeito;
- teste: tamanho do conjunto 50% abaixo da mediana vira `bloqueado`; +20% passa; 3 runs anteriores só registram;
- teste: delete legítimo abaixo do limite grava as chaves em col_deltas e preenche ingest_runs.rows_deleted;
- teste: check global quebrado faz o passo `publicar` NÃO chamar o revalidate (mock de httpx), pelos dois caminhos (run-due e cli.main);
- teste: --forcar-delete sem justificativa é recusado;
- suíte completa verde: `cd etl && DATABASE_URL=postgres://postgres@localhost:54329/<banco> ETL_DATABASE_URL=<mesmo> uv run --frozen pytest -q -rs`;
- `python3 -I replica/tools/fluxo_confere.py` igual à linha de base capturada;
- fluxo-de-dados.md 10.1 marcado como "contido (janela de até 1 h, ver D338.3b)" e 10.3 como fechado, para cada job listado em 10.3, cada um com o teste que o prova.

F2 · Cadastro (D338.1, D338.2)
Entrega:
- etl/cadastro/ (órgão, fonte, conjunto) declarado;
- gerador idempotente → cad_orgaos, cad_fontes, cad_conjuntos, cad_fonte_estado, cad_fonte_eventos;
- SOURCES, MAX_AGE_H, SOURCE_ENV, web/src/lib/sources.ts SOURCE_META e web/src/lib/admin/catalogo.json passam a ser GERADOS;
- nomes de dataset inalterados (o SAPL já é fonte `sapl` com conjuntos `sapl.<ibge>`);
- ingest_run_id em mandates, mandate_contacts, staff_members e sanctions;
- rótulo legível por coletor.
Aceite:
- teste falha se qualquer cópia gerada divergir do cadastro (troque um SLA no YAML e veja o teste ficar vermelho);
- rodar o gerador duas vezes não produz diff;
- teste test_cadastro_unica_fonte: toda constante de fonte em seed.py, schedule.py, web/src/lib/sources.ts e catalogo.json é igual à saída do gerador; toda linha de `sources` criada pelas migrações 0040, 0082 e 0150 está declarada no cadastro;
- os testes de test_catalogo*.py e test_schedule.py passam;
- role admin_central: select em cad_* e nenhum update (teste em etl/tests/test_admin_grants.py).

F3 · Dicionário e referência (D338.5)
Entrega:
- etl/cadastro/dicionario/<tabela>.toml para TODA tabela lida por web_reader;
- loader com tomllib e pydantic;
- migração gerada de `comment on`;
- tabelas ref_* com url_evidencia, conferido_em e valido_ate, recebendo GOVERNO_POR_UF, PRESIDENTE_TSE, PREFEITO_EXCECOES e GOVERNADOR_EXCECOES;
- checks.py passa a ler ref_*;
- adm_alertas_referencia para referência vencida (tabela nova, sem mudar checks da AC-19).
Aceite:
- teste falha com coluna pública sem entrada no dicionário;
- teste falha com domínio divergente do check constraint;
- teste falha com coluna monetária ou de contagem sem unidade;
- `grep -n "GOVERNO_POR_UF\|PRESIDENTE_TSE" etl/civico_etl/jobs/checks.py` não acha dado literal;
- civico-etl check dá o mesmo resultado antes e depois, no mesmo banco (compare as saídas).

F4 · Avaliação (D338.6)
Entrega:
- cad_fonte_metricas (5 medidas, janela de 30 dias);
- transições automáticas ativa↔degradada;
- tabela adm_pedidos_fonte (suspender, reativar, responsável, SLA, anotação) com insert para admin_central, consumida pelo executor e por `civico-etl admin pedido fonte`, com a mesma chave de idempotência nos dois lados (vetor de ouro novo em VETORES_DE_OURO e em admin-sql.test.ts).
Aceite:
- teste: 2 runs `failed` seguidos do mesmo conjunto → degradada; 2 runs limpos (succeeded ou skipped_unchanged, sem bloqueio nem falha de contrato) → ativa;
- teste: suspensa só por pedido de pessoa, nunca automático;
- vetores de ouro iguais em Python e TS.

F5 · Console (replica/coletor-ux-spec.md inteira)
Antes de codar, carregue as skills design-with-claude:table-designer e design-with-claude:dashboard-designer e proponha o plano de telas. Pode começar depois da F2 com dados parciais.
Entrega extra: colunas `uf` e `fonte_slug` em adm_pendencias (migração aditiva), preenchidas pelo proponentes.py.
Aceite: a seção 7 da UX spec, item por item, mais:
- `cd web && npx tsc --noEmit && npx eslint . && npm test`;
- build da central: `ADMIN_CENTRAL=1 NEXT_DIST_DIR=.next-admin-local npx next build`, seguido de `git checkout -- web/tsconfig.json`;
- `node e2e-admin/sem-navegador.mjs` e `node e2e-admin/sem-rede-externa.mjs` verdes;
- specs Playwright escritas (o dono roda fora do sandbox);
- capturas de tela de Visão geral, Fontes, Execução bloqueada e Revisão em 1366×768, salvas em replica/prompts/evidencias/coletor-v2/.

F6 · Normalização declarada (D338.5)
Entrega:
- regras nomeadas e versionadas (nome_proprio, moeda_centavos, uf, data_fuso_brasilia), declaradas no dicionário;
- adoção em pelo menos 3 conjuntos (camara.equipe, tse.candidatos, receita.arrecadacao);
- col_amostras_brutas;
- cada *_bug0NN.py vira regra ou teste, ou recebe justificativa para continuar.
Aceite:
- retratos de caracterização iguais para os conjuntos adotados, OU diff do retrato com cada valor alterado justificado pela regra (lista em evidencias/coletor-v2/normalizacao.md);
- teste por regra, com casos de borda: acento, sigla de UF minúscula, centavos com vírgula, data sem fuso.
</fases>

<parada>
PARE e registre pendência (sem perguntar) quando:
- a pré-condição falhar;
- um critério de aceite exigir rede externa, Railway ou Playwright no sandbox: escreva o comando para o dono;
- duas tentativas de correção falharem no mesmo ponto: registre o diagnóstico e siga para o que não depende disso;
- o portão gerar falso positivo em dado real conhecido (ex.: pico de eleição): ajuste a faixa do conjunto e registre como D338.x, sem desligar o portão.
</parada>

<verificacao_final>
Ao fim de cada fase, delegue a um subagente independente (tier opus) a tentativa de refutar o aceite. Entregue a ele o ADR, o diff da fase e os comandos, e não as suas conclusões. Corrija o que ele confirmar. Ao final de tudo, atualize replica/coletor-diagnostico.md §6 com o estado de cada risco e escreva o relato em replica/coletor-relato.md: tabela fase × critério × comando × prova × situação.
</verificacao_final>
```

🎯 Alvo: Claude Code. 💡 Fases com aceite executável, travas de escopo nos primeiros 30% e referência aos documentos em vez de repetir conteúdo. Isso evita reinterpretar o ADR e permite verificar cada fase de forma independente.

This prompt is for an agentic tool with real system access. Review the scope locks, forbidden actions, and stop conditions before pasting. Confirm file paths, directories, and permissions match the actual project.
