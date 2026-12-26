Corrige o cache do site que não era invalidado depois de pauta, revisar e verificar (A1), avisa quando a invalidação falha (M1) e alinha o aviso de pauta velha em 36 h.

Mudanças: `etl/civico_etl/revalidate.py` (helper único), chamadas no `cli`, `LIMITE_HORAS` 36.

Testes: pytest do ETL 1513 passaram; unit web 422.

Depois do deploy: conferir no log do próximo `etl-pauta` a linha `revalidate (pauta): {"revalidated":1}`. Se vier `REDIRECIONADO` ou `PULADO`, corrigir o secret `REVALIDATE_URL` para o host final (www).
