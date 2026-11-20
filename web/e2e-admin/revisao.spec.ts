// F5a · Revisão (replica/coletor-ux-spec.md §3.4 e §7): layout dividido, decisão pelo teclado em até 4 teclas, lote de 20 sem 429, lista sem coluna ordenável de nome/partido,
// URL que preserva os filtros, redirecionamentos de /admin/fila e /admin/ficha.
// Estas specs NÃO enviam pedido de verdade: toda chamada a POST /admin/api/decisoes é interceptada (page.route) e respondida na própria spec, então não gravam em adm_pedidos_decisao.
// Escritas e NÃO rodadas no sandbox do agente (decisão AC-05): o dono roda fora dele, com o banco local da primeira rodada (ver playwright.admin.config.ts).
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { vigiarErros } from "./apoio";

const LISTA = "/admin/revisao";
const linhas = (page: Page): Locator => page.locator("[data-pendencia]");
const idDaUrl = (page: Page): string | null => new URL(page.url()).searchParams.get("pendencia");

type Corpo = { pendencia_id: string; acao: string; justificativa: string; por?: string; aplicar?: boolean };

/** Intercepta POST /admin/api/decisoes: registra o corpo e responde como o servidor responderia (id novo, novo = true). `responder` troca a resposta (ex.: 429). */
async function interceptarDecisoes(page: Page, responder?: (n: number, corpo: Corpo) => { status: number; body: unknown; headers?: Record<string, string> }): Promise<Corpo[]> {
  const corpos: Corpo[] = [];
  await page.route("**/admin/api/decisoes", async (rota: Route) => {
    if (rota.request().method() !== "POST") return rota.continue();
    const corpo = rota.request().postDataJSON() as Corpo;
    corpos.push(corpo);
    const r = responder?.(corpos.length, corpo) ?? { status: 200, body: { id: `00000000-0000-4000-8000-${String(corpos.length).padStart(12, "0")}`, novo: true } };
    await rota.fulfill({ status: r.status, contentType: "application/json", headers: r.headers, body: JSON.stringify(r.body) });
  });
  return corpos;
}

async function abrirRevisao(page: Page, url = LISTA): Promise<void> {
  await page.goto(url);
  await expect(linhas(page).first(), "a lista de Revisão não tem pendência: banco não preparado pela primeira rodada").toBeVisible();
}

test.describe("revisão: layout dividido", () => {
  test("a lista fica à esquerda e o painel do registro à direita; clicar numa linha abre o painel e põe ?pendencia= na URL", async ({ page }) => {
    const conferir = vigiarErros(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await abrirRevisao(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Revisão");
    await expect(page.getByText("Escolha uma pendência")).toBeVisible(); // painel sem seleção: próxima ação

    const lista = page.locator(".adm-rev__lista");
    const painel = page.locator(".adm-rev__painel");
    const [a, b] = [await lista.boundingBox(), await painel.boundingBox()];
    expect(a && b && a.x + a.width <= b.x + 1, "painel à direita da lista").toBeTruthy();

    await linhas(page).first().getByRole("link").click();
    await expect(page).toHaveURL(/[?&]pendencia=[0-9a-f-]{36}/);
    await expect(painel.locator("article[data-registro]")).toBeVisible();
    await expect(painel.getByRole("heading", { level: 2 }).first()).toBeVisible();
    // a decisão está no painel; os botões de ação existem
    for (const nome of ["Aprovar", "Corrigir", "Descartar", "Pedir confirmação"]) await expect(painel.getByRole("button", { name: new RegExp(`^${nome}`) })).toBeVisible();
    conferir();
  });

  test("painel: campos com pendência no topo, valor vigente | proposto com diff em texto (− e +), evidência como link, parecer recolhido", async ({ page }) => {
    await abrirRevisao(page);
    await linhas(page).first().getByRole("link").click();
    const painel = page.locator(".adm-rev__painel");
    const campo = painel.locator('section[data-selecionada="true"]');
    await expect(campo).toBeVisible();
    const diff = campo.locator(".adm-diff").first();
    if ((await diff.count()) > 0) {
      await expect(diff.getByText("Valor vigente", { exact: true })).toBeVisible();
      await expect(diff.getByText("Valor proposto", { exact: true })).toBeVisible();
      // se há diferença, o destaque tem texto (marcas − e +), não só cor
      if ((await diff.getAttribute("data-diff")) === "mudou") await expect(diff.locator(".adm-diff__marca").first()).toBeVisible();
    }
    // o parecer automático (teste) nunca é bloco fixo: só <details> e só quando existe
    await expect(painel.locator("section.adm-ensaio")).toHaveCount(0);
    for (const d of await painel.locator("details.adm-rev__parecer").all()) await expect(d).not.toHaveAttribute("open", "");
    // seção vazia não aparece: sem proposta, sem "Proposta e evidência"
    for (const sec of await painel.locator('section[aria-label^="Propostas do campo"]').all()) await expect(sec.locator("li").first()).toBeVisible();
  });

  test("em tela estreita o painel substitui a lista e há 'Voltar à lista'", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await abrirRevisao(page);
    await linhas(page).first().getByRole("link").click();
    await expect(page.locator(".adm-rev__painel article[data-registro]")).toBeVisible();
    await expect(page.locator(".adm-rev__lista table")).toBeHidden();
    await page.getByRole("link", { name: "Voltar à lista" }).click();
    await expect(page).not.toHaveURL(/pendencia=/);
    await expect(linhas(page).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), "a página não rola na horizontal").toBe(false);
  });
});

test.describe("revisão: a lista", () => {
  test("a fila não tem coluna ordenável nem filtro por nome, partido ou popularidade; a ordem é fixa", async ({ page }) => {
    await abrirRevisao(page);
    await expect(page.locator("table a.adm-tc__ordenar"), "nenhum cabeçalho é link de ordenação").toHaveCount(0);
    await expect(page.locator("table th[aria-sort]")).toHaveCount(0);
    const filtros = page.getByRole("form", { name: "Filtros da tabela" });
    for (const nome of await filtros.locator("label").allTextContents()) expect(nome).not.toMatch(/nome|partido|pessoa|popularidade|pol[ií]tico/i);
    for (const rotulo of ["Tipo de revisão", "Tipo de pendência", "Vence", "UF", "Fonte", "Situação", "Campo"]) await expect(filtros.getByLabel(rotulo, { exact: true })).toBeVisible();
    // pedir ordenação por nome na URL não muda nada: o parâmetro é ignorado e a página responde normalmente
    const resposta = await page.goto(`${LISTA}?ordem=nome&dir=desc&f_nome=Maria&f_partido=X`);
    expect(resposta?.status()).toBe(200);
    await expect(page.locator("table th[aria-sort]")).toHaveCount(0);
  });

  test("a URL preserva os filtros: filtrar, abrir uma pendência e recarregar mantêm f_*", async ({ page }) => {
    await abrirRevisao(page);
    const filtros = page.getByRole("form", { name: "Filtros da tabela" });
    const opcoes = await filtros.getByLabel("Tipo de revisão", { exact: true }).locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter((v) => v !== ""));
    const classe = opcoes[0];
    await filtros.getByLabel("Tipo de revisão", { exact: true }).selectOption(classe);
    await filtros.getByRole("button", { name: "Filtrar" }).click();
    await expect(page).toHaveURL(new RegExp(`f_classe=${classe}`));
    const filtrada = await linhas(page).count();
    if (filtrada === 0) test.skip(true, "o filtro escolhido não tem pendência neste banco");
    await linhas(page).first().getByRole("link").click();
    await expect(page).toHaveURL(new RegExp(`f_classe=${classe}`));
    await expect(page).toHaveURL(/pendencia=/);
    await page.reload();
    await expect(page).toHaveURL(new RegExp(`f_classe=${classe}`));
    await expect(filtros.getByLabel("Tipo de revisão", { exact: true })).toHaveValue(classe);
  });

  test("filtro sem resultado: estado vazio com 'Limpar filtros'; UF e fonte aceitam 'sem' (a coleta ainda não preenche tudo)", async ({ page }) => {
    await page.goto(`${LISTA}?f_campo=campo-que-nao-existe`);
    const vazio = page.locator('[data-estado="vazio"]');
    await expect(vazio).toBeVisible();
    await vazio.getByRole("link", { name: "Limpar filtros" }).click();
    await expect(page).not.toHaveURL(/f_campo/);
    for (const q of ["f_uf=sem", "f_fonte=sem"]) expect((await page.goto(`${LISTA}?${q}`))?.status(), q).toBe(200);
    // valor inválido na URL (de link velho ou do banco) não é 404: o filtro é ignorado e a tela avisa
    expect((await page.goto(`${LISTA}?f_uf=ZZ`))?.status(), "UF inexistente").toBe(200);
    await expect(page.locator('[data-estado="parcial"]')).toContainText("A UF");
  });

  test("paginação por cursor, sem corte em 200: 'Próxima' e 'Anterior' andam pela mesma ordem, sem repetir nem pular", async ({ page }) => {
    await abrirRevisao(page);
    const proxima = page.getByRole("link", { name: "Próxima" });
    if ((await proxima.count()) === 0) test.skip(true, "a lista cabe numa página neste banco");
    const ids = async () => page.locator("[data-pendencia]").evaluateAll((els) => els.map((e) => e.getAttribute("data-pendencia")));
    const p1 = await ids();
    await proxima.click();
    await expect(page).toHaveURL(/cursor=d\./);
    const p2 = await ids();
    expect(p2.filter((x) => p1.includes(x)), "nenhuma pendência repetida entre páginas").toEqual([]);
    await page.getByRole("link", { name: "Anterior" }).click();
    expect(await ids()).toEqual(p1);
  });
});

test.describe("revisão: teclado", () => {
  test("uma pendência isolada, só pelo teclado: J, A, Enter, Enter (4 teclas, a justificativa vem do modelo) e a próxima abre sozinha", async ({ page }) => {
    const conferir = vigiarErros(page);
    const corpos = await interceptarDecisoes(page);
    await abrirRevisao(page);
    await page.evaluate(() => sessionStorage.clear());
    let teclas = 0;
    const tecla = async (t: string) => {
      teclas++;
      await page.keyboard.press(t);
    };

    await tecla("j");
    await expect(page).toHaveURL(/pendencia=/);
    const primeira = idDaUrl(page)!;
    await expect(page.locator("#adm-rev-titulo"), "o foco vai ao título do painel").toBeFocused();

    await tecla("a");
    const just = page.getByLabel("Justificativa (obrigatória)");
    await expect(just).toBeFocused();
    await expect(just).not.toHaveValue("");

    await tecla("Enter");
    const resumo = page.getByRole("group", { name: "Confirme a decisão" });
    await expect(resumo).toBeVisible();
    await expect(resumo.getByRole("button", { name: /^Aprovar/ }), "o foco vai ao botão que confirma").toBeFocused();

    await tecla("Enter");
    await expect.poll(() => corpos.length).toBe(1);
    expect(corpos[0]).toMatchObject({ pendencia_id: primeira, acao: "aprovar" });
    expect(corpos[0].justificativa.length).toBeGreaterThan(0);
    expect(corpos[0].aplicar, "sem aplicar: só um pedido de decisão").toBeUndefined();
    expect(teclas).toBeLessThanOrEqual(4);

    // avança sozinho para a próxima pendência (não a decidida), e anuncia
    await expect.poll(() => idDaUrl(page)).not.toBe(primeira);
    await expect(page.locator("[data-anuncio-revisao]")).toContainText(/próxima pendência|Ação gravada/);
    await expect(page.locator(`[data-pendencia="${primeira}"]`)).toHaveAttribute("data-decidida", "true");
    conferir();
  });

  test("com 'aplicar', a confirmação diz que não há desfazer; sem confirmar, nada é enviado", async ({ page }) => {
    const corpos = await interceptarDecisoes(page);
    await abrirRevisao(page);
    await page.keyboard.press("j");
    await page.keyboard.press("a");
    await page.getByLabel(/Pedir que o processador aplique/).check();
    await page.keyboard.press("Enter");
    const resumo = page.getByRole("group", { name: "Confirme a decisão" });
    await expect(resumo.getByText(/não tem desfazer/)).toBeVisible();
    await expect(resumo.getByRole("button", { name: "Aprovar e aplicar" })).toBeVisible();
    await resumo.getByRole("button", { name: "Voltar e editar" }).click();
    expect(corpos).toHaveLength(0);
  });

  test("os atalhos não disparam em campo de texto: digitar 'j' na justificativa do lote só digita", async ({ page }) => {
    await abrirRevisao(page);
    const antes = page.url();
    await page.locator("tbody tr").first().getByRole("checkbox").check();
    const campo = page.getByLabel("Justificativa (igual em todas as pendências)");
    await campo.focus();
    await page.keyboard.type("jkacdp");
    await expect(campo).toHaveValue(/jkacdp$/);
    expect(page.url()).toBe(antes);
  });

  test("J e K navegam pela ordem da lista; K na primeira e J na última avisam em vez de sair", async ({ page }) => {
    await abrirRevisao(page);
    const ids = await page.locator("[data-pendencia]").evaluateAll((els) => els.map((e) => e.getAttribute("data-pendencia")!));
    await page.keyboard.press("j");
    await expect.poll(() => idDaUrl(page)).toBe(ids[0]);
    if (ids.length > 1) {
      await page.keyboard.press("j");
      await expect.poll(() => idDaUrl(page)).toBe(ids[1]);
      await page.keyboard.press("k");
      await expect.poll(() => idDaUrl(page)).toBe(ids[0]);
    }
    await page.keyboard.press("k");
    await expect(page.locator("[data-anuncio-revisao]")).toContainText("Primeira pendência");
  });

  test("a dica dos atalhos é visível e '?' a abre", async ({ page }) => {
    await abrirRevisao(page);
    const ajuda = page.locator("details.adm-rev__atalhos");
    await expect(ajuda.getByText("Atalhos de teclado (?)")).toBeVisible();
    await page.keyboard.press("?");
    await expect(ajuda).toHaveAttribute("open", "");
    await expect(ajuda.getByText(/próxima pendência/)).toBeVisible();
  });
});

test.describe("revisão: lote", () => {
  /** Procura, na página, o maior grupo de pendências do mesmo tipo de revisão, tipo e campo (colunas da tabela), com 20 ou mais; devolve a posição da primeira linha dele. */
  async function grupoHomogeneo(page: Page): Promise<{ indice: number; n: number } | null> {
    const chaves = await page.locator("tbody tr").evaluateAll((trs) =>
      trs.map((tr) => {
        const cel = [...tr.querySelectorAll("td")].map((td) => (td.textContent ?? "").trim());
        return [cel[1], cel[2], cel[3]].join("|"); // tipo de revisão, campo, tipo (as colunas depois da caixa de seleção)
      }),
    );
    const contagem = new Map<string, number>();
    for (const k of chaves) contagem.set(k, (contagem.get(k) ?? 0) + 1);
    const [melhor, n] = [...contagem.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
    return n >= 20 ? { indice: chaves.indexOf(melhor), n } : null;
  }

  test("20 pendências homogêneas decididas em lote em até 6 interações, sem nenhum 429 (rota interceptada)", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const respostas: number[] = [];
    const corpos = await interceptarDecisoes(page, () => {
      respostas.push(200);
      return { status: 200, body: { id: crypto.randomUUID(), novo: true } };
    });
    await abrirRevisao(page);
    const grupo = await grupoHomogeneo(page);
    test.skip(grupo === null, "este banco não tem 20 pendências do mesmo tipo, tipo de revisão e campo na primeira página (50)");

    let interacoes = 0;
    // 1) marca a primeira pendência do grupo
    await page.locator("tbody tr").nth(grupo!.indice).getByRole("checkbox").check();
    interacoes++;
    // 2) seleciona todas as iguais a ela
    await page.getByRole("button", { name: "Selecionar todas as iguais a esta nesta página" }).click();
    interacoes++;
    const lote = page.getByRole("group", { name: "Decisão em lote" });
    await expect(lote.getByText(new RegExp(`^${grupo!.n} pendências de`))).toBeVisible();
    // 3) revisa o lote (ação "Aprovar" e o modelo de justificativa já vêm preenchidos)
    await lote.getByRole("button", { name: new RegExp(`^Revisar lote \\(${grupo!.n}\\)`) }).click();
    interacoes++;
    const resumo = page.getByRole("group", { name: "Confirme o lote de decisões" });
    await expect(resumo).toBeVisible();
    // 4) envia
    await resumo.getByRole("button", { name: new RegExp(`^Enviar ${grupo!.n} decisões`) }).click();
    interacoes++;
    await expect(lote.getByText(`${grupo!.n} de ${grupo!.n}`)).toBeVisible();
    await expect(lote.getByText("Lote concluído")).toBeVisible();

    expect(interacoes).toBeLessThanOrEqual(6);
    expect(respostas.every((s) => s !== 429)).toBe(true);
    expect(corpos).toHaveLength(grupo!.n);
    expect(new Set(corpos.map((c) => c.pendencia_id)).size, "um pedido por pendência, sem repetir").toBe(grupo!.n);
    expect(new Set(corpos.map((c) => c.justificativa)).size, "justificativa replicada").toBe(1);
    expect(new Set(corpos.map((c) => c.por)).size, "autoria replicada").toBe(1);
    expect(corpos.every((c) => c.acao === "aprovar")).toBe(true);
  });

  test("seleção mista é recusada, com o motivo escrito, e o lote não é montado", async ({ page }) => {
    const corpos = await interceptarDecisoes(page);
    await abrirRevisao(page);
    const info = await page.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].slice(1, 4).map((td) => (td.textContent ?? "").trim()).join("|")));
    const j = info.findIndex((x, i) => i > 0 && x !== info[0]);
    test.skip(j === -1, "todas as pendências da primeira página são homogêneas neste banco");
    const caixas = page.locator("tbody tr").getByRole("checkbox");
    await caixas.nth(0).check();
    await caixas.nth(j).check();
    const lote = page.getByRole("group", { name: "Decisão em lote" });
    await expect(lote.getByRole("alert")).toContainText(/mistura|diferentes/);
    await expect(lote.getByRole("button", { name: /^Revisar lote/ })).toBeDisabled();
    await lote.getByRole("button", { name: "Selecionar só as iguais à primeira" }).click();
    await expect(lote.getByRole("alert")).toHaveCount(0);
    expect(corpos).toHaveLength(0);
  });

  test("429 no meio do lote: espera o Retry-After e conclui sem reenviar o que já foi (relógio da página adiantado)", async ({ page }) => {
    await page.clock.install();
    let n = 0;
    const corpos = await interceptarDecisoes(page, (i) => {
      if (i === 2) return { status: 429, body: { erro: "limite" }, headers: { "Retry-After": "30" } };
      n++;
      return { status: 200, body: { id: crypto.randomUUID(), novo: true } };
    });
    await abrirRevisao(page);
    const caixas = page.locator("tbody tr").getByRole("checkbox");
    test.skip((await caixas.count()) < 3, "menos de 3 pendências");
    await caixas.nth(0).check();
    const lote = page.getByRole("group", { name: "Decisão em lote" });
    await lote.getByRole("button", { name: "Selecionar todas as iguais a esta nesta página" }).click();
    const total = await caixas.evaluateAll((cs) => cs.filter((c) => (c as HTMLInputElement).checked).length);
    test.skip(total < 3, "menos de 3 pendências homogêneas na primeira página");
    await lote.getByRole("button", { name: /^Revisar lote/ }).click();
    await page.getByRole("group", { name: "Confirme o lote de decisões" }).getByRole("button", { name: /^Enviar/ }).click();
    await expect(lote.getByText(/Continua sozinho em/)).toBeVisible();
    await page.clock.fastForward(31_000);
    await expect(lote.getByText("Lote concluído")).toBeVisible();
    const ids = corpos.map((c) => c.pendencia_id);
    expect(ids.length, "uma tentativa a mais (a recusada), nenhuma pendência concluída reenviada").toBe(total + 1);
    expect(new Set(ids).size).toBe(total);
    expect(n).toBe(total);
  });
});

test.describe("revisão: redirecionamentos das telas antigas", () => {
  test("/admin/fila redireciona (permanente) para /admin/revisao preservando a query; classe vira f_classe", async ({ page }) => {
    const r = await page.request.get("/admin/fila?classe=cobertura&dens=confortavel", { maxRedirects: 0 });
    expect(r.status()).toBe(308);
    expect(new URL(r.headers()["location"], "http://x.invalid").pathname + new URL(r.headers()["location"], "http://x.invalid").search).toBe("/admin/revisao?dens=confortavel&f_classe=cobertura");
    await page.goto("/admin/fila?classe=cobertura");
    await expect(page).toHaveURL(/\/admin\/revisao\?f_classe=cobertura/);
  });

  test("/admin/ficha/[classe]/[chave] redireciona para o painel do registro; registro inexistente continua 404", async ({ page }) => {
    const r = await page.request.get("/admin/ficha/vinculo_sapl/qualquer", { maxRedirects: 0 });
    expect(r.status()).toBe(308);
    expect(r.headers()["location"]).toContain("/admin/revisao?classe=vinculo_sapl&registro=qualquer");
    expect((await page.goto("/admin/ficha/vinculo_sapl/chave-que-nao-existe"))?.status()).toBe(404);
    expect((await page.goto("/admin/revisao?pendencia=00000000-0000-4000-8000-000000000000"))?.status()).toBe(404);
    expect((await page.goto("/admin/revisao?pendencia=nao-e-uuid"))?.status()).toBe(404);
  });
});

test.describe("revisão: estados e acessibilidade", () => {
  test("regiões, tabela semântica com legenda, aria-live e foco no painel", async ({ page }) => {
    await abrirRevisao(page);
    await expect(page.getByRole("navigation", { name: "Trilha de navegação" })).toBeVisible();
    await expect(page.getByRole("main")).toHaveCount(1);
    const tabela = page.getByRole("table", { name: "Pendências abertas, na ordem da fila" });
    await expect(tabela).toBeVisible();
    await expect(tabela.getByRole("columnheader").first()).toBeVisible();
    await expect(tabela.locator("tbody th[scope='row']").first()).toBeVisible();
    await expect(page.getByRole("region", { name: /^Pendências de revisão/ })).toBeVisible();
    await expect(page.locator('[role="status"][aria-live="polite"]').first()).toBeAttached();
    await linhas(page).first().getByRole("link").click();
    await expect(page.locator(".adm-rev__painel")).toHaveAttribute("aria-busy", "false");
  });
});
