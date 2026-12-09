import { expect, test } from "@playwright/test";

const ARTIFACT_DIR = "/Users/renat/.gemini/antigravity/brain/dc90e454-4407-4d8e-84e6-2cd2bd5d1a2a";

test("CU Playtest v2: плашка команды и статов, 1 экз. на рынке, правила/склад без потери фильтра, смена капитана и гайд", async ({
  browser,
  request,
}) => {
  const adminHeaders = { "X-Dev-User": "1", "X-Dev-Surface": "admin" };
  const reset = await request.post("/api/admin/reset", {
    headers: adminHeaders,
    data: { templateId: "rover-sprint-cu", demoTeams: true },
  });
  expect(reset.ok()).toBe(true);

  const initial = await (await request.get("/api/game/state", { headers: adminHeaders })).json();
  expect(initial.template.dailyPurchaseLimit).toBe(2);
  expect(initial.template.cards.every((c: { stock: number }) => c.stock === 1)).toBe(true);
  expect(initial.template.boardCells.slice(0, 6).map((c: { label: string }) => c.label)).toEqual([
    "Старт",
    "Мастерская",
    "Пит-стоп",
    "Ускорение",
    "Мастерская",
    "Завал",
  ]);

  const [teamA, teamB] = initial.teams;

  const adminCtx = await browser.newContext({
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 2,
  });
  const adminPage = await adminCtx.newPage();
  await adminPage.goto("/?as=1:Ведущий&surface=admin");

  await request.post("/api/admin/reward", {
    headers: adminHeaders,
    data: { teamIds: [teamA.id, teamB.id], amount: 15, reason: "Плейтест ЦУ" },
  });
  await request.post("/api/admin/phase", {
    headers: adminHeaders,
    data: { phase: "market", minutes: 15 },
  });

  const capCtx = await browser.newContext({
    viewport: { width: 320, height: 660 },
    deviceScaleFactor: 2,
  });
  const capPage = await capCtx.newPage();
  await capPage.goto(`/?as=101:Алиса&join=${encodeURIComponent(teamA.joinCode)}`);
  await capPage.getByRole("button", { name: "Присоединиться к команде" }).click();
  await capPage.getByRole("button", { name: "Пропустить" }).click();

  const memCtx = await browser.newContext({
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 2,
  });
  const memPage = await memCtx.newPage();
  await memPage.goto(`/?as=102:Борис&join=${encodeURIComponent(teamA.joinCode)}`);
  await memPage.getByRole("button", { name: "Присоединиться к команде" }).click();
  await memPage.getByRole("button", { name: "Пропустить" }).click();

  const statusBar = capPage.getByRole("region", {
    name: "Плашка команды и текущих характеристик",
  });
  await expect(statusBar).toBeVisible();
  await expect(statusBar.getByText("капитан")).toBeVisible();
  await expect(statusBar.getByText("Скорость")).toBeVisible();
  await expect(statusBar.getByText("Проходимость")).toBeVisible();
  await expect(statusBar.getByText("Мощность")).toBeVisible();

  await statusBar.locator("button[aria-expanded]").click();
  await expect(statusBar.getByText(/Состав команды/)).toBeVisible();
  expect(await capPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await capPage.screenshot({ path: `${ARTIFACT_DIR}/cu_v2_player_320_roster_light.png` });
  await statusBar.locator("button[aria-expanded]").click();

  await capPage
    .getByRole("navigation", { name: "Нижняя панель игрока" })
    .getByRole("button", { name: "Рынок" })
    .click();
  await expect(statusBar).toBeVisible();

  await capPage.getByRole("button", { name: "Движитель", exact: true }).click();
  await capPage.getByRole("button", { name: /Шоссейные колёса/ }).click();
  await expect(capPage.getByText("СЕЙЧАС")).toBeVisible();
  await expect(capPage.getByText("СТАНЕТ")).toBeVisible();

  await capPage.getByRole("button", { name: "Открыть правила, не закрывая карточку" }).click();
  await expect(capPage.getByText("Клетки Квадрата событий (1–16)")).toBeVisible();
  await capPage.getByRole("button", { name: "Назад", exact: true }).click();

  await expect(capPage.getByRole("button", { name: /Взять за/ })).toBeVisible();
  await capPage.getByRole("button", { name: /Взять за/ }).click();

  await memPage
    .getByRole("navigation", { name: "Нижняя панель игрока" })
    .getByRole("button", { name: "Рынок" })
    .click();

  const teamBCtx = await browser.newContext({
    viewport: { width: 430, height: 932 },
    deviceScaleFactor: 2,
  });
  const teamBPage = await teamBCtx.newPage();
  await teamBPage.goto(`/?as=201:Кира&join=${encodeURIComponent(teamB.joinCode)}`);
  await teamBPage.getByRole("button", { name: "Присоединиться к команде" }).click();
  await teamBPage.getByRole("button", { name: "Пропустить" }).click();
  await teamBPage
    .getByRole("navigation", { name: "Нижняя панель игрока" })
    .getByRole("button", { name: "Рынок" })
    .click();

  const soldCard = teamBPage.getByRole("button", { name: /Шоссейные колёса/ });
  await expect(soldCard).toContainText("Продано");
  await expect(soldCard).not.toContainText(teamA.name);
  await soldCard.scrollIntoViewIfNeeded();
  await teamBPage.screenshot({ path: `${ARTIFACT_DIR}/cu_v2_market_430_sold_anon_light.png` });

  await adminPage.getByRole("button", { name: "Рынок", exact: true }).click();
  await adminPage.getByRole("switch", { name: "Показывать команду покупателя на проданных деталях" }).click();
  await adminPage.getByRole("switch", { name: "Старение деталей на складе («протухание»)" }).click();

  await expect(soldCard).toContainText(`Купила «${teamA.name}»`);

  await teamBPage.getByRole("button", { name: "Настройки отображения" }).click();
  await teamBPage.getByRole("button", { name: /Тёмная/ }).click();
  await teamBPage.getByRole("button", { name: "Закрыть окно", exact: true }).click();
  await soldCard.scrollIntoViewIfNeeded();
  await teamBPage.screenshot({ path: `${ARTIFACT_DIR}/cu_v2_market_430_sold_buyer_dark.png` });

  await capPage.locator(".slot-list button", { hasText: "Шоссейные колёса" }).click();
  await capPage.getByRole("button", { name: "Снять на склад" }).click();
  await capPage
    .getByRole("navigation", { name: "Нижняя панель игрока" })
    .getByRole("button", { name: "Поле" })
    .click();
  await statusBar.getByRole("button", { name: /Склад \(1\)/ }).click();
  await expect(capPage.getByText(/Включено старение деталей на складе/)).toBeVisible();
  await expect(capPage.getByText(/Через 2 дн\. без дела:/)).toBeVisible();
  await capPage.waitForTimeout(300);
  await capPage.screenshot({ path: `${ARTIFACT_DIR}/cu_v2_warehouse_320_decay.png` });
  await capPage.getByRole("button", { name: "Закрыть", exact: true }).click();

  const memBar = memPage.getByRole("region", {
    name: "Плашка команды и текущих характеристик",
  });
  await memBar.locator("button[aria-expanded]").click();
  await memBar.getByRole("button", { name: /Стать капитаном/ }).click();
  await memBar.getByRole("button", { name: "Подтвердить" }).click();
  await expect(
    memBar.getByText("Заявка на роль капитана отправлена ведущему и ожидает подтверждения."),
  ).toBeVisible();

  await adminPage.getByRole("button", { name: "Команды" }).click();
  await expect(adminPage.getByText("Заявки на капитанство (1)")).toBeVisible();
  await adminPage.screenshot({ path: `${ARTIFACT_DIR}/cu_v2_admin_375_captain_queue.png` });
  await adminPage.getByRole("button", { name: "Одобрить", exact: true }).click();

  await expect(memBar.getByText("капитан").first()).toBeVisible();

  await adminPage.locator("details summary", { hasText: "Состав и управление" }).first().click();
  await adminPage.getByPlaceholder("Например: 123456789").first().fill("101");
  await adminPage.getByRole("button", { name: "Назначить по ID" }).first().click();
  await expect(statusBar.getByText("капитан").first()).toBeVisible();

  const guidePage = await adminCtx.newPage();
  await guidePage.goto("/guide");
  await expect(
    guidePage.locator(".guide-table tr").filter({ hasText: "2, 5, 12" }).filter({ hasText: "Мастерская" }),
  ).toBeVisible();
  await expect(
    guidePage.locator(".guide-table tr").filter({ hasText: "8, 10, 14" }).filter({ hasText: "Болото" }),
  ).toBeVisible();

  await adminCtx.close();
  await capCtx.close();
  await memCtx.close();
  await teamBCtx.close();
});
