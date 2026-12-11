import {
  BUILTIN_CARD_TAGS,
  type CardItem,
  computeEffectiveMissionStats,
  computeEquippedCircuitLoad,
  defaultPowerCircuit,
  evaluateDualForecast,
  resolveDayEngine,
  resolveLexicon,
  resolveMissionDay,
  TeamRoundStateSchema,
  usesPhysicalBoard,
} from "@stem/shared";
import { Download, Flag, ShoppingBag, Store } from "lucide-react";
import { useRef, useState } from "react";
import { AssemblyStage, PackIllustration, PartSticker } from "../../../entities/assembly/index.js";
import type { GameSnapshot, TeamWithStats } from "../../../entities/game/index.js";
import { buyCard, equipFromInventory, proposeCard } from "../../../features/purchase/index.js";
import { type RunAction, useTelegram } from "../../../shared/lib/index.js";
import { BottomSheet, ResourceMeter, StatImpactPills, sectorName } from "../../../shared/ui/index.js";
import { ProposalsInbox } from "../../../widgets/proposals-inbox/index.js";
import type { HelpKey } from "../lib/rules-sections.js";
import { DigitalTurnPanel } from "./digital-turn-panel.js";
import { RoundScreen } from "./round-screen.js";

interface HomeScreenProps {
  snapshot: GameSnapshot;
  team: TeamWithStats;
  secondsLeft: number | null;
  marketOpen: boolean;
  isCaptain: boolean;
  run: RunAction;
  onHelp: (key: HelpKey) => void;
  onOpenMarket: (slotId: string) => void;
  onOpenWarehouse: () => void;
  onOpenSellModal: (card: CardItem, fromEquippedSlot?: string) => void;
  onOpenTrack: () => void;
  onOpenLore: () => void;
  onCardBought: (card: CardItem) => void;
  onToast: (text: string) => void;
}

export function HomeScreen({
  snapshot,
  team,
  secondsLeft,
  marketOpen,
  isCaptain,
  run,
  onOpenMarket,
  onOpenSellModal,
  onOpenLore,
  onOpenTrack,
  onCardBought,
  onToast,
}: HomeScreenProps) {
  const { hapticTap } = useTelegram();
  const { template, gameState } = snapshot;
  const lexicon = snapshot.lexicon ?? resolveLexicon(template);
  const missionDay =
    snapshot.currentMissionDay?.day === gameState.currentDay
      ? snapshot.currentMissionDay
      : resolveMissionDay(template, gameState.currentDay);
  const roundState = TeamRoundStateSchema.parse(team.roundState ?? {});
  const stats = computeEffectiveMissionStats(team, template);
  const dualForecast = evaluateDualForecast({
    stats,
    day: missionDay,
    orders: roundState.orders,
    circuit: defaultPowerCircuit(template),
    equippedLoad: computeEquippedCircuitLoad(team.equippedCards, template),
  });

  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [previewCardId, setPreviewCardId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const cardById = new Map(template.cards.map((c) => [c.id, c]));
  const equippedCount = template.slots.filter((s) => Boolean(team.equippedCards[s.id])).length;
  const inventoryCards = (team.inventory ?? [])
    .map((id, idx) => ({ key: `${id}-${idx}`, card: cardById.get(id) }))
    .filter((e): e is { key: string; card: CardItem } => Boolean(e.card));

  const activeSlot = selectedSlotId ? template.slots.find((s) => s.id === selectedSlotId) : undefined;
  const currentEquippedInSlot = selectedSlotId ? team.equippedCards[selectedSlotId] : null;
  const currentEquippedCard = currentEquippedInSlot ? cardById.get(currentEquippedInSlot) : undefined;

  const slotCards = selectedSlotId
    ? template.cards.filter((c) => c.slotId === selectedSlotId && c.dayAvailable <= gameState.currentDay)
    : [];
  const previewCard = previewCardId ? cardById.get(previewCardId) : currentEquippedCard;

  const stageEquipped =
    selectedSlotId && previewCard && previewCard.slotId === selectedSlotId
      ? { ...team.equippedCards, [selectedSlotId]: previewCard.id }
      : team.equippedCards;

  const openSlotDrawer = (slotId: string) => {
    hapticTap();
    setSelectedSlotId(slotId);
    setPreviewCardId(team.equippedCards[slotId] ?? null);
  };

  const handleSellFromSlot = (card: CardItem, fromEquippedSlot?: string) => {
    setSelectedSlotId(null);
    onOpenSellModal(card, fromEquippedSlot);
  };

  const handleExportPassport = async () => {
    if (!stageRef.current || exporting) return;
    try {
      hapticTap();
      setExporting(true);
      const { domToPng } = await import("modern-screenshot");
      const dataUrl = await domToPng(stageRef.current, { scale: 2 });
      const link = document.createElement("a");
      link.download = `${team.name.replace(/\s+/g, "-").toLowerCase()}-passport.png`;
      link.href = dataUrl;
      link.click();
      onToast("Паспорт сборки сохранён в PNG");
    } catch {
      onToast("Не удалось сохранить картинку");
    } finally {
      setExporting(false);
    }
  };

  const isFreshFirstLesson =
    gameState.currentDay === 1 &&
    gameState.currentPhase === "scoring" &&
    team.currency === 0 &&
    equippedCount === 0 &&
    inventoryCards.length === 0;

  const dayEngine = gameState.roundEngine ?? resolveDayEngine(template, gameState.currentDay);
  const physical = usesPhysicalBoard(template, dayEngine);
  const digitalBoard = physical && Boolean(template.features.digitalBoardMode);
  const activeDigitalTurn =
    roundState.digitalTurn && roundState.digitalTurn.day === gameState.currentDay
      ? roundState.digitalTurn
      : null;
  const phase = gameState.currentPhase;
  const final =
    physical &&
    phase === "summary" &&
    (gameState.currentDay === template.totalDays ||
      snapshot.teams.some((t) => t.trackPosition >= template.trackMax));
  const nextStep = final
    ? "Партия завершена"
    : marketOpen
      ? "Выберите деталь"
      : phase === "market"
        ? "Магазин закрылся"
        : phase === "turn"
          ? digitalBoard
            ? !activeDigitalTurn
              ? isCaptain
                ? "Бросьте цифровой кубик"
                : "Ждём бросок капитана"
              : activeDigitalTurn.status !== "resolved"
                ? "Выберите действие клетки"
                : "Ход выполнен"
            : physical
              ? "Подойдите к полю"
              : "Выполните задание раунда"
          : phase === "summary"
            ? "Посмотрите результаты дня"
            : "Выполните задание занятия";
  const hint = marketOpen
    ? isCaptain
      ? "Сравните детали и купите ту, которая поможет команде."
      : "Предложите деталь капитану. Он подтвердит покупку."
    : phase === "market"
      ? "Ведущий объявит начало хода."
      : phase === "turn"
        ? digitalBoard
          ? "Бросок кубика, перемещение фишки и бонусы клеток выполняются прямо в боте и на экране 16:9."
          : physical
            ? "Бросьте кубик за столом. Передвиньте фишку по Квадрату событий и назовите номер клетки ведущему."
            : "Выберите действие своей роли в задании ниже. Ведущий покажет общий результат."
        : phase === "summary"
          ? digitalBoard
            ? `Позиция вашей команды на Спирали — ${team.trackPosition} из ${template.trackMax}.`
            : physical
              ? `Сверьте фишки на двух полях. Позиция вашей команды на Спирали — ${team.trackPosition}.`
              : "Посмотрите, как сработало решение команды."
          : `Покажите результат наставнику. Он начислит ${template.currencyName} и откроет магазин.`;
  const f0 = dualForecast[0];
  const trackPct = Math.min(100, Math.round((team.trackPosition / template.trackMax) * 100));

  const currentBriefing = template.dayBriefings.find((b) => b.day === gameState.currentDay);
  const statusVignetteKind: "summary" | "marketClosed" | "waiting" | null = final
    ? "summary"
    : !marketOpen && phase === "market"
      ? "marketClosed"
      : phase === "scoring"
        ? "waiting"
        : null;

  return (
    <div className="space-y-5">
      <section className="space-y-2 rounded-2xl border border-ln bg-sf p-4" aria-label="Что делать сейчас">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-xs font-bold text-ac">Сейчас · день {gameState.currentDay}</p>
            <h2 className="atlas-h2">{nextStep}</h2>
            <p className="text-sm text-mu">{hint}</p>
          </div>
          {statusVignetteKind && (
            <PackIllustration
              template={template}
              kind={statusVignetteKind}
              label={nextStep}
              className="h-14 w-14 shrink-0 object-contain"
            />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {marketOpen && (
            <button type="button" className="atlas-quiet" onClick={() => onOpenMarket("all")}>
              Открыть магазин
            </button>
          )}
          {((physical && phase === "turn") || phase === "summary") && (
            <button type="button" className="atlas-quiet" onClick={onOpenTrack}>
              Результаты и поле
            </button>
          )}
          {currentBriefing && (
            <button
              type="button"
              className="atlas-quiet text-xs"
              onClick={() => {
                hapticTap();
                onOpenLore();
              }}
            >
              Сводка Дня {gameState.currentDay}
            </button>
          )}
        </div>
      </section>
      {digitalBoard && (
        <DigitalTurnPanel
          snapshot={snapshot}
          team={team}
          isCaptain={isCaptain}
          run={run}
          onToast={onToast}
          onOpenTrack={onOpenTrack}
        />
      )}
      <RoundScreen snapshot={snapshot} team={team} secondsLeft={secondsLeft} run={run} onToast={onToast} />

      <ProposalsInbox
        proposals={snapshot.proposals}
        p2pListings={snapshot.listings}
        team={team}
        template={template}
        marketOpen={marketOpen}
        isCaptain={isCaptain}
        run={run}
      />

      {isFreshFirstLesson ? (
        <section className="space-y-3.5" aria-label="Ангар сборки">
          <div className="overflow-hidden rounded-2xl border border-ln bg-sf2">
            <PackIllustration
              template={template}
              kind="hero"
              sceneKey={currentBriefing?.illustrationKey}
              label={lexicon.objectName}
              className="h-48 w-full object-cover"
            />
          </div>
          <div className="space-y-1">
            <span className="text-xs font-bold text-ac">Ангар сборки</span>
            <h1 className="atlas-h1">Команда «{team.name}»</h1>
          </div>
          <p className="atlas-lead">Здесь будет сборка вашей команды.</p>
          <button
            type="button"
            onClick={() => {
              hapticTap();
              onOpenLore();
            }}
            className="atlas-quiet"
          >
            Задание дня и правила
          </button>
        </section>
      ) : (
        <section className="space-y-3" aria-label="Ангар сборки">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-ac">Ангар сборки · {lexicon.objectName}</span>
              <h1 className="atlas-h1">Сборка модели</h1>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-ln bg-sf px-2.5 py-1.5 text-xs">
              <Flag className="h-3.5 w-3.5 text-ac" />
              <span className="font-semibold text-mu">{template.trackName}:</span>
              <strong className="font-mono font-extrabold tabular-nums text-fg">
                {team.trackPosition}/{template.trackMax}
              </strong>
              <span className="h-1.5 w-10 overflow-hidden rounded-full bg-sf2">
                <span className="block h-full rounded-full bg-ac" style={{ width: `${trackPct}%` }} />
              </span>
            </div>
          </div>

          {!physical && f0 && (
            <details className="rounded-xl border border-ln bg-sf px-3.5 py-2.5 text-sm">
              <summary className="font-bold text-fg">Готовность запаса к маршруту</summary>
              <div className="mt-3 space-y-2.5 text-xs text-mu">
                <div>
                  <div className="flex justify-between font-semibold text-fg">
                    <span>{sectorName(lexicon.sectorALabel)}</span>
                    <span className="tabular-nums">
                      {f0.sectorA.resource} из {f0.sectorA.threshold}
                    </span>
                  </div>
                  <ResourceMeter value={f0.sectorA.resource} threshold={f0.sectorA.threshold} />
                </div>
                <div>
                  <div className="flex justify-between font-semibold text-fg">
                    <span>{sectorName(lexicon.sectorBLabel)}</span>
                    <span className="tabular-nums">
                      {f0.sectorB.resource} из {f0.sectorB.threshold}
                    </span>
                  </div>
                  <ResourceMeter value={f0.sectorB.resource} threshold={f0.sectorB.threshold} />
                </div>
              </div>
            </details>
          )}

          <div ref={stageRef} className="assembly-clean space-y-3">
            <AssemblyStage
              template={template}
              equipped={stageEquipped}
              size="card"
              interactive
              onSlotTap={openSlotDrawer}
              teamName={team.name}
            />

            <div className="slot-list">
              {template.slots.map((slot) => {
                const partId = team.equippedCards[slot.id];
                const part = partId ? cardById.get(partId) : undefined;
                return (
                  <button key={slot.id} type="button" onClick={() => openSlotDrawer(slot.id)}>
                    {part && <PartSticker template={template} card={part} thumbnail />}
                    <span className="min-w-0">
                      <span className="block truncate">{slot.label}</span>
                      <small className="truncate">{part?.name ?? "Выбрать узел"}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportPassport}
              className="atlas-quiet text-xs"
            >
              <Download className="h-3.5 w-3.5 text-ac" />
              <span>{exporting ? "Сохраняем…" : "Сохранить паспорт сборки (PNG)"}</span>
            </button>
          </div>
        </section>
      )}

      <BottomSheet
        open={Boolean(activeSlot)}
        onClose={() => setSelectedSlotId(null)}
        title={activeSlot?.label ?? "Узел сборки"}
      >
        {activeSlot && (
          <div className="space-y-3.5">
            <p className="text-xs text-mu">
              {marketOpen
                ? "Мастерская открыта. Узлы со склада переставляются бесплатно."
                : "Покупки сейчас закрыты, но узлы со склада можно менять."}
            </p>

            <div className="space-y-2">
              {slotCards.map((c) => {
                const isEquipped = currentEquippedInSlot === c.id;
                const inWarehouse = (team.inventory ?? []).includes(c.id);
                const selected = (previewCard?.id ?? "") === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      hapticTap();
                      setPreviewCardId(c.id);
                    }}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border border-ln bg-sf p-2.5 text-left text-sm font-bold text-fg aria-pressed:border-ac aria-pressed:bg-sf2"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <PartSticker template={template} card={c} thumbnail />
                      <span className="truncate">{c.name}</span>
                    </span>
                    <span className="shrink-0 rounded-lg bg-sf2 px-2 py-1 text-xs font-bold tabular-nums text-mu">
                      {isEquipped ? "В слоте" : inWarehouse ? "Склад" : `${c.price} ${lexicon.currencyUnit}`}
                    </span>
                  </button>
                );
              })}
            </div>

            {previewCard && (
              <div className="space-y-3 border-t border-ln pt-3">
                <StatImpactPills stats={template.stats} deltas={previewCard.stats} />

                {template.features.actionTags !== false &&
                  (previewCard.actionBadge || BUILTIN_CARD_TAGS[previewCard.id]?.badgeLabel) && (
                    <p className="rounded-lg bg-sf2 px-2.5 py-1.5 text-xs font-bold text-ac">
                      {previewCard.actionBadge ?? BUILTIN_CARD_TAGS[previewCard.id]?.badgeLabel}
                    </p>
                  )}

                {currentEquippedInSlot === previewCard.id ? (
                  <div className="flex flex-wrap gap-2">
                    {isCaptain && template.features.slotInventory && (
                      <button
                        type="button"
                        onClick={() => {
                          const slotId = activeSlot.id;
                          setSelectedSlotId(null);
                          void run(() => equipFromInventory(slotId, null)).then((ok) => {
                            if (ok) onToast("Деталь снята на склад");
                          });
                        }}
                        className="atlas-quiet flex-1"
                      >
                        Снять на склад
                      </button>
                    )}
                    {isCaptain && template.features.p2pMarket && (
                      <button
                        type="button"
                        disabled={!marketOpen}
                        onClick={() => handleSellFromSlot(previewCard, activeSlot.id)}
                        className="atlas-quiet flex-1 disabled:opacity-45"
                      >
                        <Store className="h-4 w-4 text-ac" />
                        <span>На биржу</span>
                      </button>
                    )}
                  </div>
                ) : (team.inventory ?? []).includes(previewCard.id) ? (
                  isCaptain && (
                    <button
                      type="button"
                      onClick={() => {
                        const slotId = activeSlot.id;
                        const card = previewCard;
                        setSelectedSlotId(null);
                        void run(() => equipFromInventory(slotId, card.id)).then((ok) => {
                          if (ok) onToast(`«${card.name}» установлена со склада`);
                        });
                      }}
                      className="atlas-primary"
                    >
                      Поставить со склада
                    </button>
                  )
                ) : isCaptain ? (
                  <button
                    type="button"
                    disabled={!marketOpen || team.currency < previewCard.price}
                    onClick={() => {
                      const card = previewCard;
                      setSelectedSlotId(null);
                      void run(() => buyCard(card.id)).then((ok) => {
                        if (ok) onCardBought(card);
                      });
                    }}
                    className="atlas-primary"
                  >
                    Купить за {previewCard.price} {lexicon.currencyUnit}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!marketOpen}
                    onClick={() => {
                      const card = previewCard;
                      setSelectedSlotId(null);
                      void run(() => proposeCard(card.id)).then((ok) => {
                        if (ok) onToast("Предложение отправлено капитану");
                      });
                    }}
                    className="atlas-primary"
                  >
                    Предложить команде
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                hapticTap();
                const slotId = activeSlot.id;
                setSelectedSlotId(null);
                onOpenMarket(slotId);
              }}
              className="atlas-quiet w-full"
            >
              <ShoppingBag className="h-4 w-4 text-ac" />
              <span>Открыть весь каталог и биржу</span>
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
