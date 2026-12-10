import { type GameTemplate, resolveDayEngine, usesPhysicalBoard } from "@stem/shared";
import { ChevronLeft, ChevronRight, Dices, Flag } from "lucide-react";
import { useState } from "react";
import { PackIllustration, PartSticker } from "../../../entities/assembly/index.js";
import { useTelegram } from "../../../shared/lib/index.js";
import { Dice3D, StatImpactPills } from "../../../shared/ui/index.js";
import "./player-guide.css";

export function PlayerGuide({
  template,
  teamName,
  onDone,
}: {
  template: GameTemplate;
  teamName: string;
  onDone: () => void;
}) {
  const { hapticTap, hapticSuccess } = useTelegram();
  const [page, setPage] = useState(0);
  const [choice, setChoice] = useState(0);
  const [demoRoll, setDemoRoll] = useState<number>(4);
  const [demoRollSeq, setDemoRollSeq] = useState<number>(0);

  const samples = template.cards.filter((c) => c.dayAvailable === 1).slice(0, 2);
  const card = samples[choice] ?? template.cards[0];
  const animal = template.objectRig === "creature";
  const physical = usesPhysicalBoard(template, resolveDayEngine(template, 1));
  const digitalBoard = physical && Boolean(template.features.digitalBoardMode);
  const title = [template.title, "Примерьте деталь", "Пробный ход на поле"][page];

  const totalCells = Math.max(1, template.boardCells.length);
  const landedPos = ((1 - 1 + demoRoll) % totalCells) + 1;
  const landedCell = template.boardCells.find((c) => c.position === landedPos) ?? template.boardCells[0];

  return (
    <section className="fieldguide" aria-label="Знакомство с игрой">
      <header>
        <div className="min-w-0">
          <span className="block truncate text-fg">Команда «{teamName}»</span>
        </div>
        <button
          type="button"
          className="guideskip"
          onClick={() => {
            hapticTap();
            onDone();
          }}
        >
          Пропустить
        </button>
      </header>
      <div className="guideplate" key={page}>
        {page === 0 ? (
          <PackIllustration
            template={template}
            kind="hero"
            label={template.objectName}
            className="guidecover"
          />
        ) : page === 1 && card ? (
          <div className="guidestudy">
            <PartSticker card={card} template={template} />
            <strong className="text-sm font-bold text-fg">{card.name}</strong>
          </div>
        ) : physical ? (
          <div className="flex flex-col items-center justify-center gap-2.5 p-4 text-center">
            <Dice3D
              value={demoRoll}
              rollingKey={demoRollSeq > 0 ? `guide-${demoRollSeq}` : null}
              size="lg"
              tone="emerald"
            />
            {landedCell && (
              <div className="rounded-xl border border-ln bg-sf px-3 py-1.5 text-xs">
                <strong className="font-extrabold text-fg">
                  Клетка {landedCell.position} · {landedCell.label}
                </strong>
                {landedCell.description && (
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-mu">{landedCell.description}</p>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="guidefinish">
            <Flag size={28} className="text-ac" />
            <div>
              {[template.trackMax - 2, template.trackMax - 1, template.trackMax].map((n) => (
                <span key={n}>{n}</span>
              ))}
            </div>
            <b className="text-sm font-bold text-fg">{template.trackName}</b>
          </div>
        )}
      </div>
      <div className="guidebody">
        <div
          className="guideprogress"
          role="progressbar"
          aria-label="Знакомство с игрой"
          aria-valuemin={1}
          aria-valuemax={3}
          aria-valuenow={page + 1}
        >
          {["Цель", "Сборка", "Поле"].map((v, i) => (
            <span key={v} data-current={i === page}>
              {v}
            </span>
          ))}
        </div>
        <h1>{title}</h1>
        {page === 0 ? (
          <p>
            Доведите фишку команды до отметки {template.trackMax}. На занятиях наставник начисляет{" "}
            {template.currencyName} за выполненную работу, а в мастерской вы собираете{" "}
            {animal ? "части тела существа" : "узлы командной модели"} (каждая деталь на рынке в 1 экз.).
          </p>
        ) : page === 1 && card ? (
          <>
            <p>
              Выберите модуль и сравните влияние на характеристики. Снятые детали бесплатно хранятся на складе
              команды.
            </p>
            <div className="guidechoices">
              {samples.map((c, i) => (
                <button
                  type="button"
                  key={c.id}
                  aria-pressed={i === choice}
                  onClick={() => {
                    hapticTap();
                    setChoice(i);
                  }}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <div className="mt-3" aria-live="polite">
              <StatImpactPills stats={template.stats} deltas={card.stats} />
            </div>
          </>
        ) : physical ? (
          <div className="space-y-2.5">
            <p>
              {digitalBoard
                ? "Капитан бросает 3D-кубик прямо в боте: фишка шагает по Квадрату событий 1–16, срабатывает правило клетки, а ровер продвигается по Спирали 1–30."
                : "Команда бросает кубик на Квадрате событий 1–16: срабатывает бонус или проверка клетки, а ваш шаг сборки двигает ровер по Спирали 1–30."}
            </p>
            <button
              type="button"
              onClick={() => {
                hapticTap();
                const next = ((demoRoll + Math.floor(Math.random() * 5)) % 6) + 1;
                setDemoRoll(next);
                setDemoRollSeq((s) => s + 1);
              }}
              className="atlas-quiet w-full text-xs"
            >
              <Dices className="h-4 w-4 text-ac" />
              <span>Бросить пробный кубик (тренировка)</span>
            </button>
          </div>
        ) : (
          <p>
            Когда ведущий откроет раунд, на главном экране появится задание вашей команды. После раунда там же
            будут итоги.
          </p>
        )}
        <footer>
          {page > 0 && (
            <button
              type="button"
              aria-label="Назад"
              onClick={() => {
                hapticTap();
                setPage(page - 1);
              }}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          <button
            className="guideprimary"
            type="button"
            onClick={() => {
              if (page === 2) {
                hapticSuccess();
                onDone();
              } else {
                hapticTap();
                setPage(page + 1);
              }
            }}
          >
            <span>{["Посмотреть детали", "Как сделать ход", "К моей команде"][page]}</span>
            <ChevronRight className="h-5 w-5" />
          </button>
        </footer>
      </div>
    </section>
  );
}
