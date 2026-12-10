import {
  type CardItem,
  computeEffectiveCardStats,
  type GameState,
  type GameTemplate,
  previewNextWarehouseDecay,
  syncWarehouseItems,
  TeamRoundStateSchema,
  validateP2PPrice,
  type WarehouseItemMeta,
} from "@stem/shared";
import { Clock, Gavel } from "lucide-react";
import { useState } from "react";
import { PartSticker } from "../../../entities/assembly/index.js";
import { StatDeltaList } from "../../../entities/card/index.js";
import type { TeamWithStats } from "../../../entities/game/index.js";
import { createP2PListing, equipFromInventory, startTeamAuction } from "../../../features/purchase/index.js";
import { type RunAction, useTelegram } from "../../../shared/lib/index.js";
import { BottomSheet, Coin } from "../../../shared/ui/index.js";

export interface SellModalTarget {
  card: CardItem;
  fromEquippedSlot?: string;
}

interface WarehouseSheetProps {
  open: boolean;
  onClose: () => void;
  team: TeamWithStats;
  template: GameTemplate;
  gameState: GameState;
  isCaptain: boolean;
  marketOpen: boolean;
  sellTarget: SellModalTarget | null;
  sellPrice: number;
  onChangeSellPrice: (next: number) => void;
  onOpenSellModal: (card: CardItem, fromEquippedSlot?: string) => void;
  onCloseSellModal: () => void;
  onToast: (text: string) => void;
  run: RunAction;
}

export function WarehouseSheet({
  open,
  onClose,
  team,
  template,
  gameState,
  isCaptain,
  marketOpen,
  sellTarget,
  sellPrice,
  onChangeSellPrice,
  onOpenSellModal,
  onCloseSellModal,
  onToast,
  run,
}: WarehouseSheetProps) {
  const { hapticTap } = useTelegram();
  const [sellMode, setSellMode] = useState<"p2p" | "auction">("p2p");
  const cardById = new Map(template.cards.map((c) => [c.id, c]));
  const roundState = TeamRoundStateSchema.parse(team.roundState ?? {});
  const syncedMeta = syncWarehouseItems(
    team.inventory ?? [],
    roundState.warehouseItems,
    gameState.currentDay,
  );
  const entries = (team.inventory ?? [])
    .map((id, idx) => ({
      key: `${id}-${idx}`,
      card: cardById.get(id),
      meta: syncedMeta[idx],
    }))
    .filter((e): e is { key: string; card: CardItem; meta: WarehouseItemMeta } => Boolean(e.card && e.meta));

  const priceCheck = sellTarget
    ? validateP2PPrice(sellTarget.card, sellPrice, template.features, template.currencyName)
    : null;

  return (
    <>
      <BottomSheet open={open} onClose={onClose} title={`Склад команды (${entries.length})`}>
        <div className="space-y-3">
          {!template.features.slotInventory ? (
            <div className="rounded-xl border border-ln bg-sf p-3.5 text-sm text-mu">
              <p className="font-semibold text-fg">Склад отключён в настройках этой смены</p>
              <p className="mt-1 text-xs leading-relaxed">
                При покупке новой детали она сразу устанавливается в свой слот и заменяет прежнюю без хранения
                в запасе.
              </p>
            </div>
          ) : (
            <>
              {template.features.warehouseDecay && (
                <div className="flex items-start gap-2.5 rounded-xl border border-warn/45 bg-warn/10 p-3 text-xs">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-fg">
                      Включено старение деталей на складе (каждые{" "}
                      {template.features.warehouseDecayIntervalDays} дн.)
                    </p>
                    <p className="leading-relaxed text-mu">
                      Детали без установки теряют по 1 ед. характеристики каждые{" "}
                      {template.features.warehouseDecayIntervalDays} дн. Ставьте их в сборку или выставляйте
                      на биржу и аукцион команд.
                    </p>
                  </div>
                </div>
              )}

              {entries.length === 0 ? (
                <p className="rounded-xl border border-dashed border-ln bg-sf p-4 text-sm text-mu">
                  Склад пуст. Снятые или заменённые детали ровера сохраняются здесь бесплатно — их можно в
                  любой момент переставить в сборку, продать на бирже или разыграть на аукционе команд.
                </p>
              ) : (
                entries.map(({ key, card, meta }) => {
                  const effectiveStats = computeEffectiveCardStats(card, meta.statPenalties);
                  const decayPreview = template.features.warehouseDecay
                    ? previewNextWarehouseDecay(card, meta, template)
                    : null;
                  return (
                    <div key={key} className="space-y-2.5 rounded-xl border border-ln bg-sf p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <PartSticker template={template} card={card} thumbnail />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-fg">{card.name}</p>
                            <p className="text-xs text-mu">
                              {template.slots.find((s) => s.id === card.slotId)?.label}
                            </p>
                          </div>
                        </div>
                        {decayPreview && decayPreview.totalPenalty > 0 && (
                          <span className="shrink-0 rounded-md bg-warn/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-warn">
                            износ −{decayPreview.totalPenalty}
                          </span>
                        )}
                      </div>

                      <StatDeltaList stats={template.stats} deltas={effectiveStats} />

                      {decayPreview && (
                        <p className="rounded-lg bg-sf2 px-2.5 py-1.5 text-[11px] text-mu">
                          {decayPreview.targetStatLabel ? (
                            <>
                              Через <strong className="text-fg">{decayPreview.daysUntilDecay} дн.</strong> без
                              дела:{" "}
                              <strong className="text-fg">
                                {decayPreview.targetStatLabel} {decayPreview.fromVal} → {decayPreview.toVal}
                              </strong>
                            </>
                          ) : (
                            "Положительные характеристики уже снижены до минимума (0)."
                          )}
                        </p>
                      )}

                      {isCaptain ? (
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              void run(() => equipFromInventory(card.slotId, card.id)).then((ok) => {
                                if (ok) onToast(`«${card.name}» установлена в сборку`);
                              });
                            }}
                            className="min-h-[42px] flex-1 rounded-xl bg-ac px-3 text-xs font-bold text-acfg"
                          >
                            Поставить в сборку
                          </button>
                          {template.features.p2pMarket && (
                            <button
                              type="button"
                              disabled={!marketOpen}
                              onClick={() => {
                                setSellMode("p2p");
                                onClose();
                                onOpenSellModal(card);
                              }}
                              className="min-h-[42px] rounded-xl border border-ln bg-sf2 px-3 text-xs font-bold text-fg disabled:opacity-45"
                            >
                              На биржу
                            </button>
                          )}
                          {template.features.auctions && (
                            <button
                              type="button"
                              disabled={!marketOpen}
                              onClick={() => {
                                setSellMode("auction");
                                onClose();
                                onOpenSellModal(card);
                              }}
                              className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-ln bg-sf2 px-3 text-xs font-bold text-fg disabled:opacity-45"
                            >
                              <Gavel className="h-3.5 w-3.5 text-warn" />
                              <span>На аукцион</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] text-mu">
                          Устанавливать детали со склада и выставлять на торги может капитан команды.
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>
      </BottomSheet>

      <BottomSheet
        open={Boolean(sellTarget && priceCheck)}
        onClose={onCloseSellModal}
        title={sellMode === "auction" ? "Выставить деталь на аукцион" : "Выставить деталь на биржу"}
      >
        {sellTarget && priceCheck && (
          <div className="space-y-4">
            {template.features.p2pMarket && template.features.auctions && (
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-sf2 p-1">
                <button
                  type="button"
                  onClick={() => setSellMode("p2p")}
                  className={`min-h-[38px] rounded-lg text-xs font-bold ${
                    sellMode === "p2p" ? "bg-sf text-fg shadow-xs" : "text-mu"
                  }`}
                >
                  Фиксированная цена
                </button>
                <button
                  type="button"
                  onClick={() => setSellMode("auction")}
                  className={`min-h-[38px] rounded-lg text-xs font-bold ${
                    sellMode === "auction" ? "bg-sf text-fg shadow-xs" : "text-mu"
                  }`}
                >
                  Живой аукцион (3 мин)
                </button>
              </div>
            )}

            <div>
              <h3 className="atlas-h2">{sellTarget.card.name}</h3>
              <p className="mt-1 text-xs text-mu">
                {sellMode === "auction"
                  ? `Стартовая ставка: от ${priceCheck.minPrice} до ${priceCheck.maxPrice} ${template.currencyName}. Победившая ставка поступит на баланс вашей команды.`
                  : `Ценовой коридор: от ${priceCheck.minPrice} до ${priceCheck.maxPrice} ${template.currencyName}.`}
              </p>
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-ln bg-sf p-4">
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  onChangeSellPrice(Math.max(priceCheck.minPrice, sellPrice - 1));
                }}
                className="flex h-11 w-11 items-center justify-center rounded-xl bg-sf2 text-xl font-bold text-fg"
              >
                −
              </button>
              <div className="flex flex-col items-center">
                <span className="flex items-center gap-2 text-3xl font-extrabold tabular-nums text-fg">
                  {sellPrice}
                  <Coin size={20} />
                </span>
                <span className="mt-1 text-xs text-mu">
                  {sellMode === "auction"
                    ? "стартовая ставка (если ставок нет — деталь вернётся на склад)"
                    : `к зачислению ${priceCheck.sellerReceives} ${template.currencyName}`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  onChangeSellPrice(Math.min(priceCheck.maxPrice, sellPrice + 1));
                }}
                className="flex h-11 w-11 items-center justify-center rounded-xl bg-sf2 text-xl font-bold text-fg"
              >
                +
              </button>
            </div>

            <button
              type="button"
              disabled={!priceCheck.ok}
              onClick={() => {
                const target = sellTarget;
                onCloseSellModal();
                if (sellMode === "auction") {
                  void run(() =>
                    startTeamAuction({
                      cardId: target.card.id,
                      startingPrice: sellPrice,
                      durationMinutes: 3,
                      fromEquippedSlot: target.fromEquippedSlot,
                    }),
                  ).then((ok) => {
                    if (ok) onToast("Аукцион команды открыт на 3 минуты");
                  });
                } else {
                  void run(() =>
                    createP2PListing({
                      cardId: target.card.id,
                      price: sellPrice,
                      fromEquippedSlot: target.fromEquippedSlot,
                    }),
                  ).then((ok) => {
                    if (ok) onToast("Лот опубликован на бирже команд");
                  });
                }
              }}
              className="atlas-primary"
            >
              {sellMode === "auction"
                ? `Открыть аукцион от ${sellPrice} ${template.currencyName}`
                : `Выставить за ${sellPrice} ${template.currencyName}`}
            </button>
          </div>
        )}
      </BottomSheet>
    </>
  );
}
