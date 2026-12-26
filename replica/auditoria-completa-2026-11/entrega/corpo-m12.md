M12: orçamento de envios de código por origem no login da central (3 por IP e 6 por e-mail por hora), para que uma única origem não trave o login do admin.

**APLICAR A MIGRAÇÃO 0159 EM PRODUÇÃO ANTES DO DEPLOY** (o código sem a tabela recusa todo envio de código). Ver `replica/runbook-migracoes-producao.md`.

Testes: unit web 426, prova contra Postgres real (9 passos), pytest do ETL 1513 passaram.
