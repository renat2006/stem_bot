import {
  type FeatureFlags,
  ROVER_FIELD_VARIANTS,
  resolveDayEngine,
  simulateRoverDayOneVariants,
  usesPhysicalBoard,
} from "@stem/shared";
import { useMemo, useState } from "react";
import type { GameSnapshot } from "../../../entities/game/index.js";
import { selectBoardVariant, updateFeatures } from "../../../features/control-shift/index.js";
import type { RunAction } from "../../../shared/lib/index.js";
import { ModuleCard, TabletopBoard, ToggleSwitch } from "../../../shared/ui/index.js";
import { BalanceReport } from "../../../widgets/balance-report/index.js";

type BooleanFeatureKey = {
  [K in keyof FeatureFlags]: FeatureFlags[K] extends boolean ? K : never;
}[keyof FeatureFlags];

const FLAG_META: Array<{ key: BooleanFeatureKey; label: string; description: string }> = [
  {
    key: "digitalBoardMode",
    label: "Цифровое 3D-поле и кубик (100% в боте без бумажного поля)",
    description:
      "Капитаны сами бросают 3D-кубик и разыгрывают Пит-стоп, Апгрейд и Откуп в приложении, а экран 16:9 показывает живую анимацию",
  },
  {
    key: "p2pMarket",
    label: "Биржа между командами",
    description:
      "Команды могут выставлять свои детали на продажу другим командам в рамках честного коридора цен",
  },
  {
    key: "auctions",
    label: "Живые аукционы",
    description: "Открытые торги за редкие и легендарные модули с резервом ставки и защитой от снайпинга",
  },
  {
    key: "slotInventory",
    label: "Склад запасных деталей",
    description: "Заменённые детали сохраняются на складе команды вместо удаления",
  },
  {
    key: "showMarketBuyer",
    label: "Показывать команду покупателя на проданных деталях",
    description: "Отображает подпись «Купила команда …» вместо анонимного статуса «Продано»",
  },
  {
    key: "warehouseDecay",
    label: "Старение деталей на складе",
    description: "Неиспользуемые детали на складе постепенно теряют характеристики",
  },
  {
    key: "dynamicCellThresholds",
    label: "Динамические показатели клеток от положения и статов",
    description:
      "В начале каждого нового дня пороги испытаний и бонус Мастерской адаптируются к позиции на Спирали и медианным статам команд",
  },
  {
    key: "storyBriefings",
    label: "Сюжетные сводки («загоны дня»)",
    description: "Показывать командам иллюстрированные ежедневные легенды и задачи раунда",
  },
  {
    key: "dayEvents",
    label: "Испытания на клетках маршрута",
    description: "Особые клетки дают бонусную валюту или проверяют характеристики при остановке",
  },
  {
    key: "catchUpBonus",
    label: "Поддержка догоняющих команд",
    description: "Команды с отставанием от лидера на 6+ клеток получают +1 к шагу",
  },
  {
    key: "perks",
    label: "Спецрежимы и свойства команд",
    description: "Разрешить покупку специальных активных режимов команды",
  },
  {
    key: "teamProposals",
    label: "Предложения от участников капитану",
    description: "Участники могут отправлять карточки на подтверждение капитану",
  },
  {
    key: "undoPurchase",
    label: "Быстрая отмена случайной покупки",
    description: "Позволяет капитану отменить последнюю покупку до конца окна рынка",
  },
  {
    key: "powerCircuit",
    label: "Контур нагрузки и перегрева (Ядро 3.0)",
    description:
      "Учитывает пик нагрузки и накопленный нагрев между участками маршрута; пауза охлаждает контур на −1",
  },
  {
    key: "actionTags",
    label: "Особые маршруты по тегам деталей (Ядро 3.0)",
    description: "Специальные узлы открывают дополнительный вариант прохождения участка A",
  },
  {
    key: "openMilestones",
    label: "Открытые инженерные вехи (Ядро 3.0)",
    description: "Все команды, выполнившие техническое условие раунда, получают знак отличия без гонки",
  },
  {
    key: "offClassPlayground",
    label: "Тренировка без зачёта · 3 мин (Ядро 3.0)",
    description: "Короткие задачи одной правки и диагностики без влияния на учебную валюту смены",
  },
];

export function MechanicsTab({ snapshot, run }: { snapshot: GameSnapshot; run: RunAction }) {
  const { template, gameState, teams, balanceReport, liveBalance } = snapshot;
  const { features } = template;
  const physical = usesPhysicalBoard(
    template,
    gameState.roundEngine ?? resolveDayEngine(template, gameState.currentDay),
  );
  const [seedInput, setSeedInput] = useState(() => String(template.boardSeed ?? 2026120901));
  const variantReports = useMemo(() => simulateRoverDayOneVariants(template), [template]);

  return (
    <div className="space-y-4">
      {(physical || template.eventKey === "rovers") && template.boardCells.length === 16 && (
        <ModuleCard
          title="Квадрат событий (1–16) и стартовые клетки"
          subtitle="Пресеты раскладки первых 6 клеток, генерация по сиду и динамические пороги"
        >
          <div className="space-y-4">
            <ToggleSwitch
              checked={Boolean(features.digitalBoardMode)}
              onChange={(value) => void run(() => updateFeatures({ digitalBoardMode: value }))}
              label="Цифровое 3D-поле и кубик (играть полностью в боте)"
              description="Включает бросок 3D-кубика в телефоне капитана, интерактивный Пит-стоп/Апгрейд и шоу-режим на экране 16:9 без бумажного поля"
            />

            <TabletopBoard
              template={template}
              boardTokens={teams.map((t) => ({
                id: t.id,
                name: t.name,
                monogram: t.monogram,
                position: t.boardPosition,
              }))}
              spiralTokens={teams.map((t) => ({
                id: t.id,
                name: t.name,
                monogram: t.monogram,
                position: t.trackPosition,
              }))}
              lastRoll={gameState.lastDiceRoll ?? null}
              compact
            />

            <div className="rounded-xl border border-ln bg-sf2 p-3 text-xs">
              <p className="font-bold text-fg">
                Текущие первые 6 клеток:{" "}
                <span className="font-normal text-mu">
                  {template.boardCells
                    .slice(0, 6)
                    .map((c) => `${c.position}. ${c.label}`)
                    .join(" · ")}
                </span>
              </p>
              {template.boardSeed !== undefined && (
                <p className="mt-1 font-mono text-[11px] text-mu">Активный сид поля: {template.boardSeed}</p>
              )}
            </div>

            <details className="rounded-xl border border-ln bg-sf2 p-3">
              <summary className="cursor-pointer text-xs font-bold text-fg">
                Пресеты стартовых клеток (1–6) и генерация по сиду
              </summary>
              <div className="mt-3 space-y-3">
                <div className="space-y-2.5">
                  <p className="text-xs font-bold text-fg">Пресеты раскладки поля (с симуляцией 1-го хода)</p>
                  {ROVER_FIELD_VARIANTS.map((variant) => {
                    const report = variantReports.find((r) => r.variantId === variant.id);
                    const isActive =
                      template.boardVariantId === variant.id ||
                      (!template.boardVariantId && variant.id === "more-workshop-early");
                    return (
                      <div
                        key={variant.id}
                        className={`space-y-2 rounded-xl border p-3 ${
                          isActive ? "border-ac bg-ac/8" : "border-ln bg-sf/80"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold text-fg">{variant.title}</p>
                            <p className="mt-0.5 text-xs text-mu">{variant.summary}</p>
                          </div>
                          <span className="rounded-md bg-sf px-2 py-0.5 font-mono text-[11px] text-mu">
                            seed {variant.seed}
                          </span>
                        </div>

                        {report && (
                          <div className="flex flex-wrap gap-2 font-mono text-[11px] text-mu">
                            <span className="rounded-md bg-sf px-2 py-0.5">
                              Потеря детали д.1:{" "}
                              <strong className={report.partLossRate === 0 ? "text-pos" : "text-warn"}>
                                {report.partLossRate}%
                              </strong>
                            </span>
                            <span className="rounded-md bg-sf px-2 py-0.5">
                              Ср. бонус клетки: <strong className="text-fg">+{report.avgCellCurrency}</strong>
                            </span>
                            <span className="rounded-md bg-sf px-2 py-0.5">
                              Пул Пит-стопа д.1:{" "}
                              <strong className="text-fg">{report.pitstopDayOnePoolSize} карт</strong>
                            </span>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-mu">1–6: {report?.earlyCells.join(", ")}</span>
                          <button
                            type="button"
                            disabled={isActive}
                            onClick={() => {
                              setSeedInput(String(variant.seed));
                              void run(() => selectBoardVariant({ variantId: variant.id }));
                            }}
                            className="min-h-[40px] shrink-0 rounded-xl bg-ac px-3.5 text-xs font-bold text-acfg disabled:bg-sf disabled:text-mu"
                          >
                            {isActive ? "Активная раскладка" : "Применить раскладку поля"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <form
                  className="flex flex-wrap items-end gap-2 rounded-xl border border-ln bg-sf p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = Number(seedInput.trim());
                    if (!Number.isFinite(parsed)) return;
                    void run(() => selectBoardVariant({ seed: Math.trunc(parsed) }));
                  }}
                >
                  <label className="grid min-w-[180px] flex-1 gap-1 text-xs font-medium text-mu">
                    Сгенерировать стартовое поле по числовому сиду (без Болота в 1–6)
                    <input
                      type="number"
                      inputMode="numeric"
                      value={seedInput}
                      onChange={(e) => setSeedInput(e.target.value)}
                      className="h-11 rounded-lg border border-ln bg-sf2 px-3 font-mono text-sm text-fg"
                    />
                  </label>
                  <button
                    type="submit"
                    className="h-11 rounded-xl border border-ln bg-sf2 px-4 text-xs font-bold text-fg"
                  >
                    Сгенерировать по сиду
                  </button>
                </form>
              </div>
            </details>

            <div className="space-y-2 rounded-xl border border-ln bg-sf2 p-3">
              <ToggleSwitch
                checked={features.dynamicCellThresholds}
                onChange={(checked) => void run(() => updateFeatures({ dynamicCellThresholds: checked }))}
                label="Динамические показатели клеток от положения и статов команд"
                description="Фиксирует пороги испытаний и бонус Мастерской один раз при открытии нового дня по позиции на Спирали и медиане статов зала."
              />
              {features.dynamicCellThresholds && gameState.dynamicThresholdNote && (
                <p className="rounded-lg bg-sf px-3 py-2 text-xs font-semibold text-ac">
                  {gameState.dynamicThresholdNote}
                </p>
              )}
            </div>
          </div>
        </ModuleCard>
      )}

      <BalanceReport report={balanceReport} advisor={liveBalance} run={run} />

      <details>
        <summary className="cursor-pointer py-3 font-semibold">Все рубильники механик</summary>
        <ModuleCard
          title="Рубильники механик"
          subtitle="Включайте и отключайте игровые режимы прямо по ходу смены"
        >
          <div className="space-y-2.5">
            {FLAG_META.map((item) => (
              <ToggleSwitch
                key={item.key}
                checked={features[item.key]}
                onChange={(checked) => void run(() => updateFeatures({ [item.key]: checked }))}
                label={item.label}
                description={item.description}
              />
            ))}
          </div>
        </ModuleCard>
      </details>
    </div>
  );
}
