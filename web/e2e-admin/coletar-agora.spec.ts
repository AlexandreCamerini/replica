// Diálogo único "Coletar agora" (spec §4): foco preso e Esc, resumo do efeito em uma linha, recortes que o coletor suporta (UF com Todas e Limpar, anos como intervalo, município por busca)
// e confirmação proporcional (escopo nacional ou coletor que apaga ausentes confirmam; o resto envia direto). Grava ações em adm_pedidos: o processador NÃO pode estar rodando (mesma pré-condição de acoes.spec.ts).
import { expect, test, type Locator, type Page } from "@playwright/test";
import { vigiarErros } from "./apoio";

const abrir = async (page: Page, url = "/admin/atividade"): Promise<Locator> => {
  await page.goto(url);
  await page.getByRole("button", { name: "Coletar agora" }).first().click();
  const dialogo = page.getByRole("dialog", { name: "Coletar agora" });
  await expect(dialogo).toBeVisible();
  return dialogo;
};

const contarPosts = (page: Page) => {
  const box = { n: 0 };
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/admin/api/pedidos")) box.n++;
  });
  return box;
};

test.describe("diálogo Coletar agora", () => {
  test("foco: entra no diálogo, Tab não sai dele, Esc fecha e o foco volta ao botão que abriu", async ({ page }) => {
    const conferir = vigiarErros(page);
    await page.goto("/admin/atividade");
    const gatilho = page.getByRole("button", { name: "Coletar agora" }).first();
    await gatilho.click();
    const dialogo = page.getByRole("dialog", { name: "Coletar agora" });
    await expect(dialogo).toBeVisible();
    await expect.poll(() => dialogo.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      expect(await dialogo.evaluate((d) => d.contains(document.activeElement)), `Tab ${i + 1} saiu do diálogo`).toBe(true);
    }
    await page.keyboard.press("Shift+Tab");
    expect(await dialogo.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialogo).toBeHidden();
    await expect(gatilho).toBeFocused();
    conferir();
  });

  test("campos: escopo com quatro opções, coletor com nome legível e id em mono, modo recolhido em 'Avançado'", async ({ page }) => {
    const d = await abrir(page);
    await expect(d.getByRole("radio")).toHaveCount(4);
    for (const nome of [/^Tudo/, /^Esta fonte/, /^Este território/, /^Só pendências/]) await expect(d.getByRole("radio", { name: nome })).toBeVisible();
    await d.getByRole("radio", { name: /^Esta fonte/ }).check();
    await d.getByLabel("Coletor").selectOption("tse.candidatos");
    await expect(d.getByLabel("Coletor").locator("option:checked")).toHaveText("TSE · candidatos");
    await expect(d.locator("code", { hasText: "tse.candidatos" })).toBeVisible(); // o id nunca some
    const avancado = d.locator("details.adm-dialogo__avancado");
    await expect(avancado).not.toHaveAttribute("open", "");
    await avancado.getByText("Avançado").click();
    await expect(d.getByLabel("Modo")).toBeVisible();
  });

  test("resumo do efeito: uma linha que acompanha UFs (Todas, Limpar) e anos como intervalo", async ({ page }) => {
    const d = await abrir(page);
    const resumo = d.locator('[data-resumo="efeito"]');
    await d.getByRole("radio", { name: /^Esta fonte/ }).check();
    await d.getByLabel("Coletor").selectOption("tse.candidatos");
    await d.getByRole("checkbox", { name: "SP" }).check();
    await d.getByRole("checkbox", { name: "MG" }).check();
    await d.getByLabel("De", { exact: true }).fill("2024");
    await d.getByLabel("Até", { exact: true }).fill("2026");
    await expect(resumo).toContainText("Coleta TSE · candidatos · SP e MG, 2024–2026; pode apagar ausentes.");
    await d.getByRole("button", { name: "Todas" }).click();
    await expect(resumo).toContainText("todos os estados");
    await d.getByRole("button", { name: "Limpar" }).click();
    await expect(resumo).toContainText("2024–2026");
    await expect(resumo).not.toContainText("SP");
    expect((await resumo.innerText()).split("\n").length, "uma linha").toBe(1);
  });

  test("anos inválidos são recusados na tela, sem POST", async ({ page }) => {
    const posts = contarPosts(page);
    const d = await abrir(page);
    await d.getByRole("radio", { name: /^Esta fonte/ }).check();
    await d.getByLabel("Coletor").selectOption("tse.candidatos");
    await d.getByLabel("De", { exact: true }).fill("2026");
    await d.getByLabel("Até", { exact: true }).fill("2024");
    await d.getByRole("button", { name: "Coletar agora", exact: true }).click();
    await expect(d.getByRole("alert")).toContainText(/ano inicial/i);
    expect(posts.n).toBe(0);
  });

  test("confirmação proporcional: coletor que apaga ausentes confirma antes de qualquer POST; 'Voltar e editar' não envia nada", async ({ page }) => {
    const posts = contarPosts(page);
    const d = await abrir(page);
    await d.getByRole("radio", { name: /^Esta fonte/ }).check();
    await d.getByLabel("Coletor").selectOption("tse.candidatos");
    await d.getByRole("checkbox", { name: "SP" }).check();
    await d.getByRole("button", { name: "Coletar agora", exact: true }).click();
    const confirmacao = d.getByRole("group", { name: "Confirme a coleta" });
    await expect(confirmacao).toBeVisible();
    await expect(d.getByText(/apaga ausentes/).first()).toBeVisible();
    expect(posts.n, "a confirmação não envia nada").toBe(0);
    await confirmacao.getByRole("button", { name: "Voltar e editar" }).click();
    await expect(confirmacao).toHaveCount(0);
    expect(posts.n).toBe(0);
  });

  test("confirmação proporcional: escopo nacional ('Tudo') confirma; município de coletor que não apaga envia direto, com um POST só", async ({ page }) => {
    const posts = contarPosts(page);
    const d = await abrir(page);
    await d.getByRole("radio", { name: /^Tudo/ }).check();
    await d.getByLabel("Coletor").selectOption("ibge.places");
    await d.getByRole("button", { name: "Coletar agora", exact: true }).click();
    await expect(d.getByRole("group", { name: "Confirme a coleta" })).toBeVisible();
    await expect(d.getByText(/Escopo nacional/).first()).toBeVisible();
    expect(posts.n).toBe(0);
    await d.getByRole("button", { name: "Voltar e editar" }).click();

    // município por BUSCA de nome, não por código
    await d.getByRole("radio", { name: /^Esta fonte/ }).check();
    await d.getByLabel("Coletor").selectOption("sapl.camaras");
    await d.getByLabel("Estado da busca").selectOption({ label: "São Paulo" });
    await d.getByLabel("Buscar município pelo nome").fill("campinas");
    await d.getByRole("list", { name: "Municípios encontrados" }).getByRole("button", { name: "Campinas" }).click();
    await expect(d.getByRole("list", { name: "Municípios escolhidos" })).toContainText("Campinas");
    await expect(d.locator('[data-resumo="efeito"]')).toContainText("Campinas");
    await d.getByRole("button", { name: "Coletar agora", exact: true }).dblclick();
    await expect(d.locator('[role="status"][data-estado]')).toHaveCount(1);
    expect(posts.n, "escopo municipal de coletor que não apaga: sem confirmação, e o duplo clique envia um POST só").toBe(1);
    await expect(d.getByRole("link", { name: "Ver em Atividade" })).toHaveAttribute("href", "/admin/atividade");
  });

  test("o contexto de Registros pré-preenche território e escopo; a URL de Registros preserva os filtros depois de fechar o diálogo", async ({ page }) => {
    await page.goto("/admin/registros?uf=35&f_tipo=cobertura");
    await page.getByRole("button", { name: "Coletar agora" }).first().click();
    const d = page.getByRole("dialog", { name: "Coletar agora" });
    await expect(d.getByRole("radio", { name: /^Só pendências/ })).toBeChecked();
    await expect(d.getByLabel("Estado", { exact: true })).toHaveValue("35");
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/uf=35/);
    await expect(page).toHaveURL(/f_tipo=cobertura/);
  });
});
