# ADR D338: coletor com cadastro de fontes, etapas explícitas, dicionário e portões de consistência

**Status:** Aceito pelo dono em 20/11/2026. A revisão adversarial foi incorporada (seção "Revisão").
**Data:** 2026-11-20
**Quem decide:** o dono. A verificação agêntica substitui a revisão humana do texto (D293).

**Base:** `c6eac57`. O branch `claude/f4-central-ensaio-46fbc4` (migração 0159, D337 da passkey) tem de entrar no `main` antes da execução. As migrações deste ADR começam em **0160**.

Diagnóstico: `replica/coletor-diagnostico.md`. UX: `replica/coletor-ux-spec.md`. Prompt: `replica/prompts/coletor-redesenho.md`.

## Contexto

O coletor carrega 24 coletores de cerca de 15 órgãos oficiais em Postgres. A central de revisão (`adm_*`, 0150 a 0158) segue a AC-19: a tela só grava pedidos e o executor aplica.

Forças:

1. **O dado errado é publicado.**
   - A tarefa grava no próprio subprocesso (`schedule.py:637`) e o `check` roda depois (`:653`), só para alertar.
   - O cache é invalidado dentro de `run_derive` (`derive_stats.py:521-531`). `run_derive` é chamado pela própria tarefa (`cli.py:223-226`) e de novo pelo `derive.stats` da agenda (`schedule.py:651`). Ou seja, sempre antes do `check`.
   - Delete sem trava: `camara_equipe.py:52` apaga toda a equipe da Câmara se o CSV vier vazio, se o cabeçalho mudar ou se o mapa de ids vier vazio.
   - Nenhum job chama `Run.deleted()`, então `rows_deleted` nunca é preenchido e o apagão não aparece em `ingest_runs`.
2. **O cadastro está em listas sobrepostas, com chaves diferentes:**
   - `seed.SOURCES` (`seed.py:18`), incompleta;
   - `insert into sources` nas migrações 0040, 0082 e 0150;
   - `MAX_AGE_H` e `SOURCE_ENV` (`schedule.py:66-84`);
   - `SOURCE_META` (`web/src/lib/sources.ts:8`);
   - o catálogo, mais `catalogo.json`.

   `test_schedule.py:37-55` já confere `MAX_AGE_H` contra `SOURCE_META`. Não há entidade que reúna tudo.
3. **Não há contrato de dado.** Não existe dicionário por coluna nem schema de entrada. O dado de referência (governo por UF, totais do TSE) está escrito em `checks.py`.
4. **Equipe de uma pessoa.** Toda peça nova é custo de manutenção.
5. **Restrições que ficam:**
   - AC-19 (tela só grava pedido);
   - o `admin_central` não tem `update` nem `delete` (`0153:11,104,109`);
   - a fila não tem coluna que permita ordenar por pessoa ou partido (`0150:111-113`);
   - "nunca casar por nome sozinho";
   - Coleta e Revisão nunca somadas;
   - 20 pedidos por admin por minuto.

## Decisão

### D338.1: onde mora a verdade do cadastro (opção A)

A estrutura (órgão, fonte, conjunto, coletor, contrato de entrada e dicionário) fica declarada no repositório, em `etl/cadastro/`. Um gerador idempotente a **projeta** no banco e um teste confere a projeção.

O **estado operacional** mora no banco e muda por pedido. Ele cobre:
- estado (`ativa`, `degradada`, `suspensa`, `aposentada`);
- responsável;
- SLA efetivo;
- anotação de texto livre.

Anotação não é nota: a nota é calculada (D338.6).

| Opção | Complexidade | Custo | Encaixe | Veredito |
|---|---|---|---|---|
| **A. Declaração no repositório, projetada no banco; estado operacional no banco** | média | 1 gerador + testes | Mantém AC-19. Coletor novo continua exigindo adaptador em código, como já é | **escolhida** |
| B. Banco como fonte, editável pela tela | alta | CRUD e versionamento de cadastro | Quebra AC-19 e promete o impossível: sem adaptador não nasce coletor | rejeitada |
| C. Framework externo (Dagster, dbt, Great Expectations) | alta | Infraestrutura nova e dois modelos mentais | Resolve linhagem e tela de execuções; não resolve dicionário nem portão; paga orquestrador para 24 coletores e uma pessoa | rejeitada agora; reavaliar acima de cerca de 60 coletores ou com segundo operador |

Consequência: `seed.SOURCES`, `MAX_AGE_H`, `SOURCE_ENV`, `SOURCE_META` e `catalogo.json` passam a ser **gerados**. As fontes que hoje nascem em migração (0040, 0082, 0150) não se editam: o cadastro as declara, e o gerador confere que a linha existe. Pela tela **não** se cadastra coletor nem fonte nova.

### D338.2: modelo do cadastro

```
orgao (TSE, Câmara, IBGE…)
 └─ fonte (endpoint ou arquivo: url_padrao, acesso api|arquivo|manual|ia, formato, licença,
          nivel_confianca oficial_primaria|oficial_secundaria|curadoria|ia, sla_horas, exige_chave)
     └─ conjunto (= `dataset` de ingest_runs: chave natural, granularidade, território, tabela_destino,
                  politica_ausentes, denominador_delete, faixa_volume, incremental sim|não,
                  contrato_entrada, regras_normalizacao)
         └─ coluna (dicionário: tipo de negócio, domínio, unidade, nulável, regra, sensível)
coletor ⟷ conjunto (N:N; o coletor é código, o conjunto é dado)
```

Tabelas novas (prefixo `cad_`, a partir de 0160):
- `cad_orgaos`, `cad_fontes`, `cad_conjuntos`, `cad_colunas`: projeção. O ETL escreve e o `admin_central` só faz `select`.
- `cad_fonte_estado`: estado atual, com guarda de transição por gatilho em update (o padrão de 0150:260-337).
- `cad_fonte_eventos`: log só de acréscimo (estado, layout, URL, licença).

`sources` continua e liga a `cad_fontes` por `slug`. O SAPL já é uma fonte só (`sapl`), e cada casa já é um conjunto `sapl.<ibge>` (`sapl.py:108`). Os nomes de dataset **não mudam**: o carimbo, a agenda e as telas dependem deles.

### D338.3: etapas e os dois portões

Etapas canônicas, registradas em `col_etapas` (`run_id`, `etapa`, início, fim, `linhas_entrada`, `linhas_saida`, `rejeitadas`, motivo):

1. **extrair**;
2. **receber** (checksum);
3. **validar contrato**: falha estrutural vira `failed`, com motivo `contrato`, e um evento de layout;
4. **normalizar**;
5. **portão de carga** (D338.3a);
6. **carregar**;
7. **derivar** (`derive.stats`, `identity.repairs`);
8. **portão de publicação** (D338.3b);
9. **publicar**.

**D338.3a · Portão de carga, dentro da transação do `db.run`.** Só verifica o que é local ao conjunto e não depende de derivação.

- **Contrato de volume.** Mede o **tamanho do conjunto depois da carga** (`count` pela chave natural na tabela de destino, com o recorte do conjunto), nunca `rows_upserted`, porque o `upsert` só regrava a linha que mudou (`db.py:262-271`).
  - Faixa declarada por conjunto, contra a mediana dos últimos 5 runs `succeeded`.
  - Com menos de 5 runs, só registra e não bloqueia.
  - Conjunto `incremental` (cursor: `sapl.*`, `pauta`) é medido por queda, nunca por pico.
- **Trava de proporção nos deletes.** Todo `delete from` que apaga ausentes passa por um helper (são 26 comandos em 16 arquivos de job; a F1 classifica quais apagam ausentes e quais são reparo ou limpeza), `apagar_ausentes(run, tabela, filtro, denominador)`. O helper:
  - conta antes de apagar;
  - chama `r.deleted(n)`;
  - grava as chaves apagadas em `col_deltas`;
  - bloqueia acima do limite do conjunto (padrão 10% do denominador), salvo `--forcar-delete` com justificativa.

  A classificação dos 26 comandos e o denominador de cada delete de ausentes são entregáveis da F1.
- **Bloqueio.** Reprovado vira rollback e status novo **`bloqueado`**. Isso pede:
  - ramo novo em `db.run` (hoje `_fail` grava `failed`);
  - alteração de `ingest_runs_status_check` (0131:29);
  - fonte a `degradada`.

  Nesse caso o dado anterior fica no ar de fato, porque nada foi gravado.

Exceções conhecidas, que o portão de carga não cobre por estrutura:
- `camara_presenca.py:169-171` grava `party_observations` e comita fora do run;
- o SAPL comita por casa em conexão própria (`sapl.py:712-729`), então o portão vale por casa (conjunto `sapl.<ibge>`), não pelo lote;
- `camara.diario` (6 runs) e `senado.diario` (4) são vários conjuntos: o portão vale por run.

**D338.3b · Portão de publicação, depois de derivar e antes de publicar.** As invariantes de `checks.py`, inclusive as que dependem das regras de vacância de `run_derive`, rodam aqui.

- O revalidate **sai** de `run_derive` e vira um passo `publicar`, comum aos dois caminhos: `run-due` e `cli.main`. Este último é o caminho do executor da central (`catalogo/contrato.py:271`).
- O `publicar` só invalida o cache se o portão de publicação passa.
- O limite fica declarado: o dado já está gravado. Bloquear o revalidate segura a publicação até o TTL (`CACHE_TTL_S=3600`) ou até um cache frio. É uma **janela de contenção de até 1 h para corrigir ou reverter**, não isolamento.
- Isolamento real exigiria staging com troca (opção ii abaixo), que fica reservado.

| Opção | Prós | Contras | Veredito |
|---|---|---|---|
| **i. Dois portões: carga no `db.run`, publicação antes do revalidate** | Reaproveita lock, rollback e `ingest_runs`; não duplica armazenamento | O portão de publicação só contém por até 1 h; deletes de ausentes editados à mão | **escolhida** |
| ii. Schema de staging com promoção | Isolamento total | Dobra armazenamento; troca de tabela com FKs em 92 tabelas é frágil | reservada a conjuntos que a F1 provar críticos |
| iii. Great Expectations ou pandera | Expectativas prontas | Dependência pesada para regras que já são SQL | rejeitada |

### D338.4: linhagem por linha

| Opção | Custo | Veredito |
|---|---|---|
| `ingest_run_id` em toda tabela de fato | Escrita multiplicada em `candidacy_place_votes` (milhões de linhas) e migração em cerca de 40 tabelas | rejeitada |
| **Log de delta por run** (`col_deltas`: run, tabela, contagens, as chaves naturais **apagadas** e uma amostra de 100 chaves alteradas) | Barato; responde "o que este run mudou" e permite reverter o delete | **escolhida** |
| `ingest_run_id` em `mandates`, `mandate_contacts`, `staff_members` e `sanctions` | Moderado | complemento na F2 |

### D338.5: dicionário, referência e normalização

**Dicionário.** Fica em **TOML**, `etl/cadastro/dicionario/<tabela>.toml`, lido pelo `tomllib` da biblioteca padrão. Não há parser YAML no lock. O pydantic já está instalado de forma transitiva, via `anthropic` (`uv.lock:405`), e passa a ser **dependência direta declarada** em `etl/pyproject.toml`, sem pacote novo no lock.

O gerador produz `cad_colunas`, uma migração de `comment on`, a página do console e o tipo TS. O teste falha quando:
- uma coluna de tabela lida por `web_reader` não tem entrada;
- o domínio declarado diverge do `check` constraint;
- falta unidade numa coluna monetária ou de contagem;
- uma coluna marcada `sensivel` é legível por `web_reader`.

**Referência.** `GOVERNO_POR_UF`, `PRESIDENTE_TSE`, `PREFEITO_EXCECOES` e `GOVERNADOR_EXCECOES` vão para tabelas `ref_*`, com `url_evidencia`, `conferido_em` e `valido_ate`. O `check` passa a lê-las. Referência vencida (padrão 90 dias) entra na **tabela nova `adm_alertas_referencia`**, lida pelo console, e não como classe de `adm_pendencias` (D338.7).

**Normalização.** Regras nomeadas e versionadas (`nome_proprio@1`, `moeda_centavos@1`, `uf@1`, `data_fuso_brasilia@1`), declaradas por coluna. A adoção é conjunto a conjunto, com amostra do bruto em `col_amostras_brutas`. Os reparos `*_bug0NN.py` viram regra ou caso de teste, ou continuam com justificativa.

### D338.6: avaliação da fonte

A nota é calculada, nunca digitada. São cinco medidas numa janela de 30 dias, em `cad_fonte_metricas` (view materializada):

| Medida | Cálculo |
|---|---|
| pontualidade | % de janelas de SLA cumpridas |
| sucesso | runs `succeeded` / (runs − `skipped_unchanged`) |
| estabilidade | coeficiente de variação do tamanho do conjunto |
| conformidade | runs sem falha de contrato / runs |
| bloqueios | runs `bloqueado` pelos portões |

O `nivel_confianca` é declarado e fica fora da nota.

Transições de estado:
- `ativa → degradada`: automática, por run `bloqueado`, por 2 runs `failed` seguidos do mesmo conjunto ou por SLA vencido;
- `degradada → ativa`: automática, depois de 2 **runs limpos** seguidos. Run limpo é `succeeded` ou `skipped_unchanged`, sem bloqueio e sem falha de contrato;
- `suspensa` e `aposentada`: só por pessoa, via pedido.

### D338.7: revogações e exceções explícitas

1. **Restrição 5a da Parte R** (`replica/admin-coleta.md:7`): passos encadeados e códigos de saída congelados. Fica **revogada só no que este ADR muda**:
   - o revalidate sai de `run_derive`;
   - entra o passo `publicar`;
   - entra o status `bloqueado`;
   - o código de saída 3 passa a significar "bloqueado por portão".

   Os retratos (`etl/tests/retratos/`) são atualizados no mesmo commit, com o motivo.
2. **AC-19 não muda checks.** Em vez de alterar `adm_pedidos.tipo` ou `adm_pendencias.classe`, este ADR usa **tabelas novas**, como a AC-19 fez com `adm_pedidos_decisao`:
   - `adm_pedidos_fonte`, para o pedido de estado de fonte, com `insert` para o `admin_central`;
   - `adm_alertas_referencia`.

   A chave de idempotência segue a mesma forma canônica, com vetor de ouro novo.
3. **Ordem da fila (restrição 7)** continua: classe, tipo, vencimento, cobertura, id. A UX acrescenta **filtros**, não ordenação nova. Filtro por UF e por fonte só depois de existirem colunas `uf` e `fonte_slug` em `adm_pendencias`. Isso é migração aditiva na F5, preenchida pelo `proponentes.py`.
4. **Busca e ⌘K no console.** A decisão "Shell v1 sem busca global" vale para o site público, que é outro build (AC-29).

### D338.8: execução começa antes da 0159 (decisão do dono: rapidez)

A F1 a F5a não tocam o login. As migrações começam em 0160, sem colisão com a 0159 da passkey. A ordem de aplicação em produção continua 0159 antes de 0160: quem aplica é o dono, depois de mergear o branch da passkey. Plano paralelo, modelos por frente e dono de cada arquivo: `replica/coletor-execucao.md`.

## Análise dos trade-offs

- **A e não C.** O problema é contrato, não orquestração. Dagster cria um segundo lugar de verdade e não traz o dicionário nem o portão.
- **Dois portões e não staging.**
  - Ganho: simplicidade.
  - Custo: o portão de publicação só **contém** por até 1 h, não isola.
  - Onde quebra: um conjunto em que 1 h de dado errado no ar é inaceitável. Ele vai para a opção ii.
- **Helper de delete.** É trabalho manual em cada delete de ausentes, mas é o único jeito de ter denominador correto e `rows_deleted` verdadeiro.
- **TOML e não YAML.** Não acrescenta nenhum pacote. Perde um pouco de legibilidade em listas aninhadas.

## Consequências

Fica mais fácil:
- barrar o apagão por arquivo truncado;
- achar a fonte quebrada;
- auditar o que um run apagou;
- adicionar coluna com contrato.

Fica mais difícil:
- todo conjunto novo exige TOML de dicionário e de contrato, mais o denominador do delete;
- falso positivo do portão em pico eleitoral exige ajustar a faixa por conjunto.

A rever:
- orquestração dupla (`fluxo-de-dados.md` 10.5);
- modelo de identidade (fora daqui);
- opção C, se a escala crescer;
- opção ii, para conjuntos críticos.

## Revisão adversarial (20/11/2026), incorporada

**Corrigido:**
- dicionário em YAML passou a TOML;
- o portão único virou dois portões;
- volume passou a ser medido pelo tamanho do conjunto, não por linhas regravadas;
- delete agora tem helper e denominador;
- revalidate localizado em `derive_stats.py:521`;
- "o dado anterior fica no ar" restrito ao portão de carga;
- sem alteração de checks da AC-19: entram tabelas novas;
- restrição 5a revogada de forma explícita;
- SAPL já era fonte única;
- linhas e contagens corrigidas.

## Itens de ação (critérios no prompt)

1. [ ] **F1 · Portões.** `col_etapas`, `col_deltas`, `apagar_ausentes` em todo delete de ausentes, contrato de volume, status `bloqueado` e saída 3, passo `publicar` comum, portão de publicação.
2. [ ] **F2 · Cadastro.** `etl/cadastro/`, gerador, `cad_*`, listas geradas, `ingest_run_id` nos 4 conjuntos sensíveis, rótulo legível por coletor.
3. [ ] **F3 · Dicionário e referência.** TOML de todas as tabelas lidas por `web_reader`, testes, `ref_*`, `adm_alertas_referencia`.
4. [ ] **F4 · Avaliação.** `cad_fonte_metricas`, transições automáticas, `adm_pedidos_fonte` no executor e na CLI.
5. [ ] **F5 · Console.** `replica/coletor-ux-spec.md`, mais as colunas `uf` e `fonte_slug` em `adm_pendencias`.
6. [ ] **F6 · Normalização declarada.**
