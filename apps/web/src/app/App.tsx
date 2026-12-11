import {
  type GameSnapshot,
  type LiveState,
  ROVER_SPRINT_TEMPLATE,
  resolveLexicon,
  resolveMissionDay,
} from "@stem/shared";
import { isTMA } from "@tma.js/sdk-react";
import { Component, lazy, type ReactNode, Suspense, useCallback, useEffect, useState } from "react";
import { toast as sonnerToast, Toaster } from "sonner";
import { PackIllustration } from "../entities/assembly/index.js";
import { useLiveGame } from "../entities/game/index.js";
import { JoinPage } from "../pages/join/index.js";
import { PlaygroundSheet, TeamDashboardPage } from "../pages/team-dashboard/index.js";
import {
  getDevUser,
  getRawInitData,
  getSurfaceQuery,
  type RunAction,
  syncPreferencesToDom,
  useTelegram,
} from "../shared/lib/index.js";
import { CuBrandMark, sectorName } from "../shared/ui/index.js";
import { DevIdentityBar } from "../widgets/dev-identity/index.js";
import { SettingsSheet } from "../widgets/settings-sheet/index.js";

const AdminConsolePage = lazy(() =>
  import("../pages/admin-console/index.js").then((m) => ({ default: m.AdminConsolePage })),
);
const ProjectorBoardPage = lazy(() =>
  import("../pages/projector-board/index.js").then((m) => ({ default: m.ProjectorBoardPage })),
);
const DesignLabPage = lazy(() =>
  import("../pages/design-lab/index.js").then((m) => ({ default: m.DesignLabPage })),
);
const TeamGuidePage = lazy(() =>
  import("../pages/team-guide/index.js").then((m) => ({ default: m.TeamGuidePage })),
);
const LandingPage = lazy(() => import("../pages/landing/index.js").then((m) => ({ default: m.LandingPage })));

function hasDesignLabQuery(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).has("design");
}

function hasGuideRoute(): boolean {
  if (typeof window === "undefined") return false;
  const path = window.location.pathname.replace(/\/+$/, "");
  if (path === "/guide") return true;
  return new URLSearchParams(window.location.search).get("view") === "guide";
}

function hasPlaygroundQuery(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).has("playground");
}

function hasPublicLandingRoute(): boolean {
  if (typeof window === "undefined") return false;
  const path = window.location.pathname.replace(/\/+$/, "");
  const params = new URLSearchParams(window.location.search);
  if (path === "/about" || params.get("view") === "landing") return true;
  if (path !== "") return false;
  if (isTMA() || getRawInitData() || getDevUser()) return false;
  if (
    params.has("view") ||
    params.has("surface") ||
    params.has("design") ||
    params.has("playground") ||
    params.has("join")
  ) {
    return false;
  }
  return true;
}

function PublicLandingShell() {
  const [playgroundOpen, setPlaygroundOpen] = useState(false);

  useEffect(() => {
    syncPreferencesToDom();
    document.documentElement.setAttribute("data-event", "rovers");
  }, []);

  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-mu">Загрузка спринта ЦУ…</div>}>
      <Toaster position="top-center" richColors />
      <LandingPage onOpenPlayground={() => setPlaygroundOpen(true)} />
      <PlaygroundSheet
        open={playgroundOpen}
        onClose={() => setPlaygroundOpen(false)}
        template={ROVER_SPRINT_TEMPLATE}
        onToast={(msg) => sonnerToast.success(msg)}
      />
    </Suspense>
  );
}

function isGameSnapshot(value: unknown): value is GameSnapshot {
  return (
    typeof value === "object" &&
    value !== null &&
    "version" in value &&
    "gameState" in value &&
    "template" in value &&
    "rulesVersion" in value
  );
}

function isLiveState(value: unknown): value is LiveState {
  return typeof value === "object" && value !== null && "version" in value && "gameState" in value;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  override state: { message: string | null } = { message: null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : "Ошибка интерфейса" };
  }

  override render() {
    if (this.state.message) {
      return (
        <div className="flex min-h-[var(--tg-viewport-stable-height,100dvh)] items-center justify-center p-6">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-ln bg-sf p-6 text-center">
            <h1 className="atlas-h2">Не удалось отобразить экран</h1>
            <p className="text-sm text-mu">{this.state.message}</p>
            <button type="button" onClick={() => window.location.reload()} className="atlas-primary">
              Обновить страницу
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  if (hasGuideRoute()) {
    return (
      <AppErrorBoundary>
        <Suspense fallback={<div className="p-8 text-center text-sm text-mu">Загрузка гайда…</div>}>
          <TeamGuidePage />
        </Suspense>
      </AppErrorBoundary>
    );
  }
  const isDesignLab = hasDesignLabQuery();
  if (isDesignLab) {
    return (
      <Suspense fallback={<div className="p-8 text-center text-sm text-mu">Загрузка концептов…</div>}>
        <DesignLabPage />
      </Suspense>
    );
  }
  if (hasPublicLandingRoute()) {
    return (
      <AppErrorBoundary>
        <PublicLandingShell />
      </AppErrorBoundary>
    );
  }
  return (
    <AppErrorBoundary>
      <LiveApp />
    </AppErrorBoundary>
  );
}

function LiveApp() {
  const surfaceQuery = getSurfaceQuery();
  const { hapticSuccess, hapticError } = useTelegram();
  const { snapshot, clockOffsetMs, error, setError, applyState, applySnapshot, refresh } = useLiveGame(
    surfaceQuery === "projector",
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loreOpen, setLoreOpen] = useState(false);
  const [playgroundOpen, setPlaygroundOpen] = useState(hasPlaygroundQuery);

  const eventKey = snapshot?.template.eventKey ?? "rovers";

  useEffect(() => {
    syncPreferencesToDom();
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-event", eventKey);
  }, [eventKey]);

  const handleOpenSettings = useCallback(() => setSettingsOpen(true), []);
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), []);
  const handleOpenLore = useCallback(() => setLoreOpen(true), []);
  const handleCloseLore = useCallback(() => setLoreOpen(false), []);
  const handleOpenPlayground = useCallback(() => setPlaygroundOpen(true), []);

  if (!snapshot) {
    if (error) {
      if (!isTMA() && surfaceQuery === "player" && !getDevUser()) {
        return <PublicLandingShell />;
      }
      const openProjectorBoard = () => {
        const url = new URL("/", window.location.origin);
        url.searchParams.set("view", "projector");
        window.location.assign(url.toString());
      };
      return (
        <div className="flex min-h-[var(--tg-viewport-stable-height,100dvh)] items-center justify-center p-6">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-ln bg-sf p-6 text-center shadow-sm">
            <div className="mx-auto flex w-fit items-center gap-2 text-sm font-extrabold text-fg">
              <CuBrandMark size={20} />
              <span>Спринты ЦУ</span>
            </div>
            <h1 className="atlas-h2">Откройте кабинет из Telegram</h1>
            <p className="text-sm text-mu">{error}</p>
            <div className="flex flex-col gap-2 pt-1">
              {surfaceQuery !== "projector" && (
                <button type="button" onClick={openProjectorBoard} className="atlas-primary">
                  Открыть табло и поле 16:9
                </button>
              )}
              <a href="/guide" className="atlas-quiet w-full">
                Гайд и правила для команды
              </a>
              <button type="button" onClick={() => window.location.reload()} className="atlas-quiet w-full">
                Повторить
              </button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="flex min-h-[var(--tg-viewport-stable-height,100dvh)] items-center justify-center p-4 text-center text-sm font-medium text-fg">
        Загрузка спринта ЦУ…
      </div>
    );
  }

  if (surfaceQuery === "projector") {
    return (
      <Suspense fallback={<div className="p-8 text-center text-sm text-mu">Загрузка табло…</div>}>
        <ProjectorBoardPage snapshot={snapshot} clockOffsetMs={clockOffsetMs} />
      </Suspense>
    );
  }

  const run: RunAction = async (action) => {
    try {
      setError(null);
      const result = await action();
      if (isGameSnapshot(result)) applySnapshot(result);
      else if (isLiveState(result)) applyState(result);
      hapticSuccess();
      return true;
    } catch (err) {
      hapticError();
      const message = err instanceof Error ? err.message : "Ошибка операции";
      setError(message);
      sonnerToast.error(message);
      void refresh().catch(() => {});
      return false;
    }
  };

  const { viewer, template, gameState } = snapshot;
  const lexicon = snapshot.lexicon ?? resolveLexicon(template);
  const missionDay =
    snapshot.currentMissionDay?.day === gameState.currentDay
      ? snapshot.currentMissionDay
      : resolveMissionDay(template, gameState.currentDay);
  const team = snapshot.teams.find((t) => t.id === viewer.teamId);
  const showAdmin = viewer.isAdmin && (viewer.botSurface === "admin" || surfaceQuery === "admin" || !team);
  const cleanTitle = missionDay.title.replace(/^День \d+\s*[·•-]\s*/, "");

  return (
    <main className="atlas-desk">
      <Toaster position="top-center" richColors />

      {!viewer.isProduction && <DevIdentityBar viewer={viewer} members={snapshot.members} />}

      {error && (
        <div className="mx-auto mb-3 max-w-[1000px] px-4">
          <button
            type="button"
            onClick={() => setError(null)}
            className="w-full rounded-xl border border-neg/30 bg-neg/10 p-3 text-left text-xs font-semibold text-neg"
          >
            {error}
          </button>
        </div>
      )}

      {showAdmin ? (
        <Suspense fallback={<div className="p-6 text-center text-sm text-mu">Загрузка студии…</div>}>
          <AdminConsolePage
            snapshot={snapshot}
            clockOffsetMs={clockOffsetMs}
            run={run}
            onOpenSettings={handleOpenSettings}
          />
          <SettingsSheet open={settingsOpen} onClose={handleCloseSettings} />
        </Suspense>
      ) : (
        <div className="field-spread">
          <aside className="mission-jacket" aria-label="Задача команды">
            <div className="jacket-brand">
              <CuBrandMark size={18} />
              <span>{template.title}</span>
            </div>
            <div className="jacket-heading">
              <span>
                День {gameState.currentDay} из {template.totalDays}
              </span>
              <h2>{cleanTitle}</h2>
            </div>
            <PackIllustration
              template={template}
              kind="story"
              label={lexicon.objectName}
              className="jacket-image"
            />
            <div className="jacket-foot">
              <div className="rounded-xl border border-ln bg-sf p-3">
                <span className="text-[11px] font-bold text-mu">Участок A</span>
                <p className="mt-0.5 text-sm font-bold text-fg">{sectorName(lexicon.sectorALabel)}</p>
              </div>
              <div className="rounded-xl border border-ln bg-sf p-3">
                <span className="text-[11px] font-bold text-mu">Участок B</span>
                <p className="mt-0.5 text-sm font-bold text-fg">{sectorName(lexicon.sectorBLabel)}</p>
              </div>
            </div>
          </aside>

          <div className="atlas-phone">
            {team ? (
              <TeamDashboardPage
                snapshot={snapshot}
                team={team}
                clockOffsetMs={clockOffsetMs}
                settingsOpen={settingsOpen}
                onOpenSettings={handleOpenSettings}
                onCloseSettings={handleCloseSettings}
                loreOpen={loreOpen}
                onOpenLore={handleOpenLore}
                onCloseLore={handleCloseLore}
                onOpenPlayground={handleOpenPlayground}
                run={run}
              />
            ) : (
              <>
                <JoinPage
                  snapshot={snapshot}
                  run={run}
                  onJoined={() => {}}
                  onOpenPlayground={handleOpenPlayground}
                  onOpenSettings={handleOpenSettings}
                />
                <SettingsSheet open={settingsOpen} onClose={handleCloseSettings} />
              </>
            )}
          </div>
        </div>
      )}

      <PlaygroundSheet
        open={playgroundOpen}
        onClose={() => setPlaygroundOpen(false)}
        template={template}
        onToast={(msg) => sonnerToast.success(msg)}
      />
    </main>
  );
}
