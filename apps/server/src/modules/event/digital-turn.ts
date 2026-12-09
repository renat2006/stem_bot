import { randomInt, randomUUID } from "node:crypto";
import {
  type DigitalBoardTurn,
  type GameTemplate,
  type LastDiceRollEvent,
  resolveBoardTurn,
  resolveDayEngine,
  selectSwampLostSlot,
  syncWarehouseItems,
  TeamRoundStateSchema,
  usesPhysicalBoard,
} from "@stem/shared";
import { and, eq, gt, sql } from "drizzle-orm";
import { cardStock, events, teams } from "../../db/schema.js";
import { DomainError } from "../../shared/errors.js";
import type { MutationContext } from "./mutation.js";
import { normalizeTemplate, toTeam } from "./snapshot.js";

export type DigitalBoardChoiceInput =
  | { type: "buyoff"; useBuyoff: boolean; dropSlotId?: string }
  | { type: "pitstop"; cardId: string | null }
  | { type: "upgrade"; cardIds: string[] };

function pickRandomDistinct<T>(items: T[], maxCount: number): T[] {
  const pool = [...items];
  const out: T[] = [];
  while (pool.length > 0 && out.length < maxCount) {
    const idx = randomInt(pool.length);
    const [picked] = pool.splice(idx, 1);
    if (picked !== undefined) out.push(picked);
  }
  return out;
}

function buildLastRollEvent(
  team: { id: string; name: string; monogram: string },
  turn: DigitalBoardTurn,
): LastDiceRollEvent {
  return {
    rollId: turn.rollId,
    day: turn.day,
    teamId: team.id,
    teamName: team.name,
    monogram: team.monogram,
    dice: turn.dice,
    fromBoardPos: turn.fromBoardPos,
    toBoardPos: turn.toBoardPos,
    fromTrackPos: turn.fromTrackPos,
    toTrackPos: turn.toTrackPos,
    cellLabel: turn.cellLabel,
    cellType: turn.cellType,
    currencyDelta: turn.currencyDelta,
    passed: turn.passed,
    status: turn.status,
    summary: turn.summary,
    rolledAt: turn.rolledAt,
  };
}

async function saveLastRollOnEvent(ctx: MutationContext, lastDiceRoll: LastDiceRollEvent) {
  ctx.event.roundState = {
    ...(ctx.event.roundState ?? {}),
    lastDiceRoll,
  };
  await ctx.tx.update(events).set({ roundState: ctx.event.roundState }).where(eq(events.id, ctx.event.id));
}

async function claimFreeMarketCard(
  ctx: MutationContext,
  template: GameTemplate,
  teamRow: typeof teams.$inferSelect,
  cardId: string,
  day: number,
) {
  const card = template.cards.find((c) => c.id === cardId);
  if (!card) return null;

  await ctx.tx
    .update(cardStock)
    .set({
      left: sql`${cardStock.left} - 1`,
      soldToTeamId: teamRow.id,
    })
    .where(and(eq(cardStock.eventId, ctx.event.id), eq(cardStock.cardId, card.id), gt(cardStock.left, 0)));

  const prevRound = TeamRoundStateSchema.parse(teamRow.roundState ?? {});
  const syncedWarehouse = syncWarehouseItems(teamRow.inventory, prevRound.warehouseItems, day);
  const displacedId = teamRow.equipped[card.slotId] ?? null;
  const keepDisplaced = template.features.slotInventory && displacedId && displacedId !== card.id;
  const prevSlotPenalties = prevRound.equippedCardPenalties[card.slotId] ?? {};
  const nextEquippedPenalties = { ...prevRound.equippedCardPenalties };
  delete nextEquippedPenalties[card.slotId];

  const nextEquipped = { ...teamRow.equipped, [card.slotId]: card.id };
  const nextInventory =
    keepDisplaced && displacedId ? [...teamRow.inventory, displacedId] : teamRow.inventory;
  const nextWarehouseItems =
    keepDisplaced && displacedId
      ? [
          ...syncedWarehouse,
          {
            id: `wh-${randomUUID()}`,
            cardId: displacedId,
            storedDay: day,
            idleDays: 0,
            statPenalties: { ...prevSlotPenalties },
            lastDecayedDay: 0,
          },
        ]
      : syncedWarehouse;

  teamRow.equipped = nextEquipped;
  teamRow.inventory = nextInventory;
  teamRow.roundState = {
    ...prevRound,
    warehouseItems: nextWarehouseItems,
    equippedCardPenalties: nextEquippedPenalties,
  };

  return card;
}

export async function executeDigitalDiceRoll(
  ctx: MutationContext,
  teamId: string,
  forcedDice?: number,
): Promise<DigitalBoardTurn> {
  const day = ctx.event.currentDay;
  const template = normalizeTemplate(ctx.event.template);
  const physical = usesPhysicalBoard(template, resolveDayEngine(template, day));
  if (!physical) {
    throw new DomainError("В этом раунде используется другой режим вместо поля 1–16", 409);
  }
  if (ctx.event.currentPhase !== "turn") {
    throw new DomainError("Бросок кубика доступен только в фазе «Ход на поле»", 409);
  }

  const [teamRow] = await ctx.tx
    .select()
    .from(teams)
    .where(and(eq(teams.eventId, ctx.event.id), eq(teams.id, teamId)))
    .for("update");
  if (!teamRow) throw new DomainError("Команда не найдена", 404);

  const prevRound = TeamRoundStateSchema.parse(teamRow.roundState ?? {});
  if (prevRound.digitalTurn && prevRound.digitalTurn.day === day) {
    throw new DomainError("Команда уже бросила кубик в этом раунде", 409);
  }

  const allTeams = await ctx.tx.select().from(teams).where(eq(teams.eventId, ctx.event.id));
  const leaderPos = allTeams.reduce((max, r) => Math.max(max, r.trackPosition), 1);
  const totalCells = Math.max(1, template.boardCells.length);
  const dice = forcedDice !== undefined ? Math.min(6, Math.max(1, Math.trunc(forcedDice))) : randomInt(1, 7);
  const fromBoardPos = teamRow.boardPosition;
  const toBoardPos = ((fromBoardPos - 1 + dice) % totalCells) + 1;
  const cell = template.boardCells.find((c) => c.position === toBoardPos) ?? template.boardCells[0];
  if (!cell) throw new DomainError("Клетка поля не найдена", 500);

  const plainTeam = toTeam(teamRow, [], template, false, false, day);
  const baseOutcome = resolveBoardTurn({
    team: plainTeam,
    template,
    leaderTrackPosition: leaderPos,
    cellOverride: cell.type === "mutation" ? { ...cell, type: "start" } : cell,
    useBuyoff: false,
  });

  const rollId = `roll-${randomUUID()}`;
  const rolledAt = new Date().toISOString();

  ctx.log({
    teamId: teamRow.id,
    kind: "dice-roll",
    amount: dice,
    data: {
      day,
      dice,
      fromBoardPos,
      toBoardPos,
      cellLabel: cell.label,
    },
  });

  if (cell.type === "mutation") {
    const stockRows = await ctx.tx.select().from(cardStock).where(eq(cardStock.eventId, ctx.event.id));
    const stockMap = new Map(stockRows.map((s) => [s.cardId, s.left]));
    const dayEligible = template.cards.filter(
      (c) => c.dayAvailable <= day && teamRow.equipped[c.slotId] !== c.id,
    );
    const inStock = dayEligible.filter((c) => (stockMap.get(c.id) ?? c.stock) > 0);
    const isUpgrade = cell.position === totalCells || cell.label === "Апгрейд";

    if (isUpgrade) {
      const offeredIds = inStock.map((c) => c.id);
      if (offeredIds.length === 0) {
        const turn: DigitalBoardTurn = {
          rollId,
          day,
          dice,
          fromBoardPos,
          toBoardPos,
          fromTrackPos: teamRow.trackPosition,
          toTrackPos: baseOutcome.nextTrackPosition,
          cellLabel: cell.label,
          cellType: cell.type,
          currencyDelta: 0,
          passed: true,
          losePartRequired: false,
          buyoffCost: 0,
          offeredCardIds: [],
          chosenCardIds: [],
          status: "resolved",
          summary: `${cell.label} (кл. ${cell.position}, кубик ${dice}): Спираль ${teamRow.trackPosition} → ${baseOutcome.nextTrackPosition}. Свободных карт для замены нет.`,
          rolledAt,
        };
        await ctx.tx
          .update(teams)
          .set({
            boardPosition: toBoardPos,
            trackPosition: baseOutcome.nextTrackPosition,
            roundState: { ...prevRound, digitalTurn: turn },
          })
          .where(eq(teams.id, teamRow.id));
        ctx.log({
          teamId: teamRow.id,
          kind: "step",
          amount: baseOutcome.nextTrackPosition - teamRow.trackPosition,
          data: {
            day,
            from: teamRow.trackPosition,
            to: baseOutcome.nextTrackPosition,
            currencyDelta: 0,
            boardCell: cell.label,
            summary: turn.summary,
          },
        });
        await saveLastRollOnEvent(ctx, buildLastRollEvent(teamRow, turn));
        return turn;
      }

      const turn: DigitalBoardTurn = {
        rollId,
        day,
        dice,
        fromBoardPos,
        toBoardPos,
        fromTrackPos: teamRow.trackPosition,
        toTrackPos: baseOutcome.nextTrackPosition,
        cellLabel: cell.label,
        cellType: cell.type,
        currencyDelta: 0,
        passed: true,
        losePartRequired: false,
        buyoffCost: 0,
        offeredCardIds: offeredIds,
        chosenCardIds: [],
        status: "awaiting_upgrade",
        summary: `${cell.label} (кубик ${dice}): выберите до 2 открытых карт рынка для бесплатной замены.`,
        rolledAt,
      };
      await ctx.tx
        .update(teams)
        .set({
          boardPosition: toBoardPos,
          roundState: { ...prevRound, digitalTurn: turn },
        })
        .where(eq(teams.id, teamRow.id));
      await saveLastRollOnEvent(ctx, buildLastRollEvent(teamRow, turn));
      return turn;
    }

    const pitPool = inStock.length >= 2 ? inStock : dayEligible;
    const drawn = pickRandomDistinct(pitPool, 2);
    if (drawn.length === 0) {
      const turn: DigitalBoardTurn = {
        rollId,
        day,
        dice,
        fromBoardPos,
        toBoardPos,
        fromTrackPos: teamRow.trackPosition,
        toTrackPos: baseOutcome.nextTrackPosition,
        cellLabel: cell.label,
        cellType: cell.type,
        currencyDelta: 0,
        passed: true,
        losePartRequired: false,
        buyoffCost: 0,
        offeredCardIds: [],
        chosenCardIds: [],
        status: "resolved",
        summary: `${cell.label} (кл. ${cell.position}, кубик ${dice}): Спираль ${teamRow.trackPosition} → ${baseOutcome.nextTrackPosition}.`,
        rolledAt,
      };
      await ctx.tx
        .update(teams)
        .set({
          boardPosition: toBoardPos,
          trackPosition: baseOutcome.nextTrackPosition,
          roundState: { ...prevRound, digitalTurn: turn },
        })
        .where(eq(teams.id, teamRow.id));
      ctx.log({
        teamId: teamRow.id,
        kind: "step",
        amount: baseOutcome.nextTrackPosition - teamRow.trackPosition,
        data: {
          day,
          from: teamRow.trackPosition,
          to: baseOutcome.nextTrackPosition,
          currencyDelta: 0,
          boardCell: cell.label,
          summary: turn.summary,
        },
      });
      await saveLastRollOnEvent(ctx, buildLastRollEvent(teamRow, turn));
      return turn;
    }

    const turn: DigitalBoardTurn = {
      rollId,
      day,
      dice,
      fromBoardPos,
      toBoardPos,
      fromTrackPos: teamRow.trackPosition,
      toTrackPos: baseOutcome.nextTrackPosition,
      cellLabel: cell.label,
      cellType: cell.type,
      currencyDelta: 0,
      passed: true,
      losePartRequired: false,
      buyoffCost: 0,
      offeredCardIds: drawn.map((c) => c.id),
      chosenCardIds: [],
      status: "awaiting_pitstop",
      summary: `${cell.label} (кубик ${dice}): выберите 1 из ${drawn.length} открытых карт бесплатно.`,
      rolledAt,
    };
    await ctx.tx
      .update(teams)
      .set({
        boardPosition: toBoardPos,
        roundState: { ...prevRound, digitalTurn: turn },
      })
      .where(eq(teams.id, teamRow.id));
    await saveLastRollOnEvent(ctx, buildLastRollEvent(teamRow, turn));
    return turn;
  }

  const buyoffCost = cell.buyoffCost ?? template.extraModule?.buyoffCost ?? 5;
  if (!baseOutcome.passed && template.features.allowBuyoff && baseOutcome.canBuyoff) {
    const turn: DigitalBoardTurn = {
      rollId,
      day,
      dice,
      fromBoardPos,
      toBoardPos,
      fromTrackPos: teamRow.trackPosition,
      toTrackPos: baseOutcome.nextTrackPosition,
      cellLabel: cell.label,
      cellType: cell.type,
      currencyDelta: baseOutcome.currencyDelta,
      passed: false,
      losePartRequired: baseOutcome.losePartRequired,
      buyoffCost,
      offeredCardIds: [],
      chosenCardIds: [],
      status: "awaiting_buyoff",
      summary: baseOutcome.losePartRequired
        ? `${cell.label} (кубик ${dice}): откупитесь за ${buyoffCost} ${template.currencyName}, чтобы сохранить запчасть и избежать −1 по Спирали.`
        : `${cell.label} (кубик ${dice}): можно откупиться за ${buyoffCost} ${template.currencyName} от штрафа −1 по Спирали.`,
      rolledAt,
    };
    await ctx.tx
      .update(teams)
      .set({
        boardPosition: toBoardPos,
        roundState: { ...prevRound, digitalTurn: turn },
      })
      .where(eq(teams.id, teamRow.id));
    await saveLastRollOnEvent(ctx, buildLastRollEvent(teamRow, turn));
    return turn;
  }

  let lostCardName: string | null = null;
  const nextEquipped = { ...teamRow.equipped };
  const nextEquippedPenalties = { ...prevRound.equippedCardPenalties };
  if (baseOutcome.losePartRequired) {
    const lost = selectSwampLostSlot(nextEquipped, template);
    if (lost) {
      nextEquipped[lost.slotId] = null;
      delete nextEquippedPenalties[lost.slotId];
      lostCardName = lost.cardName;
    }
  }

  const summary =
    `${cell.label} (кл. ${cell.position}, кубик ${dice}): Спираль ${teamRow.trackPosition} → ${baseOutcome.nextTrackPosition}` +
    (baseOutcome.currencyDelta !== 0
      ? ` · ${baseOutcome.currencyDelta > 0 ? `+${baseOutcome.currencyDelta}` : baseOutcome.currencyDelta} ${template.currencyName}`
      : "") +
    (lostCardName ? ` · потеряна деталь «${lostCardName}»` : "");

  const turn: DigitalBoardTurn = {
    rollId,
    day,
    dice,
    fromBoardPos,
    toBoardPos,
    fromTrackPos: teamRow.trackPosition,
    toTrackPos: baseOutcome.nextTrackPosition,
    cellLabel: cell.label,
    cellType: cell.type,
    currencyDelta: baseOutcome.currencyDelta,
    passed: baseOutcome.passed,
    losePartRequired: baseOutcome.losePartRequired,
    lostCardName,
    buyoffCost,
    offeredCardIds: [],
    chosenCardIds: [],
    status: "resolved",
    summary,
    rolledAt,
  };

  await ctx.tx
    .update(teams)
    .set({
      boardPosition: toBoardPos,
      trackPosition: baseOutcome.nextTrackPosition,
      currency: baseOutcome.nextCurrency,
      equipped: nextEquipped,
      roundState: {
        ...prevRound,
        equippedCardPenalties: nextEquippedPenalties,
        digitalTurn: turn,
      },
    })
    .where(eq(teams.id, teamRow.id));

  ctx.log({
    teamId: teamRow.id,
    kind: "step",
    amount: baseOutcome.nextTrackPosition - teamRow.trackPosition,
    data: {
      day,
      from: teamRow.trackPosition,
      to: baseOutcome.nextTrackPosition,
      currencyDelta: baseOutcome.currencyDelta,
      boardCell: cell.label,
      losePartRequired: baseOutcome.losePartRequired,
      lostCardName,
      summary,
    },
  });

  await saveLastRollOnEvent(ctx, buildLastRollEvent(teamRow, turn));
  return turn;
}

export async function resolveDigitalBoardChoice(
  ctx: MutationContext,
  teamId: string,
  choice: DigitalBoardChoiceInput,
): Promise<DigitalBoardTurn> {
  const day = ctx.event.currentDay;
  const template = normalizeTemplate(ctx.event.template);

  const [teamRow] = await ctx.tx
    .select()
    .from(teams)
    .where(and(eq(teams.eventId, ctx.event.id), eq(teams.id, teamId)))
    .for("update");
  if (!teamRow) throw new DomainError("Команда не найдена", 404);

  const prevRound = TeamRoundStateSchema.parse(teamRow.roundState ?? {});
  const pending = prevRound.digitalTurn;
  if (!pending || pending.day !== day) {
    throw new DomainError("Сначала бросьте кубик для хода", 409);
  }
  if (pending.status === "resolved") {
    return pending;
  }

  const allTeams = await ctx.tx.select().from(teams).where(eq(teams.eventId, ctx.event.id));
  const leaderPos = allTeams.reduce((max, r) => Math.max(max, r.trackPosition), 1);
  const cell = template.boardCells.find((c) => c.position === pending.toBoardPos) ?? template.boardCells[0];
  if (!cell) throw new DomainError("Клетка поля не найдена", 500);

  if (pending.status === "awaiting_buyoff") {
    if (choice.type !== "buyoff") {
      throw new DomainError("Выберите: откупиться или принять штраф клетки", 400);
    }
    const plainTeam = toTeam(teamRow, [], template, false, false, day);
    const outcome = resolveBoardTurn({
      team: plainTeam,
      template,
      leaderTrackPosition: leaderPos,
      cellOverride: cell,
      useBuyoff: choice.useBuyoff,
    });

    let lostCardName: string | null = null;
    const nextEquipped = { ...teamRow.equipped };
    const nextEquippedPenalties = { ...prevRound.equippedCardPenalties };
    if (!choice.useBuyoff && outcome.losePartRequired) {
      const lost = selectSwampLostSlot(nextEquipped, template, choice.dropSlotId);
      if (lost) {
        nextEquipped[lost.slotId] = null;
        delete nextEquippedPenalties[lost.slotId];
        lostCardName = lost.cardName;
      }
    }

    const summary =
      `${cell.label} (кл. ${cell.position}, кубик ${pending.dice}): Спираль ${teamRow.trackPosition} → ${outcome.nextTrackPosition}` +
      (choice.useBuyoff ? ` · откуп −${Math.abs(outcome.currencyDelta)} ${template.currencyName}` : "") +
      (lostCardName ? ` · потеряна деталь «${lostCardName}»` : "");

    const resolved: DigitalBoardTurn = {
      ...pending,
      toTrackPos: outcome.nextTrackPosition,
      currencyDelta: outcome.currencyDelta,
      passed: outcome.passed || outcome.buyoffUsed,
      losePartRequired: outcome.losePartRequired,
      lostCardName,
      status: "resolved",
      summary,
    };

    await ctx.tx
      .update(teams)
      .set({
        trackPosition: outcome.nextTrackPosition,
        currency: outcome.nextCurrency,
        equipped: nextEquipped,
        roundState: {
          ...prevRound,
          equippedCardPenalties: nextEquippedPenalties,
          digitalTurn: resolved,
        },
      })
      .where(eq(teams.id, teamRow.id));

    ctx.log({
      teamId: teamRow.id,
      kind: "step",
      amount: outcome.nextTrackPosition - teamRow.trackPosition,
      data: {
        day,
        from: teamRow.trackPosition,
        to: outcome.nextTrackPosition,
        currencyDelta: outcome.currencyDelta,
        boardCell: cell.label,
        losePartRequired: outcome.losePartRequired,
        lostCardName,
        summary,
      },
    });
    await saveLastRollOnEvent(ctx, buildLastRollEvent(teamRow, resolved));
    return resolved;
  }

  if (pending.status === "awaiting_pitstop") {
    if (choice.type !== "pitstop") {
      throw new DomainError("Выберите одну из двух карт Пит-стопа", 400);
    }
    if (choice.cardId && !pending.offeredCardIds.includes(choice.cardId)) {
      throw new DomainError("Эта карта не входит в розыгрыш Пит-стопа", 400);
    }

    const claimed = choice.cardId
      ? await claimFreeMarketCard(ctx, template, teamRow, choice.cardId, day)
      : null;

    const updatedPlain = toTeam(teamRow, [], template, false, false, day);
    const stepOutcome = resolveBoardTurn({
      team: updatedPlain,
      template,
      leaderTrackPosition: leaderPos,
      cellOverride: { ...cell, type: "start" },
    });

    const summary =
      `${cell.label} (кл. ${cell.position}, кубик ${pending.dice}): ` +
      (claimed ? `получена бесплатно «${claimed.name}» · ` : "") +
      `Спираль ${teamRow.trackPosition} → ${stepOutcome.nextTrackPosition}`;

    const updatedRound = TeamRoundStateSchema.parse(teamRow.roundState ?? {});
    const resolved: DigitalBoardTurn = {
      ...pending,
      toTrackPos: stepOutcome.nextTrackPosition,
      chosenCardIds: claimed ? [claimed.id] : [],
      status: "resolved",
      summary,
    };

    await ctx.tx
      .update(teams)
      .set({
        equipped: teamRow.equipped,
        inventory: teamRow.inventory,
        trackPosition: stepOutcome.nextTrackPosition,
        roundState: {
          ...updatedRound,
          digitalTurn: resolved,
        },
      })
      .where(eq(teams.id, teamRow.id));

    ctx.log({
      teamId: teamRow.id,
      kind: "step",
      amount: stepOutcome.nextTrackPosition - teamRow.trackPosition,
      data: {
        day,
        from: teamRow.trackPosition,
        to: stepOutcome.nextTrackPosition,
        currencyDelta: 0,
        boardCell: cell.label,
        summary,
      },
    });
    await saveLastRollOnEvent(ctx, buildLastRollEvent(teamRow, resolved));
    return resolved;
  }

  if (choice.type !== "upgrade") {
    throw new DomainError("Выберите до 2 деталей для Апгрейда", 400);
  }
  const uniqueIds = Array.from(new Set(choice.cardIds));
  if (uniqueIds.length > 2) {
    throw new DomainError("На клетке Апгрейд можно выбрать не более 2 деталей", 400);
  }
  const chosenCards = uniqueIds.map((cid) => {
    if (!pending.offeredCardIds.includes(cid)) {
      throw new DomainError("Выбранная деталь недоступна для Апгрейда", 400);
    }
    const card = template.cards.find((c) => c.id === cid);
    if (!card) throw new DomainError("Деталь не найдена", 404);
    return card;
  });
  const slotSet = new Set(chosenCards.map((c) => c.slotId));
  if (slotSet.size !== chosenCards.length) {
    throw new DomainError("Выберите детали для разных слотов ровера", 400);
  }

  const claimedNames: string[] = [];
  for (const c of chosenCards) {
    const claimed = await claimFreeMarketCard(ctx, template, teamRow, c.id, day);
    if (claimed) claimedNames.push(claimed.name);
  }

  const updatedPlain = toTeam(teamRow, [], template, false, false, day);
  const stepOutcome = resolveBoardTurn({
    team: updatedPlain,
    template,
    leaderTrackPosition: leaderPos,
    cellOverride: { ...cell, type: "start" },
  });

  const summary =
    `${cell.label} (кл. ${cell.position}, кубик ${pending.dice}): ` +
    (claimedNames.length > 0
      ? `заменено бесплатно (${claimedNames.map((n) => `«${n}»`).join(", ")}) · `
      : "сборка оставлена без замен · ") +
    `Спираль ${teamRow.trackPosition} → ${stepOutcome.nextTrackPosition}`;

  const updatedRound = TeamRoundStateSchema.parse(teamRow.roundState ?? {});
  const resolved: DigitalBoardTurn = {
    ...pending,
    toTrackPos: stepOutcome.nextTrackPosition,
    chosenCardIds: chosenCards.map((c) => c.id),
    status: "resolved",
    summary,
  };

  await ctx.tx
    .update(teams)
    .set({
      equipped: teamRow.equipped,
      inventory: teamRow.inventory,
      trackPosition: stepOutcome.nextTrackPosition,
      roundState: {
        ...updatedRound,
        digitalTurn: resolved,
      },
    })
    .where(eq(teams.id, teamRow.id));

  ctx.log({
    teamId: teamRow.id,
    kind: "step",
    amount: stepOutcome.nextTrackPosition - teamRow.trackPosition,
    data: {
      day,
      from: teamRow.trackPosition,
      to: stepOutcome.nextTrackPosition,
      currencyDelta: 0,
      boardCell: cell.label,
      summary,
    },
  });
  await saveLastRollOnEvent(ctx, buildLastRollEvent(teamRow, resolved));
  return resolved;
}

export async function finishDigitalTurnPhase(ctx: MutationContext) {
  const day = ctx.event.currentDay;
  const rows = await ctx.tx.select().from(teams).where(eq(teams.eventId, ctx.event.id));
  if (rows.length === 0) throw new DomainError("Добавьте команды перед ходом", 409);

  for (const row of rows) {
    const parsed = TeamRoundStateSchema.parse(row.roundState ?? {});
    let turn = parsed.digitalTurn && parsed.digitalTurn.day === day ? parsed.digitalTurn : null;
    if (!turn) {
      turn = await executeDigitalDiceRoll(ctx, row.id);
    }
    if (turn.status === "awaiting_buyoff") {
      turn = await resolveDigitalBoardChoice(ctx, row.id, { type: "buyoff", useBuyoff: false });
    } else if (turn.status === "awaiting_pitstop") {
      turn = await resolveDigitalBoardChoice(ctx, row.id, {
        type: "pitstop",
        cardId: turn.offeredCardIds[0] ?? null,
      });
    } else if (turn.status === "awaiting_upgrade") {
      turn = await resolveDigitalBoardChoice(ctx, row.id, { type: "upgrade", cardIds: [] });
    }
    ctx.alert({
      target: "team",
      teamId: row.id,
      text: `Итог дня ${day}: ${turn.summary}`,
      silent: true,
      ctaLabel: "Посмотреть поле",
      ctaPath: "/?tab=race",
    });
  }

  await ctx.tx
    .update(events)
    .set({ currentPhase: "summary", phaseEndsAt: null })
    .where(eq(events.id, ctx.event.id));
  ctx.log({ kind: "phase", data: { phase: "summary" } });
  return { teams: rows.length };
}
