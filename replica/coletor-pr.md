# Texto do PR · D338: redesenho do coletor

Abra com:

```bash
gh pr create --repo AlexandreCamerini/replica --base main --head claude/coletor-ux-review-93a2b1 \
  --title "D338: coletor com portões de consistência, cadastro de fontes, dicionário e console novo" \
  --body-file replica/coletor-pr.md
```

Mescle antes o branch da passkey (`claude/f4-central-ensaio-46fbc4`, migração 0159). Ordem de subida: `replica/coletor-deploy.md`.

---

## O que é

Redesenho do coletor a partir do diagnóstico de `replica/coletor-diagnostico.md` e da decisão em `replica/adr-d338-coletor.md`. Cobre os cinco pontos pedidos: cadastro de origens e fontes, avaliação, normalização, processo de coleta, transformação e carga com controle, e dicionário de dados com consistência. Inclui o console de coleta novo.

## Por que

Havia dois riscos altos já registrados em `replica/fluxo-de-dados.md` (§10):
- **Dado errado ia ao ar.** O `check` só alertava depois de o dado estar gravado e o cache renovado (10.1).
- **Arquivo vazio ou truncado apagava dado bom** sem trava de proporção (10.3). Exemplo: `camara_equipe.py` apagava a equipe inteira com CSV vazio.

Também: o cadastro de fontes vivia em listas sobrepostas, sem dicionário nem contrato de entrada, e o console era uma auditoria de decisões, sem visão de fonte.

## O que muda

| Frente | Resumo |
|---|---|
| **F1 · portões** | Portão de carga: o delete de ausentes passa por `portao.apagar` (bloqueia se esvaziaria o escopo ou passa de 10%); contrato de volume contra a mediana dos últimos 5 runs. Portão de publicação: `civico-etl publicar` só revalida o cache se as invariantes passam. Status `bloqueado`, saída 3, `--forcar-delete DATASET "justificativa"` e `--aceitar-volume DATASET "justificativa"`. |
| **F2 · cadastro** | `etl/cadastro/*.toml` (órgão → fonte → conjunto), gerador e `cad_*`. As listas de fontes e prazos passam a ser geradas. |
| **F3 · dicionário e referência** | 82 TOML (846 colunas) conferidos por teste contra o banco; `ref_*` com evidência e validade no lugar das constantes de `checks.py`; alerta de referência vencida. |
| **F4 · avaliação** | 5 medidas por fonte, estado que muda sozinho (ativa/degradada), pedido de fonte pelo console (`adm_pedidos_fonte`). A agenda pula fonte suspensa ou aposentada por pessoa. |
| **F5 · console** | Menu lateral; Visão geral por "o que está quebrado"; Fontes, Execuções (etapas, delta, publicação retida), Dicionário, Revisão dividida com atalhos e lote. |
| **F6 · normalização** | 4 regras versionadas (`nome_proprio@1`, `uf@1`, `moeda_centavos@1`, `data_fuso_brasilia@1`) em `camara.equipe`, `tse.candidatos` e `receita.arrecadacao`; `col_amostras_brutas`. |

Decisões tomadas na execução: D338.9 a D338.15 e as linhas D338.F* em `replica/decisions.md`.

## Mudanças que pedem atenção do revisor

- **Código de saída 3** passa a significar "bloqueado por portão" (só `civico-etl publicar` e um run bloqueado). A carga boa sai 0 mesmo com a publicação retida (D338.9). Revoga em parte a restrição 5a da Parte R, o que está declarado em D338.7.
- **O revalidate saiu de `run_derive`.** Agora é o passo `publicar`: no `run-due`, uma vez no fim; na CLI direta e no executor da central, depois de derivar.
- **`ingest_runs_status_check` ganha `bloqueado`** (migração 0160). É a única alteração de objeto existente; o resto é aditivo.
- **Escrita no banco por `db.run`:** passam a ser gravados `col_etapas` e `col_deltas` após o fechamento do run, em commit à parte (falhar aqui só deixa aviso).
- **Console:** `/admin/fila` e `/admin/ficha/*` redirecionam para `/admin/revisao`; `/admin/rodadas` para `/admin/execucoes`.
- **AC-19 mantida:** a tela só grava pedido. `admin_central` continua só com `select` e `insert` onde já tinha; tabelas novas têm RLS.
- **Fora do escopo:** `entrar/`, passkey e login (branch da passkey).

## Migrações (todas aditivas, exceto o check acima)

`0160, 0165–0167, 0170–0173, 0175, 0180–0181, 0185–0186, 0190, 0195–0197`. Aplicar depois da 0159. As `ref_*` (0170–0173) antes do código novo, a 0175 antes da central.

## Como foi verificado

- ETL: **1784 passam**, 33 pulam, 4 xfail; antes: 1502.
- Web: 480 testes unitários, `tsc` e `eslint` limpos; build da central com exit 0; `sem-navegador` e `sem-rede-externa` passam.
- `fluxo_confere`: 21 problemas, os mesmos da linha de base.
- Cada frente passou por uma revisão independente do Opus, e a integração por outra (D338.13 e D338.15 trazem o que foi confirmado e corrigido).

## Não verificado

- **Playwright:** as specs de `visao-geral`, `atividade`, `coletar-agora`, `revisao`, `fontes`, `execucoes` e `dicionario` estão escritas e **nunca rodaram**. Várias pulam sem dado semeado.
- **Nenhuma tela foi vista num navegador:** layout, contraste e 390 px não foram conferidos. A avaliação de UX é leitura de código.

## Pendências conhecidas

- `parlamento.extras` está só na fonte `camara` no cadastro, mas grava dado do Senado.
- Bloqueio do portão aborta a tarefa inteira em `ale.todas`, `sancoes.cgu` e `tse.contas`.
- Exposição de dado pessoal que **já existe**, sem piorar aqui: `expenses.supplier_doc` (pode ser CPF; o MCP o lê), `expenses.supplier_name`, `campaign_finance_entries.counterpart_doc`, `sanctions.name`.
- Um dado errado já gravado ainda pode aparecer por até 1 h, até o cache expirar (contenção, não isolamento).

Lista completa e prioridades: `replica/coletor-relato.md`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
