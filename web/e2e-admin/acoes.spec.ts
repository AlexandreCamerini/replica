// Critério 20: clicar duas vezes no botão de confirmação da recoleta ("Recoletar N fichas em <UF>") gera um pedido só, e a tela mostra "já existe um pedido igual".
// F3-T3: toda ação com efeito passa por um resumo de confirmação; a recoleta não vem com classe escolhida (escolhe-se a classe, vê-se o resumo, confirma-se).
// Pré-condição: o executor NÃO está rodando (um pedido consumido antes do segundo envio deixaria de ser "igual na fila"). Esta spec grava pedidos em adm_pedidos.
import { expect, test, type Page, type Response } from "@playwright/test";
import catalogo from "../src/lib/admin/catalogo.json";
import { primeiraFichaDaFila, primeiraUfComFichas, vigiarErros } from "./apoio";

type Corpo = { id?: string; novo?: boolean };
const ehPedido = (r: Response) => r.url().endsWith("/admin/api/pedidos") && r.request().method() === "POST";

/** Conta os POST de pedido disparados enquanto `acao` roda e devolve as respostas lidas. */
async function contarPedidos(page: Page, acao: () => Promise<void>): Promise<Corpo[]> {
  const corpos: Promise<Corpo>[] = [];
  const aoResponder = (r: Response) => {
    if (ehPedido(r)) corpos.push(r.json() as Promise<Corpo>);
  };
  page.on("response", aoResponder);
  await acao();
  await expect(page.locator('[role="status"][data-estado]').first()).toBeVisible();
  page.off("response", aoResponder);
  return Promise.all(corpos);
}

test.describe("pedidos sem duplicar", () => {
  test("coletar agora (só pendências de uma UF): nenhum tipo de revisão vem escolhido; duplo clique no envio grava um POST só; um novo envio mostra 'ação já existente'", async ({ page }) => {
    const conferir = vigiarErros(page);
    const uf = await primeiraUfComFichas(page);
    await page.goto(`/admin/registros?uf=${uf.ibge}`);
    await page.getByRole("button", { name: "Coletar agora" }).first().click();
    const dialogo = page.getByRole("dialog", { name: "Coletar agora" });
    await expect(dialogo).toBeVisible();
    await expect(dialogo.getByRole("radio", { name: /Só pendências/ })).toBeChecked(); // o contexto (território) pré-seleciona o escopo
    const classe = dialogo.getByLabel("Tipo de revisão");
    await expect(classe, "nenhum tipo de revisão vem escolhido").toHaveValue("");

    // sem tipo de revisão: o envio é recusado na tela, nenhum POST sai
    let posts = 0;
    const contar = (r: { method(): string; url(): string }) => {
      if (r.method() === "POST" && r.url().endsWith("/admin/api/pedidos")) posts++;
    };
    page.on("request", contar);
    await dialogo.getByRole("button", { name: "Coletar agora", exact: true }).click();
    await expect(dialogo.getByRole("alert")).toContainText("Escolha o tipo de revisão");
    expect(posts).toBe(0);
    page.off("request", contar);

    // o resumo do efeito é uma linha e já diz o escopo; UF não pede confirmação (recoleta de pendências é idempotente): o envio sai direto
    await classe.selectOption("vinculo_sapl");
    await expect(dialogo.locator('[data-resumo="efeito"]')).toContainText(/^Efeito: Coleta de pendências · Vínculo SAPL, /);
    const primeiro = await contarPedidos(page, () => dialogo.getByRole("button", { name: "Coletar agora", exact: true }).dblclick());
    expect(primeiro, "dois cliques rápidos viram uma requisição só").toHaveLength(1);
    expect(typeof primeiro[0].id).toBe("string");
    const resultado = dialogo.locator('[role="status"][data-estado]');
    await expect(resultado).toHaveCount(1);
    await expect(dialogo.getByRole("link", { name: "Ver em Atividade" })).toHaveAttribute("href", "/admin/atividade");

    // novo envio com a primeira ação ainda na fila: o servidor devolve o mesmo id, sem ação nova
    await dialogo.getByRole("button", { name: "Fechar" }).click();
    await page.getByRole("button", { name: "Coletar agora" }).first().click();
    const dialogo2 = page.getByRole("dialog", { name: "Coletar agora" });
    await dialogo2.getByLabel("Tipo de revisão").selectOption("vinculo_sapl");
    const segundo = await contarPedidos(page, () => dialogo2.getByRole("button", { name: "Coletar agora", exact: true }).click());
    expect(segundo).toHaveLength(1);
    expect(segundo[0].novo).toBe(false);
    expect(segundo[0].id).toBe(primeiro[0].id);
    await expect(dialogo2.locator('[role="status"][data-estado]')).toHaveAttribute("data-estado", "pedido_existente");
    await expect(dialogo2.locator('[role="status"][data-estado]')).toContainText("Já existe uma ação igual na fila");
    await expect(dialogo2.locator('[role="status"][data-estado]')).toContainText(String(primeiro[0].id)); // o id inteiro fica no detalhe; na tela, abreviado
    conferir();
  });

  test("duplo clique em 'Pedir parecer' envia um POST só; segundo envio mostra 'pedido já existente'", async ({ page }) => {
    const conferir = vigiarErros(page);
    await page.goto(await primeiraFichaDaFila(page));
    const botao = page.getByRole("button", { name: "Pedir parecer" }).first();
    const bloco = botao.locator("xpath=ancestor::div[contains(@class,'adm-acao')]");

    const primeiro = await contarPedidos(page, () => botao.dblclick());
    expect(primeiro).toHaveLength(1);
    await expect(botao).toBeEnabled();
    const segundo = await contarPedidos(page, () => botao.click());
    expect(segundo[0].novo).toBe(false);
    expect(segundo[0].id).toBe(primeiro[0].id);
    await expect(bloco.locator('[role="status"]')).toHaveAttribute("data-estado", "pedido_existente");
    conferir();
  });

  test("pedido inválido não vira pedido: recoleta sem território é recusada pela API com 4xx (nunca 5xx)", async ({ page }) => {
    await page.goto("/admin");
    const resposta = await page.request.post("/admin/api/pedidos", { data: { tipo: "recoleta", parametros: {} } });
    expect(resposta.status()).toBeGreaterThanOrEqual(400);
    expect(resposta.status()).toBeLessThan(500);
  });

  test("formulário de decisão: 'Decidindo como {nome}', justificativa obrigatória antes de enviar (nenhum POST sai) e resumo com o botão que diz o efeito", async ({ page }) => {
    await page.goto(await primeiraFichaDaFila(page));
    let posts = 0;
    page.on("request", (r) => {
      if (r.method() === "POST") posts++;
    });
    const form = page.getByRole("form", { name: /Ação de decisão sobre o campo/ }).first();
    await expect(form.getByText(/^Decidindo como /)).toBeVisible();
    await expect(form.getByLabel(/^Por/), "o campo 'Por' não existe mais: quem decide é a sessão").toHaveCount(0);
    await form.getByRole("button", { name: "Pedir decisão" }).click();
    expect(posts).toBe(0);
    // a validação nativa (required) impede o envio; o campo obrigatório vazio fica inválido
    await expect(form.getByLabel("Justificativa (obrigatória)")).toHaveJSProperty("validity.valueMissing", true);

    // com a justificativa: abre o resumo (campo, valor atual, valor novo, escopo) e ainda não envia
    await form.getByLabel("Justificativa (obrigatória)").fill("Conferi a fonte oficial.");
    await form.getByRole("button", { name: "Pedir decisão" }).click();
    const resumo = form.getByRole("group", { name: "Confirme a decisão" });
    await expect(resumo).toBeVisible();
    for (const rotulo of ["Campo", "Valor atual", "Valor novo", "Escopo", "Decidindo como"]) await expect(resumo.getByText(rotulo, { exact: true })).toBeVisible();
    await expect(resumo.getByRole("button", { name: "Aprovar (sem aplicar)" })).toBeVisible();
    await resumo.getByRole("button", { name: "Voltar e editar" }).click();
    await expect(resumo).toHaveCount(0);
    expect(posts, "nenhum pedido sai até a confirmação").toBe(0);

    // o rascunho fica no navegador: recarregar a ficha recupera o que foi digitado
    await page.reload();
    const depois = page.getByRole("form", { name: /Ação de decisão sobre o campo/ }).first();
    await expect(depois.getByLabel("Justificativa (obrigatória)")).toHaveValue("Conferi a fonte oficial.");
    await expect(depois.getByText(/Rascunho recuperado/)).toBeVisible();
    await depois.getByLabel("Justificativa (obrigatória)").fill(""); // limpa o rascunho guardado
  });

  test("coletar agora (execução): disponível em /admin/execucoes, coletor da lista do catálogo e só os modos e escopos que ele suporta; escopo nacional pede confirmação antes de qualquer POST", async ({ page }) => {
    await page.goto("/admin/execucoes");
    await page.getByRole("button", { name: "Coletar agora" }).first().click();
    const dialogo = page.getByRole("dialog", { name: "Coletar agora" });
    await expect(dialogo).toBeVisible();
    await dialogo.getByRole("radio", { name: /^Esta fonte/ }).check();
    const coletor = dialogo.getByLabel("Coletor");
    await expect(coletor.locator("option")).toHaveCount(catalogo.coletores.length + 1); // a lista é o catálogo, mais "Escolha o coletor…"
    // coletor sem escopo e sem "descobrir": só dois modos (no Avançado), nenhum campo de escopo
    await coletor.selectOption("camara.equipe");
    await dialogo.getByText("Avançado").click();
    await expect(dialogo.getByLabel("Modo").locator("option")).toHaveText(["Coletar fontes conhecidas", "Reprocessar sem rede"]);
    await expect(dialogo.getByRole("group", { name: /^Estados/ })).toHaveCount(0);
    // coletor com escopo por estado
    await coletor.selectOption("sapl.assembleias");
    await expect(dialogo.getByRole("group", { name: /^Estados/ })).toBeVisible();
    // escopo nacional (sem estado): a confirmação vem antes; nenhum POST sai
    let posts = 0;
    page.on("request", (r) => {
      if (r.method() === "POST") posts++;
    });
    await dialogo.getByRole("button", { name: "Coletar agora", exact: true }).click();
    await expect(dialogo.getByRole("group", { name: "Confirme a coleta" })).toBeVisible();
    await expect(dialogo.getByRole("button", { name: /^Coletar agora: / })).toBeVisible();
    expect(posts).toBe(0);
  });
});
