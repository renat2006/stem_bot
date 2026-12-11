import {
  calculateTeamStats,
  type GameTemplate,
  NEUROFAUNA_TEMPLATE,
  ROVER_SPRINT_TEMPLATE,
  TeamSchema,
} from "@stem/shared";
import { Monitor, Play, Send } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AssemblyStage, PackIllustration, PartSticker } from "../../../entities/assembly/index.js";
import { CuBrandMark, CuFullLogo } from "../../../shared/ui/index.js";
import "./landing.css";

type WorldKey = "rovers" | "neurofauna";

const DEFAULT_BOT_USERNAME = "stem_game_test_bot";

const WORKBENCH_PRESETS: Record<
  WorldKey,
  {
    label: string;
    template: GameTemplate;
    baseEquipped: Record<string, string | null>;
    swappable: Array<{ id: string; shortName: string; summary: string }>;
  }
> = {
  rovers: {
    label: "Экспедиция роверов",
    template: ROVER_SPRINT_TEMPLATE,
    baseEquipped: {
      chassis: "rocker-bogie-chassis",
      drive: "printed-lug-wheels",
      sensors: "imu-compass-pod",
      power: "high-current-bec",
      cargo: "gyro-cradle",
      firmware: "rc-sketch",
    },
    swappable: [
      { id: "mecanum-omni-drive", shortName: "Омни-колёса", summary: "Скорость +3" },
      { id: "kevlar-tracks", shortName: "Гусеницы", summary: "Проходимость +4" },
      { id: "scissor-lift-arm", shortName: "Лифт-захват", summary: "Мощность +5" },
      { id: "thermal-radar-mast", shortName: "Радар-мачта", summary: "Скорость +3" },
    ],
  },
  neurofauna: {
    label: "НейроФауна",
    template: NEUROFAUNA_TEMPLATE,
    baseEquipped: {
      body: "shark-body",
      head: "lion-head",
      front: "scorpion-claws",
      back: "lion-back",
      tail: "crocodile-tail",
      special: "turtle-shell",
    },
    swappable: [
      { id: "phoenix-wings", shortName: "Крылья феникса", summary: "Скорость +3" },
      { id: "eagle-claws", shortName: "Когти орла", summary: "Сила +1" },
      { id: "cheetah-paws", shortName: "Лапы гепарда", summary: "Скорость +2" },
      { id: "jet-tail", shortName: "Реактивный хвост", summary: "Скорость +3" },
    ],
  },
};

const MOMENTS = [
  {
    title: "Ресурсы за учебную практику",
    text: "Наставник отмечает решённые задачи пары или спринта — бюджет сразу поступает на счёт команды в Telegram без таблиц и ручного подсчёта.",
    sceneKey: "cover-hero",
  },
  {
    title: "Инженерный расчёт и дефицит",
    text: "Тяжёлый узел даёт мощность, но режет скорость: усилить всё сразу нельзя, поэтому команде приходится договариваться о приоритетах сборки.",
    sceneKey: "scene-rubble",
  },
  {
    title: "Испытание на общем поле",
    text: "Бросок кубика проверяет характеристики аппарата на перевалах, в болотах и на пит-стопах, давая живую фактуру для командного разбора.",
    sceneKey: "scene-summit",
  },
] as const;

export function LandingPage({ onOpenPlayground }: { onOpenPlayground?: () => void }) {
  const [world, setWorld] = useState<WorldKey>("rovers");
  const [botUsername, setBotUsername] = useState<string>(DEFAULT_BOT_USERNAME);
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

  const swappableItems = useMemo(
    () =>
      activePreset.swappable
        .map((item) => {
          const card = activeTemplate.cards.find((c) => c.id === item.id);
          return card ? { ...item, card } : null;
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item)),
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

  const botHref = `https://t.me/${botUsername}`;

  return (
    <div className="atlas-landing">
      <header className="atlas-landing-header">
        <div className="atlas-landing-header-inner">
          <a href="/" className="atlas-landing-brand">
            <span className="atlas-landing-brand-tile">
              <CuBrandMark size={20} />
            </span>
            <span>Спринты ЦУ</span>
          </a>

          <nav className="atlas-landing-nav" aria-label="Навигация">
            <a href="/guide" className="atlas-landing-link">
              Правила
            </a>
            <a href="/?view=projector" className="atlas-landing-link">
              Табло 16:9
            </a>
            <a
              href={botHref}
              target="_blank"
              rel="noreferrer"
              className="atlas-landing-btn-primary atlas-landing-btn-header"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Открыть бот</span>
            </a>
          </nav>
        </div>
      </header>

      <main>
        <div className="atlas-landing-container">
          <section className="atlas-landing-hero" aria-label="Спринты ЦУ">
            <div>
              <h1 className="atlas-landing-h1">Игровая платформа для образовательных спринтов ЦУ</h1>

              <p className="atlas-landing-lead">
                Бот и мини-приложение в Telegram, где результаты практики на парах превращаются в ресурсы
                команды: участники собирают свой аппарат из редких узлов, торгуются на аукционе и соревнуются
                на общем 3D-поле.
              </p>

              <div className="atlas-landing-actions">
                <a href={botHref} target="_blank" rel="noreferrer" className="atlas-landing-btn-primary">
                  <Send className="h-4 w-4" />
                  <span>Открыть бот спринта</span>
                </a>
                {onOpenPlayground && (
                  <button type="button" onClick={onOpenPlayground} className="atlas-landing-btn-secondary">
                    <Play className="h-4 w-4" />
                    <span>Пробный раунд в браузере</span>
                  </button>
                )}
              </div>
            </div>

            <aside className="atlas-sculpture" aria-label="Интерактивная сборка модели">
              <div className="atlas-sculpture-head">
                <div className="atlas-world-tabs" role="tablist" aria-label="Сеттинг">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={world === "rovers"}
                    onClick={() => setWorld("rovers")}
                    className="atlas-world-tab"
                  >
                    Экспедиция роверов
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={world === "neurofauna"}
                    onClick={() => setWorld("neurofauna")}
                    className="atlas-world-tab"
                  >
                    НейроФауна
                  </button>
                </div>
                <span className="atlas-sculpture-hint">Нажмите на узел, чтобы заменить деталь</span>
              </div>

              <div className="atlas-sculpture-stage">
                <div className="atlas-sculpture-watermark">
                  <CuBrandMark size={240} showPips={false} accent="transparent" />
                </div>
                <AssemblyStage
                  template={activeTemplate}
                  equipped={activeEquipped}
                  size="hero"
                  teamName={world === "rovers" ? "Марс-01" : "Химера-01"}
                />
              </div>

              <div className="atlas-spec-strip" aria-live="polite">
                {activeTemplate.stats.map((st) => (
                  <div key={st.id} className="atlas-spec-item">
                    <span className="atlas-spec-label">{st.label}</span>
                    <strong className="atlas-spec-value">{computed.total[st.id] ?? 0}</strong>
                  </div>
                ))}
                <div className="atlas-spec-item atlas-spec-item--accent">
                  <span className="atlas-spec-label">Шаг по треку</span>
                  <strong className="atlas-spec-value">+{computed.step.total}</strong>
                </div>
              </div>

              <div className="atlas-part-dock">
                {swappableItems.map(({ id, shortName, summary, card }) => {
                  const isInstalled = activeEquipped[card.slotId] === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={isInstalled}
                      onClick={() => togglePart(id, card.slotId)}
                      className="atlas-part-swatch"
                    >
                      <span className="atlas-part-swatch-thumb">
                        <PartSticker card={card} template={activeTemplate} thumbnail />
                      </span>
                      <span className="atlas-part-swatch-name">{shortName}</span>
                      <span className="atlas-part-swatch-delta">{summary}</span>
                    </button>
                  );
                })}
              </div>
            </aside>
          </section>

          <section className="atlas-section" aria-label="Интерфейс команды">
            <div className="atlas-section-head">
              <h2 className="atlas-h2">Весь спринт в телефоне без установки приложений</h2>
              <p className="atlas-sub">
                Каждая деталь на витрине доступна в единственном экземпляре: команды считают компромиссы по
                шести слотам, торгуются за редкие лоты на аукционе и бросают 3D-кубик прямо внутри Telegram.
              </p>
            </div>

            <div className="atlas-phones-row">
              <figure className="atlas-phone-plate">
                <div className="atlas-phone-well">
                  <img
                    src="/landing/hangar.webp"
                    alt="Кабинет команды: плашка характеристик, склад и ангар сборки ровера"
                    width={780}
                    height={1688}
                  />
                </div>
                <figcaption>
                  <strong className="atlas-plate-title">Ангар и характеристики</strong>
                  <span className="atlas-plate-copy">
                    Шесть инженерных слотов, общий склад команды и состав участников смены всегда под рукой.
                  </span>
                </figcaption>
              </figure>

              <figure className="atlas-phone-plate">
                <div className="atlas-phone-well">
                  <img
                    src="/landing/market.webp"
                    alt="Рынок запчастей по одной копии, биржа и командный аукцион"
                    width={780}
                    height={1688}
                  />
                </div>
                <figcaption>
                  <strong className="atlas-plate-title">Дефицитный рынок и аукцион</strong>
                  <span className="atlas-plate-copy">
                    По одной копии каждой детали на витрине, прямая биржа между игроками и живые торги со
                    склада.
                  </span>
                </figcaption>
              </figure>

              <figure className="atlas-phone-plate">
                <div className="atlas-phone-well">
                  <img
                    src="/landing/board-3d.webp"
                    alt="Цифровой ход с 3D-кубиком и выбором детали на Пит-стопе"
                    width={780}
                    height={1688}
                  />
                </div>
                <figcaption>
                  <strong className="atlas-plate-title">Поле событий и 3D-кубик</strong>
                  <span className="atlas-plate-copy">
                    Партия проводится за настольным полем или полностью в боте с бросками кубика, Пит-стопом и
                    откупом.
                  </span>
                </figcaption>
              </figure>
            </div>
          </section>
        </div>

        <section className="atlas-cinema-band" aria-label="Экран аудитории и пульт ведущего">
          <div className="atlas-landing-container">
            <div className="atlas-cinema-head">
              <div className="max-w-2xl">
                <h2 className="atlas-h2">Общий экран для аудитории и пульт ведущего</h2>
                <p className="atlas-sub">
                  Табло 16:9 открывается на проекторе без авторизации и синхронно показывает броски кубика,
                  перемещения фишек и ленту торгов, пока преподаватель или куратор ведёт раунд с телефона и
                  настраивает смену под свой предмет.
                </p>
              </div>
              <a href="/?view=projector" className="atlas-cinema-link">
                <Monitor className="h-4 w-4" />
                <span>Открыть живое табло 16:9</span>
              </a>
            </div>

            <div className="atlas-cinema-stage">
              <figure className="atlas-cinema-screen">
                <div className="atlas-cinema-frame">
                  <img
                    src="/landing/projector.webp"
                    alt="Проекторное табло 16:9 с Квадратом событий, Спиралью и ареной бросков"
                    width={1600}
                    height={900}
                  />
                </div>
                <figcaption className="atlas-cinema-caption">
                  <strong>Экран зала 16:9</strong> — Квадрат из 16 клеток событий, Спираль заезда до 30-й
                  отметки и живая арена бросков.
                </figcaption>
              </figure>

              <figure className="atlas-cinema-screen">
                <div className="atlas-cinema-phone">
                  <img
                    src="/landing/studio.webp"
                    alt="Мобильный пульт ведущего: фазы дня, начисление ресурсов и конструктор спринта"
                    width={780}
                    height={1688}
                  />
                </div>
                <figcaption className="atlas-cinema-caption">
                  <strong>Пульт ведущего</strong> — начисление с отменой, настройка правил, рассылки в
                  клиентский бот и конструктор новых спринтов.
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        <div className="atlas-landing-container">
          <section className="atlas-section" aria-label="Как устроен игровой цикл">
            <div className="atlas-section-head">
              <h2 className="atlas-h2">От задачи на паре до общего разбора</h2>
              <p className="atlas-sub">
                Механика связывает учебную практику с командной тактикой и настраивается под робототехнику,
                биоинженерию, аэродинамику или продуктовый спринт без написания кода.
              </p>
            </div>

            <div className="atlas-triptych">
              {MOMENTS.map((item) => (
                <article key={item.title} className="atlas-triptych-item">
                  <PackIllustration
                    template={ROVER_SPRINT_TEMPLATE}
                    kind="hero"
                    sceneKey={item.sceneKey}
                    label={item.title}
                    className="atlas-triptych-media"
                  />
                  <div>
                    <strong className="atlas-plate-title">{item.title}</strong>
                    <span className="atlas-plate-copy">{item.text}</span>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="atlas-closing" aria-label="Запуск">
            <div className="max-w-xl">
              <h2 className="atlas-h2">Запуск в аудиториях ЦУ и онлайн</h2>
              <p className="atlas-sub">
                Откройте бот спринта в Telegram, изучите интерактивный справочник правил с калькулятором шага
                или скачайте печатную памятку для ведущих.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <a href={botHref} target="_blank" rel="noreferrer" className="atlas-landing-btn-primary">
                <Send className="h-4 w-4" />
                <span>Открыть бот спринта</span>
              </a>
              <a href="/guide" className="atlas-landing-btn-secondary">
                Правила и симулятор
              </a>
              <a
                href="/guide/stem-guide.pdf"
                target="_blank"
                rel="noreferrer"
                className="atlas-landing-btn-secondary"
              >
                PDF-памятка
              </a>
            </div>
          </section>

          <footer className="atlas-footer">
            <div className="atlas-footer-brand">
              <CuFullLogo height={22} accent="#141414" />
              <span className="atlas-footer-sep" aria-hidden="true" />
              <span>Игровые спринты</span>
            </div>
            <div className="atlas-footer-links">
              <a href={botHref} target="_blank" rel="noreferrer" className="atlas-landing-link">
                Telegram-бот
              </a>
              <a href="/?view=projector" className="atlas-landing-link">
                Табло 16:9
              </a>
              <a href="/guide" className="atlas-landing-link">
                Правила
              </a>
              <a href="/guide/stem-guide.pdf" target="_blank" rel="noreferrer" className="atlas-landing-link">
                PDF
              </a>
            </div>
          </footer>
        </div>
      </main>
    </div>
  );
}
