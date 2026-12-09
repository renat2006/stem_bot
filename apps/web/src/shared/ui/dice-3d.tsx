import { useEffect, useState } from "react";
import { useMotionEnabled } from "../lib/preferences.js";

const FACE_PATS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [26, 26],
    [50, 50],
    [74, 74],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [26, 26],
    [74, 26],
    [50, 50],
    [26, 74],
    [74, 74],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

const FACE_TARGET_ROTATION: Record<number, readonly [number, number]> = {
  1: [0, 0],
  2: [-90, 0],
  3: [0, -90],
  4: [0, 90],
  5: [90, 0],
  6: [0, 180],
};

export interface Dice3DProps {
  value: number;
  rollingKey?: string | null;
  isRolling?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
  tone?: "light" | "emerald" | "gold";
  className?: string;
}

export function Dice3D({
  value,
  rollingKey,
  isRolling = false,
  size = "md",
  tone = "light",
  className = "",
}: Dice3DProps) {
  const motionEnabled = useMotionEnabled();
  const safeVal = Math.min(6, Math.max(1, Math.round(value || 1)));
  const [spinCount, setSpinCount] = useState(0);
  const [bouncing, setBouncing] = useState(false);

  useEffect(() => {
    if (!rollingKey || !motionEnabled) return;
    setSpinCount((c) => c + 1);
    setBouncing(true);
    const timer = window.setTimeout(() => setBouncing(false), 860);
    return () => window.clearTimeout(timer);
  }, [rollingKey, motionEnabled]);

  const [baseRx, baseRy] = FACE_TARGET_ROTATION[safeVal] ?? [0, 0];
  const extraSpins = motionEnabled ? spinCount : 0;
  const rx = baseRx + extraSpins * 720 + (isRolling && motionEnabled ? 540 : 0);
  const ry = baseRy + extraSpins * 1080 + (isRolling && motionEnabled ? 720 : 0);
  const rz = isRolling && motionEnabled ? 180 : 0;

  const activeBounce = (bouncing || isRolling) && motionEnabled;

  return (
    <div
      className={`dice3d-stage dice3d-${size} dice3d-tone-${tone} ${activeBounce ? "is-bouncing" : ""} ${className}`}
      role="img"
      aria-label={`Кубик: ${safeVal}`}
    >
      <span className="dice3d-shadow" aria-hidden="true" />
      {activeBounce && <span className="dice3d-shockwave" aria-hidden="true" />}
      <div className="dice3d-leap">
        <div className="dice3d-tilt">
          <div
            className="dice3d-cube"
            style={{
              transform: `rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`,
            }}
          >
            {([1, 2, 3, 4, 5, 6] as const).map((face) => {
              const pips = FACE_PATS[face] ?? [];
              return (
                <div key={face} className={`dice3d-face dice3d-face-${face}`} aria-hidden="true">
                  {pips.map(([px, py]) => (
                    <span
                      key={`${face}-${px}-${py}`}
                      className={`dice3d-pip ${face === 1 ? "is-ace" : face === 4 ? "is-four" : ""}`}
                      style={{ left: `${px}%`, top: `${py}%` }}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
