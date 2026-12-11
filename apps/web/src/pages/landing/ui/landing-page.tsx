import {
  calculateTeamStats,
  DEFAULT_TEMPLATES,
  type GameTemplate,
  NEUROFAUNA_TEMPLATE,
  ROVER_SPRINT_TEMPLATE,
  TeamSchema,
} from "@stem/shared";
import { BookOpen, Compass, Dices, FileText, Monitor, Moon, Play, Send, Sun } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  AssemblyStage,
  PackIllustration,
  PackSymbol,
  PartSticker,
} from "../../../entities/assembly/index.js";
import { setColorSchemePreference, usePreferences } from "../../../shared/lib/index.js";
import { Mark } from "../../../shared/ui/index.js";
import "./landing.css";

type WorldKey = "rovers" | "neurofauna";
type ShowcaseTab = "team" | "host" | "hall";

const WORKBENCH_PRESETS: Record<
  WorldKey,
  {
    template: GameTemplate;
    baseEquipped: Record<string, string | null>;
    swappableCardIds: string[];
  }
> = {
  rovers: {
    template: ROVER_SPRINT_TEMPLATE,
    baseEquipped: {
      chassis: "rocker-bogie-chassis",
      drive: "printed-lug-wheels",
      sensors: "imu-compass-pod",
      power: "high-current-bec",
      cargo: "gyro-cradle",
      firmware: "rc-sketch",
    },
    swappableCardIds: ["mecanum-omni-drive", "kevlar-tracks", "scissor-lift-arm", "thermal-radar-mast"],
  },
  neurofauna: {
    template: NEUROFAUNA_TEMPLATE,
    baseEquipped: {
      body: "shark-body",
      head: "lion-head",
      front: "scorpion-claws",
      back: "lion-back",
      tail: "crocodile-tail",
      special: "turtle-shell",
    },
    swappableCardIds: ["phoenix-wings", "eagle-claws", "cheetah-paws", "jet-tail"],
  },
};

const DAY_CYCLE = [
  {
    step: "1. Практика на занятии",
    title: "Реальные задачи превращаются в игровые детали",
    text: "Преподаватель или куратор отмечает выполненные критерии пары: чистую пайку, рабочий код, точный замер или командную отладку. Бюджет сразу падает на баланс команды в Telegram.",
    sceneKey: "cover-hero",
  },
  {
    step: "2. Рынок и компромиссы",
    title: "Каждая деталь на витрине в единственном экземпляре",
    text: "Усилить всё сразу нельзя: тяжёлый захват или гусеницы съедают скорость. Участники предлагают варианты капитану, следят за износом на складе и торгуются с соседями на живом аукционе.",
    sceneKey: "scene-rubble",
  },
  {
    step: "3. Ход на поле и разбор",
    title: "Проверка сборки на 3D-поле или за столом",
    text: "Капитан бросает кубик прямо в боте или на настольном поле. Клетки Квадрата событий проверяют характеристики ровера, двигают фишку по Спирали 1–30 и дают материал для общей рефлексии.",
    sceneKey: "scene-summit",
  },
] as const;

export function LandingPage({ onOpenPlayground }: { onOpenPlayground?: () => void }) {
  const prefs = usePreferences();
  const isDark =
    prefs.colorScheme === "dark" ||
    (prefs.colorScheme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  const [world, setWorld] = useState<WorldKey>("rovers");
  const [showcase, setShowcase] = useState<ShowcaseTab>("team");
  const [botUsername, setBotUsername] = useState<string | null>(null);
  const [equippedByWorld, setEquippedByWorld] = useState<Record<WorldKey, Record<string, string | null>>>(
    () => ({
      rovers: { ...WORKBENCH_PRESETS.rovers.baseEquipped },
      neurofauna: { ...WORKBENCH_PRESETS.neurofauna.baseEquipped },
    }),
  );

  useEffect(() => {
    let alive = true;
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { botUsername?: string | null } | null) => {
        if (alive && data?.botUsername) {
          setBotUsername(data.botUsername);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const toggleTheme = () => {
    setColorSchemePreference(isDark ? "light" : "dark");
  };

  const activePreset = WORKBENCH_PRESETS[world];
  const activeTemplate = activePreset.template;
  const activeEquipped = equippedByWorld[world];

  const computed = useMemo(() => {
    const dummyTeam = TeamSchema.parse({
      id: "landing-demo",
      name: world === "rovers" ? "Марс-01" : "Химера-01",
      monogram: "М1",
      joinCode: "DEMO01",
      captainUsername: "Капитан",
      members: ["А", "Б", "В"],
      currency: 12,
      heldCurrency: 0,
      trackPosition: 8,
      boardPosition: 4,
      purchasesToday: 1,
      equippedCards: activeEquipped,
      inventory: [],
      badges: [],
      activePerkId: null,
      statModifiers: {},
    });
    return calculateTeamStats(dummyTeam, activeTemplate);
  }, [activeEquipped, activeTemplate, world]);

  const swappableCards = useMemo(
    () =>
      activePreset.swappableCardIds
        .map((id) => activeTemplate.cards.find((c) => c.id === id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c)),
    [activePreset, activeTemplate],
  );

  const togglePart = (cardId: string, slotId: string) => {
    setEquippedByWorld((prev) => {
      const current = prev[world];
      const baseId = WORKBENCH_PRESETS[world].baseEquipped[slotId] ?? null;
      const nextId = current[slotId] === cardId ? baseId : cardId;
      return {
        ...prev,
        [world]: { ...current, [slotId]: nextId },
      };
    });
  };

  const botHref = botUsername ? `https://t.me/${botUsername}` : null;

  return (
    <div className="atlas-landing">
      <header className="atlas-landing-nav">
        <div className="atlas-landing-nav-inner">
          <div className="flex items-center gap-2.5">
            <span className="inline-grid h-9 w-9 place-items-center rounded-xl bg-ac text-acfg">
              <Mark kind="team" />
            </span>
            <div className="leading-tight">
              <strong className="block text-sm font-extrabold tracking-tight text-fg">Полевой атлас</strong>
              <span className="block text-[11px] font-semibold text-mu">Игровая платформа ЦУ</span>
            </div>
          </div>

          <nav className="flex items-center gap-2" aria-label="Быстрые переходы">
            <a href="/guide" className="atlas-quiet atlas-landing-nav-link">
              <BookOpen className="h-4 w-4" />
              <span>Гайд и правила</span>
            </a>
            <a href="/?view=projector" className="atlas-quiet atlas-landing-nav-link">
              <Monitor className="h-4 w-4" />
              <span>Табло 16:9</span>
            </a>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? "Включить светлую тему" : "Включить тёмную тему"}
              className="inline-grid h-10 w-10 place-items-center rounded-xl border border-ln bg-sf text-fg hover:bg-sf2"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {botHref && (
              <a
                href={botHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-ac px-3.5 py-2 text-xs font-extrabold text-acfg"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Открыть в Telegram</span>
              </a>
            )}
          </nav>
        </div>
      </header>

      <main className="atlas-landing-wrap space-y-16 pb-20">
        <section className="atlas-landing-hero" aria-label="О проекте">
          <div className="space-y-6 pt-1">
            <div className="inline-flex items-center gap-2 rounded-full border border-ln bg-sf px-3.5 py-1.5 text-xs font-bold text-ac">
              <span className="h-2 w-2 rounded-sm bg-ac" />
              <span>Инициатива студентов Центрального университета</span>
            </div>

            <h1 className="atlas-landing-title">
              Конструктор командных игр в Telegram для образовательных смен и спринтов
            </h1>

            <p className="atlas-landing-lead">
              Мы выросли из настольно-цифровой игры «НейроФауна» и собрали платформу в Telegram Mini App, где
              успехи на парах дают команде ресурсы на сборку собственного ровера или существа. Ребята спорят о
              компромиссах сборки, торгуются на аукционе и проверяют свой билд в гонке на общем поле, а
              кураторы настраивают карточки и правила под новый интенсив прямо в админке.
            </p>

            <div className="flex flex-wrap items-center gap-2.5">
              {botHref ? (
                <a href={botHref} target="_blank" rel="noreferrer" className="atlas-primary !w-auto px-5">
                  <Send className="h-4 w-4" />
                  <span>Запустить бота в Telegram</span>
                </a>
              ) : (
                <a href="/guide" className="atlas-primary !w-auto px-5">
                  <BookOpen className="h-4 w-4" />
                  <span>Открыть правила и симулятор</span>
                </a>
              )}
              {onOpenPlayground && (
                <button type="button" onClick={onOpenPlayground} className="atlas-quiet px-4">
                  <Play className="h-4 w-4 text-ac" />
                  <span>Пробный раунд в браузере</span>
                </button>
              )}
              <a href="/?view=projector" className="atlas-quiet px-4">
                <Monitor className="h-4 w-4" />
                <span>Живое табло 16:9</span>
              </a>
            </div>

            <dl className="grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-4">
              <div className="rounded-2xl border border-ln bg-sf p-3.5">
                <dt className="text-xs font-semibold text-mu">Каталог с компромиссами</dt>
                <dd className="mt-1 text-xl font-extrabold text-fg tabular-nums">34 детали</dd>
              </div>
              <div className="rounded-2xl border border-ln bg-sf p-3.5">
                <dt className="text-xs font-semibold text-mu">Два режима поля</dt>
                <dd className="mt-1 text-xl font-extrabold text-fg tabular-nums">Стол и 3D</dd>
              </div>
              <div className="rounded-2xl border border-ln bg-sf p-3.5">
                <dt className="text-xs font-semibold text-mu">Квадрат и Спираль</dt>
                <dd className="mt-1 text-xl font-extrabold text-fg tabular-nums">16 и 30 кл.</dd>
              </div>
              <div className="rounded-2xl border border-ln bg-sf p-3.5">
                <dt className="text-xs font-semibold text-mu">Готовых сеттинга</dt>
                <dd className="mt-1 text-xl font-extrabold text-fg tabular-nums">4 мира</dd>
              </div>
            </dl>
          </div>

          <aside className="atlas-workbench space-y-3.5" aria-label="Интерактивный стенд сборки">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong className="block text-sm font-extrabold text-fg">Интерактивный стенд сборки</strong>
                <span className="text-xs text-mu">Нажмите на деталь ниже, чтобы пересобрать модель</span>
              </div>
              <div className="inline-flex rounded-xl border border-ln bg-sf2 p-1" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={world === "rovers"}
                  onClick={() => setWorld("rovers")}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-extrabold ${
                    world === "rovers" ? "bg-sf text-fg shadow-xs" : "text-mu hover:text-fg"
                  }`}
                >
                  Роверы ЦУ
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={world === "neurofauna"}
                  onClick={() => setWorld("neurofauna")}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-extrabold ${
                    world === "neurofauna" ? "bg-sf text-fg shadow-xs" : "text-mu hover:text-fg"
                  }`}
                >
                  НейроФауна
                </button>
              </div>
            </div>

            <div className="atlas-workbench-stage">
              <AssemblyStage
                template={activeTemplate}
                equipped={activeEquipped}
                size="hero"
                teamName={world === "rovers" ? "КБ Марс-01" : "Отряд Химера"}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {activeTemplate.stats.map((st) => (
                <div key={st.id} className="rounded-xl border border-ln bg-bg px-3 py-2">
                  <span className="block text-[11px] font-semibold text-mu">{st.label}</span>
                  <strong className="mt-0.5 block text-base font-extrabold text-fg tabular-nums">
                    {computed.total[st.id] ?? 0}
                  </strong>
                </div>
              ))}
              <div className="rounded-xl border border-ac/35 bg-ac/10 px-3 py-2">
                <span className="block text-[11px] font-bold text-ac">Шаг хода</span>
                <strong className="mt-0.5 block text-base font-extrabold text-ac tabular-nums">
                  +{computed.step.total}
                </strong>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {swappableCards.map((card) => {
                const isInstalled = activeEquipped[card.slotId] === card.id;
                const deltas = activeTemplate.stats
                  .map((s) => ({ label: s.label, val: card.stats[s.id] ?? 0 }))
                  .filter((d) => d.val !== 0);
                return (
                  <button
                    key={card.id}
                    type="button"
                    aria-pressed={isInstalled}
                    onClick={() => togglePart(card.id, card.slotId)}
                    className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors ${
                      isInstalled ? "border-ac bg-ac/10" : "border-ln bg-bg hover:bg-sf2"
                    }`}
                  >
                    <PartSticker card={card} template={activeTemplate} thumbnail />
                    <div className="min-w-0 flex-1">
                      <strong className="block truncate text-xs font-extrabold text-fg">{card.name}</strong>
                      <span className="mt-0.5 block truncate text-[10.5px] font-semibold text-mu tabular-nums">
                        {deltas
                          .map((d) => `${d.label.slice(0, 4)} ${d.val > 0 ? `+${d.val}` : d.val}`)
                          .join(" · ")}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        </section>

        <section className="space-y-6" aria-label="Как устроен игровой цикл">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5">
              <h2 className="text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">
                Зачем это на парах и как проходит игровой день
              </h2>
              <p className="max-w-2xl text-sm leading-relaxed text-mu sm:text-base">
                Главная задача игры — научить команду называть цену своего инженерного выбора: что сборка
                выигрывает на маршруте и чем за это платит.
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-2xl border border-ln bg-sf px-3.5 py-2">
              <PackSymbol template={ROVER_SPRINT_TEMPLATE} kind="currency" label="Детали" size={28} />
              <PackSymbol
                template={ROVER_SPRINT_TEMPLATE}
                kind="cell"
                id="Мастерская"
                label="Мастерская"
                size={28}
              />
              <PackSymbol template={ROVER_SPRINT_TEMPLATE} kind="cell" id="Болото" label="Болото" size={28} />
              <PackSymbol
                template={ROVER_SPRINT_TEMPLATE}
                kind="cell"
                id="Апгрейд"
                label="Апгрейд"
                size={28}
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {DAY_CYCLE.map((item) => (
              <article
                key={item.step}
                className="flex flex-col overflow-hidden rounded-2xl border border-ln bg-sf"
              >
                <PackIllustration
                  template={ROVER_SPRINT_TEMPLATE}
                  kind="hero"
                  sceneKey={item.sceneKey}
                  label={item.title}
                  className="aspect-[16/9] w-full border-b border-ln object-cover"
                />
                <div className="flex flex-1 flex-col gap-2 p-5">
                  <span className="text-xs font-extrabold text-ac">{item.step}</span>
                  <h3 className="text-lg font-extrabold leading-snug tracking-tight text-fg">{item.title}</h3>
                  <p className="text-sm leading-relaxed text-mu">{item.text}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="space-y-6" aria-label="Экраны приложения">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5">
              <h2 className="text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">
                Три экрана одной игры
              </h2>
              <p className="max-w-2xl text-sm leading-relaxed text-mu sm:text-base">
                Вся экономика, сборка, аукционы и 3D-кубик работают внутри Telegram без установки отдельных
                приложений, а общий ход выводится на проектор в аудитории.
              </p>
            </div>

            <div className="inline-flex flex-wrap rounded-2xl border border-ln bg-sf p-1.5" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={showcase === "team"}
                onClick={() => setShowcase("team")}
                className={`min-h-[38px] rounded-xl px-3.5 text-xs font-extrabold ${
                  showcase === "team" ? "bg-ac text-acfg" : "text-mu hover:text-fg"
                }`}
              >
                Кабинет команды
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={showcase === "host"}
                onClick={() => setShowcase("host")}
                className={`min-h-[38px] rounded-xl px-3.5 text-xs font-extrabold ${
                  showcase === "host" ? "bg-ac text-acfg" : "text-mu hover:text-fg"
                }`}
              >
                Пульт ведущего
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={showcase === "hall"}
                onClick={() => setShowcase("hall")}
                className={`min-h-[38px] rounded-xl px-3.5 text-xs font-extrabold ${
                  showcase === "hall" ? "bg-ac text-acfg" : "text-mu hover:text-fg"
                }`}
              >
                Экран зала 16:9
              </button>
            </div>
          </div>

          {showcase === "team" && (
            <div className="atlas-team-shots">
              <figure className="space-y-3">
                <div className="atlas-phone-shot">
                  <img
                    src="/landing/hangar.webp"
                    alt="Экран команды: плашка статов, состав смен и ангар сборки ровера"
                    width={780}
                    height={1688}
                  />
                </div>
                <figcaption className="px-1">
                  <strong className="block text-sm font-extrabold text-fg">Команда, статы и ангар</strong>
                  <span className="mt-0.5 block text-xs leading-relaxed text-mu">
                    Состав своей и соседних команд, текущие характеристики, склад деталей и примерка по 6
                    слотам.
                  </span>
                </figcaption>
              </figure>

              <figure className="space-y-3">
                <div className="atlas-phone-shot">
                  <img
                    src="/landing/market.webp"
                    alt="Рынок запчастей в одном экземпляре, биржа и живой аукцион"
                    width={780}
                    height={1688}
                  />
                </div>
                <figcaption className="px-1">
                  <strong className="block text-sm font-extrabold text-fg">Рынок по 1 экз. и аукцион</strong>
                  <span className="mt-0.5 block text-xs leading-relaxed text-mu">
                    Дефицит стимулирует быстро считать билд: кто успел купить редкий узел, тот задаёт темп
                    торгов.
                  </span>
                </figcaption>
              </figure>

              <figure className="space-y-3">
                <div className="atlas-phone-shot">
                  <img
                    src="/landing/board-3d.webp"
                    alt="Цифровое 3D-поле Квадрата событий, кубик и Спираль заезда"
                    width={780}
                    height={1688}
                  />
                </div>
                <figcaption className="px-1">
                  <strong className="block text-sm font-extrabold text-fg">Объёмное 3D-поле и кубик</strong>
                  <span className="mt-0.5 block text-xs leading-relaxed text-mu">
                    Можно играть за физическим столом или полностью перейти в бота с 3D-кубиком, Пит-стопом и
                    откупом.
                  </span>
                </figcaption>
              </figure>
            </div>
          )}

          {showcase === "host" && (
            <div className="grid items-center gap-6 rounded-3xl border border-ln bg-sf p-5 sm:p-7 md:grid-cols-[320px_1fr]">
              <div className="atlas-phone-shot mx-auto max-w-[310px]">
                <img
                  src="/landing/studio.webp"
                  alt="Мобильная студия ведущего: управление фазами, начисление и баланс"
                  width={780}
                  height={1688}
                  loading="lazy"
                />
              </div>
              <div className="space-y-5">
                <div className="space-y-2">
                  <span className="text-xs font-extrabold text-ac">Студия ведущего и админ-бот</span>
                  <h3 className="text-xl font-extrabold tracking-tight text-fg sm:text-2xl">
                    Управление живой аудиторией с телефона без таблиц и ручного подсчёта
                  </h3>
                  <p className="text-sm leading-relaxed text-mu">
                    Ведущий проводит раунд одной главной кнопкой текущей фазы, рассылает тихие объявления в
                    клиентский бот и видит живые подсказки советника баланса, если одна из команд слишком
                    оторвалась или в зале не хватает валюты.
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-ln bg-bg p-4">
                    <strong className="block text-sm font-extrabold text-fg">Начисление с отменой</strong>
                    <p className="mt-1 text-xs leading-relaxed text-mu">
                      Отмечайте критерии занятия галочками для выбранных команд с мгновенным откатом при
                      ошибке.
                    </p>
                  </div>
                  <div className="rounded-2xl border border-ln bg-bg p-4">
                    <strong className="block text-sm font-extrabold text-fg">Гибкие правила смены</strong>
                    <p className="mt-1 text-xs leading-relaxed text-mu">
                      Включайте износ деталей на складе, показ покупателя, динамические пороги клеток и смену
                      сида поля.
                    </p>
                  </div>
                  <div className="rounded-2xl border border-ln bg-bg p-4">
                    <strong className="block text-sm font-extrabold text-fg">Передача капитанства</strong>
                    <p className="mt-1 text-xs leading-relaxed text-mu">
                      Если капитан опоздал на пару, участник подаёт заявку в боте, а ведущий подтверждает её в
                      1 касание.
                    </p>
                  </div>
                  <div className="rounded-2xl border border-ln bg-bg p-4">
                    <strong className="block text-sm font-extrabold text-fg">Конструктор за 4 шага</strong>
                    <p className="mt-1 text-xs leading-relaxed text-mu">
                      Свой словарь мира, расписание дней, AI-генерация карточек с автопроверкой баланса и
                      печать QR-кодов.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {showcase === "hall" && (
            <div className="space-y-4">
              <div className="atlas-cinema-shot">
                <img
                  src="/landing/projector.webp"
                  alt="Проекторное табло зала 16:9 с Квадратом событий, Спиралью и ареной 3D-кубика"
                  width={1600}
                  height={900}
                  loading="lazy"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ln bg-sf p-4">
                <div>
                  <strong className="block text-sm font-extrabold text-fg">
                    Публичное табло 16:9 открывается на любом проекторе без авторизации
                  </strong>
                  <span className="text-xs text-mu">
                    В реальном времени показывает броски 3D-кубика, прыжки фишек по клеткам, сборки лидеров и
                    ленту торгов.
                  </span>
                </div>
                <a href="/?view=projector" className="atlas-primary !w-auto px-4 text-xs">
                  <Monitor className="h-4 w-4" />
                  <span>Открыть живое табло</span>
                </a>
              </div>
            </div>
          )}
        </section>

        <section className="space-y-5" aria-label="Готовые игровые миры">
          <div className="space-y-1.5">
            <h2 className="text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">
              Один движок под разные образовательные треки
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-mu sm:text-base">
              Механическое ядро отделено от сеттинга: организаторы запускают готовые миры или собирают свой
              шаблон под робототехнику, биологию, инженерную аэродинамику или продуктовый спринт.
            </p>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {DEFAULT_TEMPLATES.map((tpl) => (
              <article
                key={tpl.id}
                className="flex flex-col justify-between rounded-2xl border border-ln bg-sf p-4"
              >
                <div className="space-y-2">
                  <span className="inline-block rounded-md bg-sf2 px-2 py-0.5 text-[11px] font-bold text-ac">
                    {tpl.objectName} · {tpl.currencyName}
                  </span>
                  <h3 className="text-base font-extrabold text-fg">{tpl.title}</h3>
                  <p className="text-xs leading-relaxed text-mu">{tpl.theme}</p>
                </div>
                <div className="mt-4 flex flex-wrap gap-1.5 border-t border-ln pt-3 text-[11px] font-semibold text-mu tabular-nums">
                  <span>{tpl.cards.length} карт</span>
                  <span>·</span>
                  <span>{tpl.slots.length} слотов</span>
                  <span>·</span>
                  <span>{tpl.totalDays} дн.</span>
                </div>
              </article>
            ))}
          </div>
        </section>

        <footer className="rounded-3xl border border-ln bg-sf p-6 sm:p-8">
          <div className="grid gap-6 md:grid-cols-[1.2fr_0.8fr] md:items-center">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-extrabold text-fg">
                <Compass className="h-4 w-4 text-ac" />
                <span>Команда проекта · Центральный университет</span>
              </div>
              <p className="text-sm leading-relaxed text-mu">
                Ренат Губайдуллин, Леон Глозман, Егор Чистяков, Артём Остапенко, Даниил Душенко и Василий
                Белов — совместно с командой STEM ЦУ.
              </p>
            </div>

            <div className="flex flex-wrap gap-2 md:justify-end">
              {botHref && (
                <a
                  href={botHref}
                  target="_blank"
                  rel="noreferrer"
                  className="atlas-primary !w-auto px-4 text-xs"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Бот в Telegram</span>
                </a>
              )}
              <a href="/guide" className="atlas-quiet text-xs">
                <Dices className="h-3.5 w-3.5" />
                <span>Гайд и калькулятор</span>
              </a>
              <a
                href="/guide/stem-guide.pdf"
                target="_blank"
                rel="noreferrer"
                className="atlas-quiet text-xs"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>PDF-шпаргалка</span>
              </a>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
