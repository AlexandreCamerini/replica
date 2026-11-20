// Dicionário (spec 3.6, D338 F5b), só leitura: árvore tabela -> coluna, busca por nome de coluna na URL (?q=), aba Referências na URL, referência vencida em destaque com texto,
// nenhuma gravação e nenhuma URL absoluta clicável. Pré-condições: o banco tem cad_colunas semeada (seed do ETL) e a vista cad_referencias (migração 0190); a spec de "vencida" se pula
// com motivo quando nenhuma referência está vencida (para provar, ponha valido_ate no passado numa ref_* do banco de teste e reaplique).
import { expect, test } from "@playwright/test";
import { vigiarErros } from "./apoio";

test.describe("dicionário", () => {
  test("aba Colunas (padrão): árvore de tabelas; abrir uma tabela mostra as colunas com tipo, unidade, nulável, regra e acesso", async ({ page }) => {
    const conferir = vigiarErros(page);
    await page.goto("/admin/dicionario");
    await expect(page.getByRole("heading", { level: 1, name: "Dicionário" })).toBeVisible();
    const abas = page.getByRole("navigation", { name: "Abas do dicionário" });
    await expect(abas.getByRole("link", { name: "Colunas" })).toHaveAttribute("aria-current", "page");
    const arvore = page.locator('[data-arvore="tabelas"]');
    const vazio = page.locator('[data-estado="vazio"]');
    test.skip((await arvore.count()) === 0 && (await vazio.count()) > 0, "cad_colunas vazia: o seed do ETL não rodou neste banco");
    const itens = arvore.locator("> li[data-tabela]");
    expect(await itens.count()).toBeGreaterThan(10);
    const primeira = itens.first();
    const nome = (await primeira.getAttribute("data-tabela")) ?? "";
    await primeira.getByRole("link").first().click();
    await expect(page).toHaveURL(new RegExp(`tabela=${nome}`));
    const detalhe = page.locator(`[data-detalhe-tabela="${nome}"]`);
    await expect(detalhe).toBeVisible();
    await expect(detalhe.getByRole("columnheader")).toHaveText(["Coluna", "Tipo de negócio", "Domínio", "Unidade", "Nulável", "Regra de normalização", "Acesso"]);
    expect(await detalhe.locator("tbody tr[data-coluna]").count()).toBeGreaterThan(0);
    // sensível e legível pelo site são ditos em TEXTO (não só cor)
    await expect(detalhe.locator("tbody tr").first()).toContainText(/Sensível|Não sensível/);
    await expect(detalhe.locator("tbody tr").first()).toContainText(/Legível pelo site|Não legível pelo site/);
    // origem: hoje tabela_destino é nulo nos conjuntos; a tela diz que a origem não foi declarada (ou lista conjunto e fonte quando declarada)
    await expect(detalhe.locator('[data-origem="nao-declarada"], [data-origem="declarada"]').first()).toBeVisible();
    await expect(detalhe).toContainText(/regra de normalização/i);
    conferir();
  });

  test("busca por nome de coluna na URL: ?q= lista tabela.coluna com link para a tabela aberta; sem acento e sem caixa; mínimo de 2 caracteres", async ({ page }) => {
    await page.goto("/admin/dicionario?aba=colunas");
    test.skip((await page.locator('[data-arvore="tabelas"]').count()) === 0, "cad_colunas vazia");
    const busca = page.getByRole("search", { name: "Buscar no dicionário" });
    await busca.getByLabel("Buscar por nome de coluna").fill("PERSON_ID");
    await busca.getByRole("button", { name: "Buscar" }).click();
    await expect(page).toHaveURL(/[?&]q=PERSON_ID/);
    const resultados = page.getByRole("region", { name: "Resultado da busca por coluna" });
    await expect(resultados).toBeVisible();
    const achado = resultados.getByRole("link").first();
    await expect(achado).toContainText(".person_id");
    await achado.click();
    await expect(page).toHaveURL(/[?&]tabela=/);
    await expect(page.locator('tr[data-coluna="person_id"][data-achada="true"]').first()).toBeVisible();
    // um caractere só: aviso, nenhum resultado
    await page.goto("/admin/dicionario?q=a");
    await expect(page.getByText("Digite ao menos 2 caracteres")).toBeVisible();
    // limite: "mostrando N de M"
    await page.goto("/admin/dicionario?q=id");
    const status = page.getByRole("region", { name: "Resultado da busca por coluna" }).getByRole("status");
    await expect(status).toContainText(/Mostrando \d+ de \d+ colunas|\d+ colunas? com/);
    // valores estranhos nunca viram erro
    for (const q of ["q=%27%3B+drop+table+x", "tabela=Lixo%3Bdrop", `q=${"a".repeat(300)}`, "tabela=nao_existe_mesmo"]) {
      const r = await page.goto(`/admin/dicionario?${q}`);
      expect(r?.status(), q).toBe(200);
    }
  });

  test("aba Referências na URL: contagem de vencidas na aba, alertas abertos e tabela de referências com evidência como texto", async ({ page }) => {
    const conferir = vigiarErros(page);
    await page.goto("/admin/dicionario?aba=referencias");
    const abas = page.getByRole("navigation", { name: "Abas do dicionário" });
    await expect(abas.getByRole("link", { name: /^Referências/ })).toHaveAttribute("aria-current", "page");
    await expect(page.locator('[data-bloco="alertas-referencia"]')).toBeVisible();
    const tabela = page.locator("table.adm-tc__tabela");
    test.skip((await tabela.count()) === 0, "ref_* vazias neste banco (nenhuma referência carregada)");
    await expect(tabela.getByRole("columnheader")).toHaveText(["Tabela", "Chave", "Valor", "Evidência", "Conferido em", "Válido até", "Situação"]);
    // evidência: texto mono copiável, nunca link absoluto
    expect(await page.locator('a[href^="http"], a[href^="//"]').count()).toBe(0);
    await expect(tabela.locator("tbody tr").first().locator("code.adm-id__valor")).toHaveText(/https:\/\//);
    // filtro por tabela e por situação na URL
    const filtros = page.getByRole("form", { name: "Filtros da tabela" });
    await filtros.getByLabel("Tabela").selectOption("ref_governo_uf");
    await filtros.getByRole("button", { name: "Filtrar" }).click();
    await expect(page).toHaveURL(/f_tabela=ref_governo_uf/);
    await expect(page).toHaveURL(/aba=referencias/);
    for (const t of await page.locator("table.adm-tc__tabela tbody tr td:nth-child(1)").allTextContents()) expect(t).toContain("ref_governo_uf");
    await page.goto("/admin/dicionario?aba=referencias&f_situacao=em_dia");
    for (const s of await page.locator("table.adm-tc__tabela tbody tr td.adm-tc__status").allTextContents()) expect(s).toContain("Em dia");
    conferir();
  });

  test("referência vencida aparece primeiro e em destaque com TEXTO (Vencida há N dias), ícone e contagem na aba", async ({ page }) => {
    await page.goto("/admin/dicionario?aba=referencias&f_situacao=vencida");
    const linhas = page.locator('table.adm-tc__tabela tbody tr[data-estado="vencida"]');
    test.skip((await linhas.count()) === 0, "nenhuma referência vencida neste banco: ponha valido_ate no passado em uma ref_* de teste");
    await expect(linhas.first()).toContainText(/Vencida há \d+ dias?/);
    await expect(linhas.first().locator('.adm-st[data-tom="erro"] svg')).toBeVisible();
    const n = await linhas.count();
    await expect(page.getByRole("navigation", { name: "Abas do dicionário" }).getByRole("link", { name: new RegExp(`Referências \\(\\d+ vencidas?\\)`) })).toBeVisible();
    await expect(page.locator(".adm-dic__resumo-ref")).toContainText(/\d+ referências? vencidas?/);
    // sem filtro, as vencidas vêm antes das demais
    await page.goto("/admin/dicionario?aba=referencias");
    const estados = await page.locator("table.adm-tc__tabela tbody tr").evaluateAll((trs) => trs.map((tr) => tr.getAttribute("data-estado") === "vencida"));
    const primeiraEmDia = estados.indexOf(false);
    if (primeiraEmDia >= 0) expect(estados.slice(primeiraEmDia).some(Boolean)).toBe(false);
    expect(estados.filter(Boolean).length).toBe(n);
  });

  test("tela só leitura: nenhum botão de gravar, nenhum formulário POST, nenhuma requisição que não seja GET para o dicionário", async ({ page }) => {
    const gravacoes: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/admin/") && r.method() !== "GET" && r.method() !== "HEAD") gravacoes.push(`${r.method()} ${r.url()}`);
    });
    for (const aba of ["colunas", "referencias"]) {
      await page.goto(`/admin/dicionario?aba=${aba}`);
      await expect(page.getByRole("heading", { level: 1, name: "Dicionário" })).toBeVisible();
      for (const nome of [/gravar/i, /salvar/i, /excluir|apagar/i, /coletar agora/i, /confirmar/i]) await expect(page.getByRole("button", { name: nome })).toHaveCount(0);
      expect(await page.locator('main form[method="post" i]').count()).toBe(0);
      // os únicos formulários são de leitura (GET)
      for (const f of await page.locator("main form").all()) expect(((await f.getAttribute("method")) ?? "get").toLowerCase()).toBe("get");
    }
    expect(gravacoes).toEqual([]);
  });

  test("sem URL absoluta clicável: nenhum <a> com endereço remoto na tela (evidência é texto)", async ({ page }) => {
    for (const q of ["aba=colunas", "aba=colunas&tabela=activity_events", "aba=referencias"]) {
      await page.goto(`/admin/dicionario?${q}`);
      const hrefs = await page.locator("main a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
      for (const h of hrefs) expect(h, q).not.toMatch(/^(https?:)?\/\//i);
    }
  });

  test("estado parcial e erro de leitura têm o atributo data-estado quando acontecem (sem inventar dado)", async ({ page }) => {
    await page.goto("/admin/dicionario");
    const estados = await page.locator("[data-estado]").evaluateAll((els) => els.map((e) => e.getAttribute("data-estado")));
    for (const e of estados) expect(["vazio", "erro_leitura", "parcial", "carregando", "vencida", "acao_falhou"].includes(e ?? "")).toBe(true);
  });
});
