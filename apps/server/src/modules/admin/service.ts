import { randomInt, randomUUID } from "node:crypto";
import {
  advanceWarehouseDecay,
  analyzeGeneratedMarket,
  type BoardCell,
  BoardCellSchema,
  buildRoverBoardCells,
  buildRoverBoardFromSeed,
  type CardItem,
  computeDynamicBoardCellsForDay,
  computeEffectiveMissionStats,
  computeEquippedCircuitLoad,
  type DayScheduleItem,
  DEFAULT_TEMPLATES,
  defaultPowerCircuit,
  evaluateMissionOutcome,
  evaluateOpenMilestones,
  type FeatureFlags,
  type LastDiceRollEvent,
  type LoreBriefing,
  type MarketGenerationInput,
  type QuickFixKind,
  ROVER_FIELD_VARIANTS,
  ROVER_SPRINT_TEMPLATE,
  resolveBoardTurn,
  resolveDayEngine,
  resolveLexicon,
  resolveMissionDay,
  type ShiftPhase,
  type ShiftWizardInput,
  slugifyCardName,
  syncWarehouseItems,
  TeamRoundStateSchema,
  type TemplateLexicon,
  usesPhysicalBoard,
  validateGeneratedMarket,
  validateParetoStrategies,
} from "@stem/shared";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { formatBroadcastHtml } from "../../bot/format.js";
import {
  auctions,
  captainRequests,
  cardStock,
  events,
  ledger,
  marketDrafts,
  marketListings,
  members,
  proposals,
  teams,
} from "../../db/schema.js";
import { DomainError } from "../../shared/errors.js";
import { currentEventId } from "../../shared/route-context.js";
import { type DispatchReport, runtime } from "../../shared/runtime.js";
import { generateLoreWithAi, generateMarketCardsWithAi } from "../ai/service.js";
import { requireTeam } from "../event/access.js";
import {
  type DigitalBoardChoiceInput,
  executeDigitalDiceRoll,
  finishDigitalTurnPhase,
  resolveDigitalBoardChoice,
} from "../event/digital-turn.js";
import { type MutationOptions, mutateEvent } from "../event/mutation.js";
import { newTeamValues, resetEventContent } from "../event/seed.js";
import { normalizeTemplate, toTeam } from "../event/snapshot.js";

export function rewardTeams(
  options: MutationOptions,
  input: { teamIds: string[]; amount: number; reason: string; comment?: string },
) {
  return mutateEvent(options, async (ctx) => {
    const template = normalizeTemplate(ctx.event.template);
    const snap: Array<{ teamId: string; prevCurrency: number }> = [];
    for (const teamId of new Set(input.teamIds)) {
      const team = await requireTeam(ctx.tx, ctx.event.id, teamId);
      snap.push({ teamId: team.id, prevCurrency: team.currency });
      const next = Math.max(0, team.currency + input.amount);
      const diff = next - team.currency;
      await ctx.tx.update(teams).set({ currency: next }).where(eq(teams.id, team.id));
      ctx.log({
        teamId: team.id,
        kind: "reward",
        amount: diff,
        data: { reason: input.reason, comment: input.comment ?? null },
      });
      if (diff !== 0) {
        const sign = diff > 0 ? `+${diff}` : `${diff}`;
        ctx.alert({
          target: "team",
          teamId: team.id,
          text: `${sign} ${template.currencyName}: ${input.reason}${input.comment ? ` (${input.comment})` : ""}`,
          silent: true,
          ctaLabel: "Открыть магазин",
          ctaPath: "/?tab=market",
        });
      }
    }
    await ctx.tx
      .update(events)
      .set({
        roundState: {
          ...(ctx.event.roundState ?? {}),
          lastRewardBatch: snap,
        },
      })
      .where(eq(events.id, ctx.event.id));
    return { teams: input.teamIds.length };
  });
}

export function undoLastRewardBatch(options: MutationOptions) {
  return mutateEvent(options, async (ctx) => {
    const batch = ctx.event.roundState?.lastRewardBatch;
    if (!batch || batch.length === 0) {
      throw new DomainError("Нет последнего группового начисления для отмены", 409);
    }
    for (const item of batch) {
      await ctx.tx
        .update(teams)
        .set({ currency: item.prevCurrency })
        .where(and(eq(teams.eventId, ctx.event.id), eq(teams.id, item.teamId)));
    }
    await ctx.tx
      .update(events)
      .set({
        roundState: {
          ...(ctx.event.roundState ?? {}),
          lastRewardBatch: null,
        },
      })
      .where(eq(events.id, ctx.event.id));
    ctx.log({ kind: "reward-undo", data: { count: batch.length } });
    return { restored: batch.length };
  });
}

export function adjustTrack(
  options: MutationOptions,
  input: { teamId: string; delta: number; reason?: string },
) {
  return mutateEvent(options, async (ctx) => {
    const team = await requireTeam(ctx.tx, ctx.event.id, input.teamId);
    const next = Math.min(ctx.event.template.trackMax, Math.max(1, team.trackPosition + input.delta));
    await ctx.tx.update(teams).set({ trackPosition: next }).where(eq(teams.id, team.id));
    ctx.log({
      teamId: team.id,
      kind: "track",
      amount: next - team.trackPosition,
      data: { reason: input.reason ?? null },
    });
    return { trackPosition: next };
  });
}

export function setPhase(options: MutationOptions, input: { phase: ShiftPhase; minutes?: number | null }) {
  return mutateEvent(options, async (ctx) => {
    const template = normalizeTemplate(ctx.event.template);
    const phaseEndsAt = input.minutes ? new Date(Date.now() + input.minutes * 60_000) : null;
    await ctx.tx
      .update(events)
      .set({ currentPhase: input.phase, phaseEndsAt })
      .where(eq(events.id, ctx.event.id));
    ctx.log({ kind: "phase", data: { phase: input.phase, minutes: input.minutes ?? null } });
    if (input.phase === "market") {
      ctx.alert({
        target: "all-teams",
        text: `Магазин открыт${input.minutes ? ` на ${input.minutes} мин` : ""}. Можно докупить детали для «${template.objectName}».`,
        ctaLabel: "Открыть магазин",
        ctaPath: "/?tab=market",
      });
    }
    return { phase: input.phase, phaseEndsAt: phaseEndsAt?.toISOString() ?? null };
  });
}

export function updateSettings(options: MutationOptions, input: { purchaseLimit: number | null }) {
  return mutateEvent(options, async (ctx) => {
    await ctx.tx
      .update(events)
      .set({ purchaseLimit: input.purchaseLimit })
      .where(eq(events.id, ctx.event.id));
    ctx.log({ kind: "settings", data: { purchaseLimit: input.purchaseLimit } });
    return { purchaseLimit: input.purchaseLimit };
  });
}

export function nextDay(options: MutationOptions, expectedDay?: number) {
  return mutateEvent(options, async (ctx) => {
    const template = normalizeTemplate(ctx.event.template);
    if (expectedDay !== undefined && expectedDay !== ctx.event.currentDay)
      throw new DomainError("День уже сменился. Проверьте текущий этап.", 409);
    const day = ctx.event.currentDay + 1;
    if (day > template.totalDays) throw new DomainError("Это был финальный день смены");

    const teamRows = await ctx.tx.select().from(teams).where(eq(teams.eventId, ctx.event.id));
    for (const row of teamRows) {
      const prev = TeamRoundStateSchema.parse(row.roundState ?? {});
      const decay = advanceWarehouseDecay({
        inventory: row.inventory,
        items: prev.warehouseItems,
        template,
        nextDay: day,
      });
      await ctx.tx
        .update(teams)
        .set({
          purchasesToday: 0,
          roundState: {
            ...prev,
            warehouseItems: decay.items,
            readySlots: [],
            pingedSlots: [],
            usedProbes: [],
            probeObservations: {},
            eliminatedHypotheses: {},
            selectedHypothesisId: null,
            diagnosisSubmitted: false,
            lastRoundPoints: 0,
            transferNote: "",
            digitalTurn: null,
          },
        })
        .where(eq(teams.id, row.id));
      if (decay.decayedCount > 0) {
        const summary = decay.changes.map((c) => `«${c.cardName}» (${c.statLabel} → ${c.toVal})`).join(", ");
        ctx.log({
          teamId: row.id,
          kind: "warehouse-decay",
          data: { day, count: decay.decayedCount, summary },
        });
        ctx.alert({
          target: "team",
          teamId: row.id,
          text: `Склад (день ${day}): детали без установки потеряли 1 ед. характеристики — ${summary}. Установите их в сборку или выставьте на биржу.`,
          silent: true,
          ctaLabel: "Открыть склад",
          ctaPath: "/",
        });
      }
    }

    let nextTemplate = template;
    let baseBoardCells = ctx.event.roundState?.baseBoardCells
      ? ctx.event.roundState.baseBoardCells.map((c) => BoardCellSchema.parse(c))
      : null;
    let dynamicThresholdNote: string | null = null;

    if (
      template.features.dynamicCellThresholds &&
      usesPhysicalBoard(template, resolveDayEngine(template, day))
    ) {
      if (!baseBoardCells || baseBoardCells.length !== template.boardCells.length) {
        baseBoardCells = template.boardCells;
      }
      const updatedTeamRows = await ctx.tx.select().from(teams).where(eq(teams.eventId, ctx.event.id));
      const computedTeams = updatedTeamRows.map((row) => toTeam(row, [], template, false));
      const dynamic = computeDynamicBoardCellsForDay({
        baseCells: baseBoardCells,
        teams: computedTeams,
        template,
        day,
      });
      nextTemplate = { ...template, boardCells: dynamic.cells };
      dynamicThresholdNote = dynamic.summary;
    } else if (baseBoardCells && baseBoardCells.length === template.boardCells.length) {
      nextTemplate = { ...template, boardCells: baseBoardCells };
    }

    await ctx.tx
      .update(events)
      .set({
        currentDay: day,
        currentPhase: "scoring",
        phaseEndsAt: null,
        template: nextTemplate,
        ...(nextTemplate !== template ? { rulesVersion: ctx.event.rulesVersion + 1 } : {}),
        roundState: {
          mode: "idle",
          secretConditionId: null,
          revealedConditionId: null,
          blindEndsAt: null,
          lastRewardBatch: null,
          lastDiceRoll: null,
          baseBoardCells: baseBoardCells ?? undefined,
          dynamicThresholdNote,
        },
      })
      .where(eq(events.id, ctx.event.id));
    if (nextTemplate !== template) ctx.rulesChanged();
    ctx.log({ kind: "day", data: { day } });

    const briefing = nextTemplate.dayBriefings.find((b) => b.day === day);
    if (nextTemplate.features.storyBriefings && briefing) {
      ctx.alert({
        target: "all-teams",
        text: `${briefing.title}\n\n${briefing.story}${briefing.challengeTitle ? `\n\nОриентир дня: ${briefing.challengeTitle}` : ""}`,
        silent: true,
        ctaLabel: "Открыть кабинет",
        ctaPath: "/",
      });
    }
    return { day };
  });
}

export function applyTurn(
  options: MutationOptions,
  input?: { expectedDay?: number; buyoffTeamIds?: string[]; boardPositions?: Record<string, number> },
) {
  return mutateEvent(options, async (ctx) => {
    const day = ctx.event.currentDay;
    if (input?.expectedDay !== undefined && input.expectedDay !== day)
      throw new DomainError("День уже сменился. Проверьте текущий этап.", 409);

    const template = normalizeTemplate(ctx.event.template);
    const physical = usesPhysicalBoard(template, resolveDayEngine(template, day));
    const hasManualBoardPositions = Boolean(
      input?.boardPositions && Object.keys(input.boardPositions).length > 0,
    );

    if (physical && template.features.digitalBoardMode && !hasManualBoardPositions) {
      if (ctx.event.currentPhase === "summary") {
        return { teams: 0 };
      }
      if (ctx.event.currentPhase !== "turn") {
        throw new DomainError("Сначала закройте магазин и откройте ход на поле", 409);
      }
      return finishDigitalTurnPhase(ctx);
    }

    const [shiftStart] = await ctx.tx
      .select({ version: ledger.version })
      .from(ledger)
      .where(and(eq(ledger.eventId, ctx.event.id), inArray(ledger.kind, ["shift-created", "reset"])))
      .orderBy(desc(ledger.id))
      .limit(1);
    const [done] = await ctx.tx
      .select({ id: ledger.id })
      .from(ledger)
      .where(
        and(
          eq(ledger.eventId, ctx.event.id),
          eq(ledger.kind, "step"),
          gt(ledger.version, shiftStart?.version ?? 0),
          sql`${ledger.data}->>'day' = ${String(day)}`,
        ),
      )
      .limit(1);
    if (done) {
      if (ctx.event.currentPhase === "turn") {
        await ctx.tx
          .update(events)
          .set({ currentPhase: "summary", phaseEndsAt: null })
          .where(eq(events.id, ctx.event.id));
        ctx.log({ kind: "phase", data: { phase: "summary" } });
      }
      return { teams: 0 };
    }

    const rows = await ctx.tx.select().from(teams).where(eq(teams.eventId, ctx.event.id));
    const leaderPos = rows.reduce((max, r) => Math.max(max, r.trackPosition), 1);
    if (physical && ctx.event.currentPhase !== "turn")
      throw new DomainError("Сначала закройте магазин и откройте ход на поле", 409);
    if (physical && rows.length === 0) throw new DomainError("Добавьте команды перед ходом", 409);
    const buyoffSet = new Set(input?.buyoffTeamIds ?? []);
    let latestRoll: LastDiceRollEvent | null = ctx.event.roundState?.lastDiceRoll ?? null;

    for (const row of rows) {
      const cell = physical
        ? template.boardCells.find((c) => c.position === input?.boardPositions?.[row.id])
        : undefined;
      if (physical && !cell) throw new DomainError(`Укажите клетку команды «${row.name}»`, 400);
      const team = toTeam(row, [], template, false);
      const outcome = resolveBoardTurn({
        team,
        cellOverride: cell?.type === "mutation" ? { ...cell, type: "start" } : cell,
        template,
        leaderTrackPosition: leaderPos,
        useBuyoff: buyoffSet.has(row.id) || (!physical && template.features.allowBuyoff),
      });

      await ctx.tx
        .update(teams)
        .set({
          boardPosition: cell?.position ?? row.boardPosition,
          trackPosition: outcome.nextTrackPosition,
          currency: outcome.nextCurrency,
        })
        .where(eq(teams.id, row.id));

      if (cell) {
        const totalCells = Math.max(1, template.boardCells.length);
        const inferredSteps = (cell.position - row.boardPosition + totalCells) % totalCells || 1;
        latestRoll = {
          rollId: `roll-${randomUUID()}`,
          day,
          teamId: row.id,
          teamName: row.name,
          monogram: row.monogram,
          dice: Math.min(6, Math.max(1, inferredSteps)),
          fromBoardPos: row.boardPosition,
          toBoardPos: cell.position,
          fromTrackPos: row.trackPosition,
          toTrackPos: outcome.nextTrackPosition,
          cellLabel: cell.label,
          cellType: cell.type,
          currencyDelta: outcome.currencyDelta,
          passed: outcome.passed,
          status: "resolved",
          summary: `${cell.label} (кл. ${cell.position}): Спираль ${row.trackPosition} → ${outcome.nextTrackPosition}`,
          rolledAt: new Date().toISOString(),
        };
      }

      ctx.log({
        teamId: row.id,
        kind: "step",
        amount: outcome.nextTrackPosition - row.trackPosition,
        data: {
          day,
          from: row.trackPosition,
          to: outcome.nextTrackPosition,
          currencyDelta: outcome.currencyDelta,
          boardCell: cell?.label,
          losePartRequired: outcome.losePartRequired,
          summary: cell
            ? `${cell.label}: клетка ${cell.position}. Спираль: ${row.trackPosition} → ${outcome.nextTrackPosition}. ${
                cell.type === "mutation"
                  ? (cell.description ?? "Ведущий разыгрывает карточки обмена за столом.")
                  : outcome.summary
              }`
            : outcome.summary,
        },
      });
      ctx.alert({
        target: "team",
        teamId: row.id,
        text: `Итог дня ${day}: ${
          cell?.type === "mutation"
            ? `${cell.label} (кл. ${cell.position}) · Спираль: ${outcome.nextTrackPosition}. ${cell.description ?? ""}`
            : outcome.summary
        }`,
        silent: true,
        ctaLabel: "Посмотреть поле",
        ctaPath: "/?tab=race",
      });
    }
    await ctx.tx
      .update(events)
      .set({
        currentPhase: "summary",
        phaseEndsAt: null,
        roundState: {
          ...(ctx.event.roundState ?? {}),
          lastDiceRoll: latestRoll,
        },
      })
      .where(eq(events.id, ctx.event.id));
    ctx.log({ kind: "phase", data: { phase: "summary" } });
    return { teams: rows.length };
  });
}

export function updateFeatures(options: MutationOptions, patch: Partial<FeatureFlags>) {
  return mutateEvent(options, async (ctx) => {
    const current = normalizeTemplate(ctx.event.template);
    const nextFeatures: FeatureFlags = { ...current.features, ...patch };
    let nextBoardCells: BoardCell[] = current.boardCells;
    let baseBoardCells = ctx.event.roundState?.baseBoardCells
      ? ctx.event.roundState.baseBoardCells.map((c) => BoardCellSchema.parse(c))
      : null;
    let dynamicThresholdNote = ctx.event.roundState?.dynamicThresholdNote ?? null;

    if (patch.dynamicCellThresholds !== undefined) {
      if (nextFeatures.dynamicCellThresholds) {
        if (!baseBoardCells || baseBoardCells.length !== current.boardCells.length) {
          baseBoardCells = current.boardCells;
        }
        const teamRows = await ctx.tx.select().from(teams).where(eq(teams.eventId, ctx.event.id));
        const computedTeams = teamRows.map((r) => toTeam(r, [], current, false));
        const dynamic = computeDynamicBoardCellsForDay({
          baseCells: baseBoardCells,
          teams: computedTeams,
          template: current,
          day: ctx.event.currentDay,
        });
        nextBoardCells = dynamic.cells;
        dynamicThresholdNote = dynamic.summary;
      } else {
        if (baseBoardCells && baseBoardCells.length === current.boardCells.length) {
          nextBoardCells = baseBoardCells;
        }
        dynamicThresholdNote = null;
      }
    }

    const nextTemplate = { ...current, features: nextFeatures, boardCells: nextBoardCells };
    const rulesVersion = ctx.event.rulesVersion + 1;
    await ctx.tx
      .update(events)
      .set({
        template: nextTemplate,
        rulesVersion,
        rulesNote: `Обновлены механики смены (v${rulesVersion})`,
        roundState: {
          ...(ctx.event.roundState ?? {}),
          baseBoardCells: baseBoardCells ?? undefined,
          dynamicThresholdNote,
        },
      })
      .where(eq(events.id, ctx.event.id));
    ctx.rulesChanged();
    ctx.log({ kind: "features-updated", data: patch as Record<string, unknown> });
    return { features: nextFeatures };
  });
}

export function upsertCard(
  options: MutationOptions,
  input: Omit<CardItem, "id"> & { id?: string; stockLeft?: number },
) {
  return mutateEvent(options, async (ctx) => {
    const current = normalizeTemplate(ctx.event.template);
    const slotExists = current.slots.some((s) => s.id === input.slotId);
    if (!slotExists) throw new DomainError("Выбранная категория узла не существует", 400);

    const cardId =
      input.id && input.id.trim().length > 0
        ? input.id.trim()
        : slugifyCardName(input.name, current.cards.length);

    const previous = current.cards.find((card) => card.id === cardId);
    if (!input.id && previous) throw new DomainError("Деталь с таким названием уже есть", 409);
    const card: CardItem = {
      ...previous,
      imageId: input.imageId ?? previous?.imageId,
      flavor: input.flavor,
      effectScope: input.effectScope,
      id: cardId,
      name: input.name.trim(),
      slotId: input.slotId,
      rarity: input.rarity,
      tier: input.tier,
      price: input.price,
      dayAvailable: Math.min(current.totalDays, Math.max(1, input.dayAvailable)),
      stats: input.stats,
      trackBonus: input.trackBonus,
      stock: input.stock,
    };

    const existingIdx = current.cards.findIndex((c) => c.id === card.id);
    const nextCards =
      existingIdx >= 0
        ? current.cards.map((c, idx) => (idx === existingIdx ? card : c))
        : [...current.cards, card];

    const rulesVersion = ctx.event.rulesVersion + 1;
    await ctx.tx
      .update(events)
      .set({
        template: { ...current, cards: nextCards },
        rulesVersion,
        rulesNote: `Обновлена деталь «${card.name}»`,
      })
      .where(eq(events.id, ctx.event.id));

    const targetStockLeft = Math.max(0, input.stockLeft ?? card.stock);
    const [existingStock] = await ctx.tx
      .select()
      .from(cardStock)
      .where(and(eq(cardStock.eventId, ctx.event.id), eq(cardStock.cardId, card.id)));
    if (existingStock) {
      await ctx.tx
        .update(cardStock)
        .set({
          left: targetStockLeft,
          ...(targetStockLeft > 0 ? { soldToTeamId: null } : {}),
        })
        .where(and(eq(cardStock.eventId, ctx.event.id), eq(cardStock.cardId, card.id)));
    } else {
      await ctx.tx
        .insert(cardStock)
        .values({ eventId: ctx.event.id, cardId: card.id, left: targetStockLeft });
    }

    ctx.rulesChanged();
    ctx.log({ kind: "card-upserted", data: { cardId: card.id, cardName: card.name } });
    return { cardId: card.id };
  });
}

export function deleteCard(options: MutationOptions, cardId: string) {
  return mutateEvent(options, async (ctx) => {
    const template = normalizeTemplate(ctx.event.template);
    if (!template.cards.some((card) => card.id === cardId)) throw new DomainError("Деталь уже удалена", 404);
    const holds = await ctx.tx.select().from(teams).where(eq(teams.eventId, ctx.event.id));
    const linked = await Promise.all(
      [auctions, marketListings, proposals].map((table) =>
        ctx.tx
          .select({ id: table.id })
          .from(table)
          .where(and(eq(table.eventId, ctx.event.id), eq(table.cardId, cardId)))
          .limit(1),
      ),
    );
    if (
      holds.some(
        (team) => Object.values(team.equipped).includes(cardId) || team.inventory.includes(cardId),
      ) ||
      linked.some((rows) => rows.length)
    )
      throw new DomainError("Деталь участвует в игре. Чтобы остановить продажи, поставьте остаток 0.", 409);
    await ctx.tx
      .update(events)
      .set({
        template: { ...template, cards: template.cards.filter((card) => card.id !== cardId) },
        rulesVersion: ctx.event.rulesVersion + 1,
      })
      .where(eq(events.id, ctx.event.id));
    await ctx.tx
      .delete(cardStock)
      .where(and(eq(cardStock.eventId, ctx.event.id), eq(cardStock.cardId, cardId)));
    ctx.rulesChanged();
    ctx.log({ kind: "card-removed", data: { cardId } });
    return { cardId };
  });
}

export function applyQuickFix(options: MutationOptions, fix: QuickFixKind) {
  return mutateEvent(options, async (ctx) => {
    const template = normalizeTemplate(ctx.event.template);

    if (fix.type === "grant_all") {
      const allTeams = await ctx.tx.select().from(teams).where(eq(teams.eventId, ctx.event.id));
      for (const team of allTeams) {
        const next = Math.max(0, team.currency + fix.amount);
        await ctx.tx.update(teams).set({ currency: next }).where(eq(teams.id, team.id));
        ctx.log({ teamId: team.id, kind: "reward", amount: fix.amount, data: { reason: fix.reason } });
      }
      ctx.alert({
        target: "all-teams",
        text: `${template.currencyIcon} +${fix.amount} ${template.currencyName} всем командам: ${fix.reason}`,
      });
      return { applied: fix.type };
    }

    if (fix.type === "restock_slot") {
      const slotCards = template.cards.filter(
        (c) => c.slotId === fix.slotId && c.dayAvailable <= ctx.event.currentDay,
      );
      for (const card of slotCards) {
        const [st] = await ctx.tx
          .select()
          .from(cardStock)
          .where(and(eq(cardStock.eventId, ctx.event.id), eq(cardStock.cardId, card.id)));
        if (st) {
          const nextLeft = st.left + fix.amount;
          await ctx.tx
            .update(cardStock)
            .set({
              left: nextLeft,
              ...(nextLeft > 0 ? { soldToTeamId: null } : {}),
            })
            .where(and(eq(cardStock.eventId, ctx.event.id), eq(cardStock.cardId, card.id)));
        }
      }
      ctx.log({ kind: "quick-fix", data: { note: `пополнен запас категории` } });
      return { applied: fix.type };
    }

    let nextTemplate = template;
    let note = "корректировка баланса";

    if (fix.type === "bump_card_price") {
      nextTemplate = {
        ...template,
        cards: template.cards.map((c) =>
          c.id === fix.cardId ? { ...c, price: Math.max(1, c.price + fix.delta) } : c,
        ),
      };
      note = "скорректирована цена детали";
    } else if (fix.type === "discount_rarity") {
      nextTemplate = {
        ...template,
        cards: template.cards.map((c) =>
          c.rarity === fix.rarity ? { ...c, price: Math.max(1, c.price + fix.delta) } : c,
        ),
      };
      note = "обновлены цены по редкости";
    } else if (fix.type === "enable_feature") {
      nextTemplate = {
        ...template,
        features: { ...template.features, [fix.feature]: true },
      };
      note = "включена механика поддержки";
    } else if (fix.type === "tighten_p2p_corridor") {
      nextTemplate = {
        ...template,
        features: {
          ...template.features,
          p2pMinPriceRatio: 0.75,
          p2pMaxPriceRatio: 2.0,
          p2pFeePercent: 10,
        },
      };
      note = "ужесточён коридор цен на бирже";
    }

    const rulesVersion = ctx.event.rulesVersion + 1;
    await ctx.tx
      .update(events)
      .set({ template: nextTemplate, rulesVersion, rulesNote: note })
      .where(eq(events.id, ctx.event.id));
    ctx.rulesChanged();
    ctx.log({ kind: "quick-fix", data: { note } });
    return { applied: fix.type };
  });
}

export function saveDayBriefing(
  options: MutationOptions,
  input: { briefing: LoreBriefing; broadcast: boolean },
) {
  return mutateEvent(options, async (ctx) => {
    const template = normalizeTemplate(ctx.event.template);
    const others = template.dayBriefings.filter((b) => b.day !== input.briefing.day);
    const nextBriefings = [...others, input.briefing].sort((a, b) => a.day - b.day);
    const rulesVersion = ctx.event.rulesVersion + 1;
    await ctx.tx
      .update(events)
      .set({
        template: { ...template, dayBriefings: nextBriefings },
        rulesVersion,
        rulesNote: `Обновлена легенда дня ${input.briefing.day}`,
      })
      .where(eq(events.id, ctx.event.id));
    ctx.rulesChanged();
    ctx.log({ kind: "lore-push", data: { day: input.briefing.day, title: input.briefing.title } });
    if (input.broadcast) {
      ctx.alert({
        target: "all-teams",
        text: `📡 ${input.briefing.title}\n\n${input.briefing.story}`,
      });
    }
    return { day: input.briefing.day };
  });
}

export function startAuction(
  options: MutationOptions,
  input: { cardId: string; startingPrice: number; durationMinutes: number },
) {
  return mutateEvent(options, async (ctx) => {
    const template = normalizeTemplate(ctx.event.template);
    if (!template.features.auctions) {
      throw new DomainError("Включите рубильник аукционов перед запуском торгов", 403);
    }
    const card = template.cards.find((c) => c.id === input.cardId);
    if (!card) throw new DomainError("Деталь для аукциона не найдена", 404);

    const id = `auc-${randomUUID()}`;
    const endsAt = new Date(Date.now() + input.durationMinutes * 60_000);
    await ctx.tx.insert(auctions).values({
      id,
      eventId: ctx.event.id,
      cardId: card.id,
      startingPrice: input.startingPrice,
      currentBid: 0,
      leaderTeamId: null,
      bidCount: 0,
      endsAt,
      status: "open",
    });
    ctx.log({
      kind: "auction-start",
      data: { auctionId: id, cardId: card.id, startingPrice: input.startingPrice },
    });
    ctx.alert({
      target: "all-teams",
      text: `Открыт аукцион за деталь «${card.name}» · старт от ${input.startingPrice} ${template.currencyName} (${input.durationMinutes} мин).`,
      ctaLabel: "К аукциону",
      ctaPath: "/?tab=market",
    });
    return { auctionId: id };
  });
}

export function closeAuctionNow(options: MutationOptions, auctionId: string) {
  return mutateEvent(options, async (ctx) => {
    const template = normalizeTemplate(ctx.event.template);
    const [lot] = await ctx.tx
      .select()
      .from(auctions)
      .where(and(eq(auctions.id, auctionId), eq(auctions.eventId, ctx.event.id)));
    if (lot?.status !== "open") throw new DomainError("Аукцион уже завершён", 409);

    await ctx.tx
      .update(auctions)
      .set({ status: "settled", endsAt: new Date() })
      .where(eq(auctions.id, lot.id));
    if (lot.leaderTeamId) {
      const [winner] = await ctx.tx.select().from(teams).where(eq(teams.id, lot.leaderTeamId));
      if (winner) {
        const card = template.cards.find((c) => c.id === lot.cardId);
        const slotEmpty = card ? !winner.equipped[card.slotId] : false;
        const nextEquipped =
          card && slotEmpty ? { ...winner.equipped, [card.slotId]: card.id } : winner.equipped;
        const nextInventory = card && slotEmpty ? winner.inventory : [...winner.inventory, lot.cardId];
        const prevRound = TeamRoundStateSchema.parse(winner.roundState ?? {});
        const syncedWarehouse = syncWarehouseItems(
          winner.inventory,
          prevRound.warehouseItems,
          ctx.event.currentDay,
        );
        const nextWarehouseItems =
          card && slotEmpty
            ? syncedWarehouse
            : [
                ...syncedWarehouse,
                {
                  id: `wh-${randomUUID()}`,
                  cardId: lot.cardId,
                  storedDay: ctx.event.currentDay,
                  idleDays: 0,
                  statPenalties: {},
                  lastDecayedDay: 0,
                },
              ];
        await ctx.tx
          .update(teams)
          .set({
            heldCurrency: Math.max(0, winner.heldCurrency - lot.currentBid),
            equipped: nextEquipped,
            inventory: nextInventory,
            roundState: { ...prevRound, warehouseItems: nextWarehouseItems },
          })
          .where(eq(teams.id, winner.id));
        ctx.log({
          teamId: winner.id,
          kind: "auction-won",
          amount: -lot.currentBid,
          data: { cardId: lot.cardId, bid: lot.currentBid },
        });
        ctx.alert({
          target: "team",
          teamId: winner.id,
          text: `Победа на торгах: деталь «${card?.name ?? lot.cardId}» досталась вашей команде за ${lot.currentBid} ${template.currencyName}.`,
          silent: true,
          ctaLabel: "Открыть сборку",
          ctaPath: "/",
        });
      }
    }
    return { auctionId: lot.id };
  });
}

export async function getPendingDraft() {
  const eventId = await currentEventId();
  const [draft] = await runtime()
    .db.select()
    .from(marketDrafts)
    .where(and(eq(marketDrafts.eventId, eventId), eq(marketDrafts.status, "pending")))
    .orderBy(desc(marketDrafts.createdAt))
    .limit(1);
  return draft ?? null;
}

export async function generateMarketDraft(actorUserId: number, input: MarketGenerationInput) {
  const eventId = await currentEventId();
  const [event] = await runtime().db.select().from(events).where(eq(events.id, eventId));
  if (!event) throw new DomainError("Активная смена не найдена", 404);
  const template = normalizeTemplate(event.template);

  const generated = await generateMarketCardsWithAi(template, input);
  const draftId = `draft-${randomUUID()}`;
  const [draft] = await runtime()
    .db.insert(marketDrafts)
    .values({
      id: draftId,
      eventId,
      theme: input.theme,
      cards: generated.cards,
      balance: generated.balance as unknown as Record<string, unknown>,
      createdBy: actorUserId,
    })
    .returning();

  return {
    draftId,
    theme: input.theme,
    cards: generated.cards,
    balance: generated.balance,
    provider: generated.provider,
    status: draft?.status ?? "pending",
  };
}

export async function updateMarketDraft(draftId: string, rawCards: unknown[]) {
  const eventId = await currentEventId();
  const [event] = await runtime().db.select().from(events).where(eq(events.id, eventId));
  const [draft] = await runtime()
    .db.select()
    .from(marketDrafts)
    .where(and(eq(marketDrafts.id, draftId), eq(marketDrafts.eventId, eventId)));
  if (!event || !draft) throw new DomainError("Черновик не найден", 404);
  if (draft.status !== "pending") throw new DomainError("Черновик уже закрыт", 409);

  const template = normalizeTemplate(event.template);
  const checked = validateGeneratedMarket({ cards: rawCards }, template, rawCards.length);
  if (!checked.success) {
    throw new DomainError(`Проверьте поля карточек: ${checked.issues.slice(0, 4).join("; ")}`, 400);
  }
  const balance = analyzeGeneratedMarket(checked.cards, template);
  const [updated] = await runtime()
    .db.update(marketDrafts)
    .set({ cards: checked.cards, balance: balance as unknown as Record<string, unknown> })
    .where(eq(marketDrafts.id, draft.id))
    .returning();
  return updated;
}

export function decideMarketDraft(
  options: MutationOptions,
  input: { draftId: string; decision: "approve" | "reject"; mode?: "append" | "replace" },
) {
  return mutateEvent(options, async (ctx) => {
    const [draft] = await ctx.tx
      .select()
      .from(marketDrafts)
      .where(and(eq(marketDrafts.id, input.draftId), eq(marketDrafts.eventId, ctx.event.id)));
    if (!draft) throw new DomainError("Черновик не найден", 404);
    if (draft.status !== "pending") throw new DomainError("Черновик уже обработан", 409);

    if (input.decision === "reject") {
      await ctx.tx.update(marketDrafts).set({ status: "rejected" }).where(eq(marketDrafts.id, draft.id));
      return { status: "rejected" as const, published: 0 };
    }

    const template = normalizeTemplate(ctx.event.template);
    const checked = validateGeneratedMarket({ cards: draft.cards }, template, draft.cards.length);
    if (!checked.success) throw new DomainError("Черновик содержит некорректные поля", 400);

    const existingIds = new Set(template.cards.map((c) => c.id));
    const preparedCards = checked.cards.map((card, idx) =>
      input.mode !== "replace" && existingIds.has(card.id) ? { ...card, id: `${card.id}-${idx + 1}` } : card,
    );

    const nextCards = input.mode === "replace" ? preparedCards : [...template.cards, ...preparedCards];
    const rulesVersion = ctx.event.rulesVersion + 1;
    await ctx.tx
      .update(events)
      .set({
        template: { ...template, cards: nextCards },
        rulesVersion,
        rulesNote: `Опубликован набор деталей (${preparedCards.length} шт.)`,
      })
      .where(eq(events.id, ctx.event.id));

    if (input.mode === "replace") {
      await ctx.tx.delete(cardStock).where(eq(cardStock.eventId, ctx.event.id));
    }
    if (preparedCards.length > 0) {
      await ctx.tx
        .insert(cardStock)
        .values(preparedCards.map((c) => ({ eventId: ctx.event.id, cardId: c.id, left: c.stock })));
    }
    await ctx.tx.update(marketDrafts).set({ status: "approved" }).where(eq(marketDrafts.id, draft.id));
    ctx.rulesChanged();
    ctx.log({
      kind: "market-published",
      data: { draftId: draft.id, cardIds: preparedCards.map((c) => c.id) },
    });
    return { status: "approved" as const, published: preparedCards.length };
  });
}

export async function createShiftFromWizard(options: MutationOptions, input: ShiftWizardInput) {
  const base = DEFAULT_TEMPLATES.find((t) => t.id === input.baseTemplateId) ?? ROVER_SPRINT_TEMPLATE;
  const cards = input.cards ?? base.cards;
  if (
    new Set(cards.map((card) => card.id)).size !== cards.length ||
    cards.some((card) => !base.slots.some((slot) => slot.id === card.slotId))
  )
    throw new DomainError("Проверьте детали и их слоты", 400);
  if (input.teamNames && input.teamNames.length !== input.teamCount)
    throw new DomainError("Проверьте список команд", 400);
  if (
    input.daySchedule &&
    (input.daySchedule.length !== input.totalDays || input.daySchedule.some((d, i) => d.day !== i + 1))
  )
    throw new DomainError("Проверьте расписание", 400);
  const selectedVariant =
    input.boardVariantId && base.eventKey === "rovers"
      ? ROVER_FIELD_VARIANTS.find((v) => v.id === input.boardVariantId)
      : undefined;

  let customTemplate = normalizeTemplate({
    ...base,
    id: `${base.id}-${Date.now().toString(36)}`,
    title: input.title.trim(),
    theme: input.theme.trim(),
    totalDays: input.totalDays,
    totalPoints: input.totalDays,
    dailyPurchaseLimit:
      input.dailyPurchaseLimit !== undefined ? input.dailyPurchaseLimit : base.dailyPurchaseLimit,
    features: { ...base.features, ...input.features },
    coverId: input.coverId,
    eventTag: `${input.title.trim().toUpperCase()} · ${input.totalDays} ДН.`,
    daySchedule: input.daySchedule ?? base.daySchedule,
    ...(selectedVariant
      ? {
          boardCells: buildRoverBoardCells(selectedVariant.cells),
          boardVariantId: selectedVariant.id,
          boardSeed: selectedVariant.seed,
        }
      : {}),
    cards: cards.map((c) => ({
      ...c,
      dayAvailable: Math.min(input.totalDays, c.dayAvailable),
    })),
  });

  if (input.useAiLoreAndCards) {
    const [lore, market] = await Promise.all([
      generateLoreWithAi(customTemplate, input.theme, input.totalDays),
      generateMarketCardsWithAi(customTemplate, {
        theme: input.theme,
        templateId: customTemplate.id,
        count: input.cardCount,
        debuffStrength: "balanced",
        rareSharePercent: 30,
        legendarySharePercent: 15,
        allowedScopes: ["step", "event_shield", "economy", "slot_synergy"],
      }),
    ]);
    customTemplate = {
      ...customTemplate,
      cards: market.cards,
      dayBriefings: lore,
    };
  }

  return mutateEvent(options, async (ctx) => {
    await ctx.tx.delete(proposals).where(eq(proposals.eventId, ctx.event.id));
    await ctx.tx.delete(marketDrafts).where(eq(marketDrafts.eventId, ctx.event.id));
    await resetEventContent(ctx.tx, ctx.event.id, customTemplate, input.teamCount, input.teamNames);
    const rulesVersion = ctx.event.rulesVersion + 1;
    await ctx.tx
      .update(events)
      .set({
        title: customTemplate.title,
        template: customTemplate,
        currentDay: 1,
        currentPhase: "scoring",
        phaseEndsAt: null,
        purchaseLimit: customTemplate.dailyPurchaseLimit,
        rulesVersion,
        rulesNote: `Запущена смена «${customTemplate.title}»`,
        roundState: {
          mode: "idle",
          secretConditionId: null,
          revealedConditionId: null,
          blindEndsAt: null,
          lastRewardBatch: null,
        },
      })
      .where(eq(events.id, ctx.event.id));
    ctx.rulesChanged();
    ctx.log({ kind: "shift-created", data: { title: customTemplate.title, teams: input.teamCount } });
    return { title: customTemplate.title };
  });
}

export function renameTeam(options: MutationOptions, input: { teamId: string; name: string }) {
  return mutateEvent(options, async (ctx) => {
    await requireTeam(ctx.tx, ctx.event.id, input.teamId);
    await ctx.tx.update(teams).set({ name: input.name }).where(eq(teams.id, input.teamId));
    ctx.log({ kind: "team", teamId: input.teamId, data: { name: input.name } });
    return { teamId: input.teamId };
  });
}

export function updateCover(options: MutationOptions, coverId: string) {
  return mutateEvent(options, async (ctx) => {
    await ctx.tx
      .update(events)
      .set({ template: { ...ctx.event.template, coverId }, rulesVersion: ctx.event.rulesVersion + 1 })
      .where(eq(events.id, ctx.event.id));
    ctx.rulesChanged();
    return { coverId };
  });
}

export function createTeam(options: MutationOptions, input: { name: string }) {
  return mutateEvent(options, async (ctx) => {
    const [{ count } = { count: 0 }] = await ctx.tx
      .select({ count: sql<number>`count(*)::int` })
      .from(teams)
      .where(eq(teams.eventId, ctx.event.id));
    const values = newTeamValues(
      ctx.event.id,
      input.name.trim(),
      count,
      normalizeTemplate(ctx.event.template),
    );
    await ctx.tx.insert(teams).values(values);
    ctx.log({ teamId: values.id, kind: "team", data: { name: values.name } });
    return { teamId: values.id, joinCode: values.joinCode };
  });
}

export function setCaptain(options: MutationOptions, input: { teamId: string; userId: number }) {
  return mutateEvent(options, async (ctx) => {
    const team = await requireTeam(ctx.tx, ctx.event.id, input.teamId);
    const [memberInShift] = await ctx.tx
      .select()
      .from(members)
      .where(and(eq(members.eventId, ctx.event.id), eq(members.userId, input.userId)));
    if (!memberInShift) {
      throw new DomainError(`Участник с Telegram ID ${input.userId} ещё не присоединился к этой смене`, 404);
    }
    if (memberInShift.teamId !== team.id) {
      throw new DomainError("Этот участник состоит в другой команде смены", 409);
    }

    await ctx.tx.update(members).set({ role: "member" }).where(eq(members.teamId, team.id));
    await ctx.tx
      .update(members)
      .set({ role: "captain" })
      .where(and(eq(members.teamId, team.id), eq(members.userId, input.userId)));

    await ctx.tx
      .update(captainRequests)
      .set({ status: "approved", decidedBy: options.actor.userId })
      .where(
        and(
          eq(captainRequests.eventId, ctx.event.id),
          eq(captainRequests.teamId, team.id),
          eq(captainRequests.fromUserId, input.userId),
          eq(captainRequests.status, "pending"),
        ),
      );
    await ctx.tx
      .update(captainRequests)
      .set({ status: "rejected", decidedBy: options.actor.userId })
      .where(
        and(
          eq(captainRequests.eventId, ctx.event.id),
          eq(captainRequests.teamId, team.id),
          eq(captainRequests.status, "pending"),
        ),
      );

    ctx.log({
      teamId: team.id,
      kind: "captain",
      data: { displayName: memberInShift.displayName, userId: memberInShift.userId },
    });
    ctx.alert({
      target: "team",
      teamId: team.id,
      text: `Ведущий назначил нового капитана команды «${team.name}»: ${memberInShift.displayName}.`,
      silent: true,
      ctaLabel: "Открыть команду",
      ctaPath: "/",
    });
    return { teamId: team.id, captainUserId: memberInShift.userId };
  });
}

export function decideCaptainRequest(
  options: MutationOptions,
  input: { requestId: string; decision: "approve" | "reject" },
) {
  return mutateEvent(options, async (ctx) => {
    const [requestRow] = await ctx.tx
      .select()
      .from(captainRequests)
      .where(and(eq(captainRequests.id, input.requestId), eq(captainRequests.eventId, ctx.event.id)))
      .for("update");
    if (!requestRow) throw new DomainError("Заявка на капитанство не найдена", 404);
    if (requestRow.status !== "pending") throw new DomainError("Заявка уже обработана", 409);

    const team = await requireTeam(ctx.tx, ctx.event.id, requestRow.teamId);

    if (input.decision === "reject") {
      await ctx.tx
        .update(captainRequests)
        .set({ status: "rejected", decidedBy: options.actor.userId })
        .where(eq(captainRequests.id, requestRow.id));
      ctx.log({
        teamId: team.id,
        kind: "captain-rejected",
        data: { displayName: requestRow.fromName, userId: requestRow.fromUserId },
      });
      ctx.alert({
        target: "team",
        teamId: team.id,
        text: `Заявка ${requestRow.fromName} на роль капитана отклонена ведущим. Текущий капитан остаётся прежним.`,
        silent: true,
        ctaLabel: "Открыть команду",
        ctaPath: "/",
      });
      return { status: "rejected" as const, teamId: team.id };
    }

    const [target] = await ctx.tx
      .select()
      .from(members)
      .where(
        and(
          eq(members.eventId, ctx.event.id),
          eq(members.teamId, team.id),
          eq(members.userId, requestRow.fromUserId),
        ),
      );
    if (!target) {
      await ctx.tx
        .update(captainRequests)
        .set({ status: "rejected", decidedBy: options.actor.userId })
        .where(eq(captainRequests.id, requestRow.id));
      throw new DomainError("Участник уже покинул команду", 409);
    }

    await ctx.tx.update(members).set({ role: "member" }).where(eq(members.teamId, team.id));
    await ctx.tx
      .update(members)
      .set({ role: "captain" })
      .where(and(eq(members.teamId, team.id), eq(members.userId, target.userId)));

    await ctx.tx
      .update(captainRequests)
      .set({ status: "approved", decidedBy: options.actor.userId })
      .where(eq(captainRequests.id, requestRow.id));
    await ctx.tx
      .update(captainRequests)
      .set({ status: "rejected", decidedBy: options.actor.userId })
      .where(
        and(
          eq(captainRequests.eventId, ctx.event.id),
          eq(captainRequests.teamId, team.id),
          eq(captainRequests.status, "pending"),
        ),
      );

    ctx.log({
      teamId: team.id,
      kind: "captain",
      data: { displayName: target.displayName, userId: target.userId },
    });
    ctx.alert({
      target: "team",
      teamId: team.id,
      text: `Заявка одобрена! Новый капитан команды «${team.name}»: ${target.displayName}.`,
      ctaLabel: "Открыть команду",
      ctaPath: "/",
    });
    return { status: "approved" as const, teamId: team.id, captainUserId: target.userId };
  });
}

export function selectBoardVariant(options: MutationOptions, input: { variantId?: string; seed?: number }) {
  return mutateEvent(options, async (ctx) => {
    const current = normalizeTemplate(ctx.event.template);
    let baseCells: BoardCell[];
    let boardVariantId: string | undefined;
    let boardSeed: number;
    let label: string;

    if (input.variantId) {
      const preset = ROVER_FIELD_VARIANTS.find((v) => v.id === input.variantId);
      if (!preset) throw new DomainError("Пресет раскладки поля не найден", 404);
      baseCells = buildRoverBoardCells(preset.cells);
      boardVariantId = preset.id;
      boardSeed = preset.seed;
      label = preset.title;
    } else if (input.seed !== undefined) {
      boardSeed = Math.trunc(input.seed);
      const generated = buildRoverBoardFromSeed(boardSeed);
      baseCells = generated.cells;
      boardVariantId = generated.variantId;
      label = generated.title;
    } else {
      throw new DomainError("Выберите пресет или укажите числовой сид", 400);
    }

    let activeCells = baseCells;
    let dynamicThresholdNote: string | null = null;
    if (current.features.dynamicCellThresholds) {
      const teamRows = await ctx.tx.select().from(teams).where(eq(teams.eventId, ctx.event.id));
      const computedTeams = teamRows.map((r) => toTeam(r, [], current, false));
      const dynamic = computeDynamicBoardCellsForDay({
        baseCells,
        teams: computedTeams,
        template: { ...current, boardSeed },
        day: ctx.event.currentDay,
        seed: boardSeed,
      });
      activeCells = dynamic.cells;
      dynamicThresholdNote = dynamic.summary;
    }

    const nextTemplate = normalizeTemplate({
      ...current,
      boardCells: activeCells,
      boardVariantId,
      boardSeed,
    });
    const rulesVersion = ctx.event.rulesVersion + 1;
    await ctx.tx
      .update(events)
      .set({
        template: nextTemplate,
        rulesVersion,
        rulesNote: `Обновлена раскладка поля: ${label}`,
        roundState: {
          ...(ctx.event.roundState ?? {}),
          baseBoardCells: baseCells,
          dynamicThresholdNote,
        },
      })
      .where(eq(events.id, ctx.event.id));
    ctx.rulesChanged();
    ctx.log({ kind: "board-updated", data: { label, boardVariantId, boardSeed } });
    return { boardVariantId, boardSeed, label };
  });
}

export function removeMember(options: MutationOptions, input: { userId: number }) {
  return mutateEvent(options, async (ctx) => {
    await ctx.tx
      .delete(members)
      .where(and(eq(members.eventId, ctx.event.id), eq(members.userId, input.userId)));
    ctx.log({ kind: "member-removed", data: { userId: input.userId } });
    return { userId: input.userId };
  });
}

export function resetEvent(options: MutationOptions, input: { templateId?: string; demoTeams: boolean }) {
  return mutateEvent(options, async (ctx) => {
    const template = input.templateId
      ? DEFAULT_TEMPLATES.find((t) => t.id === input.templateId)
      : normalizeTemplate(ctx.event.template);
    if (!template) throw new DomainError("Шаблон не найден", 404);
    await ctx.tx.delete(proposals).where(eq(proposals.eventId, ctx.event.id));
    await ctx.tx.delete(marketDrafts).where(eq(marketDrafts.eventId, ctx.event.id));
    await ctx.tx.delete(captainRequests).where(eq(captainRequests.eventId, ctx.event.id));
    await resetEventContent(ctx.tx, ctx.event.id, template, input.demoTeams);
    const rulesVersion = ctx.event.rulesVersion + 1;
    await ctx.tx
      .update(events)
      .set({
        title: template.title,
        template,
        currentDay: 1,
        currentPhase: "scoring",
        phaseEndsAt: null,
        purchaseLimit: template.dailyPurchaseLimit,
        rulesVersion,
        rulesNote: `Версия ${rulesVersion} · Старт смены «${template.title}»`,
        roundState: {
          mode: "idle",
          secretConditionId: null,
          revealedConditionId: null,
          blindEndsAt: null,
          lastRewardBatch: null,
        },
      })
      .where(eq(events.id, ctx.event.id));
    ctx.rulesChanged();
    ctx.log({ kind: "reset", data: { templateId: template.id } });
    return { templateId: template.id };
  });
}

export function extendPhaseTimer(options: MutationOptions, input: { seconds: number }) {
  return mutateEvent(options, async (ctx) => {
    const baseMs =
      ctx.event.phaseEndsAt && ctx.event.phaseEndsAt.getTime() > Date.now()
        ? ctx.event.phaseEndsAt.getTime()
        : Date.now();
    const nextEnds = new Date(baseMs + input.seconds * 1000);
    await ctx.tx.update(events).set({ phaseEndsAt: nextEnds }).where(eq(events.id, ctx.event.id));
    return { phaseEndsAt: nextEnds.toISOString() };
  });
}

export function startRoundEngine(
  options: MutationOptions,
  input: {
    engine?: "mission" | "diagnosis";
    durationSeconds?: number;
    conditionId?: string;
  },
) {
  return mutateEvent(options, async (ctx) => {
    const template = normalizeTemplate(ctx.event.template);
    const lexicon = resolveLexicon(template);
    const activeEngine = input.engine ?? resolveDayEngine(template, ctx.event.currentDay);
    const now = Date.now();

    if (activeEngine === "diagnosis") {
      const durationSec = input.durationSeconds ?? 180;
      const phaseEndsAt = new Date(now + durationSec * 1000);
      await ctx.tx
        .update(events)
        .set({
          currentPhase: "turn",
          phaseEndsAt,
          roundState: {
            ...(ctx.event.roundState ?? {}),
            mode: "diagnosis",
            secretConditionId: null,
            revealedConditionId: null,
            blindEndsAt: null,
          },
        })
        .where(eq(events.id, ctx.event.id));
      ctx.log({ kind: "program-start", data: { engine: "diagnosis", durationSec } });
      ctx.alert({
        target: "all-teams",
        text: `🔬 Начат раунд «${lexicon.diagnosisLabel}» (${Math.round(durationSec / 60)} мин). Откройте кабинет команды и выберите приборный замер.`,
      });
      return { mode: "diagnosis" as const, phaseEndsAt: phaseEndsAt.toISOString() };
    }

    const missionDay = resolveMissionDay(template, ctx.event.currentDay);
    const chosenCondition =
      (input.conditionId ? missionDay.conditions.find((c) => c.id === input.conditionId) : undefined) ??
      missionDay.conditions[randomInt(missionDay.conditions.length)] ??
      missionDay.conditions[0];

    const durationSec = input.durationSeconds ?? 120;
    const blindEndsAt = new Date(now + Math.min(30, Math.floor(durationSec / 3)) * 1000);
    const phaseEndsAt = new Date(now + durationSec * 1000);

    await ctx.tx
      .update(events)
      .set({
        currentPhase: "turn",
        phaseEndsAt,
        roundState: {
          ...(ctx.event.roundState ?? {}),
          mode: "blind_draft",
          secretConditionId: chosenCondition?.id ?? "calm",
          revealedConditionId: null,
          blindEndsAt: blindEndsAt.toISOString(),
        },
      })
      .where(eq(events.id, ctx.event.id));

    ctx.log({ kind: "program-start", data: { engine: "mission", durationSec } });
    ctx.alert({
      target: "all-teams",
      text: `🧭 Открыта «${lexicon.programLabel}» на ${Math.round(durationSec / 60)} мин! Первые 30 секунд — личный выбор каждого участника.`,
    });
    return {
      mode: "blind_draft" as const,
      phaseEndsAt: phaseEndsAt.toISOString(),
      blindEndsAt: blindEndsAt.toISOString(),
    };
  });
}

export function revealMissionRound(options: MutationOptions, input?: { conditionId?: string }) {
  return mutateEvent(options, async (ctx) => {
    const template = normalizeTemplate(ctx.event.template);
    const day = ctx.event.currentDay;
    const missionDay = resolveMissionDay(template, day);
    const targetCondId =
      input?.conditionId ?? ctx.event.roundState?.secretConditionId ?? missionDay.conditions[0]?.id;
    const condition = missionDay.conditions.find((c) => c.id === targetCondId) ?? missionDay.conditions[0];
    if (!condition) throw new DomainError("Условие среды не настроено", 400);

    const totalWeight = missionDay.conditions.reduce((s, c) => s + c.weight, 0);
    const circuit = defaultPowerCircuit(template);
    const rows = await ctx.tx.select().from(teams).where(eq(teams.eventId, ctx.event.id));

    for (const row of rows) {
      const plain = toTeam(row, [], template, false);
      const prevRound = TeamRoundStateSchema.parse(row.roundState ?? {});
      const effStats = computeEffectiveMissionStats(plain, template);
      const eqLoad = computeEquippedCircuitLoad(plain.equippedCards, template);

      const outcome = evaluateMissionOutcome({
        stats: effStats,
        day: missionDay,
        orders: prevRound.orders,
        condition,
        totalWeight,
        circuit,
        equippedLoad: eqLoad,
      });

      const newMilestones = evaluateOpenMilestones({ outcome, team: plain, template });
      const mergedBadges = Array.from(new Set([...row.badges, ...newMilestones]));
      const nextTrack = Math.min(template.trackMax, row.trackPosition + outcome.totalPoints);

      await ctx.tx
        .update(teams)
        .set({
          trackPosition: nextTrack,
          badges: mergedBadges,
          roundState: {
            ...prevRound,
            lastRoundPoints: outcome.totalPoints,
            seasonPoints: prevRound.seasonPoints + outcome.totalPoints,
          },
        })
        .where(eq(teams.id, row.id));

      const summary = `${condition.label}: +${outcome.totalPoints} очк. (A:${outcome.sectorA.points}, B:${outcome.sectorB.points}, валюта: 0)`;
      ctx.log({
        teamId: row.id,
        kind: "round-reveal",
        amount: outcome.totalPoints,
        data: {
          day,
          conditionId: condition.id,
          conditionLabel: condition.label,
          points: outcome.totalPoints,
          currencyDelta: 0,
          summary,
        },
      });
      ctx.alert({
        target: "team",
        teamId: row.id,
        text: `Вскрытие дня ${day} (${condition.label}): +${outcome.totalPoints} очк. Откройте разбор и контрфактуал.`,
        silent: true,
        ctaLabel: "Открыть разбор",
        ctaPath: "/",
      });
    }

    await ctx.tx
      .update(events)
      .set({
        currentPhase: "summary",
        phaseEndsAt: null,
        roundState: {
          ...(ctx.event.roundState ?? {}),
          mode: "revealed",
          revealedConditionId: condition.id,
        },
      })
      .where(eq(events.id, ctx.event.id));

    return { conditionId: condition.id, conditionLabel: condition.label, teams: rows.length };
  });
}

export function updateTemplateLexicon(options: MutationOptions, patch: Partial<TemplateLexicon>) {
  return mutateEvent(options, async (ctx) => {
    const current = normalizeTemplate(ctx.event.template);
    const mergedLexicon = { ...resolveLexicon(current), ...patch };
    const nextTemplate = normalizeTemplate({
      ...current,
      objectName: mergedLexicon.objectName,
      currencyName: mergedLexicon.currencyLabel,
      lexicon: mergedLexicon,
    });
    const rulesVersion = ctx.event.rulesVersion + 1;
    await ctx.tx
      .update(events)
      .set({
        template: nextTemplate,
        rulesVersion,
        rulesNote: `Обновлён словарь смены (v${rulesVersion})`,
      })
      .where(eq(events.id, ctx.event.id));
    ctx.rulesChanged();
    ctx.log({ kind: "lexicon-updated", data: patch as Record<string, unknown> });
    return { lexicon: mergedLexicon };
  });
}

export function updateDaySchedule(
  options: MutationOptions,
  input: { totalDays?: number; daySchedule: DayScheduleItem[] },
) {
  return mutateEvent(options, async (ctx) => {
    const current = normalizeTemplate(ctx.event.template);
    const totalDays = input.totalDays ?? current.totalDays;
    const nextTemplate = normalizeTemplate({
      ...current,
      totalDays,
      totalPoints: totalDays,
      daySchedule: input.daySchedule,
    });
    const rulesVersion = ctx.event.rulesVersion + 1;
    await ctx.tx
      .update(events)
      .set({
        template: nextTemplate,
        rulesVersion,
        rulesNote: `Обновлено расписание дней (v${rulesVersion})`,
      })
      .where(eq(events.id, ctx.event.id));
    ctx.rulesChanged();
    ctx.log({ kind: "schedule-updated", data: { totalDays } });
    return { totalDays, daySchedule: nextTemplate.daySchedule };
  });
}

export function applyParetoFix(options: MutationOptions, input?: { day?: number }) {
  return mutateEvent(options, async (ctx) => {
    const current = normalizeTemplate(ctx.event.template);
    const targetDay = input?.day ?? ctx.event.currentDay;
    const missionDay = resolveMissionDay(current, targetDay);
    const s0 = current.stats[0]?.id ?? "speed";
    const s1 = current.stats[1]?.id ?? s0;
    const s2 = current.stats[2]?.id ?? s1;
    const check = validateParetoStrategies({
      day: missionDay,
      referenceStats: { [s0]: 4, [s1]: 5, [s2]: 4 },
      circuit: defaultPowerCircuit(current),
    });

    const updatedMission = {
      ...missionDay,
      routesA: missionDay.routesA.map((r, i) => (i === 0 ? { ...r, min: check.suggestedMinA } : r)),
    };

    const existingIdx = current.missionDays.findIndex((m) => m.day === targetDay);
    const nextMissionDays =
      existingIdx >= 0
        ? current.missionDays.map((m, i) => (i === existingIdx ? updatedMission : m))
        : [...current.missionDays, updatedMission];

    const nextTemplate = normalizeTemplate({
      ...current,
      missionDays: nextMissionDays,
    });
    const rulesVersion = ctx.event.rulesVersion + 1;
    await ctx.tx
      .update(events)
      .set({
        template: nextTemplate,
        rulesVersion,
        rulesNote: `Выровнен порог короткого пути до ${check.suggestedMinA} (v${rulesVersion})`,
      })
      .where(eq(events.id, ctx.event.id));
    ctx.rulesChanged();
    ctx.log({
      kind: "pareto-fix",
      data: { day: targetDay, suggestedMinA: check.suggestedMinA },
    });
    return { suggestedMinA: check.suggestedMinA };
  });
}

export async function broadcastMessage(
  options: MutationOptions,
  input: { target: string; text: string; silent?: boolean },
): Promise<{ report: DispatchReport; targetLabel: string }> {
  const cleanText = input.text.trim();
  if (!cleanText) throw new DomainError("Введите текст сообщения", 400);
  if (cleanText.length > 1000) throw new DomainError("Сообщение длиннее 1000 символов", 400);

  const meta = await mutateEvent(options, async (ctx) => {
    let targetTeam: { id: string; name: string } | null = null;
    if (input.target !== "all") {
      const team = await requireTeam(ctx.tx, ctx.event.id, input.target);
      targetTeam = { id: team.id, name: team.name };
    }
    const preview = cleanText.length > 140 ? `${cleanText.slice(0, 137)}…` : cleanText;
    ctx.log({
      teamId: targetTeam?.id ?? null,
      kind: "announcement",
      data: {
        target: targetTeam?.id ?? "all",
        teamName: targetTeam?.name ?? null,
        silent: Boolean(input.silent),
        preview,
      },
    });
    return {
      targetTeam,
      targetLabel: targetTeam ? `команда «${targetTeam.name}»` : "всем командам",
    };
  });

  const html = formatBroadcastHtml({
    text: cleanText,
    senderName: options.actor.displayName,
    teamName: meta.targetTeam?.name ?? null,
  });

  const alerts = runtime().alerts;
  const report: DispatchReport = alerts
    ? await alerts.dispatch(options.eventId, [
        {
          target: meta.targetTeam ? "team" : "all-teams",
          teamId: meta.targetTeam?.id,
          text: html,
          parseMode: "HTML",
          silent: Boolean(input.silent),
          ctaLabel: "Открыть кабинет команды",
          ctaPath: "/",
        },
      ])
    : { attempted: 0, delivered: 0, blocked: 0, teams: 0 };

  return { report, targetLabel: meta.targetLabel };
}

export function adminRollDice(options: MutationOptions, input?: { teamId?: string; forcedDice?: number }) {
  return mutateEvent(options, async (ctx) => {
    if (input?.teamId && input.teamId !== "all") {
      const turn = await executeDigitalDiceRoll(ctx, input.teamId, input.forcedDice);
      return { rolled: 1, turn };
    }
    const day = ctx.event.currentDay;
    const rows = await ctx.tx.select().from(teams).where(eq(teams.eventId, ctx.event.id));
    let rolled = 0;
    for (const row of rows) {
      const parsed = TeamRoundStateSchema.parse(row.roundState ?? {});
      if (parsed.digitalTurn && parsed.digitalTurn.day === day) continue;
      await executeDigitalDiceRoll(ctx, row.id);
      rolled += 1;
    }
    return { rolled };
  });
}

export function adminResolveBoardChoice(
  options: MutationOptions,
  input: { teamId: string; choice: DigitalBoardChoiceInput },
) {
  return mutateEvent(options, async (ctx) => {
    const turn = await resolveDigitalBoardChoice(ctx, input.teamId, input.choice);
    return { turn };
  });
}
