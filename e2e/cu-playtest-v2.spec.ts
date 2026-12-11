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
  expect(initial.template.cards).toHaveLength(34);
  expect(initial.template.perks).toHaveLength(5);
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
  await expect(capPage.getByRole("button", { name: "На аукцион" })).toBeVisible();
  await capPage.waitForTimeout(300);
  await capPage.screenshot({ path: `${ARTIFACT_DIR}/cu_v2_warehouse_320_decay.png` });
  await capPage.getByRole("button", { name: "На аукцион" }).click();
  await capPage.getByRole("button", { name: /Открыть аукцион от/ }).click();
  await expect(teamBPage.getByRole("button", { name: /Аукцион/ })).toContainText("1");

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

test("Цифровое 3D-поле и кубик: бросок капитана в боте, Пит-стоп, пульт ведущего и живой экран 16:9", async ({
  browser,
  request,
}) => {
  const adminHeaders = { "X-Dev-User": "1", "X-Dev-Surface": "admin" };
  const reset = await request.post("/api/admin/reset", {
    headers: adminHeaders,
    data: { templateId: "rover-sprint-cu", demoTeams: true },
  });
  expect(reset.ok()).toBe(true);

  const patchRes = await request.patch("/api/admin/features", {
    headers: adminHeaders,
    data: { digitalBoardMode: true },
  });
  expect(patchRes.ok()).toBe(true);

  const initial = await (await request.get("/api/game/state", { headers: adminHeaders })).json();
  const [teamA, teamB] = initial.teams;

  await request.post("/api/admin/reward", {
    headers: adminHeaders,
    data: { teamIds: [teamA.id, teamB.id], amount: 12, reason: "Тест цифрового поля" },
  });

  const capCtx = await browser.newContext({
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 2,
  });
  const capPage = await capCtx.newPage();
  await capPage.goto(`/?as=501:Катя&join=${encodeURIComponent(teamA.joinCode)}`);
  await capPage.getByRole("button", { name: "Присоединиться к команде" }).click();
  await capPage.getByRole("button", { name: "Пропустить" }).click();

  const projectorCtx = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });
  const projectorPage = await projectorCtx.newPage();
  await projectorPage.goto("/?view=projector");
  await expect(projectorPage.getByText("Цифровой 3D-режим")).toBeVisible();

  const adminCtx = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    deviceScaleFactor: 2,
  });
  const adminPage = await adminCtx.newPage();
  await adminPage.goto("/?as=1:Ведущий&surface=admin");

  await request.post("/api/admin/phase", {
    headers: adminHeaders,
    data: { phase: "turn" },
  });

  await expect(capPage.getByRole("button", { name: "Бросить кубик" })).toBeVisible();
  await expect(adminPage.getByRole("button", { name: "Цифровой кубик" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await request.post("/api/admin/roll-dice", {
    headers: adminHeaders,
    data: { teamId: teamB.id, forcedDice: 2 },
  });
  await request.post("/api/admin/board-choice", {
    headers: adminHeaders,
    data: { teamId: teamB.id, choice: { type: "pitstop", cardId: null } },
  });

  await capPage.getByRole("button", { name: "Бросить кубик" }).click();
  await expect(capPage.getByText(/Выпало [1-6]/)).toBeVisible();

  await capPage.waitForTimeout(1100);
  await capPage.screenshot({ path: `${ARTIFACT_DIR}/digital_3d_player_turn_375.png` });

  const pitstopGrab = capPage.getByRole("button", { name: "Забрать бесплатно" }).first();
  if (await pitstopGrab.isVisible()) {
    await pitstopGrab.click();
  }
  const buyoffBtn = capPage.getByRole("button", { name: /Откупиться за/ });
  if (await buyoffBtn.isVisible()) {
    await buyoffBtn.click();
  }
  const keepBuildBtn = capPage.getByRole("button", { name: "Оставить сборку" });
  if (await keepBuildBtn.isVisible()) {
    await keepBuildBtn.click();
  }

  await expect(capPage.getByText(/Ход зафиксирован/)).toBeVisible();

  await capPage.getByLabel("Нижняя панель игрока").getByRole("button", { name: "Поле" }).click();
  await expect(capPage.locator(".tabletop-spotlight")).toBeVisible();
  await capPage.evaluate(() => {
    localStorage.setItem("color-scheme", "dark");
    window.dispatchEvent(new Event("storage"));
  });
  await capPage.waitForTimeout(400);
  await capPage.screenshot({ path: `${ARTIFACT_DIR}/digital_3d_player_board_375_dark.png` });

  await expect(projectorPage.getByText(/Арена бросков/)).toBeVisible();
  await expect(projectorPage.locator(".tabletop-spotlight")).toBeVisible();
  await projectorPage.waitForTimeout(900);
  await projectorPage.screenshot({ path: `${ARTIFACT_DIR}/digital_3d_projector_1920.png` });

  await expect(adminPage.getByRole("button", { name: "Завершить ход и подвести итоги" })).toBeEnabled();
  await adminPage.screenshot({ path: `${ARTIFACT_DIR}/digital_3d_admin_turn_1280.png` });

  await adminPage.getByRole("button", { name: "Завершить ход и подвести итоги" }).click();
  await expect(adminPage.getByRole("heading", { name: "Разбор итогов" })).toBeVisible();

  await capCtx.close();
  await projectorCtx.close();
  await adminCtx.close();
});

test("Публичный лендинг вне Telegram: интерактивный стенд сборки, 0px overflow на 320–1360px и OpenGraph-превью", async ({
  browser,
  request,
}) => {
  const ogCover = await request.get("/og-cover.png");
  expect(ogCover.ok()).toBe(true);
  expect(ogCover.headers()["content-type"]).toContain("image/png");

  for (const width of [320, 360, 1360]) {
    const ctx = await browser.newContext({ viewport: { width, height: 840 } });
    const page = await ctx.newPage();
    await page.goto("/");
    await expect(
      page.getByRole("heading", {
        name: "Конструктор командных игр в Telegram для образовательных смен и спринтов",
      }),
    ).toBeVisible();
    const ogImage = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect(ogImage).toBe("https://stem-bot.renat.site/og-cover.png");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    const arrowText = await page.evaluate(() =>
      Array.from(document.querySelectorAll("button, a, h1, h2, h3"))
        .map((el) => el.textContent ?? "")
        .some((t) => /[→↗►✨]/.test(t)),
    );
    expect(arrowText).toBe(false);

    if (width === 1360) {
      await page.getByRole("button", { name: /Омни-колёса/ }).click();
      await page.getByRole("tab", { name: "НейроФауна" }).click();
      await expect(page.getByRole("button", { name: /Крылья феникса/ })).toBeVisible();
      await page.getByRole("button", { name: "Пробный раунд в браузере" }).click();
      await expect(page.getByText(/Тренировка/i).first()).toBeVisible();
    }
    await ctx.close();
  }
});
