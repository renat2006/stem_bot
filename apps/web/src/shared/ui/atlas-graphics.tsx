import {
  computeBoardRingPath,
  type GameTemplate,
  type LastDiceRollEvent,
  resolveBoardTurn,
  type StatDefinition,
  type Team,
} from "@stem/shared";
import {
  Award,
  Check,
  CloudLightning,
  Compass,
  Flag,
  Gauge,
  Layers,
  Package,
  RefreshCw,
  ShieldAlert,
  Sun,
  TriangleAlert,
  Trophy,
  Waves,
  Wrench,
  Zap,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { useMotionEnabled } from "../lib/preferences.js";
import { Dice3D } from "./dice-3d.js";

export function Mark({ kind }: { kind: "team" | "reserve" | "practice" | "route" | "clock" }) {
  const paths = {
    team: "M3 16 10 3h5L8 16Zm8 4 7-13 4 7-4 6Z",
    reserve: "m3 14 8-11h8l-7 8h8L8 22l3-8Z",
    practice: "m3 17 7-13 4 7-5 9Zm12 3 4-8 3 5-2 3Z",
    route: "M2 17h5l6-12h8v4h-5l-6 12H2Z",
    clock: "M8 2h8v3H8Zm4 4a8 8 0 1 1-.01 0Zm-1 3v6h6v-2h-4V9Z",
  };
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d={paths[kind]} />
    </svg>
  );
}

export function sectorName(label: string) {
  return label.split(" · ").at(-1) || label;
}

const CONTOUR_LINES = Array.from({ length: 16 }, (_, row) => {
  const y = row * 14 - 20;
  return `M-20 ${y} C42 ${y + 8} 56 ${y - 84 + row * 3} 117 ${y - 66} S183 ${y + 54 - row * 4} 242 ${y + 10} S302 ${y - 56} 395 ${y - 18}`;
});

export function RouteMap({
  target,
  labels,
  onSelect,
}: {
  target: "A" | "B";
  labels: [string, string];
  onSelect?: (target: "A" | "B") => void;
}) {
  const id = useId();
  return (
    <div className="atlas-route-card">
      <div className="atlas-route-canvas" aria-hidden="true">
        <svg viewBox="0 0 360 124" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <title>Топографическая схема маршрута</title>
          <defs>
            <pattern id={id} width="28" height="28" patternUnits="userSpaceOnUse">
              <path d="M14 12v4m-2-2h4" stroke="#b8c2a6" strokeWidth=".8" />
            </pattern>
          </defs>
          <rect width="360" height="124" fill="#e5ead3" />
          <rect width="360" height="124" fill={`url(#${id})`} />
          <g fill="none" stroke="#b0bc9f" strokeWidth=".85">
            {CONTOUR_LINES.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
          <path
            d="M28 92 C88 92 104 64 166 64 S246 38 332 34"
            stroke="#5d7564"
            fill="none"
            strokeWidth="2.5"
            strokeDasharray="5 5"
          />
          <circle
            cx="96"
            cy="78"
            r={target === "A" ? "15" : "11"}
            fill={target === "A" ? "#1d4d38" : "#fdfcf4"}
            stroke="#1d4d38"
            strokeWidth="2"
          />
          <text
            x="96"
            y="82"
            textAnchor="middle"
            fontSize="12"
            fontWeight="800"
            fill={target === "A" ? "#ffffff" : "#1d4d38"}
          >
            A
          </text>
          <circle
            cx="266"
            cy="44"
            r={target === "B" ? "15" : "11"}
            fill={target === "B" ? "#1d4d38" : "#fdfcf4"}
            stroke="#1d4d38"
            strokeWidth="2"
          />
          <text
            x="266"
            y="48"
            textAnchor="middle"
            fontSize="12"
            fontWeight="800"
            fill={target === "B" ? "#ffffff" : "#1d4d38"}
          >
            B
          </text>
        </svg>
      </div>

      <div className="atlas-route-picks">
        {(["A", "B"] as const).map((v, i) => {
          const active = target === v;
          const title = sectorName(labels[i] ?? v);
          if (!onSelect) {
            return (
              <div key={v} className="atlas-sector-pill" data-active={active}>
                <span className="atlas-sector-letter">{v}</span>
                <span className="min-w-0 flex-1 truncate">{title}</span>
                {active && <span className="atlas-boost-chip">+2</span>}
              </div>
            );
          }
          return (
            <button
              key={v}
              type="button"
              aria-label={`Усилить ${labels[i]}`}
              aria-pressed={active}
              onClick={() => onSelect(v)}
              className="atlas-sector-pill"
            >
              <span className="atlas-sector-letter">{v}</span>
              <span className="min-w-0 flex-1 truncate">{title}</span>
              {active && <span className="atlas-boost-chip">+2</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ResourceMeter({ value, threshold }: { value: number; threshold: number }) {
  const range = Math.max(value, threshold, 1) + 1;
  const pct = Math.min(100, (value / range) * 100);
  const threshPct = Math.min(96, (threshold / range) * 100);
  const passed = value >= threshold;
  return (
    <div className="atlas-meter-track" aria-hidden="true">
      <div className={`atlas-meter-fill ${passed ? "is-pass" : "is-warn"}`} style={{ width: `${pct}%` }} />
      <span className="atlas-meter-tick" style={{ left: `${threshPct}%` }} />
    </div>
  );
}

export function StatImpactPills({
  stats,
  deltas,
  actionBadge,
}: {
  stats: StatDefinition[];
  deltas: Record<string, number>;
  actionBadge?: string;
}) {
  const entries = stats.filter((s) => Boolean(deltas[s.id]));
  if (entries.length === 0 && !actionBadge) {
    return <span className="text-xs font-medium text-mu">Без изменения характеристик</span>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {entries.map((s) => {
        const val = deltas[s.id] ?? 0;
        const pos = val > 0;
        return (
          <span
            key={s.id}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold ${
              pos ? "bg-pos/14 text-pos" : "bg-warn/15 text-warn"
            }`}
          >
            <span>{s.label}</span>
            <span className="tabular-nums">{pos ? `+${val}` : val}</span>
          </span>
        );
      })}
      {actionBadge && (
        <span className="inline-flex items-center rounded-lg border border-ac/30 bg-ac/10 px-2.5 py-1 text-xs font-bold text-ac">
          {actionBadge}
        </span>
      )}
    </div>
  );
}

const STATION_ICONS = [Compass, Gauge, Gauge, Package, Zap] as const;

export function CrewStationsStrip({ readySlots, labels }: { readySlots: number[]; labels?: string[] }) {
  return (
    <ol className="grid list-none grid-cols-5 gap-1.5 p-0" aria-label="Готовность пультов экипажа">
      {[0, 1, 2, 3, 4].map((idx) => {
        const ready = readySlots.includes(idx);
        const StationIcon = STATION_ICONS[idx] ?? Compass;
        return (
          <li
            key={idx}
            title={labels?.[idx] ?? `Пульт ${idx + 1}`}
            className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2 ${
              ready ? "border-ac bg-ac text-acfg" : "border-ln bg-sf2 text-mu"
            }`}
          >
            {ready ? <Check className="h-4 w-4" /> : <StationIcon className="h-4 w-4 opacity-75" />}
            <span className="text-[11px] font-bold tabular-nums">#{idx + 1}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function ForecastCards({
  items,
}: {
  items: Array<{ id: string; label: string; probabilityPercent: number; totalPoints: number }>;
}) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {items.map((item, idx) => {
        const WeatherIcon = idx === 0 ? Sun : CloudLightning;
        return (
          <div key={item.id} className="rounded-2xl border border-ln bg-sf p-3.5">
            <div className="flex items-center justify-between gap-1.5 text-xs font-semibold text-mu">
              <span className="inline-flex items-center gap-1.5">
                <WeatherIcon className="h-3.5 w-3.5 text-ac" />
                <span>{item.probabilityPercent}%</span>
              </span>
              <span className="h-1.5 w-10 overflow-hidden rounded-full bg-sf2">
                <span
                  className="block h-full rounded-full bg-ac"
                  style={{ width: `${item.probabilityPercent}%` }}
                />
              </span>
            </div>
            <strong className="mt-2 block text-3xl font-extrabold tracking-tight tabular-nums text-fg">
              +{item.totalPoints}
            </strong>
            <span className="mt-0.5 block text-xs font-medium leading-snug text-mu">{item.label}</span>
          </div>
        );
      })}
    </div>
  );
}

export function ProbeDiagram({
  available,
  measurements,
  maxProbes = 2,
}: {
  available: boolean[];
  measurements: number;
  maxProbes?: number;
}) {
  return (
    <figure className="probe-diagram">
      <svg viewBox="0 0 300 84" aria-hidden="true">
        <path d="M12 42h22l7-17 8 34 8-25 5 8h36" fill="none" stroke="#dbedac" strokeWidth="3" />
        <circle cx="103" cy="42" r="5" fill="#dbedac" />
        {available.map((active, index) => {
          const y = 12 + index * 20;
          return (
            <g key={y} opacity={active ? 1 : 0.32}>
              <path
                d={`M109 42 C140 42 148 ${y} 166 ${y} H240`}
                fill="none"
                stroke={active ? "#dbedac" : "#c6cfbf"}
                strokeWidth="2"
                strokeDasharray={active ? undefined : "3 4"}
              />
              <circle cx="250" cy={y} r="7" fill={active ? "#dbedac" : "none"} stroke="#dbedac" />
              {!active && <path d={`m246 ${y - 4} 8 8m-8 0 8-8`} stroke="#fff" />}
            </g>
          );
        })}
      </svg>
      <figcaption>
        <span>
          Замеров: {measurements} из {maxProbes}
        </span>
        <strong>Версий в работе: {available.filter(Boolean).length}</strong>
      </figcaption>
    </figure>
  );
}

export function TrainingSketch({ diagnosis = false }: { diagnosis?: boolean }) {
  return (
    <svg className="training-sketch" viewBox="0 0 160 64" aria-hidden="true">
      {diagnosis ? (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="28" y="8" width="96" height="46" rx="8" />
          <path d="M38 37h16l8-15 9 22 9-16 7 9h25" />
          <circle cx="112" cy="18" r="2.5" fill="currentColor" />
        </g>
      ) : (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 50l36-30 28 16 38-24 26 18" opacity=".32" />
          <path d="M24 46h32l18-22h38l20-10" strokeDasharray="4 4" />
          <circle cx="56" cy="46" r="6" fill="currentColor" fillOpacity=".16" />
          <circle cx="112" cy="24" r="6" fill="currentColor" fillOpacity=".16" />
        </g>
      )}
    </svg>
  );
}

export interface SpiralToken {
  id: string;
  name: string;
  monogram?: string;
  position: number;
  highlight?: boolean;
}

const PUCK_PALETTE = [
  "#1d7a58",
  "#c65328",
  "#285fa1",
  "#8b3f96",
  "#b57814",
  "#19797d",
  "#a6334c",
  "#4d7227",
] as const;

function puckColor(index: number, highlight?: boolean): string {
  if (highlight) return "#166c4c";
  return PUCK_PALETTE[index % PUCK_PALETTE.length] ?? "#1d7a58";
}

export function SpiralBoard({
  labels,
  tokens,
  spiral,
}: {
  labels: string[];
  tokens: SpiralToken[];
  spiral: boolean;
}) {
  const size = Math.ceil(Math.sqrt(labels.length));
  const side = spiral ? size : Math.max(2, Math.ceil(labels.length / 4) + 1);
  let x = 0;
  let y = 0;
  let dx = 1;
  let dy = 0;
  const used = new Set<string>();

  return (
    <div className="fieldboard" style={{ gridTemplateColumns: `repeat(${side}, minmax(0, 1fr))` }}>
      {labels.map((label, i) => {
        const style = { gridColumn: x + 1, gridRow: y + 1 };
        used.add(`${x},${y}`);
        if (x + dx < 0 || x + dx >= side || y + dy < 0 || y + dy >= side || used.has(`${x + dx},${y + dy}`)) {
          [dx, dy] = [-dy, dx];
        }
        x += dx;
        y += dy;
        const cellTokens = tokens.filter((t) => t.position === i + 1);
        return (
          <div
            className="fieldcell"
            key={`${style.gridColumn}-${style.gridRow}`}
            data-event={spiral ? undefined : label}
            style={style}
            title={label}
          >
            <b>{i + 1}</b>
            {!spiral && <small>{label}</small>}
            {cellTokens.length > 0 && (
              <span className="fieldtokens">
                {cellTokens.map((t, idx) => (
                  <i
                    role="img"
                    key={t.id}
                    data-alt={idx % 2 === 1 ? "1" : undefined}
                    data-mine={t.highlight ? "1" : undefined}
                    aria-label={t.name}
                  >
                    {t.name[0]}
                  </i>
                ))}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

const SPIRAL_30_POINTS: ReadonlyArray<readonly [number, number]> = [
  [54, 42],
  [114, 34],
  [174, 34],
  [234, 44],
  [288, 70],
  [346, 58],
  [406, 40],
  [466, 40],
  [506, 90],
  [462, 130],
  [404, 140],
  [344, 154],
  [284, 154],
  [224, 132],
  [164, 132],
  [106, 150],
  [66, 192],
  [108, 232],
  [168, 238],
  [228, 234],
  [288, 228],
  [348, 222],
  [408, 220],
  [464, 234],
  [504, 276],
  [460, 314],
  [400, 314],
  [340, 314],
  [280, 314],
  [220, 314],
];

const RING_16_GRID: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [2, 1],
  [3, 1],
  [4, 1],
  [5, 1],
  [5, 2],
  [5, 3],
  [5, 4],
  [5, 5],
  [4, 5],
  [3, 5],
  [2, 5],
  [1, 5],
  [1, 4],
  [1, 3],
  [1, 2],
];

const SPARK_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315] as const;

function CellCategoryGlyph({ cell }: { cell: GameTemplate["boardCells"][number] }) {
  if (cell.type === "start") return <Flag className="tabletop-cell-glyph" aria-hidden="true" />;
  if (cell.type === "resource") return <Wrench className="tabletop-cell-glyph" aria-hidden="true" />;
  if (cell.type === "mutation") {
    return cell.position === 16 || cell.label === "Апгрейд" ? (
      <RefreshCw className="tabletop-cell-glyph" aria-hidden="true" />
    ) : (
      <Layers className="tabletop-cell-glyph" aria-hidden="true" />
    );
  }
  if (cell.losePartMaxStat !== undefined || cell.label === "Болото" || cell.label === "Хищник") {
    return <Waves className="tabletop-cell-glyph" aria-hidden="true" />;
  }
  if (cell.type === "catastrophe" || cell.label === "Завал") {
    return <TriangleAlert className="tabletop-cell-glyph" aria-hidden="true" />;
  }
  return <Zap className="tabletop-cell-glyph" aria-hidden="true" />;
}

function shortCellHint(cell: GameTemplate["boardCells"][number], currencyName: string): string {
  if (cell.type === "start") return "Начало круга";
  if (cell.type === "resource") return `+${cell.rewardCurrency || 5} ${currencyName}`;
  if (cell.type === "mutation") return cell.position === 16 ? "До 2 замен" : "2 карты: 1 себе";
  if (cell.losePartMaxStat !== undefined) return `Откуп ${cell.buyoffCost ?? 5}`;
  if (cell.minStat !== undefined) return `Порог ${cell.minStat}+`;
  return "";
}

function WindingSpiral30({
  tokens,
  finishLabel = "Победитель заезда",
  highlightedTeamId,
}: {
  tokens: SpiralToken[];
  finishLabel?: string;
  highlightedTeamId?: string | null;
}) {
  const pathD = SPIRAL_30_POINTS.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x} ${y}`).join(" ");
  const tokenColorById = useMemo(() => {
    const map = new Map<string, string>();
    tokens.forEach((t, i) => {
      map.set(t.id, puckColor(i, t.highlight));
    });
    return map;
  }, [tokens]);

  const groupedByPos = useMemo(() => {
    const map = new Map<number, SpiralToken[]>();
    for (const t of tokens) {
      const pos = Math.min(30, Math.max(1, t.position));
      const list = map.get(pos) ?? [];
      list.push(t);
      map.set(pos, list);
    }
    return map;
  }, [tokens]);

  return (
    <div className="winding-spiral">
      <svg viewBox="0 0 560 356" role="img" aria-label="Трек Спирали от 1 до 30">
        <title>Спираль заезда (1–30)</title>
        <g fill="none" stroke="var(--ln)" strokeWidth="1" opacity="0.24">
          <path d="M18 86 C140 62 248 118 390 88 S508 60 548 92" />
          <path d="M14 188 C132 162 264 212 412 178 S514 166 548 194" />
          <path d="M22 276 C158 258 286 296 440 268 S518 258 546 280" />
        </g>
        <path
          d={pathD}
          fill="none"
          stroke="color-mix(in oklab, var(--ln) 68%, #0f241b)"
          strokeWidth="11"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.35"
        />
        <path
          d={pathD}
          fill="none"
          stroke="var(--sf)"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.8"
        />
        <path
          d={pathD}
          fill="none"
          stroke="var(--ac)"
          strokeWidth="2.2"
          strokeDasharray="6 6"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.55"
        />
        <line x1="202" y1="314" x2="170" y2="314" stroke="var(--ac)" strokeWidth="3" strokeDasharray="4 4" />
        <g>
          <rect
            x="22"
            y="295"
            width="146"
            height="42"
            rx="12"
            fill="color-mix(in oklab, var(--ac) 30%, #10261c)"
          />
          <rect
            x="22"
            y="291"
            width="146"
            height="42"
            rx="12"
            fill="var(--sf)"
            stroke="var(--ac)"
            strokeWidth="2"
          />
          <text x="95" y="316" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--fg)">
            {finishLabel}
          </text>
        </g>

        {SPIRAL_30_POINTS.map(([cx, cy], idx) => {
          const pos = idx + 1;
          const cellTokens = groupedByPos.get(pos) ?? [];
          const hasMine = cellTokens.some((t) => t.highlight);
          const isOccupied = cellTokens.length > 0;
          const isMilestone = pos === 10 || pos === 20 || pos === 30;
          return (
            <g key={pos}>
              <circle cx={cx} cy={cy + 3} r={pos === 30 ? "20" : "18"} fill="rgba(16, 38, 28, 0.24)" />
              <circle
                cx={cx}
                cy={cy}
                r={pos === 30 ? "20" : "18"}
                fill={
                  hasMine ? "var(--ac)" : pos === 30 ? "#f5e1a4" : isOccupied ? "var(--sf2)" : "var(--sf)"
                }
                stroke={
                  hasMine || isOccupied || pos === 30 ? "var(--ac)" : isMilestone ? "#b57d1e" : "#4c8b67"
                }
                strokeWidth={hasMine || pos === 30 ? "2.8" : isMilestone ? "2.3" : "1.9"}
              />
              <text
                x={cx}
                y={cy + 4.5}
                textAnchor="middle"
                fontSize={pos === 30 ? "13.5" : "12.5"}
                fontWeight="800"
                fill={hasMine ? "var(--acfg)" : pos === 30 ? "#1f3328" : "var(--fg)"}
              >
                {pos}
              </text>
            </g>
          );
        })}

        <g className="spiral-pucks-layer">
          {tokens.map((t) => {
            const clampedPos = Math.min(30, Math.max(1, t.position));
            const coords = SPIRAL_30_POINTS[clampedPos - 1] ?? [54, 42];
            const siblings = groupedByPos.get(clampedPos) ?? [t];
            const tIdx = Math.max(
              0,
              siblings.findIndex((s) => s.id === t.id),
            );
            const dx = (tIdx - (siblings.length - 1) / 2) * 15;
            const tx = coords[0] + dx;
            const ty = coords[1] - 22;
            const fill = tokenColorById.get(t.id) ?? "#1d7a58";
            const isSpotlight = highlightedTeamId === t.id;
            const label = (t.monogram || t.name.slice(0, 2)).slice(0, 2);
            return (
              <g
                key={t.id}
                className={`spiral-puck ${isSpotlight ? "is-spotlight" : ""}`}
                style={{ transform: `translate(${tx}px, ${ty}px)` }}
              >
                {isSpotlight && (
                  <circle r="15" fill="none" stroke="var(--ac)" strokeWidth="2" opacity="0.65" />
                )}
                <circle cy="3" r="11" fill="rgba(11, 26, 19, 0.42)" />
                <circle
                  r="11"
                  fill={fill}
                  stroke={t.highlight ? "#fff6cc" : "#ffffff"}
                  strokeWidth={t.highlight ? "2.2" : "1.6"}
                />
                <path
                  d="M-6 -5 A8 8 0 0 1 6 -5"
                  fill="none"
                  stroke="rgba(255,255,255,0.45)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
                <text y="3.5" textAnchor="middle" fontSize="9" fontWeight="900" fill="#ffffff">
                  {label}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

export function TabletopBoard({
  template,
  boardTokens,
  spiralTokens,
  viewerTeam,
  compact = false,
  volumetric = true,
  lastRoll = null,
  renderCellEmblem,
}: {
  template: GameTemplate;
  boardTokens: SpiralToken[];
  spiralTokens: SpiralToken[];
  viewerTeam?: Team;
  compact?: boolean;
  volumetric?: boolean;
  lastRoll?: LastDiceRollEvent | null;
  renderCellEmblem?: (cell: GameTemplate["boardCells"][number]) => ReactNode;
}) {
  const motionEnabled = useMotionEnabled();
  const cells = template.boardCells;
  const has16Ring = cells.length === 16;
  const initialPos = lastRoll?.toBoardPos ?? viewerTeam?.boardPosition ?? cells[0]?.position ?? 1;
  const [selectedPos, setSelectedPos] = useState<number>(initialPos);

  const seenRollRef = useRef<string | null>(null);
  const [hopStepPos, setHopStepPos] = useState<number | null>(null);
  const [trailPositions, setTrailPositions] = useState<number[]>([]);
  const [landedBurstPos, setLandedBurstPos] = useState<number | null>(null);
  const [animatingTeamId, setAnimatingTeamId] = useState<string | null>(null);

  const tokenColorById = useMemo(() => {
    const map = new Map<string, string>();
    boardTokens.forEach((t, idx) => {
      map.set(t.id, puckColor(idx, t.highlight));
    });
    return map;
  }, [boardTokens]);

  useEffect(() => {
    if (!lastRoll) return;
    if (seenRollRef.current === lastRoll.rollId) return;

    const isFirstMount = seenRollRef.current === null;
    seenRollRef.current = lastRoll.rollId;
    const ageMs = Date.now() - Date.parse(lastRoll.rolledAt);
    const isFresh = !Number.isNaN(ageMs) && ageMs < 14_000;

    if ((isFirstMount && !isFresh) || !motionEnabled) {
      setSelectedPos(lastRoll.toBoardPos);
      setHopStepPos(null);
      setTrailPositions([]);
      setAnimatingTeamId(null);
      return;
    }

    const path = computeBoardRingPath(lastRoll.fromBoardPos, lastRoll.dice, Math.max(1, cells.length));
    setAnimatingTeamId(lastRoll.teamId);
    setHopStepPos(path[0] ?? lastRoll.fromBoardPos);
    setTrailPositions([]);
    setLandedBurstPos(null);

    const timers: number[] = [];
    const diceSpinDelay = 420;
    const hopInterval = 145;

    path.slice(1).forEach((pos, idx) => {
      const t = window.setTimeout(
        () => {
          setHopStepPos(pos);
          setTrailPositions(path.slice(0, idx + 1));
        },
        diceSpinDelay + idx * hopInterval,
      );
      timers.push(t);
    });

    const arrivalTime = diceSpinDelay + Math.max(1, path.length - 1) * hopInterval + 70;
    timers.push(
      window.setTimeout(() => {
        setHopStepPos(null);
        setAnimatingTeamId(null);
        setSelectedPos(lastRoll.toBoardPos);
        setLandedBurstPos(lastRoll.toBoardPos);
      }, arrivalTime),
    );
    timers.push(
      window.setTimeout(() => {
        setLandedBurstPos(null);
        setTrailPositions([]);
      }, arrivalTime + 1500),
    );

    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [lastRoll, cells.length, motionEnabled]);

  const effectiveBoardTokens = useMemo(() => {
    if (!animatingTeamId || hopStepPos === null) return boardTokens;
    return boardTokens.map((t) => (t.id === animatingTeamId ? { ...t, position: hopStepPos } : t));
  }, [boardTokens, animatingTeamId, hopStepPos]);

  const selectedCell = cells.find((c) => c.position === selectedPos) ?? cells[0];

  const liveOutcome =
    viewerTeam && selectedCell && selectedCell.type !== "start" && selectedCell.type !== "mutation"
      ? resolveBoardTurn({
          team: viewerTeam,
          template,
          cellOverride: selectedCell,
        })
      : null;

  const stepLegend = (
    <div className="tabletop-formula">
      {template.stepThresholds.map((th) => {
        const stat = template.stats.find((s) => s.id === th.statId);
        return (
          <span key={`${th.statId}-${th.min}`} className="tabletop-formula-pill">
            <i style={{ background: stat?.color ?? "var(--ac)" }} aria-hidden="true" />
            <span>
              {stat?.label ?? th.statId} {th.min}+
            </span>
            <b>+{th.bonus}</b>
          </span>
        );
      })}
      {template.allStatsStepBonus && (
        <span className="tabletop-formula-pill">
          <span>Все три {template.allStatsStepBonus.min}+</span>
          <b>+{template.allStatsStepBonus.bonus}</b>
        </span>
      )}
      {template.elitePartStepBonus > 0 && (
        <span className="tabletop-formula-pill">
          <Award className="h-3.5 w-3.5 text-warn" />
          <span>Элитная часть</span>
          <b>+{template.elitePartStepBonus}</b>
        </span>
      )}
    </div>
  );

  const spiralVisual =
    template.trackMax === 30 ? (
      <WindingSpiral30 tokens={spiralTokens} highlightedTeamId={lastRoll?.teamId ?? null} />
    ) : (
      <SpiralBoard
        labels={Array.from({ length: template.trackMax }, (_, i) => String(i + 1))}
        tokens={spiralTokens}
        spiral
      />
    );

  const burstIsPositive =
    !lastRoll ||
    lastRoll.cellType === "resource" ||
    lastRoll.cellType === "mutation" ||
    lastRoll.cellType === "start" ||
    lastRoll.passed;

  return (
    <div className={`tabletop-shell ${compact ? "is-compact" : ""} ${volumetric ? "is-volumetric" : ""}`}>
      {lastRoll && (
        <div className="tabletop-spotlight" data-positive={burstIsPositive ? "1" : "0"}>
          <div className="tabletop-spotlight-die">
            <Dice3D
              value={lastRoll.dice}
              rollingKey={lastRoll.rollId}
              size={compact ? "sm" : "md"}
              tone={burstIsPositive ? "emerald" : "gold"}
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="inline-flex h-5 items-center rounded-md px-1.5 text-[11px] font-black text-white"
                style={{ background: tokenColorById.get(lastRoll.teamId) ?? "#1d7a58" }}
              >
                {lastRoll.monogram}
              </span>
              <strong className="truncate text-sm font-extrabold text-fg">{lastRoll.teamName}</strong>
              <span className="rounded-md bg-sf2 px-2 py-0.5 text-[11px] font-extrabold text-fg tabular-nums">
                Выпало {lastRoll.dice} · кл. {lastRoll.fromBoardPos} в {lastRoll.toBoardPos}
              </span>
            </div>
            <p className="mt-0.5 line-clamp-2 text-xs font-medium leading-snug text-mu">{lastRoll.summary}</p>
          </div>
          {lastRoll.toTrackPos !== lastRoll.fromTrackPos && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-ac/30 bg-ac/12 px-2.5 py-1 text-xs font-black text-ac tabular-nums">
              <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                +{Math.max(0, lastRoll.toTrackPos - lastRoll.fromTrackPos)} ({lastRoll.toTrackPos}/
                {template.trackMax})
              </span>
            </span>
          )}
        </div>
      )}

      {has16Ring && (
        <div className="tabletop-plinth" data-volumetric={volumetric && !compact ? "1" : undefined}>
          <section className="tabletop-ring" aria-label="Квадрат событий на 16 клеток">
            {cells.map((cell, idx) => {
              const coords = RING_16_GRID[idx];
              const cellTokens = effectiveBoardTokens.filter((t) => t.position === cell.position);
              const active = selectedCell?.position === cell.position;
              const isTrail = trailPositions.includes(cell.position);
              const isLanded = landedBurstPos === cell.position;
              const isLastTarget = lastRoll?.toBoardPos === cell.position;
              return (
                <button
                  key={cell.position}
                  type="button"
                  aria-pressed={active}
                  data-cell-type={cell.type}
                  data-event={cell.label}
                  data-trail={isTrail ? "1" : undefined}
                  data-landed={isLanded ? "1" : undefined}
                  data-last-target={isLastTarget ? "1" : undefined}
                  onClick={() => setSelectedPos(cell.position)}
                  className="tabletop-cell"
                  style={
                    coords ? { ["--col" as string]: coords[0], ["--row" as string]: coords[1] } : undefined
                  }
                >
                  <span className="tabletop-cell-head">
                    <span className="tabletop-cell-num">
                      <b>{cell.position}</b>
                      <CellCategoryGlyph cell={cell} />
                    </span>
                    {cellTokens.length > 0 && (
                      <span className="fieldtokens">
                        {cellTokens.map((t) => {
                          const isHopping = animatingTeamId === t.id && hopStepPos === cell.position;
                          const label = (t.monogram || t.name.slice(0, 2)).slice(0, 2);
                          return (
                            <i
                              key={t.id}
                              data-mine={t.highlight ? "1" : undefined}
                              data-hopping={isHopping ? "1" : undefined}
                              style={{
                                ["--puck-bg" as string]: tokenColorById.get(t.id) ?? "#1d7a58",
                              }}
                              title={t.name}
                            >
                              {label}
                            </i>
                          );
                        })}
                      </span>
                    )}
                  </span>
                  <strong>{cell.label}</strong>
                  <small>{shortCellHint(cell, template.currencyName)}</small>

                  {isLanded && (
                    <span
                      className="tabletop-burst"
                      data-positive={burstIsPositive ? "1" : "0"}
                      aria-hidden="true"
                    >
                      <span className="tabletop-burst-ring" />
                      {SPARK_ANGLES.map((deg) => (
                        <span
                          key={deg}
                          className="tabletop-burst-spark"
                          style={{ ["--spark-deg" as string]: `${deg}deg` }}
                        />
                      ))}
                    </span>
                  )}
                </button>
              );
            })}

            <div className="tabletop-center">
              {stepLegend}
              {spiralVisual}
            </div>
          </section>
        </div>
      )}

      {!has16Ring && (
        <div className="space-y-3">
          {stepLegend}
          {spiralVisual}
        </div>
      )}

      {selectedCell && (
        <div className="rounded-xl border border-ln bg-sf p-3.5 text-xs">
          <div className="flex items-start gap-3">
            {renderCellEmblem && <div className="shrink-0">{renderCellEmblem(selectedCell)}</div>}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm font-extrabold text-fg">
                  Клетка {selectedCell.position} · {selectedCell.label}
                </strong>
                {selectedCell.buyoffCost &&
                  selectedCell.type !== "resource" &&
                  selectedCell.type !== "mutation" && (
                    <span className="rounded-md bg-sf2 px-2 py-0.5 font-bold text-mu tabular-nums">
                      Откуп: {selectedCell.buyoffCost} {template.currencyName}
                    </span>
                  )}
              </div>
              {selectedCell.description && (
                <p className="mt-1.5 leading-relaxed text-mu">{selectedCell.description}</p>
              )}
              {liveOutcome && (
                <p
                  className={`mt-2 rounded-lg px-2.5 py-1.5 font-bold ${
                    liveOutcome.passed
                      ? "bg-pos/14 text-pos"
                      : liveOutcome.losePartRequired
                        ? "bg-neg/12 text-neg"
                        : "bg-warn/15 text-warn"
                  }`}
                >
                  Сейчас для вашей команды: {liveOutcome.summary}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function CircuitAlertPill({
  label,
  peakLoad,
  capacity,
  heat,
  maxHeat,
  tripped,
}: {
  label: string;
  peakLoad: number;
  capacity: number;
  heat: number;
  maxHeat: number;
  tripped: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
        tripped ? "border-neg/30 bg-neg/10 text-neg" : "border-ln bg-sf2 text-fg"
      }`}
    >
      <span className="inline-flex items-center gap-1.5">
        {tripped ? (
          <ShieldAlert className="h-4 w-4 shrink-0" />
        ) : (
          <Zap className="h-4 w-4 shrink-0 text-ac" />
        )}
        <span>{tripped ? "Защита: перегрузка шины" : label}</span>
      </span>
      <span className="tabular-nums text-mu">
        Ток {peakLoad}/{capacity} · Нагрев {heat}/{maxHeat}
      </span>
    </div>
  );
}
