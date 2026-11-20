// Execuções (spec §3.3, D338 F5b): três visões (execuções pedidas, runs do ETL, publicações), detalhe do run com linha do tempo e delta, bloqueio sem abrir log e "Coletar de novo" sem confirmação.
// Pré-condição dos testes "com dado": o dono semeia com o role dono do banco (o role admin_central não escreve em adm_*, ingest_runs nem col_*). Os ids são fixos, para a spec achar a linha:
//   insert into sources (slug, name, url) values ('teste-f5b', 'Fonte de teste F5b', 'x') on conflict (slug) do nothing;
//   insert into ingest_runs (id, source_id, dataset, started_at, finished_at, status, rows_read, rows_upserted, rows_rejected, rows_deleted, duration_ms, code_version, invocation, error, traceback, input_checksum)
//     select 'bbbbbbbb-0000-4000-8000-000000000001'::uuid, id, 'tse.candidatos.2026', now() - interval '2 hours', now() - interval '1 hour 59 minutes', 'bloqueado', 1000, 0, 0, 0, 60000, 'abc123', 'inv-f5b-1',
//            'portão de carga reprovou', E'Traceback (most recent call last):\n  File "x.py", line 1\nValueError: volume', 'deadbeefcafebabe0123456789' from sources where slug = 'teste-f5b';
//   insert into col_etapas (run_id, etapa, situacao, regra, medido, esperado_min, esperado_max, motivo) values
//     ('bbbbbbbb-0000-4000-8000-000000000001', 'extrair', 'ok', null, null, null, null, null),
//     ('bbbbbbbb-0000-4000-8000-000000000001', 'validar_contrato', 'ok', null, null, null, null, null),
//     ('bbbbbbbb-0000-4000-8000-000000000001', 'portao_carga', 'reprovada', 'volume', 120, 800, 1200, 'volume fora da faixa');
//   insert into col_deltas (run_id, tabela, escopo, apagadas, denominador, limite, bloqueado, desfeito, chaves_apagadas)
//     values ('bbbbbbbb-0000-4000-8000-000000000001', 'candidacies', 'ano=2026', 300, 1000, 0.1, true, true, array(select 'k' || g from generate_series(1, 300) g));
//   insert into adm_rodadas (id, coletor, modo, status, invocation, iniciada_em, finalizada_em) values
//     ('cccccccc-0000-4000-8000-000000000001', 'tse.candidatos', 'recoletar', 'concluida', 'inv-f5b-1', now() - interval '2 hours', now() - interval '1 hour'),
//     ('cccccccc-0000-4000-8000-000000000002', 'tse.votos', 'recoletar', 'em_andamento', null, now() - interval '5 minutes', null);
//   insert into col_publicacoes (origem, invariantes_quebradas, revalidou, motivo) values ('run-due', 0, true, null), ('cli:teste', 2, false, 'invariante quebrada');
// Sem o dado, cada teste se pula com o motivo. Nenhuma URL absoluta: tudo relativo ao baseURL. O POST de "Coletar de novo" é interceptado no navegador (nada é gravado no banco).
import { expect, test, type Page } from "@playwright/test";
import { vigiarErros } from "./apoio";

const RUN_BLOQUEADO = "bbbbbbbb-0000-4000-8000-000000000001";
const RODADA_LIGADA = "cccccccc-0000-4000-8000-000000000001";
const RODADA_SEM_RUN = "cccccccc-0000-4000-8000-000000000002";

/** Abre a página e pula o teste com o motivo se ela responder 404 (dado semeado ausente). */
async function abrirOuPular(page: Page, url: string, motivo: string): Promise<void> {
  const r = await page.goto(url);
  test.skip(r?.status() === 404, motivo);
}

test.describe("execuções", () => {
  test("as três visões ficam na URL, com abas em <nav> e aria-current na atual; o botão Coletar agora continua", async ({ page }) => {
    const conferir = vigiarErros(page);
    await page.goto("/admin/execucoes");
    await expect(page.getByRole("heading", { level: 1, name: "Execuções" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Coletar agora" }).first()).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Visões das execuções" });
    await expect(nav.getByRole("link", { name: "Execuções pedidas" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByText("Portão e etapas: ainda não disponíveis")).toHaveCount(0);
    for (const [nome, visao] of [["Runs do ETL", "runs"], ["Publicações", "publicacoes"]] as const) {
      await nav.getByRole("link", { name: nome }).click();
      await expect(page).toHaveURL(new RegExp(`[?&]visao=${visao}`));
      await expect(page.getByRole("navigation", { name: "Visões das execuções" }).getByRole("link", { name: nome })).toHaveAttribute("aria-current", "page");
      await expect(page.locator(`[data-visao="${visao}"]`)).toBeVisible();
    }
    await page.goto("/admin/execucoes?visao=coletas");
    await expect(page.locator('[data-visao="coletas"]')).toBeVisible();
    conferir();
  });

  test("filtro por situação, inclusive bloqueada, fica na URL e sobrevive ao recarregar; a visão continua a mesma", async ({ page }) => {
    await page.goto("/admin/execucoes");
    const filtros = page.getByRole("form", { name: "Filtros da tabela" });
    await filtros.getByLabel("Situação").selectOption("bloqueada");
    await filtros.getByRole("button", { name: "Filtrar" }).click();
    await expect(page).toHaveURL(/f_situacao=bloqueada/);
    await page.reload();
    await expect(page.getByRole("form", { name: "Filtros da tabela" }).getByLabel("Situação")).toHaveValue("bloqueada");
    await expect(page.getByRole("navigation", { name: "Visões das execuções" }).getByRole("link", { name: "Execuções pedidas" })).toHaveAttribute("aria-current", "page");
    // runs: status bloqueado também fica na URL, junto da visão
    await page.goto("/admin/execucoes?visao=runs");
    const filtrosRuns = page.getByRole("form", { name: "Filtros da tabela" });
    await filtrosRuns.getByLabel("Status").selectOption("bloqueado");
    await filtrosRuns.getByRole("button", { name: "Filtrar" }).click();
    await expect(page).toHaveURL(/visao=runs/);
    await expect(page).toHaveURL(/f_status=bloqueado/);
    await page.getByRole("form", { name: "Filtros da tabela" }).getByRole("link", { name: "Limpar filtros" }).click();
    await expect(page).not.toHaveURL(/f_status=/);
    await expect(page).toHaveURL(/visao=runs/);
  });

  test("com dado: a lista de runs mostra a regra, o medido e o esperado do run bloqueado SEM abrir log, e a lista de execuções marca a execução bloqueada", async ({ page }) => {
    await page.goto("/admin/execucoes?visao=runs&f_status=bloqueado");
    const etapa = page.locator('table [data-etapa="portao_carga"][data-regra="volume"]').first();
    test.skip((await etapa.count()) === 0, "nenhum run bloqueado semeado: veja o INSERT no cabeçalho deste arquivo");
    await expect(etapa).toBeVisible();
    await expect(etapa).toHaveAttribute("data-medido", "120");
    await expect(etapa).toHaveAttribute("data-esperado", "800-1200");
    await expect(etapa).toContainText("Contrato de volume");
    await expect(etapa).toContainText("medido 120; esperado entre 800 e 1.200");
    expect(await etapa.evaluate((el) => el.closest("details") === null), "a regra não pode estar dentro de um <details>").toBe(true);
    await page.goto("/admin/execucoes?f_situacao=bloqueada");
    await expect(page.getByText("Bloqueada pelo portão").first()).toBeVisible();
    await expect(page.locator('table [data-etapa="portao_carga"][data-regra="volume"]').first()).toHaveAttribute("data-medido", "120");
  });

  test("com dado: o run bloqueado mostra no topo a regra, o medido e o esperado, fora de qualquer <details>; o log fica fechado", async ({ page }) => {
    const conferir = vigiarErros(page);
    await abrirOuPular(page, `/admin/execucoes/run/${RUN_BLOQUEADO}`, "run bloqueado semeado ausente: veja o INSERT no cabeçalho deste arquivo");
    const bloco = page.locator('[data-estado="run_bloqueado"]');
    await expect(bloco).toBeVisible();
    await expect(bloco).toHaveAttribute("data-regra", "volume");
    await expect(bloco).toHaveAttribute("data-medido", "120");
    await expect(bloco).toHaveAttribute("data-esperado", "800-1200");
    await expect(bloco).toContainText("Contrato de volume");
    await expect(bloco).toContainText("120");
    await expect(bloco).toContainText("entre 800 e 1.200");
    await expect(page.locator('details [data-estado="run_bloqueado"]')).toHaveCount(0);
    await expect(page.locator('details[data-log="run"][open]')).toHaveCount(0); // o log existe, mas continua fechado
    conferir();
  });

  test("com dado: detalhe do run com linha do tempo na ordem canônica, etapa reprovada aberta, impressão digital copiável e a aba Delta", async ({ page }) => {
    await abrirOuPular(page, `/admin/execucoes/run/${RUN_BLOQUEADO}`, "run semeado ausente: veja o INSERT no cabeçalho deste arquivo");
    // padrão: etapas (o run tem etapas)
    await expect(page.getByRole("navigation", { name: "Abas do run" }).getByRole("link", { name: "Etapas" })).toHaveAttribute("aria-current", "page");
    const tempo = page.getByRole("list", { name: /Etapas do run/ });
    await expect(tempo).toBeVisible();
    expect(await tempo.locator("li[data-etapa]").evaluateAll((els) => els.map((e) => e.getAttribute("data-etapa")))).toEqual(["extrair", "validar_contrato", "portao_carga"]);
    const reprovada = tempo.locator('li[data-etapa="portao_carga"]');
    await expect(reprovada.locator("details")).toHaveAttribute("open", "");
    await expect(reprovada).toContainText("reprovada");
    await expect(reprovada).toContainText("medido 120; esperado entre 800 e 1.200");
    await expect(tempo.locator('li[data-etapa="extrair"]')).toContainText("ok");
    // impressão digital: 8 caracteres + copiar
    await page.getByRole("navigation", { name: "Abas do run" }).getByRole("link", { name: "Resumo" }).click();
    await expect(page).toHaveURL(/aba=resumo/);
    await expect(page.locator('[data-dados="run"]')).toContainText("deadbeef");
    await expect(page.getByRole("button", { name: "Copiar impressão digital do run" })).toBeVisible();
    // aba Delta
    await page.getByRole("navigation", { name: "Abas do run" }).getByRole("link", { name: "Delta" }).click();
    await expect(page).toHaveURL(/aba=delta/);
    const cartao = page.locator("[data-delta]").first();
    await expect(cartao).toBeVisible();
    await expect(cartao).toContainText("candidacies");
    await expect(cartao).toContainText("O delete foi desfeito");
    await expect(cartao).toContainText("Bloqueado pela trava");
    await expect(cartao.locator("details[data-chaves]")).toContainText("mostrando 200 de 300");
    expect(await cartao.locator("details[data-chaves] li").count()).toBe(200);
  });

  test("delta: não existe botão de restaurar na v1; a tela diz que o pedido é futuro e que só as chaves apagadas são guardadas", async ({ page }) => {
    await abrirOuPular(page, `/admin/execucoes/run/${RUN_BLOQUEADO}?aba=delta`, "run semeado ausente: veja o INSERT no cabeçalho deste arquivo");
    await expect(page.getByText("Restaurar chaves apagadas: ainda não disponível (pedido futuro)")).toBeVisible();
    await expect(page.getByRole("button", { name: /restaurar/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /restaurar/i })).toHaveCount(0);
    await expect(page.getByText("só as chaves apagadas")).toBeVisible();
  });

  test("id de run malformado responde 404 antes do banco; run inexistente também", async ({ page }) => {
    expect((await page.goto("/admin/execucoes/run/nao-e-um-uuid"))?.status()).toBe(404);
    expect((await page.goto("/admin/execucoes/run/99999999-9999-4999-8999-999999999999"))?.status()).toBe(404);
    expect((await page.goto("/admin/rodadas/nao-e-um-uuid"))?.status()).toBe(404);
  });

  test("publicações: a retida é destacada (cor, ícone e texto) e a tela diz que é contenção de até 1 hora, não isolamento", async ({ page }) => {
    await page.goto("/admin/execucoes?visao=publicacoes");
    const retida = page.locator('[data-publicacao-retida="true"]').first();
    test.skip((await retida.count()) === 0, "nenhuma publicação com revalidou = false: veja o INSERT no cabeçalho deste arquivo");
    await expect(retida).toBeVisible();
    await expect(retida).toContainText("Publicação retida");
    await expect(retida.locator("svg")).toHaveCount(1); // ícone junto do texto: nunca só cor
    await expect(page.getByText(/contém por até 1 hora/)).toBeVisible();
    await expect(page.getByText(/não isolamento/)).toBeVisible();
    await expect(page.getByRole("table").getByRole("columnheader")).toHaveText(["Data", "Origem", "Situação", "Invariantes quebradas", "Revalidou", "Motivo"]);
    // filtro: só as retidas
    await page.getByRole("form", { name: "Filtros da tabela" }).getByLabel("Situação").selectOption("retida");
    await page.getByRole("form", { name: "Filtros da tabela" }).getByRole("button", { name: "Filtrar" }).click();
    await expect(page).toHaveURL(/visao=publicacoes/);
    await expect(page).toHaveURL(/f_situacao=retida/);
    expect(await page.locator('table tbody tr:not([data-estado="publicacao_retida"])').count()).toBe(0);
  });

  test("com dado: a execução pedida liga ao run por invocation; as abas Etapas e Delta usam o mesmo componente do run", async ({ page }) => {
    await abrirOuPular(page, `/admin/rodadas/${RODADA_LIGADA}?aba=etapas`, "execução semeada ausente: veja o INSERT no cabeçalho deste arquivo");
    await expect(page.getByRole("navigation", { name: "Abas da execução" }).getByRole("link", { name: "Etapas" })).toHaveAttribute("aria-current", "page");
    await expect(page.locator('li[data-etapa="portao_carga"][data-regra="volume"][data-medido="120"]').first()).toBeVisible();
    await page.getByRole("navigation", { name: "Abas da execução" }).getByRole("link", { name: "Delta" }).click();
    await expect(page).toHaveURL(/aba=delta/);
    await expect(page.locator("[data-delta]").first()).toBeVisible();
    // o resumo (padrão) continua com as ações ligadas à execução
    await page.getByRole("navigation", { name: "Abas da execução" }).getByRole("link", { name: "Resumo" }).click();
    await expect(page.getByRole("heading", { name: "Ações ligadas a esta execução" })).toBeVisible();
  });

  test("com dado: execução sem invocation explica que ainda não ligou a nenhum run, em vez de uma tabela vazia", async ({ page }) => {
    await abrirOuPular(page, `/admin/rodadas/${RODADA_SEM_RUN}?aba=etapas`, "execução sem invocation semeada ausente: veja o INSERT no cabeçalho deste arquivo");
    await expect(page.locator('[data-estado="vazio"]')).toContainText("ainda não ligou a nenhum run do ETL");
    await page.goto(`/admin/rodadas/${RODADA_SEM_RUN}?aba=delta`);
    await expect(page.locator('[data-estado="vazio"]')).toContainText("ainda não ligou a nenhum run do ETL");
  });

  test("com dado: Coletar de novo e Só pendências enviam o pedido SEM diálogo de confirmação e o resultado linka para a Atividade", async ({ page }) => {
    await abrirOuPular(page, `/admin/rodadas/${RODADA_LIGADA}`, "execução semeada ausente: veja o INSERT no cabeçalho deste arquivo");
    const corpos: unknown[] = [];
    // o POST é interceptado no navegador: nada é gravado no banco
    await page.route("**/admin/api/pedidos", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      corpos.push(route.request().postDataJSON());
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "dddddddd-0000-4000-8000-000000000001", novo: true }) });
    });
    await page.getByRole("button", { name: "Coletar de novo", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /Ação gravada na fila/ })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("group", { name: /Confirme/ })).toHaveCount(0);
    expect(corpos).toEqual([{ tipo: "rodada", parametros: { repetir: RODADA_LIGADA, so_pendencias: false } }]);
    await expect(page.getByRole("link", { name: "Ver na Atividade" })).toHaveAttribute("href", "/admin/atividade");
    await page.getByRole("button", { name: "Só pendências", exact: true }).click();
    await expect.poll(() => corpos.length).toBe(2);
    expect(corpos[1]).toEqual({ tipo: "rodada", parametros: { repetir: RODADA_LIGADA, so_pendencias: true } });
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("o detalhe de um run do ETL não tem Coletar de novo (não há execução pedida); só o link para a execução de origem, quando existe", async ({ page }) => {
    await abrirOuPular(page, `/admin/execucoes/run/${RUN_BLOQUEADO}`, "run semeado ausente: veja o INSERT no cabeçalho deste arquivo");
    await expect(page.getByRole("button", { name: "Coletar de novo", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Ver a execução pedida de origem" })).toHaveAttribute("href", `/admin/rodadas/${RODADA_LIGADA}`);
  });

  test("tela estreita (390 px): a tabela rola na horizontal e a página não", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const url of ["/admin/execucoes", "/admin/execucoes?visao=runs", "/admin/execucoes?visao=publicacoes"]) {
      await page.goto(url);
      const tabela = page.getByRole("table");
      if ((await tabela.count()) === 0) continue; // sem dado: estado vazio, sem tabela
      const rolagem = tabela.first().locator("xpath=ancestor::div[contains(@class,'adm-rolagem')]");
      const { rolaNaPagina } = await rolagem.evaluate(() => ({ rolaNaPagina: document.documentElement.scrollWidth > document.documentElement.clientWidth }));
      expect(rolaNaPagina, `${url}: a página não rola na horizontal`).toBe(false);
    }
  });
});
