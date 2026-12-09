import { resolveLexicon } from "@stem/shared";
import { BookOpen, ChevronDown, Crown, Package, Settings, Users } from "lucide-react";
import { useState } from "react";
import type { GameSnapshot, TeamWithStats } from "../../../entities/game/index.js";
import { requestCaptaincy } from "../../../features/purchase/index.js";
import { type RunAction, useTelegram } from "../../../shared/lib/index.js";
import { Coin, formatStatValue, Mark, StatGlyph } from "../../../shared/ui/index.js";

interface TeamStatusBarProps {
  snapshot: GameSnapshot;
  team: TeamWithStats;
  isCaptain: boolean;
  marketOpen: boolean;
  physical: boolean;
  onOpenWarehouse: () => void;
  onOpenRules: () => void;
  onOpenLore: () => void;
  onOpenSettings: () => void;
  onOpenPlayground: () => void;
  onToast: (text: string) => void;
  run: RunAction;
}

export function TeamStatusBar({
  snapshot,
  team,
  isCaptain,
  marketOpen,
  physical,
  onOpenWarehouse,
  onOpenRules,
  onOpenLore,
  onOpenSettings,
  onOpenPlayground,
  onToast,
  run,
}: TeamStatusBarProps) {
  const { hapticTap } = useTelegram();
  const { template, gameState, viewer } = snapshot;
  const lexicon = snapshot.lexicon ?? resolveLexicon(template);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [confirmCapOpen, setConfirmCapOpen] = useState(false);

  const detailedMembers = snapshot.members[team.id] ?? [];
  const memberCount = detailedMembers.length > 0 ? detailedMembers.length : team.members.length;
  const availableCurrency = team.currency - (team.heldCurrency ?? 0);
  const limit = gameState.dailyPurchaseLimit ?? template.dailyPurchaseLimit;
  const inventoryCount = (team.inventory ?? []).length;
  const hasPendingCapRequest = Boolean(
    snapshot.captainRequests?.some((r) => r.fromUserId === viewer.userId && r.status === "pending"),
  );

  return (
    <section
      aria-label="Плашка команды и текущих характеристик"
      className="sticky top-0 z-20 -mx-1 space-y-2 rounded-2xl border border-ln bg-bg/95 p-2.5 shadow-xs backdrop-blur-md"
      style={{ top: "calc(4px + var(--app-safe-top, 0px))" }}
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-expanded={rosterOpen}
          onClick={() => {
            hapticTap();
            setRosterOpen((prev) => !prev);
            setConfirmCapOpen(false);
          }}
          className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-ln bg-sf px-3 py-1.5 text-left transition active:bg-sf2"
        >
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-sm font-extrabold text-fg">{team.name}</span>
              <span
                className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                  isCaptain ? "bg-ac/15 text-ac" : "bg-sf2 text-mu"
                }`}
              >
                {isCaptain ? "капитан" : "участник"}
              </span>
            </span>
            <span className="mt-0.5 flex items-center gap-2 text-[11px] font-semibold text-mu">
              <span className="inline-flex items-center gap-1">
                <Users className="h-3 w-3" />
                {memberCount} чел.
              </span>
              <span>·</span>
              <span>
                День {gameState.currentDay}/{template.totalDays}
              </span>
            </span>
          </span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-mu transition-transform ${rosterOpen ? "rotate-180" : ""}`}
          />
        </button>

        <button
          type="button"
          aria-label="Сюжетная сводка дня"
          onClick={() => {
            hapticTap();
            onOpenLore();
          }}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-ac text-acfg"
        >
          <Mark kind="team" />
        </button>

        {!physical && template.features.offClassPlayground !== false && (
          <button
            type="button"
            aria-label="Тренировка без зачёта"
            onClick={() => {
              hapticTap();
              onOpenPlayground();
            }}
            className="atlas-icon-btn shrink-0"
          >
            <Mark kind="practice" />
          </button>
        )}

        <button
          type="button"
          aria-label="Настройки отображения"
          onClick={() => {
            hapticTap();
            onOpenSettings();
          }}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-ln bg-sf text-fg"
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>

      {rosterOpen && (
        <div className="space-y-2.5 rounded-xl border border-ln bg-sf p-3 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="break-words text-sm font-extrabold text-fg">{team.name}</p>
              <p className="mt-0.5 text-[11px] text-mu">
                Код входа: <span className="font-mono font-bold text-fg">{team.joinCode}</span> ·{" "}
                {template.trackName}:{" "}
                <span className="font-mono font-bold text-fg">
                  {team.trackPosition}/{template.trackMax}
                </span>
              </p>
            </div>
          </div>

          <div className="space-y-1">
            <p className="font-mono text-[10px] font-bold tracking-[0.05em] uppercase text-mu">
              Состав команды ({memberCount})
            </p>
            {detailedMembers.length > 0 ? (
              <div className="space-y-1">
                {detailedMembers.map((m) => (
                  <div
                    key={m.userId}
                    className="flex items-center justify-between gap-2 rounded-lg bg-sf2 px-2.5 py-1.5"
                  >
                    <span className="min-w-0 truncate font-semibold text-fg">
                      {m.displayName}
                      {m.username ? <span className="ml-1 text-mu">@{m.username}</span> : null}
                      {m.userId === viewer.userId ? <span className="ml-1 text-ac">(вы)</span> : null}
                    </span>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        m.role === "captain" ? "bg-ac/15 text-ac" : "bg-sf text-mu"
                      }`}
                    >
                      {m.role === "captain" && <Crown className="h-3 w-3" />}
                      {m.role === "captain" ? "капитан" : "участник"}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-mu">{team.members.join(", ") || "Участники ещё не подключились"}</p>
            )}
          </div>

          {!isCaptain && (
            <div className="border-t border-ln pt-2">
              {hasPendingCapRequest ? (
                <div className="rounded-lg bg-ac/10 px-2.5 py-2 text-xs font-semibold text-fg">
                  Заявка на роль капитана отправлена ведущему и ожидает подтверждения.
                </div>
              ) : !confirmCapOpen ? (
                <button
                  type="button"
                  onClick={() => {
                    hapticTap();
                    setConfirmCapOpen(true);
                  }}
                  className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-ln bg-sf2 px-3 text-xs font-bold text-fg"
                >
                  <Crown className="h-3.5 w-3.5 text-ac" />
                  <span>Стать капитаном (заявка ведущему)</span>
                </button>
              ) : (
                <div className="space-y-2 rounded-xl border border-ac/45 bg-sf2 p-2.5">
                  <p className="text-xs font-semibold text-fg">
                    Отправить ведущему заявку на передачу роли капитана команды «{team.name}»?
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmCapOpen(false);
                        void run(() => requestCaptaincy()).then((ok) => {
                          if (ok) onToast("Заявка на капитанство отправлена ведущему");
                        });
                      }}
                      className="min-h-[44px] rounded-xl bg-ac px-3 text-xs font-bold text-acfg"
                    >
                      Подтвердить
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmCapOpen(false)}
                      className="min-h-[44px] rounded-xl border border-ln bg-sf px-3 text-xs font-bold text-fg"
                    >
                      Отмена
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-3 gap-1">
        {template.stats.map((stat) => {
          const val = team.computedStats.total[stat.id] ?? 0;
          return (
            <div
              key={stat.id}
              className="flex min-w-0 flex-col justify-between rounded-xl border border-ln bg-sf px-1.5 py-1.5 sm:px-2.5"
            >
              <span className="flex min-w-0 items-center gap-1 text-[9.5px] leading-tight font-semibold text-mu sm:text-[11px]">
                <StatGlyph shape={stat.shape} color={stat.color} size={7} />
                <span className="truncate">{stat.label}</span>
              </span>
              <strong className="mt-0.5 font-mono text-sm leading-tight font-bold tabular-nums text-fg">
                {formatStatValue(val)}
              </strong>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 rounded-xl bg-sf2 px-2.5 py-1.5 text-[11px] font-semibold">
        <span className="font-mono tabular-nums text-fg">
          Шаг: <strong className="text-ac">+{team.computedStats.step.total}</strong>
        </span>
        <span className="inline-flex items-center gap-1 font-mono tabular-nums text-fg">
          <strong>{availableCurrency}</strong>
          <Coin size={12} />
          <span className="text-mu">{lexicon.currencyUnit}</span>
        </span>
        <span className="font-mono tabular-nums text-mu">
          Покупки:{" "}
          <strong className="text-fg">
            {team.purchasesToday}/{limit === null ? "∞" : limit}
          </strong>
        </span>
        <span className={marketOpen ? "text-pos" : "text-mu"}>
          {marketOpen ? "Рынок открыт" : "Рынок закрыт"}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => {
            hapticTap();
            onOpenWarehouse();
          }}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-ln bg-sf px-3 text-xs font-bold text-fg transition active:bg-sf2"
        >
          <Package className="h-4 w-4 shrink-0 text-ac" />
          <span>Склад ({inventoryCount})</span>
          {template.features.warehouseDecay && inventoryCount > 0 && (
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-warn"
              title="Включено старение деталей на складе"
            />
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            hapticTap();
            onOpenRules();
          }}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-ln bg-sf px-3 text-xs font-bold text-fg transition active:bg-sf2"
        >
          <BookOpen className="h-4 w-4 shrink-0 text-ac" />
          <span>Правила</span>
        </button>
      </div>
    </section>
  );
}
