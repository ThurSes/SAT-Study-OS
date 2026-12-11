import { expect, test, type Page } from "@playwright/test";

const accounts = [
  { email: process.env.STUDY_PLAN_TEST_A_EMAIL, password: process.env.STUDY_PLAN_TEST_A_PASSWORD },
  { email: process.env.STUDY_PLAN_TEST_B_EMAIL, password: process.env.STUDY_PLAN_TEST_B_PASSWORD },
];
const planUrl = process.env.STUDY_PLAN_TEST_URL ?? "/plano-de-estudos";

async function signIn(page: Page, account: typeof accounts[number]) {
  await page.goto(planUrl);
  await page.getByLabel("E-mail").fill(account.email!);
  await page.getByLabel("Senha", { exact: true }).fill(account.password!);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Plano de estudos", exact: true })).toBeVisible({ timeout: 30_000 });
}

test("plano de estudos persiste tarefas e revisões e separa duas contas", async ({ page, browser }) => {
  test.skip(!accounts.every(account => account.email && account.password), "Requires two disposable test accounts on a test Supabase.");
  test.setTimeout(150_000);
  page.setDefaultTimeout(15_000);
  await page.setViewportSize({ width: 320, height: 780 });
  await signIn(page, accounts[0]);
  await expect(page.getByText("0 / 720 min", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const now = page.getByRole("region", { name: "O que estudo agora?" });
  await expect(now.getByText("Nenhuma tarefa pendente cabe em 30 min.")).toBeVisible();
  await page.getByRole("button", { name: "Carregar minha semana-modelo" }).click();
  await expect(page.getByText("Semana-modelo carregada.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Carregar minha semana-modelo" })).toHaveCount(0);
  await expect(now.getByRole("button", { name: "Começar tarefa" })).toBeVisible();

  const title = "Praticar pontuação para o teste";
  await page.getByRole("button", { name: "Criar tarefa", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Título").fill(title);
  await dialog.getByLabel("Frente", { exact: true }).selectOption("sat");
  await dialog.getByLabel("Assunto ou seção (opcional)").selectOption("reading-writing");
  await dialog.getByLabel("Duração estimada (min)").fill("65");
  await dialog.getByLabel("Prazo (opcional)").fill("2020-01-01");
  await dialog.getByLabel("Link para material (opcional)").fill("javascript:alert(1)");
  await dialog.getByRole("button", { name: "Criar tarefa", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("HTTP ou HTTPS", { timeout: 15_000 });
  await dialog.getByLabel("Link para material (opcional)").clear();
  await dialog.getByRole("button", { name: "Criar tarefa", exact: true }).click();
  await expect(page.getByText("Tarefa criada.", { exact: true })).toBeVisible();
  await now.getByRole("button", { name: "60 min" }).click();
  await expect(now.getByText(title, { exact: true })).toHaveCount(0);
  await now.getByRole("button", { name: "90 min" }).click();
  await expect(now.getByText(title, { exact: true })).toBeVisible();

  await now.getByRole("button", { name: "Começar tarefa" }).click();
  await expect(dialog.getByLabel("Tempo real (min)")).toHaveValue("65");
  await dialog.getByRole("button", { name: "Editar tarefa" }).click();
  const edited = "Refazer erros de pontuação para o teste";
  await dialog.getByLabel("Título").fill(edited);
  await dialog.getByLabel("Duração estimada (min)").fill("55");
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(now.getByText(edited, { exact: true })).toBeVisible();
  await page.reload();
  await now.getByRole("button", { name: "60 min" }).click();
  await expect(now.getByText(edited, { exact: true })).toBeVisible();
  await now.getByRole("button", { name: "Começar tarefa" }).click();
  await expect(dialog.getByLabel("Tempo real (min)")).toHaveValue("55");
  await dialog.getByLabel("Tempo real (min)").fill("38");
  await dialog.getByRole("button", { name: "Concluir tarefa" }).click();
  await expect(page.getByText("38 / 240 min")).toBeVisible();
  await page.reload();
  await expect(page.getByText("38 / 240 min")).toBeVisible();
  await page.getByText("Histórico de conclusões", { exact: true }).click();
  await page.getByRole("button", { name: new RegExp(edited) }).click();
  await dialog.getByRole("button", { name: "Desfazer conclusão" }).click();
  await expect(page.getByText("0 / 240 min")).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(edited) })).toBeVisible();

  await page.getByRole("button", { name: "Editar metas" }).click();
  await dialog.getByLabel("SAT (min)", { exact: true }).fill("245");
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("0 / 245 min")).toBeVisible();

  await page.getByRole("button", { name: "Registrar erro" }).click();
  await dialog.getByLabel("Prova").selectOption("Unicamp");
  await dialog.getByLabel("Assunto").fill("Força centrípeta");
  await dialog.getByLabel("Motivo do erro").fill("Confundi sentido e módulo");
  await dialog.getByLabel("Próxima revisão").fill("2020-01-01");
  await dialog.getByRole("button", { name: "Salvar" }).click();
  const reviews = page.getByRole("region", { name: "Erros para refazer" });
  await expect(reviews.getByText("Unicamp · Vencida")).toBeVisible();
  await reviews.getByRole("button", { name: "Remarcar", exact: true }).click();
  await dialog.getByLabel("Nova data").fill("2099-01-01");
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Revisão remarcada.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(reviews.getByText("Unicamp · Agendada")).toBeVisible();
  await reviews.getByRole("button", { name: "Marcar como revisada" }).click();
  await expect(reviews.getByText("Nenhuma revisão pendente.")).toBeVisible();

  const second = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    const other = await second.newPage();
    await signIn(other, accounts[1]);
    await expect(other.getByText(edited, { exact: true })).toHaveCount(0);
    await expect(other.getByText("0 / 240 min")).toBeVisible();
    await expect(other.getByRole("button", { name: "Carregar minha semana-modelo" })).toBeVisible();
  } finally {
    await second.close();
  }
});
