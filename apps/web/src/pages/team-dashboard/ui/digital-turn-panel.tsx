import { type CardItem, type GameTemplate, TeamRoundStateSchema } from "@stem/shared";
import { Check, Compass, Dices, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { PackSymbol, PartSticker } from "../../../entities/assembly/index.js";
import { StatDeltaList } from "../../../entities/card/index.js";
import type { GameSnapshot, TeamWithStats } from "../../../entities/game/index.js";
import { rollTeamDice, submitTeamBoardChoice } from "../../../features/purchase/index.js";
import { type RunAction, useTelegram } from "../../../shared/lib/index.js";
import { Dice3D, RarityBadge } from "../../../shared/ui/index.js";

interface DigitalTurnPanelProps {
  snapshot: GameSnapshot;
  team: TeamWithStats;
  isCaptain: boolean;
  run: RunAction;
  onToast: (text: string) => void;
  onOpenTrack?: () => void;
  hideWhenResolved?: boolean;
}

export function DigitalTurnPanel({
  snapshot,
  team,
  isCaptain,
  run,
  onToast,
  onOpenTrack,
  hideWhenResolved = false,
}: DigitalTurnPanelProps) {
  const { hapticTap } = useTelegram();
  const { template, gameState } = snapshot;
  const roundState = TeamRoundStateSchema.parse(team.roundState ?? {});
  const activeTurn =
    roundState.digitalTurn && roundState.digitalTurn.day === gameState.currentDay
      ? roundState.digitalTurn
      : null;

  const [rollingNow, setRollingNow] = useState(false);
  const [selectedUpgradeIds, setSelectedUpgradeIds] = useState<string[]>([]);
  const [dropSlotId, setDropSlotId] = useState<string>("");

  const cardById = new Map<string, CardItem>(template.cards.map((c) => [c.id, c]));
  const slotLabel = (slotId: string) => template.slots.find((s) => s.id === slotId)?.label ?? slotId;

  const handleRoll = async () => {
    if (rollingNow) return;
    hapticTap();
    setRollingNow(true);
    try {
      await run(async () => {
        const res = await rollTeamDice();
        onToast("Кубик брошен! Смотрите перемещение на поле");
        return res;
      });
    } finally {
      setRollingNow(false);
    }
  };

  const toggleUpgradeCard = (card: CardItem, templateRef: GameTemplate) => {
    hapticTap();
    setSelectedUpgradeIds((prev) => {
      if (prev.includes(card.id)) return prev.filter((id) => id !== card.id);
      const withoutSameSlot = prev.filter((id) => {
        const other = templateRef.cards.find((c) => c.id === id);
        return other?.slotId !== card.slotId;
      });
      if (withoutSameSlot.length >= 2) {
        return [withoutSameSlot[1] ?? card.id, card.id];
      }
      return [...withoutSameSlot, card.id];
    });
  };

  const equippedSlotOptions = template.slots
    .map((s) => {
      const cid = team.equippedCards[s.id];
      const card = cid ? cardById.get(cid) : undefined;
      return card ? { slotId: s.id, slotLabel: s.label, card } : null;
    })
    .filter((item): item is { slotId: string; slotLabel: string; card: CardItem } => Boolean(item));

  if (!activeTurn) {
    if (gameState.currentPhase !== "turn") return null;
    return (
      <section
        className="space-y-3.5 rounded-2xl border-2 border-ac/45 bg-sf p-4"
        aria-label="Цифровой бросок кубика"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-ac">
              <Dices className="h-3.5 w-3.5" />
              <span>Цифровой ход · День {gameState.currentDay}</span>
            </span>
            <h2 className="atlas-h2 mt-0.5">{isCaptain ? "Ваш бросок кубика" : "Капитан бросает кубик"}</h2>
            <p className="mt-1 text-xs leading-relaxed text-mu">
              Старт с клетки <strong>{team.boardPosition}</strong> · базовый шаг сборки по Спирали{" "}
              <strong>+{team.computedStats.step.total}</strong>.
            </p>
          </div>
          <Dice3D value={6} isRolling={rollingNow} size="lg" tone="emerald" />
        </div>

        {isCaptain ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={rollingNow}
              onClick={() => void handleRoll()}
              className="atlas-primary !w-auto flex-1"
            >
              <Dices className="h-4 w-4" />
              <span>{rollingNow ? "Бросаем кубик..." : "Бросить кубик"}</span>
            </button>
            {onOpenTrack && (
              <button type="button" onClick={onOpenTrack} className="atlas-quiet">
                <Compass className="h-4 w-4" />
                <span>3D-поле</span>
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sf2 px-3 py-2.5 text-xs font-medium text-mu">
            <span>Бросок выполняет капитан команды. Результат сразу появится здесь и на экране 16:9.</span>
            {onOpenTrack && (
              <button type="button" onClick={onOpenTrack} className="atlas-quiet text-xs">
                Открыть поле
              </button>
            )}
          </div>
        )}
      </section>
    );
  }

  if (hideWhenResolved && activeTurn.status === "resolved") {
    return null;
  }

  const offeredCards = activeTurn.offeredCardIds
    .map((id) => cardById.get(id))
    .filter((c): c is CardItem => Boolean(c));

  return (
    <section
      className="space-y-3.5 rounded-2xl border-2 border-ac/45 bg-sf p-4"
      aria-label="Результат броска кубика"
    >
      <div className="flex items-center gap-3">
        <Dice3D
          value={activeTurn.dice}
          rollingKey={activeTurn.rollId}
          size="lg"
          tone={activeTurn.passed || activeTurn.cellType === "mutation" ? "emerald" : "gold"}
        />
        <PackSymbol
          template={template}
          kind="cell"
          id={activeTurn.cellLabel}
          fallbackId={activeTurn.cellType}
          label={activeTurn.cellLabel}
          size={40}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-ac/14 px-2 py-0.5 text-xs font-extrabold text-ac tabular-nums">
              Выпало {activeTurn.dice}
            </span>
            <span className="rounded-md bg-sf2 px-2 py-0.5 text-xs font-bold text-fg tabular-nums">
              Клетка {activeTurn.toBoardPos} · {activeTurn.cellLabel}
            </span>
          </div>
          <p className="mt-1.5 text-xs font-medium leading-relaxed text-fg">{activeTurn.summary}</p>
        </div>
      </div>

      {activeTurn.status === "awaiting_pitstop" && (
        <div className="space-y-2.5 rounded-xl border border-ln bg-sf2 p-3">
          <p className="text-xs font-extrabold text-fg">
            Пит-стоп: открыты {offeredCards.length} карты рынка — выберите 1 деталь бесплатно
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {offeredCards.map((card) => (
              <div
                key={card.id}
                className="flex flex-col justify-between gap-2.5 rounded-xl border border-ln bg-sf p-3"
              >
                <div className="flex items-start gap-2.5">
                  <PartSticker card={card} template={template} thumbnail />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <RarityBadge rarity={card.rarity} compact />
                      <span className="text-[11px] font-semibold text-mu">{slotLabel(card.slotId)}</span>
                    </div>
                    <p className="mt-1 text-sm font-extrabold text-fg">{card.name}</p>
                    <div className="mt-1">
                      <StatDeltaList stats={template.stats} deltas={card.stats} />
                    </div>
                  </div>
                </div>
                {isCaptain && (
                  <button
                    type="button"
                    onClick={() =>
                      void run(async () => {
                        const res = await submitTeamBoardChoice({ type: "pitstop", cardId: card.id });
                        onToast(`Получена деталь «${card.name}» на Пит-стопе`);
                        return res;
                      })
                    }
                    className="atlas-primary text-xs"
                  >
                    Забрать бесплатно
                  </button>
                )}
              </div>
            ))}
          </div>
          {isCaptain ? (
            <button
              type="button"
              onClick={() => void run(() => submitTeamBoardChoice({ type: "pitstop", cardId: null }))}
              className="atlas-quiet w-full justify-center text-xs"
            >
              Пропустить обмен и завершить ход
            </button>
          ) : (
            <p className="text-xs text-mu">Капитан выбирает одну из открытых деталей для команды.</p>
          )}
        </div>
      )}

      {activeTurn.status === "awaiting_upgrade" && (
        <div className="space-y-2.5 rounded-xl border border-ln bg-sf2 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold text-fg">
              Апгрейд: выберите до 2 открытых деталей в разные слоты бесплатно
            </p>
            <span className="rounded-md bg-sf px-2 py-0.5 text-[11px] font-bold text-ac tabular-nums">
              Выбрано: {selectedUpgradeIds.length} из 2
            </span>
          </div>
          <div className="grid max-h-72 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2">
            {offeredCards.map((card) => {
              const checked = selectedUpgradeIds.includes(card.id);
              return (
                <button
                  key={card.id}
                  type="button"
                  disabled={!isCaptain}
                  aria-pressed={checked}
                  onClick={() => toggleUpgradeCard(card, template)}
                  className={`flex items-start gap-2.5 rounded-xl border p-2.5 text-left ${
                    checked ? "border-ac bg-ac/10" : "border-ln bg-sf"
                  }`}
                >
                  <PartSticker card={card} template={template} thumbnail />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-semibold text-mu">{slotLabel(card.slotId)}</span>
                      {checked && <Check className="h-4 w-4 text-ac" />}
                    </div>
                    <p className="mt-0.5 text-xs font-extrabold text-fg">{card.name}</p>
                    <div className="mt-1">
                      <StatDeltaList stats={template.stats} deltas={card.stats} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
          {isCaptain ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={selectedUpgradeIds.length === 0}
                onClick={() =>
                  void run(async () => {
                    const res = await submitTeamBoardChoice({
                      type: "upgrade",
                      cardIds: selectedUpgradeIds,
                    });
                    onToast("Бесплатный апгрейд применён");
                    return res;
                  })
                }
                className="atlas-primary !w-auto flex-1 text-xs"
              >
                Применить замену бесплатно ({selectedUpgradeIds.length})
              </button>
              <button
                type="button"
                onClick={() => void run(() => submitTeamBoardChoice({ type: "upgrade", cardIds: [] }))}
                className="atlas-quiet text-xs"
              >
                Оставить сборку
              </button>
            </div>
          ) : (
            <p className="text-xs text-mu">Капитан выбирает до 2 деталей для бесплатного апгрейда.</p>
          )}
        </div>
      )}

      {activeTurn.status === "awaiting_buyoff" && (
        <div className="space-y-2.5 rounded-xl border border-warn/40 bg-warn/10 p-3">
          <p className="flex items-center gap-1.5 text-xs font-extrabold text-fg">
            <ShieldAlert className="h-4 w-4 text-warn" />
            <span>Решение на опасной клетке «{activeTurn.cellLabel}»</span>
          </p>

          {activeTurn.losePartRequired && equippedSlotOptions.length > 1 && isCaptain && (
            <label className="grid gap-1 text-xs font-semibold text-mu">
              Если не откупаться — какую деталь снять в Болоте:
              <select
                value={dropSlotId}
                onChange={(e) => setDropSlotId(e.target.value)}
                className="min-h-10 rounded-lg border border-ln bg-sf px-2.5 text-xs font-bold text-fg"
              >
                <option value="">Самую младшую деталь автоматически</option>
                {equippedSlotOptions.map((opt) => (
                  <option key={opt.slotId} value={opt.slotId}>
                    {opt.slotLabel}: {opt.card.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {isCaptain ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  void run(async () => {
                    const res = await submitTeamBoardChoice({ type: "buyoff", useBuyoff: true });
                    onToast(`Откуп применён (−${activeTurn.buyoffCost} ${template.currencyName})`);
                    return res;
                  })
                }
                className="atlas-primary !w-auto flex-1 text-xs"
              >
                Откупиться за {activeTurn.buyoffCost} {template.currencyName}
              </button>
              <button
                type="button"
                onClick={() =>
                  void run(() =>
                    submitTeamBoardChoice({
                      type: "buyoff",
                      useBuyoff: false,
                      ...(dropSlotId ? { dropSlotId } : {}),
                    }),
                  )
                }
                className="atlas-quiet text-xs"
              >
                Принять штраф
              </button>
            </div>
          ) : (
            <p className="text-xs text-mu">Капитан решает: откупиться или принять штраф клетки.</p>
          )}
        </div>
      )}

      {activeTurn.status === "resolved" && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sf2 px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-pos">
            <Check className="h-4 w-4" />
            <span>
              Ход зафиксирован · Спираль {activeTurn.toTrackPos}/{template.trackMax}
            </span>
          </span>
          {onOpenTrack && (
            <button type="button" onClick={onOpenTrack} className="atlas-quiet text-xs">
              <Compass className="h-3.5 w-3.5" />
              <span>Смотреть на 3D-поле</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
