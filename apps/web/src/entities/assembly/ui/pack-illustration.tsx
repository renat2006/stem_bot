import type { GameTemplate } from "@stem/shared";
import { useId, useState } from "react";
import { useArtPack } from "../model/use-art-pack.js";

export function PackIllustration({
  template,
  kind,
  sceneKey,
  label,
  className,
}: {
  template: GameTemplate;
  kind: "hero" | "story" | "noTeam" | "waiting" | "marketClosed" | "summary";
  sceneKey?: string;
  label: string;
  className?: string;
}) {
  const gridId = useId();
  const pack = useArtPack(template.artPackId ?? template.eventKey);
  const [failed, setFailed] = useState<string>();
  const scenePath =
    sceneKey === "cover-hero"
      ? pack?.covers.hero
      : sceneKey === "cover-story"
        ? pack?.covers.story
        : sceneKey
          ? pack?.scenes?.[sceneKey]
          : undefined;
  const path =
    scenePath ??
    (kind === "hero" ? pack?.covers.hero : kind === "story" ? pack?.covers.story : pack?.emptyStates[kind]);
  const isSceneCover = Boolean(scenePath && sceneKey !== "cover-story");
  const src =
    template.coverId && !scenePath && (kind === "hero" || kind === "story")
      ? `/api/images/${template.coverId}`
      : path
        ? `/art/${pack?.id}/${path}`
        : "";

  if (src && failed !== src) {
    const isCover = isSceneCover || kind === "hero" || kind === "story";
    const isPortraitStory = !isSceneCover && kind === "story";
    return (
      <img
        src={src}
        alt={label}
        width={isPortraitStory ? 1080 : isCover ? 1200 : 512}
        height={isPortraitStory ? 1920 : isCover ? 630 : 512}
        decoding="async"
        loading={kind === "hero" ? "eager" : "lazy"}
        onError={() => setFailed(src)}
        className={
          className ??
          (isPortraitStory
            ? "h-52 w-full rounded-2xl border border-ln object-cover object-center"
            : isCover
              ? "w-full rounded-2xl border border-ln object-cover"
              : "mx-auto h-28 w-28 object-contain")
        }
      />
    );
  }

  if (kind === "hero" || kind === "story") {
    return (
      <div
        role="img"
        aria-label={label}
        className={`relative overflow-hidden ${
          className ?? "h-44 w-full rounded-2xl border border-ln bg-sf2"
        }`}
      >
        <svg
          viewBox="0 0 800 320"
          preserveAspectRatio="xMidYMid slice"
          className="pointer-events-none block h-full w-full opacity-55"
          aria-hidden="true"
        >
          <defs>
            <pattern id={gridId} width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M 32 0 L 0 0 0 32" fill="none" stroke="var(--ln)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="800" height="320" fill={`url(#${gridId})`} />
          <path
            d="M 40 250 Q 220 180 410 220 T 760 120"
            fill="none"
            stroke="var(--ac)"
            strokeWidth="4"
            strokeDasharray="10 8"
          />
          <circle cx="410" cy="220" r="14" fill="var(--sf)" stroke="var(--ac)" strokeWidth="4" />
          <circle cx="760" cy="120" r="18" fill="var(--ac)" />
        </svg>
      </div>
    );
  }

  return null;
}
