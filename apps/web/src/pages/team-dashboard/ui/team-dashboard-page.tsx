import { type CardItem, resolveDayEngine, usesPhysicalBoard } from "@stem/shared";
import { Compass, ShoppingBag, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import { PackSymbol } from "../../../entities/assembly/index.js";
import type { GameSnapshot, TeamWithStats } from "../../../entities/game/index.js";
import { undoLastPurchase } from "../../../features/purchase/index.js";
import {
  type RunAction,
  useCountdown,
  useTelegram,
  useTelegramBackButton,
} from "../../../shared/lib/index.js";
import { BottomSheet, SpiralBoard, TabletopBoard, ToastWithUndo } from "../../../shared/ui/index.js";
import { PlayerGuide } from "../../../widgets/player-guide/index.js";
import { SettingsSheet } from "../../../widgets/settings-sheet/index.js";
import { Shop } from "../../../widgets/shop/index.js";
import { buildRulesSections, type HelpKey } from "../lib/rules-sections.js";
import { DigitalTurnPanel } from "./digital-turn-panel.js";
import { HomeScreen } from "./home-screen.js";
import { LoreBriefingSheet } from "./lore-sheet.js";
import { RulesRows } from "./rules-rows.js";
import { RulesScreen } from "./rules-screen.js";
import { TeamStatusBar } from "./team-status-bar.js";
import { type SellModalTarget, WarehouseSheet } from "./warehouse-sheet.js";

type Screen = "home" | "market" | "race";

const TABS: Array<{ id: Screen; label: string; icon: typeof Wrench }> = [
  { id: "home", label: "Команда", icon: Wrench },
  { id: "market", label: "Рынок", icon: ShoppingBag },
  { id: "race", label: "Поле", icon: Compass },
];

const ONBOARDED_KEY = "stem_onboarded";

function initialScreen(): Screen {
  if (typeof window === "undefined") return "home";
  const tab = new URLSearchParams(window.location.search).get("tab");
  if (tab === "market" || tab === "race" || tab === "home") return tab;
  return "home";
}

function readOnboarded(templateId: string) {
  try {
    return localStorage.getItem(`${ONBOARDED_KEY}:${templateId}`) === "1";
  } catch {
    return true;
  }
}

interface TeamDashboardPageProps {
  snapshot: GameSnapshot;
  team: TeamWithStats;
  clockOffsetMs: number;
  settingsOpen: boolean;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  loreOpen: boolean;
  onOpenLore: () => void;
  onCloseLore: () => void;
  onOpenPlayground: () => void;
  run: RunAction;
}

export function TeamDashboardPage({
  snapshot,
  team,
  clockOffsetMs,
  settingsOpen,
  onOpenSettings,
  onCloseSettings,
  loreOpen,
  onOpenLore,
  onCloseLore,
  onOpenPlayground,
  run,
}: TeamDashboardPageProps) {
  const { hapticTap } = useTelegram();
  const { template, gameState, viewer } = snapshot;
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [onboarded, setOnboarded] = useState(() => readOnboarded(template.id));
  const [slotFilter, setSlotFilter] = useState("all");
  const [helpKey, setHelpKey] = useState<HelpKey | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [warehouseOpen, setWarehouseOpen] = useState(false);
  const [sellTarget, setSellTarget] = useState<SellModalTarget | null>(null);
  const [sellPrice, setSellPrice] = useState(4);
  const [toast, setToast] = useState<{ text: string; canUndo?: boolean } | null>(null);

  useEffect(() => {
    setOnboarded(readOnboarded(template.id));
  }, [template.id]);

  const countdown = useCountdown(gameState.phaseEndsAt, clockOffsetMs);
  const secondsLeft = gameState.phaseEndsAt ? countdown : null;
  const marketOpen = gameState.purchasePhaseActive && (secondsLeft === null || secondsLeft > 0);
  const isCaptain = viewer.role === "captain";
  const sections = buildRulesSections(template, gameState, gameState.dailyPurchaseLimit);
  const helpSection = helpKey ? sections.find((s) => s.key === helpKey) : undefined;
  const openAuctionCount = snapshot.auctions.filter((a) => a.status === "open").length;

  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(null), toast.canUndo ? 6000 : 3200);
    return () => clearTimeout(timeout);
  }, [toast]);

  useTelegramBackButton(
    Boolean(rulesOpen || warehouseOpen || sellTarget || helpKey || loreOpen || settingsOpen),
    () => {
      if (rulesOpen) setRulesOpen(false);
      else if (sellTarget) setSellTarget(null);
      else if (warehouseOpen) setWarehouseOpen(false);
      else if (helpKey) setHelpKey(null);
      else if (loreOpen) onCloseLore();
      else if (settingsOpen) onCloseSettings();
    },
  );

  const finishOnboarding = () => {
    try {
      localStorage.setItem(`${ONBOARDED_KEY}:${template.id}`, "1");
    } catch {}
    setOnboarded(true);
  };

  if (!onboarded) {
    return <PlayerGuide template={template} teamName={team.name} onDone={finishOnboarding} />;
  }

  const captain = team.captainUsername || "капитану";
  const onCardBought = (card: CardItem) => {
    setScreen("home");
    setToast({ text: `«${card.name}» в сборке (−${card.price} ${template.currencyName})`, canUndo: true });
  };
  const handleUndo = () => {
    setToast(null);
    void run(async () => {
      const result = await undoLastPurchase();
      setToast({ text: `Покупка отменена, ${template.currencyName} возвращены` });
      return result;
    });
  };

  const physical = usesPhysicalBoard(
    template,
    gameState.roundEngine ?? resolveDayEngine(template, gameState.currentDay),
  );

  const switchScreen = (next: Screen) => {
    hapticTap();
    setScreen(next);
  };

  const mobileLabels: Record<Screen, string> = { home: "Команда", market: "Рынок", race: "Поле" };
  const rankedTeams = [...snapshot.teams].sort((a, b) => b.trackPosition - a.trackPosition);

  const openSellModal = (card: CardItem, fromEquippedSlot?: string) => {
    hapticTap();
    setWarehouseOpen(false);
    setSellTarget({ card, fromEquippedSlot });
    setSellPrice(Math.max(1, card.price));
  };

  return (
    <article className="atlas-player">
      <TeamStatusBar
        snapshot={snapshot}
        team={team}
        isCaptain={isCaptain}
        marketOpen={marketOpen}
        physical={physical}
        onOpenWarehouse={() => setWarehouseOpen(true)}
        onOpenRules={() => setRulesOpen(true)}
        onOpenLore={onOpenLore}
        onOpenSettings={onOpenSettings}
        onOpenPlayground={onOpenPlayground}
        onToast={(text) => setToast({ text })}
        run={run}
      />

      <nav aria-label="Разделы игрока" className="atlas-desktop-tabs">
        {TABS.map((t) => {
          const TabIcon = t.icon;
          const showBadge = t.id === "market" && openAuctionCount > 0 && template.features.auctions;
          return (
            <button
              key={t.id}
              type="button"
              aria-current={screen === t.id ? "page" : undefined}
              onClick={() => switchScreen(t.id)}
            >
              <TabIcon className="h-4 w-4" />
              <span>{t.label}</span>
              {showBadge && <span className="h-2 w-2 rounded-full bg-warn" aria-hidden="true" />}
            </button>
          );
        })}
      </nav>

      {screen === "home" && (
        <HomeScreen
          snapshot={snapshot}
          team={team}
          secondsLeft={secondsLeft}
          marketOpen={marketOpen}
          isCaptain={isCaptain}
          run={run}
          onHelp={setHelpKey}
          onOpenMarket={(slotId) => {
            setSlotFilter(slotId);
            setScreen("market");
          }}
          onOpenWarehouse={() => setWarehouseOpen(true)}
          onOpenSellModal={openSellModal}
          onOpenTrack={() => setScreen("race")}
          onOpenLore={onOpenLore}
          onCardBought={onCardBought}
          onToast={(text) => setToast({ text })}
        />
      )}

      {screen === "market" && (
        <Shop
          team={team}
          template={template}
          currentDay={gameState.currentDay}
          isOpen={marketOpen}
          gameState={gameState}
          p2pListings={snapshot.listings}
          auctions={snapshot.auctions}
          clockOffsetMs={clockOffsetMs}
          slotFilter={slotFilter}
          onChangeSlotFilter={setSlotFilter}
          role={isCaptain ? "captain" : "member"}
          onOpenRules={() => setRulesOpen(true)}
          onCardBought={onCardBought}
          onCardProposed={() => setToast({ text: `Предложение отправлено ${captain}` })}
          onToast={(text) => setToast({ text })}
          run={run}
        />
      )}

      {screen === "race" && (
        <div className="space-y-5">
          {physical && template.features.digitalBoardMode && (
            <DigitalTurnPanel
              snapshot={snapshot}
              team={team}
              isCaptain={isCaptain}
              run={run}
              onToast={(text) => setToast({ text })}
              hideWhenResolved
            />
          )}
          <div className="tablepage">
            {physical && template.boardCells.length === 16 ? (
              <>
                <div>
                  <h2 className="atlas-h2">Квадрат событий</h2>
                  <p className="mt-1 text-sm text-mu">
                    Нажмите на любую клетку 1–16, чтобы увидеть её правило и расчёт для вашей сборки. Внутри —{" "}
                    {template.trackName} до {template.trackMax}.
                  </p>
                </div>
                <TabletopBoard
                  template={template}
                  boardTokens={snapshot.teams.map((t) => ({
                    id: t.id,
                    name: t.name,
                    monogram: t.monogram,
                    position: t.boardPosition,
                    highlight: t.id === team.id,
                  }))}
                  spiralTokens={snapshot.teams.map((t) => ({
                    id: t.id,
                    name: t.name,
                    monogram: t.monogram,
                    position: t.trackPosition,
                    highlight: t.id === team.id,
                  }))}
                  viewerTeam={team}
                  lastRoll={gameState.lastDiceRoll ?? null}
                  renderCellEmblem={(cell) => (
                    <PackSymbol
                      template={template}
                      kind="cell"
                      id={cell.label}
                      fallbackId={cell.type}
                      label={cell.label}
                      size={38}
                    />
                  )}
                />
              </>
            ) : (
              <>
                <h2 className="atlas-h2">{template.trackName}</h2>
                <SpiralBoard
                  labels={Array.from({ length: template.trackMax }, (_, i) => String(i + 1))}
                  tokens={snapshot.teams.map((t) => ({
                    id: t.id,
                    name: t.name,
                    position: t.trackPosition,
                    highlight: t.id === team.id,
                  }))}
                  spiral
                />
              </>
            )}

            <div className="space-y-1.5 pt-1">
              {rankedTeams.map((t, idx) => {
                const names = t.members.filter((n) => n && n.length > 1);
                return (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-sf px-3 py-2 text-xs text-fg"
                  >
                    <div className="min-w-0 flex-1">
                      <strong className="block truncate font-bold">
                        #{idx + 1} {t.name}
                      </strong>
                      {names.length > 0 && (
                        <span className="block truncate text-[11px] font-medium text-mu">
                          {names.join(", ")}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-bold tabular-nums text-ac">
                      {t.trackPosition}/{template.trackMax}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {snapshot.feed.some((entry) => entry.kind === "step") && (
            <section className="space-y-2 rounded-xl border border-ln bg-sf p-4">
              <h2 className="atlas-h2">Последние ходы</h2>
              {snapshot.feed
                .filter((entry) => entry.kind === "step")
                .slice(0, 5)
                .map((entry) => (
                  <p className="text-sm text-mu" key={entry.id}>
                    {snapshot.teams.find((t) => t.id === entry.teamId)?.name} · {entry.text}
                  </p>
                ))}
            </section>
          )}
          <RulesScreen sections={sections} rulesNote={gameState.rulesUpdatedNote} defaultOpen={false} />
        </div>
      )}

      <nav aria-label="Нижняя панель игрока" className="atlas-mobile-dock">
        {TABS.map((t) => {
          const TabIcon = t.icon;
          const showBadge = t.id === "market" && openAuctionCount > 0 && template.features.auctions;
          return (
            <button
              key={t.id}
              type="button"
              aria-current={screen === t.id ? "page" : undefined}
              onClick={() => switchScreen(t.id)}
            >
              <TabIcon className="h-5 w-5" />
              <span>{mobileLabels[t.id]}</span>
              {showBadge && (
                <span className="absolute top-2 right-5 h-2 w-2 rounded-full bg-warn" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </nav>

      <WarehouseSheet
        open={warehouseOpen}
        onClose={() => setWarehouseOpen(false)}
        team={team}
        template={template}
        gameState={gameState}
        isCaptain={isCaptain}
        marketOpen={marketOpen}
        sellTarget={sellTarget}
        sellPrice={sellPrice}
        onChangeSellPrice={setSellPrice}
        onOpenSellModal={openSellModal}
        onCloseSellModal={() => setSellTarget(null)}
        onToast={(text) => setToast({ text })}
        run={run}
      />

      <BottomSheet open={rulesOpen} onClose={() => setRulesOpen(false)} title="Правила игры и клеток">
        <div className="space-y-3.5">
          <RulesScreen sections={sections} rulesNote={gameState.rulesUpdatedNote} />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setRulesOpen(false);
                setOnboarded(false);
              }}
              className="atlas-quiet text-xs"
            >
              Пройти пробный ход и обучение
            </button>
            <button type="button" onClick={() => setRulesOpen(false)} className="atlas-primary">
              Назад
            </button>
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        open={Boolean(helpSection)}
        onClose={() => setHelpKey(null)}
        title={helpSection?.title ?? "Справка"}
      >
        {helpSection && (
          <>
            <span className="text-xs font-bold text-ac">{helpSection.module}</span>
            <h3 className="atlas-h2">{helpSection.title}</h3>
            <RulesRows rows={helpSection.rows} tone="sf" />
            <button type="button" onClick={() => setHelpKey(null)} className="atlas-primary mt-2">
              Понятно
            </button>
          </>
        )}
      </BottomSheet>

      <LoreBriefingSheet
        open={loreOpen}
        onClose={onCloseLore}
        template={template}
        currentDay={gameState.currentDay}
      />

      <SettingsSheet
        open={settingsOpen}
        onClose={onCloseSettings}
        onOpenOnboarding={() => setOnboarded(false)}
      />

      {toast && (
        <ToastWithUndo
          text={toast.text}
          canUndo={toast.canUndo}
          onUndo={toast.canUndo ? handleUndo : undefined}
        />
      )}
    </article>
  );
}
