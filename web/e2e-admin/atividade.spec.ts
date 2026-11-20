// Atividade (spec §3.7): todas as ações (adm_pedidos e adm_pedidos_decisao), SEM o limite de 20, com filtros por tipo, estado, autor e período na URL e paginação por cursor.
// Pré-condições dos testes marcados: "mais de 20 ações" e "ação que falhou" dependem do banco; sem o dado, o teste se pula com o motivo. As specs de acoes.spec.ts já gravam ações.
import { expect, test, type Page } from "@playwright/test";
import { vigiarErros } from "./apoio";

const linhas = (page: Page) => page.locator("table.adm-tc__tabela tbody tr");

test.describe("atividade", () => {
  test("a página carrega com a tabela de ações (ou o vazio com a próxima ação) e o diálogo Coletar agora", async ({ page }) => {
    const conferir = vigiarErros(page);
    await page.goto("/admin/atividade");
    await expect(page.getByRole("heading", { level: 1, name: "Atividade" })).toBeVisible();
    const tabela = page.getByRole("table");
    if ((await tabela.count()) > 0) await expect(tabela.getByRole("columnheader")).toHaveText(["Ação", "Escopo", "Estado", "Autor", "Quando", "Detalhes"]);
    else await expect(page.locator('[data-estado="vazio"]')).toBeVisible();
    await expect(page.getByRole("button", { name: "Coletar agora" }).first()).toBeVisible();
    conferir();
  });

  test("sem limite de 20: com mais de 20 ações, a primeira página traz mais que 20 linhas e a paginação é por cursor", async ({ page }) => {
    await page.goto("/admin/atividade");
    const n = await linhas(page).count();
    const proxima = page.getByRole("link", { name: "Próxima" });
    test.skip(n <= 20 && (await proxima.count()) === 0, "o banco tem 20 ações ou menos: não há como provar a ausência do limite");
    expect(n + ((await proxima.count()) > 0 ? 1 : 0)).toBeGreaterThan(20);
    if ((await proxima.count()) > 0) {
      await proxima.click();
      await expect(page).toHaveURL(/[?&]cursor=/);
      expect(await linhas(page).count()).toBeGreaterThan(0);
      await page.getByRole("link", { name: "Primeira página" }).click();
      await expect(page).not.toHaveURL(/cursor=/);
    }
  });

  test("filtros na URL: estado, tipo, autor e período entram na URL, sobrevivem ao recarregar e 'Limpar filtros' os tira", async ({ page }) => {
    await page.goto("/admin/atividade");
    const filtros = page.getByRole("form", { name: "Filtros da tabela" });
    await filtros.getByLabel("Estado").selectOption("falhou");
    await filtros.getByLabel("Quando").selectOption("30d");
    await filtros.getByRole("button", { name: "Filtrar" }).click();
    await expect(page).toHaveURL(/f_estado=falhou/);
    await expect(page).toHaveURL(/f_periodo=30d/);
    await page.reload();
    await expect(page.getByRole("form", { name: "Filtros da tabela" }).getByLabel("Estado")).toHaveValue("falhou");
    // todas as linhas visíveis têm o estado filtrado
    const estados = await page.locator("table.adm-tc__tabela tbody tr td:nth-child(3)").allTextContents();
    for (const e of estados) expect(e).toContain("Falhou");
    await page.getByRole("form", { name: "Filtros da tabela" }).getByRole("link", { name: "Limpar filtros" }).click();
    await expect(page).not.toHaveURL(/f_estado=/);
  });

  test("filtro por autor: e-mail exato em minúsculas; 'cli' = ações feitas pela linha de comando", async ({ page }) => {
    await page.goto("/admin/atividade?f_autor=cli");
    for (const a of await page.locator("table.adm-tc__tabela tbody tr td:nth-child(4)").allTextContents()) expect(a).toContain("linha de comando");
  });

  test("valor de filtro e cursor inválidos nunca viram erro: voltam à lista sem filtro (200)", async ({ page }) => {
    for (const q of ["f_tipo=%27%3B+drop+table+x", "f_estado=xx", "f_periodo=1y", "cursor=lixo", "cursor=2026-01-01T00:00:00.000000Z_nao-uuid", `f_autor=${"a".repeat(300)}`]) {
      const r = await page.goto(`/admin/atividade?${q}`);
      expect(r?.status(), q).toBe(200);
      await expect(page.getByRole("heading", { level: 1, name: "Atividade" })).toBeVisible();
    }
  });

  test("ação que falhou: causa legível, detalhe técnico expansível e 'Tentar de novo' só quando é idempotente (decisão não tem)", async ({ page }) => {
    await page.goto("/admin/atividade?f_estado=falhou&f_periodo=30d");
    const falhas = linhas(page);
    test.skip((await falhas.count()) === 0, "o banco não tem ação que falhou nos últimos 30 dias");
    const n = await falhas.count();
    for (let i = 0; i < n; i++) {
      const linha = falhas.nth(i);
      const decisao = /Decisão:/.test((await linha.locator("th").first().innerText()) ?? "");
      await linha.getByText("Ver", { exact: true }).click();
      await expect(linha.locator(".adm-atividade__causa")).toBeVisible();
      if (await linha.getByText("Detalhe técnico").count()) await expect(linha.getByText("Detalhe técnico")).toBeVisible();
      const botao = linha.getByRole("button", { name: "Tentar de novo" });
      if (decisao) await expect(botao, "decisão NÃO se repete").toHaveCount(0);
      else await expect(botao).toBeVisible();
    }
  });

  test("a lista se atualiza sozinha só enquanto houver ação ativa (aviso visível apenas então)", async ({ page }) => {
    await page.goto("/admin/atividade");
    const ativa = (await page.locator('table.adm-tc__tabela tbody tr td:nth-child(3)').allTextContents()).some((t) => /Na fila|Executando/.test(t));
    await expect(page.locator('[data-atualizando="true"]')).toHaveCount(ativa ? 1 : 0);
  });

  test("painel lateral 'Últimas ações' fica aberto na Atividade e mostra até 5 ações", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/atividade");
    const painel = page.locator('[data-regiao="ultimas-acoes"]');
    await expect(painel.getByRole("button", { name: /Últimas ações/ })).toHaveAttribute("aria-expanded", "true");
    expect(await painel.locator("ol > li").count()).toBeLessThanOrEqual(5);
  });
});
