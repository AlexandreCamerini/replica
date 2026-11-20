// Visão geral (spec §3.1 de replica/coletor-ux-spec.md): Alertas, Em andamento, Coleta | Revisão (nunca somados) e o mapa como filtro territorial.
// Pré-condição dos testes marcados "com dado": o banco da primeira rodada com UMA execução em andamento e UMA com falha ou interrompida nas últimas 24 h. O dono semeia com o role dono do banco
// (o role admin_central não escreve em adm_rodadas):
//   insert into adm_rodadas (coletor, modo, status) values ('tse.votos', 'recoletar', 'em_andamento'), ('tse.candidatos', 'recoletar', 'falhou');
// (Pré-condição NÃO verificada: uma linha em_andamento sem `previa` passa por relatorioDaRodada; só se espera ErroInvariante, tratado como "totais ainda não fecham".)
// Sem o dado, esses testes se pulam com o motivo. Estados carregando e erro_leitura da região viva já são cobertos por estados.spec.ts; o erro de leitura da PÁGINA (servidor) exige banco fora do ar.
import { expect, test } from "@playwright/test";
import { primeiraUfComFichas, vigiarErros } from "./apoio";

const y = async (loc: ReturnType<import("@playwright/test").Page["locator"]>) => (await loc.first().boundingBox())?.y ?? Number.NaN;

test.describe("visão geral", () => {
  test("ordem fixa: Alertas, Em andamento, Coleta | Revisão, depois o mapa", async ({ page }) => {
    const conferir = vigiarErros(page);
    await page.goto("/admin");
    const alertas = await y(page.locator('[data-bloco="alertas"]'));
    const andamento = await y(page.locator('[data-bloco="em-andamento"]'));
    const coleta = await y(page.locator('[data-bloco="coleta"]'));
    const revisao = await y(page.locator('[data-bloco="revisao"]'));
    const mapa = await y(page.getByRole("group", { name: "Brasil por estado" }));
    expect(alertas).toBeLessThan(andamento);
    expect(andamento).toBeLessThan(coleta);
    expect(coleta).toBeLessThan(mapa);
    expect(revisao).toBeLessThan(mapa);
    conferir();
  });

  test("Coleta e Revisão ficam lado a lado em tela larga e nunca são somadas", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin");
    const coleta = page.locator('[data-bloco="coleta"]');
    const revisao = page.locator('[data-bloco="revisao"]');
    const a = (await coleta.boundingBox())!;
    const b = (await revisao.boundingBox())!;
    expect(Math.abs(a.y - b.y), "mesma linha").toBeLessThan(8);
    expect(a.x).toBeLessThan(b.x);
    // blocos separados: nenhum contêiner traz os dois, e nenhum texto junta as duas contagens
    await expect(page.locator('[data-bloco="coleta"] [data-bloco="revisao"], [data-bloco="revisao"] [data-bloco="coleta"]')).toHaveCount(0);
    await expect(coleta).not.toContainText(/pendências? abertas?/);
    await expect(revisao).not.toContainText(/execuç(ão|ões)/i);
    await expect(revisao.getByRole("link", { name: /Vínculo SAPL/ })).toBeVisible();
    await expect(revisao).toContainText(/vence(m)? em 24 h|Nenhuma vence em 24 h/);
  });

  test("alertas de fonte, portão, publicação e referência: sem a linha 'disponível depois'; cada alerta traz link para a causa", async ({ page }) => {
    await page.goto("/admin");
    const alertas = page.locator('[data-bloco="alertas"]');
    await expect(alertas).not.toContainText("disponível depois da próxima etapa do coletor");
    for (const a of await page.locator("[data-alerta^='fonte-'], [data-alerta^='bloqueado-'], [data-alerta='publicacao'], [data-alerta='referencias']").all()) {
      await expect(a.getByRole("link")).toHaveAttribute("href", /^\/admin\/(fontes\/|execucoes|dicionario)/);
    }
  });

  test("com 1 fonte degradada e 1 execução bloqueada: as duas acima da dobra em 1366×768, com link para a causa (spec 3.1)", async ({ page }) => {
    // Pré-condição (o dono semeia com o role dono do banco): update cad_fonte_estado set estado = 'degradada' where fonte_slug = 'tse';
    // e um run bloqueado: insert into ingest_runs (source_id, dataset, status, started_at, finished_at) select id, 'tse.candidatos.2024', 'bloqueado', now(), now() from sources where slug = 'tse';
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/admin");
    const fonte = page.locator("[data-alerta^='fonte-']").first();
    const bloqueada = page.locator("[data-alerta^='bloqueado-']").first();
    test.skip((await fonte.count()) === 0 || (await bloqueada.count()) === 0, "banco sem fonte degradada ou sem run bloqueado: semeie conforme o comentário deste teste");
    for (const bloco of [fonte, bloqueada]) {
      const caixa = await bloco.boundingBox();
      expect(caixa!.y + caixa!.height, "acima da dobra").toBeLessThan(768);
      await expect(bloco.getByRole("link")).toBeVisible();
    }
    await expect(fonte.getByRole("link")).toHaveAttribute("href", /^\/admin\/fontes\/[a-z0-9-]+/);
    await expect(bloqueada.getByRole("link")).toHaveAttribute("href", /^\/admin\/execucoes\/run\/[0-9a-f-]{36}$/);
  });

  test("com dado: um alerta e uma execução em andamento aparecem acima da dobra em 1366×768, cada um com link para a causa", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/admin");
    const alerta = page.locator("[data-alerta]").first();
    const execucao = page.locator("[data-execucao]").first();
    test.skip((await alerta.count()) === 0 || (await execucao.count()) === 0, "banco sem alerta ou sem execução em andamento: semeie conforme o cabeçalho deste arquivo");
    for (const [nome, bloco, rotuloLink] of [
      ["alerta", alerta, /Ver a execução|Ver as ações|Ver a fila|Ir para a Revisão/],
      ["execução em andamento", execucao, /Ver a execução/],
    ] as const) {
      await expect(bloco, nome).toBeVisible();
      const caixa = (await bloco.boundingBox())!;
      expect(caixa.y + caixa.height, `${nome} abaixo da dobra (768 px)`).toBeLessThanOrEqual(768);
      const link = bloco.getByRole("link", { name: rotuloLink });
      await expect(link, `${nome} sem link para a causa`).toBeVisible();
      expect(await link.getAttribute("href")).toMatch(/^\/admin\//);
    }
    // o alerta de execução leva à execução; o em andamento mostra "em andamento há X" e a última mensagem, ou a barra "X de N etapas" quando o processador a grava
    await expect(execucao).toContainText(/em andamento há/);
  });

  test("o mapa é filtro territorial: clicar numa UF abre Registros filtrado; a trilha mostra Brasil → UF", async ({ page }) => {
    const uf = await primeiraUfComFichas(page);
    await page.goto("/admin");
    const mapa = page.getByRole("group", { name: "Brasil por estado" });
    await mapa.locator(`a[href^="/admin/registros?uf=${uf.ibge}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/admin/registros\\?uf=${uf.ibge}`));
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Registros:");
    const trilha = page.getByRole("navigation", { name: "Trilha de navegação" });
    await expect(trilha.getByRole("link", { name: "Brasil" })).toHaveAttribute("href", "/admin/registros");
  });

  test("a URL preserva a visão do mapa (Coleta ou Revisão) ao recarregar", async ({ page }) => {
    await page.goto("/admin?visao=revisao");
    await expect(page.getByRole("navigation", { name: "Visão do mapa" }).getByRole("link", { name: "Revisão" })).toHaveAttribute("aria-current", "page");
    await page.reload();
    await expect(page).toHaveURL(/visao=revisao/);
    await expect(page.getByRole("navigation", { name: "Visão do mapa" }).getByRole("link", { name: "Revisão" })).toHaveAttribute("aria-current", "page");
  });

  test("painel lateral 'Últimas ações': mostra até 5 ações e leva a Atividade", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin");
    const painel = page.locator('[data-regiao="ultimas-acoes"]');
    await expect(painel.getByRole("button", { name: /Últimas ações/ })).toHaveAttribute("aria-expanded", "true");
    expect(await painel.locator("ol > li").count()).toBeLessThanOrEqual(5);
    await painel.getByRole("button", { name: /Últimas ações/ }).click();
    await expect(painel.getByRole("button", { name: /Últimas ações/ })).toHaveAttribute("aria-expanded", "false");
    await painel.getByRole("button", { name: /Últimas ações/ }).click();
    await painel.getByRole("link", { name: "Ver todas em Atividade" }).click();
    await expect(page).toHaveURL(/\/admin\/atividade/);
  });

  test("o botão Coletar agora da Visão geral abre o diálogo único", async ({ page }) => {
    await page.goto("/admin");
    await page.getByRole("button", { name: "Coletar agora" }).first().click();
    await expect(page.getByRole("dialog", { name: "Coletar agora" })).toBeVisible();
  });
});
