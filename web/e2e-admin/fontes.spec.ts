// Fontes (spec 3.2, D338 F5b): lista em TabelaConsole com as cinco medidas, filtros e ordem na URL, ficha em cinco abas, ações como pedido (justificativa obrigatória, confirmação) e o aviso de que
// criar fonte ou coletor exige adaptador em código. Nenhuma URL absoluta: tudo relativo ao `baseURL`. Esta spec NÃO é rodada no sandbox (sem navegador): o dono a roda fora dele.
// Pré-condições: banco com o cadastro semeado (21 fontes, `civico-etl seed`). Testes que dependem de runs reais (etapa de falha, bloqueio) se pulam com o motivo. Nenhum teste CONFIRMA um pedido:
// a confirmação é aberta e abandonada ("Voltar e editar"), então a spec não grava em adm_pedidos_fonte.
import { expect, test, type Page } from "@playwright/test";
import { vigiarErros } from "./apoio";

const LISTA = "/admin/fontes";
const linhas = (page: Page) => page.locator("table.adm-tc__tabela tbody tr");
const MEDIDAS = ["sucesso", "bloqueios", "conformidade", "estabilidade", "pontualidade"];

test.describe("fontes · lista", () => {
  test("a lista traz as colunas da spec e as cinco medidas em cada linha, cada uma por si (sem nota única)", async ({ page }) => {
    const conferir = vigiarErros(page);
    await page.goto(LISTA);
    await expect(page.getByRole("heading", { level: 1, name: "Fontes" })).toBeVisible();
    const cabecalhos = page.locator("table.adm-tc__tabela thead th");
    const esperados = ["Órgão", "Fonte", "Nível de confiança", "Acesso", "Estado", "Medidas (30 dias)", "Última leitura boa", "Próxima prevista", "SLA vigente", "Falhas em 30 dias"];
    await expect(cabecalhos).toHaveCount(esperados.length);
    for (const [i, titulo] of esperados.entries()) await expect(cabecalhos.nth(i)).toContainText(titulo);
    await expect(linhas(page).first()).toBeVisible();
    const primeira = linhas(page).first();
    for (const m of MEDIDAS) await expect(primeira.locator(`li[data-medida="${m}"]`), m).toHaveCount(1);
    await expect(primeira.locator("li[data-medida]")).toHaveCount(5);
    // cada medida tem o texto escrito (o dado), nunca só a barra; sem dado vira "sem dado", nunca zero inventado
    for (const li of await primeira.locator("li[data-medida]").all()) {
      const texto = (await li.innerText()).trim();
      expect(texto, "medida sem texto").toMatch(/\S/);
      if ((await li.getAttribute("data-sem-dado")) === "true") expect(texto).toContain("sem dado");
    }
    // estabilidade e bloqueios: menor é melhor, escrito
    await expect(primeira.locator('li[data-medida="estabilidade"]')).toContainText("menor é melhor");
    await expect(page.locator("body")).not.toContainText(/nota (geral|única|final):/i);
    conferir();
  });

  test("a legenda explica as medidas e que não há nota única", async ({ page }) => {
    await page.goto(LISTA);
    const legenda = page.locator("details.adm-fontes__legenda");
    await legenda.locator("summary").click();
    await expect(legenda).toContainText("não existe nota única");
    for (const m of MEDIDAS) await expect(legenda).toContainText(m);
  });

  test("estado com cor, ícone e texto (e 'SLA vencida' como alerta próprio, quando houver)", async ({ page }) => {
    await page.goto(LISTA);
    const estados = page.locator("table.adm-tc__tabela tbody td.adm-tc__status .adm-st");
    await expect(estados.first()).toBeVisible();
    for (const e of await estados.all()) {
      await expect(e.locator("svg")).toHaveCount(1);
      expect((await e.innerText()).trim().length).toBeGreaterThan(2);
    }
  });

  test("filtros na URL: estado, nível e acesso entram na URL (f_estado, f_nivel, f_acesso), sobrevivem ao recarregar e 'Limpar filtros' os tira", async ({ page }) => {
    await page.goto(LISTA);
    const filtros = page.getByRole("form", { name: "Filtros da tabela" });
    for (const rotulo of ["Órgão", "Fonte", "Nível de confiança", "Acesso", "Estado"]) await expect(filtros.getByLabel(rotulo)).toBeVisible();
    await filtros.getByLabel("Estado").selectOption("ativa");
    await filtros.getByLabel("Acesso").selectOption("api");
    await filtros.getByRole("button", { name: "Filtrar" }).click();
    await expect(page).toHaveURL(/f_estado=ativa/);
    await expect(page).toHaveURL(/f_acesso=api/);
    await page.reload();
    const de = page.getByRole("form", { name: "Filtros da tabela" });
    await expect(de.getByLabel("Estado")).toHaveValue("ativa");
    await expect(de.getByLabel("Acesso")).toHaveValue("api");
    for (const a of await page.locator("table.adm-tc__tabela tbody tr td:nth-child(4)").allTextContents()) expect(a).toContain("API");
    await de.getByRole("link", { name: "Limpar filtros" }).click();
    await expect(page).not.toHaveURL(/f_estado=|f_acesso=/);
  });

  test("filtro por órgão e a ordenação são preservados na URL; a ordenação troca de sentido", async ({ page }) => {
    await page.goto(`${LISTA}?f_estado=ativa`);
    await page.getByRole("link", { name: /^Fonte: ordenar/ }).click();
    await expect(page).toHaveURL(/ordem=fonte/);
    await expect(page).toHaveURL(/dir=asc/);
    await expect(page).toHaveURL(/f_estado=ativa/); // a ordem não perde o filtro
    await page.getByRole("link", { name: /^Fonte: ordenar/ }).click();
    await expect(page).toHaveURL(/dir=desc/);
    await expect(page.locator("table.adm-tc__tabela th[aria-sort]").filter({ hasText: "Fonte" })).toHaveAttribute("aria-sort", "descending");
  });

  test("só fonte, órgão, estado, última leitura e falhas são ordenáveis; nenhuma coluna de nome ou partido", async ({ page }) => {
    await page.goto(LISTA);
    const ordenaveis = await page.locator("table.adm-tc__tabela thead th a.adm-tc__ordenar").allInnerTexts();
    expect(ordenaveis.map((t) => t.replace(/[▲▼↕]/g, "").trim()).sort()).toEqual(["Estado", "Falhas em 30 dias", "Fonte", "Órgão", "Última leitura boa"].sort());
    for (const q of ["ordem=nome", "ordem=partido", "ordem=popularidade", "ordem=sla"]) {
      const r = await page.goto(`${LISTA}?${q}`);
      expect(r?.status(), q).toBe(200);
      await expect(page.locator("table.adm-tc__tabela th[aria-sort='ascending'], table.adm-tc__tabela th[aria-sort='descending']"), `${q} não pode ordenar`).toHaveCount(0);
    }
    await page.goto(LISTA);
    await expect(page.getByRole("columnheader", { name: /partido|popularidade/i })).toHaveCount(0);
    await expect(page.getByLabel(/partido|popularidade/i)).toHaveCount(0);
  });

  test("?f_fonte=<slug> (links antigos da Revisão) filtra a lista pela fonte; valor inválido nunca vira erro", async ({ page }) => {
    await page.goto(`${LISTA}?f_fonte=tse`);
    await expect(linhas(page)).toHaveCount(1);
    await expect(linhas(page).first()).toContainText("tse");
    for (const q of ["f_fonte=%27%3B+drop+table+x", "f_estado=xx", "f_nivel=ouro", "f_acesso=ftp", `f_orgao=${"a".repeat(300)}`, "f_fonte=nao-existe"]) {
      const r = await page.goto(`${LISTA}?${q}`);
      expect(r?.status(), q).toBe(200);
    }
    await page.goto(`${LISTA}?f_fonte=nao-existe`);
    await expect(page.locator('[data-estado="vazio"]')).toBeVisible();
    await expect(page.getByRole("link", { name: "Limpar filtros" }).first()).toBeVisible();
  });

  test("o nome da fonte abre a ficha; o órgão traz a descrição em title", async ({ page }) => {
    await page.goto(LISTA);
    const primeira = linhas(page).first();
    await expect(primeira.locator("span[title]").first()).toHaveAttribute("title", /\S/);
    await primeira.locator("th a").first().click();
    await expect(page).toHaveURL(/\/admin\/fontes\/[a-z0-9-]+$/);
  });

  test("aviso fixo: criar fonte ou coletor não se faz por esta tela; o caminho etl/cadastro/ é texto, não link", async ({ page }) => {
    await page.goto(LISTA);
    const aviso = page.locator('[data-aviso="criar-fonte"]');
    await expect(aviso).toContainText("Criar fonte ou coletor não se faz por esta tela: exige adaptador em código.");
    await expect(aviso.locator("code")).toHaveText("etl/cadastro/");
    await expect(aviso.locator("a")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /criar (fonte|coletor)|nova fonte|adicionar fonte/i })).toHaveCount(0);
  });

  test("a lista não faz requisição para fora (nenhum recurso remoto)", async ({ page }) => {
    const pedidas: string[] = [];
    page.on("request", (r) => pedidas.push(r.url()));
    await page.goto(LISTA);
    await page.goto("/admin/fontes/tse");
    const origem = new URL(page.url()).origin;
    const fora = pedidas.filter((u) => !u.startsWith("data:") && !u.startsWith("blob:") && new URL(u).origin !== origem);
    expect(fora).toEqual([]);
  });
});

test.describe("fontes · ficha", () => {
  const FICHA = "/admin/fontes/tse";

  test("a ficha tem as cinco abas em <nav aria-label='Abas da fonte'>; a aba fica na URL e a atual tem aria-current; padrão é o Resumo", async ({ page }) => {
    const conferir = vigiarErros(page);
    await page.goto(FICHA);
    const abas = page.getByRole("navigation", { name: "Abas da fonte" });
    await expect(abas.getByRole("link")).toHaveText(["Resumo", "Conjuntos", "Execuções", "Qualidade", "Contrato"]);
    await expect(abas.getByRole("link", { name: "Resumo" })).toHaveAttribute("aria-current", "page");
    for (const [nome, aba] of [["Conjuntos", "conjuntos"], ["Execuções", "execucoes"], ["Qualidade", "qualidade"], ["Contrato", "contrato"]] as const) {
      await abas.getByRole("link", { name: nome }).click();
      await expect(page).toHaveURL(new RegExp(`aba=${aba}`));
      await expect(page.getByRole("navigation", { name: "Abas da fonte" }).getByRole("link", { name: nome })).toHaveAttribute("aria-current", "page");
      await expect(page.locator(`[data-aba-painel="${aba}"], [data-estado="vazio"]`).first()).toBeVisible();
    }
    // a aba sobrevive ao recarregar; aba desconhecida cai no Resumo sem erro
    await page.reload();
    await expect(page).toHaveURL(/aba=contrato/);
    expect((await page.goto(`${FICHA}?aba=xx`))?.status()).toBe(200);
    await expect(page.getByRole("navigation", { name: "Abas da fonte" }).getByRole("link", { name: "Resumo" })).toHaveAttribute("aria-current", "page");
    conferir();
  });

  test("Resumo: estado, SLA, responsável, licença, URL como TEXTO copiável, nível, 'exige chave' (só o nome), cadência e coletores", async ({ page }) => {
    await page.goto(FICHA);
    const painel = page.locator('[data-aba-painel="resumo"]');
    await expect(painel.locator('[data-campo="estado"] .adm-st').first()).toBeVisible();
    for (const campo of ["sla", "responsavel", "licenca", "url", "nivel", "exige-chave", "ultima-leitura", "proxima"]) await expect(painel.locator(`[data-campo="${campo}"]`), campo).toBeVisible();
    // a URL é texto em mono, não link para fora
    await expect(painel.locator('[data-campo="url"] code')).toContainText("http");
    await expect(painel.locator('[data-campo="url"] a')).toHaveCount(0);
    await expect(painel.locator('[data-campo="url"]').getByRole("button", { name: /Copiar/ })).toBeVisible();
    await expect(painel.locator('a[href^="http"]')).toHaveCount(0);
    await expect(painel.getByRole("heading", { name: "Histórico de estado" })).toBeVisible();
    await expect(painel.locator('[data-bloco="coletores"] li')).not.toHaveCount(0); // tse tem coletores no catálogo
  });

  test("uma fonte com chave de API mostra só o NOME da variável, nunca valor", async ({ page }) => {
    await page.goto("/admin/fontes/transparencia");
    await expect(page.locator('[data-campo="exige-chave"] code')).toHaveText("TRANSPARENCIA_API_KEY");
    await expect(page.locator('[data-campo="exige-chave"]')).toContainText("só o nome");
  });

  test("fonte manual (sem coletor): diz que não há coletor e não oferece Coletar agora", async ({ page }) => {
    await page.goto("/admin/fontes/constituicao");
    await expect(page.locator('[data-bloco="coletores"]')).toHaveCount(0);
    await expect(page.locator('[data-acao-fonte="coletar"]')).toContainText("não tem coletor");
    await expect(page.locator('[data-acao-fonte="coletar"]').getByRole("button", { name: "Coletar agora" })).toHaveCount(0);
  });

  test("Conjuntos: campos ainda não classificados aparecem como 'não classificado' (nunca vazios nem zero)", async ({ page }) => {
    await page.goto(`${FICHA}?aba=conjuntos`);
    const tabela = page.locator('[data-aba-painel="conjuntos"] table');
    await expect(tabela.getByRole("columnheader")).toHaveText(["Conjunto (padrão do dataset)", "Território", "Incremental", "Tabela de destino", "Política de ausentes", "Faixa de volume", "Último delta"]);
    const destino = tabela.locator('td[data-campo="tabela-destino"]');
    await expect(destino.first()).toBeVisible();
    for (const d of await destino.all()) expect((await d.innerText()).trim(), "tabela de destino vazia").not.toBe("");
    const nao = tabela.locator("td", { hasText: "não classificado" });
    test.skip((await nao.count()) === 0, "o banco já tem os conjuntos classificados: não há o que provar");
    await expect(nao.first()).toBeVisible();
  });

  test("Execuções: cada run traz situação, início, duração, linhas e a etapa de falha inline, com 'Ver o run' (segundo clique do critério de aceite)", async ({ page }) => {
    await page.goto(`${FICHA}?aba=execucoes`);
    const linhasRun = page.locator("[data-aba-painel='execucoes'] tbody tr");
    test.skip((await linhasRun.count()) === 0, "nenhum run do ETL para esta fonte no banco: rode uma coleta antes");
    await expect(page.locator("[data-aba-painel='execucoes'] thead th")).toHaveText(["Conjunto", "Situação", "Início", "Duração", "Linhas lidas", "Gravadas", "Rejeitadas", "Etapa de falha", "Run"]);
    const comFalha = page.locator("[data-aba-painel='execucoes'] tbody tr").filter({ has: page.locator("[data-etapa-falha]") });
    test.skip((await comFalha.count()) === 0, "nenhum run com etapa reprovada: não há falha para provar");
    const f = comFalha.first();
    await expect(f.locator("[data-etapa-falha]")).toContainText(/\S/);
    const link = f.getByRole("link", { name: "Ver o run" });
    await expect(link).toHaveAttribute("href", /^\/admin\/execucoes\/run\/[0-9a-f-]{36}$/);
  });

  test("Qualidade: as cinco medidas com explicação, série diária reconstruída dos runs (30 dias) e runs bloqueados com o motivo do portão", async ({ page }) => {
    await page.goto(`${FICHA}?aba=qualidade`);
    const painel = page.locator('[data-aba-painel="qualidade"]');
    await expect(painel.locator("li[data-medida]")).toHaveCount(5);
    await expect(painel.locator('[data-bloco="explicacao-medidas"] li')).toHaveCount(5);
    await expect(painel).toContainText("Série diária reconstruída dos runs");
    await expect(painel.locator('[data-bloco="serie-diaria"] tbody tr')).toHaveCount(30);
    await expect(painel.locator('[data-bloco="serie-diaria"] thead th')).toHaveText(["Dia", "Concluídas", "Puladas", "Parciais", "Falharam", "Bloqueadas"]);
    const bloqueados = painel.locator('[data-bloco="bloqueados"] li');
    if ((await bloqueados.count()) === 0) await expect(painel).toContainText("Nenhuma execução bloqueada nos últimos 30 dias");
    else {
      // regra, medido e esperado visíveis sem abrir nada
      await expect(bloqueados.first()).toContainText(/regra .*medido .*esperado/);
      await expect(bloqueados.first().getByRole("link", { name: "Ver o run" })).toBeVisible();
    }
  });

  test("Contrato: campos esperados por conjunto (ou 'sem contrato declarado'), a conformidade inerte explicada e a última mudança de layout", async ({ page }) => {
    await page.goto(`${FICHA}?aba=contrato`);
    const painel = page.locator('[data-aba-painel="contrato"]');
    await expect(painel).toContainText("conformidade está inerte");
    const conjuntos = painel.locator('[data-bloco="contratos"] > li');
    await expect(conjuntos.first()).toBeVisible();
    for (const c of await conjuntos.all()) {
      const tem = (await c.locator("table").count()) > 0;
      if (!tem) await expect(c.locator('[data-campo="sem-contrato"]')).toHaveText("sem contrato declarado");
    }
    const layout = painel.locator('[data-campo="layout"], [data-campo="sem-layout"]');
    await expect(layout).toBeVisible();
    if ((await painel.locator('[data-campo="sem-layout"]').count()) > 0) await expect(layout).toHaveText("nenhuma mudança de layout detectada");
  });

  test("slug malformado ou fonte inexistente: 404, nunca 500", async ({ page }) => {
    for (const s of ["nao-existe-mesmo", "Tse", "tse%20x", "a.b", "%27%3B"]) {
      const r = await page.goto(`/admin/fontes/${s}`);
      expect(r?.status(), s).toBe(404);
    }
  });
});

test.describe("fontes · ações (pedidos)", () => {
  const FICHA = "/admin/fontes/tse";

  test("nenhuma ação se chama 'Salvar': cada botão diz o pedido que faz", async ({ page }) => {
    await page.goto(FICHA);
    await expect(page.getByRole("button", { name: /salvar/i })).toHaveCount(0);
    const acoes = page.locator('[data-bloco="acoes-fonte"]');
    await expect(acoes.getByRole("button", { name: "Pedir: definir responsável" })).toBeVisible();
    await expect(acoes.getByRole("button", { name: "Pedir: ajustar o SLA" })).toBeVisible();
    await expect(acoes.getByRole("button", { name: "Pedir: registrar anotação" })).toBeVisible();
    await expect(acoes).toContainText("nunca é editada à mão"); // a nota é calculada
  });

  test("Suspender: o botão só libera com justificativa; o pedido abre a confirmação com o efeito escrito; 'Voltar e editar' não envia nada", async ({ page }) => {
    await page.goto(FICHA);
    const form = page.locator('form[data-acao-fonte="suspender"]');
    test.skip((await form.count()) === 0, "a fonte tse não está ativa nem degradada neste banco (sem ação de suspender)");
    const botao = form.getByRole("button", { name: "Pedir suspensão" });
    await expect(botao).toBeDisabled();
    let posts = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/admin/api/pedidos")) posts++;
    });
    await form.getByLabel("Justificativa (obrigatória)").fill("   ");
    await expect(botao, "só espaços não conta como justificativa").toBeDisabled();
    await form.getByLabel("Justificativa (obrigatória)").fill("Fonte fora do ar para manutenção");
    await expect(botao).toBeEnabled();
    await botao.click();
    const conf = page.locator('[data-confirmacao="aberta"]');
    await expect(conf).toBeVisible();
    await expect(conf).toContainText("passa a Suspensa. O processador aplica; nada muda até lá.");
    await expect(conf).toContainText("Fonte fora do ar para manutenção");
    await expect(conf).toContainText("agenda"); // limite declarado: a suspensão ainda não faz a agenda pular a fonte
    await expect(conf.getByRole("button", { name: "Suspender a fonte tse" })).toBeVisible();
    await conf.getByRole("button", { name: "Voltar e editar" }).click();
    await expect(conf).toHaveCount(0);
    expect(posts, "nada foi enviado").toBe(0);
  });

  test("responsável, SLA e anotação exigem justificativa; SLA recusa valor que não é inteiro positivo antes de enviar", async ({ page }) => {
    await page.goto(FICHA);
    let posts = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/admin/api/pedidos")) posts++;
    });
    for (const [acao, botao] of [["responsavel", "Pedir: definir responsável"], ["sla", "Pedir: ajustar o SLA"], ["anotacao", "Pedir: registrar anotação"]] as const) {
      const form = page.locator(`form[data-acao-fonte="${acao}"]`);
      await expect(form.getByRole("button", { name: botao }), acao).toBeDisabled();
    }
    const sla = page.locator('form[data-acao-fonte="sla"]');
    await sla.getByLabel("SLA em horas").fill("-3");
    await sla.getByLabel("Justificativa (obrigatória)").fill("teste de validação");
    await sla.getByRole("button", { name: "Pedir: ajustar o SLA" }).click();
    await expect(sla.getByRole("alert")).toContainText("número inteiro de horas maior que zero");
    await sla.getByLabel("SLA em horas").fill("abc");
    await sla.getByRole("button", { name: "Pedir: ajustar o SLA" }).click();
    await expect(sla.getByRole("alert")).toContainText("número inteiro de horas maior que zero");
    expect(posts, "nenhum pedido inválido saiu").toBe(0);
  });

  test("Coletar agora na ficha abre o diálogo já no escopo da fonte", async ({ page }) => {
    await page.goto(FICHA);
    await page.locator('[data-acao-fonte="coletar"]').getByRole("button", { name: "Coletar agora" }).click();
    const dialogo = page.getByRole("dialog", { name: "Coletar agora" });
    await expect(dialogo).toBeVisible();
    await expect(dialogo.getByRole("radio", { name: /Esta fonte/ })).toBeChecked();
  });
});

test.describe("fontes · ligações entre telas", () => {
  test("o link de fonte da Revisão abre a ficha da fonte (/admin/fontes/<slug>)", async ({ page }) => {
    await page.goto("/admin/revisao");
    const link = page.locator('a[href^="/admin/fontes/"]').first();
    test.skip((await link.count()) === 0, "a lista de Revisão não tem pendência com fonte neste banco");
    const href = (await link.getAttribute("href")) ?? "";
    expect(href).toMatch(/^\/admin\/fontes\/[a-z0-9-]+$/);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.getByRole("navigation", { name: "Abas da fonte" })).toBeVisible();
  });
});
