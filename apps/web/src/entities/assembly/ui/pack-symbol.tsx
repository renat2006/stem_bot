import type { GameTemplate } from "@stem/shared";
import { useState } from "react";
import { useArtPack } from "../model/use-art-pack.js";

const CELL_ALIAS_MAP: Record<string, string> = {
  Старт: "start",
  Мастерская: "workshop",
  "Пит-стоп": "pitstop",
  Ускорение: "boost",
  Завал: "rubble",
  Болото: "swamp",
  Апгрейд: "upgrade",
};

export function PackSymbol({
  template,
  kind,
  id,
  fallbackId,
  label,
  size = 32,
}: {
  template: GameTemplate;
  kind: "perk" | "stat" | "cell" | "currency";
  id?: string;
  fallbackId?: string;
  label: string;
  size?: number;
}) {
  const pack = useArtPack(template.artPackId ?? template.eventKey);
  const [failed, setFailed] = useState<string>();
  const resolvedCellKey = id ? (CELL_ALIAS_MAP[id] ?? id) : "";
  const path =
    kind === "currency"
      ? pack?.currency
      : kind === "perk"
        ? pack?.perks[id ?? ""]
        : kind === "stat"
          ? pack?.stats[id ?? ""]
          : (pack?.cells[resolvedCellKey] ?? (fallbackId ? pack?.cells[fallbackId] : undefined));
  const src = path ? `/art/${pack?.id}/${path}` : "";
  if (!src || failed === src) return null;
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt={label}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(src)}
      style={{ width: size, height: size, objectFit: "contain", flexShrink: 0 }}
    />
  );
}
