# F6 · Normalização declarada (D338.5): retratos e reparos `*_bug0NN.py`

## Retratos de caracterização

Os retratos `etl/tests/retratos/camara_equipe.json` e `receita_arrecadacao.json` NÃO mudaram (nenhum arquivo de `etl/tests/retratos/` está no diff da fase). Nenhum valor alterado, portanto nenhuma justificativa pendente. `tse_candidatos` não tem retrato (zip do TSE lido por faixa: "sem caracterização"); a adoção ali só troca a chamada e mantém o resultado para entrada bem formada.

Diferenças de comportamento conhecidas, todas só em entrada malformada (nenhuma está nos retratos):

| Onde | Antes | Agora | Por que a regra justifica |
|---|---|---|---|
| tse_candidatos, `birth_uf` | `.upper()` de qualquer texto não nulo | `uf@1`: só 2 letras A-Z, senão `None` | UF de nascimento é sigla; lixo vira "sem UF" (só enfraquece o casamento, nunca cria um) |
| tse_candidatos, UF de lookup de município/UE | `.strip().upper()` | `uf@1` (`or ""` mantém o tipo) | o resultado do lookup é o mesmo (miss) |
| receita, UF (só linhas de 2013 em diante; as antigas são descartadas antes de olhar a UF, como antes: regressão achada na revisão e corrigida, com teste) | `.strip().upper()` de qualquer coisa; falhava no insert | `uf@1`; `None` levanta `SystemExit` | a coluna é `char(2) not null`; agora falha antes, com mensagem clara (sem registro em `ingest_runs`, como os outros SystemExit do parse) |
| receita e moeda, texto estrito | `Decimal` aceitava "1e3", "1_000", "NaN", dígito não latino, "+5", "10," e `Infinity` dava OverflowError | só `-?[0-9]+(,[0-9]+)?` ou milhar; o resto `ValorInvalido` | `@1` ainda não estava publicada; os valores reais da Receita seguem idênticos (retrato) |
| receita, `parse_reais` | ValueError em ponto não milhar e em ilegível | idem (`ValorInvalido` é ValueError); "#NULO#" continua levantando | espelho exato, sem afrouxar |
| nome próprio | `titlecase_pt` | `nome_proprio@1` = `titlecase_pt` | idêntico (NFC fica para `@2`) |

## Os seis reparos legados (nenhum arquivo apagado; `repairs.py` intocado)

Todos são manuais (`cli.py`, `fix0NN`), fora da rotina. A rotina importa deles só helpers: `source_by_titles` (038), `_source_paths` (032), `bens_paths` (041); 035 e 038 importam de 032, 041 de 038, 032 de 035. Por isso nenhum pode sair antes de os helpers migrarem.

| Arquivo | O que corrige | Classe | Justificativa |
|---|---|---|---|
| `jobs/tse_bug019.py` | presidente contado 2x (BRASIL contém BR) em dado gravado | C + B | reparo de dado gravado; a causa já está na carga (`remotezip.pick_members`). Os casos de borda de moeda ("1.234,56", "0,00", "#NULO#", "1234.56") viraram teste em `test_normalizar.py` |
| `jobs/tse_bug032.py` | candidaturas ligadas por `tse:SQ` sem ano | C | reparo de identidade (religar/remover). `norm_titulo` seria candidato a regra nova `titulo_eleitor@1`: fora das 4 regras do ADR e toca identidade; pendência |
| `jobs/tse_bug035.py` | SQ repetido em 2012, rekey | C | reparo de dado gravado e de identidade; a regra viva já está em `tse_candidatos.tse_key`, com teste. O `.strip().upper()` da UF está coberto por `uf@1` (testes " sp ", "S P") |
| `jobs/identity_bug033.py` | pessoas fundidas pelo ramo "cadeira" | C | separação de identidade, escreve em ~10 tabelas, depende de API externa; prevenção em `seat_match`/`identity_dedupe`, com testes. Só usa `titlecase_pt` (coberto por `nome_proprio@1`) |
| `jobs/identity_bug038.py` | 11 casos curados fundidos por nome e nascimento | C | lista curada = decisão de identidade; prevenção em `identity.corroborate` |
| `jobs/identity_bug041.py` | título repetido, reemitido, registro substituído | C | separação e recarga; o passo 1 já virou `identity.repairs` (D245) |

Nenhum vira regra inteira: a lógica é identidade ou reparo de dado gravado ("nunca casar por nome sozinho" fica). Os fragmentos de normalização que consomem (`titlecase_pt`, UF em maiúsculas, moeda, data) ficam cobertos pelos casos de borda das regras. As chamadas dos reparos NÃO foram trocadas por `normalizar.aplicar` (mudaria código legado sem ganho e sem rede de retrato).

Achado, não corrigido: `util.cents` é frouxo (aceita "1234.56"; "1.234" sem vírgula vira 123400 centavos; "-1" vira nulo) e é usado pelo TSE. A `moeda_centavos@1` NÃO o substitui; migrar o TSE exige decisão por coluna.
