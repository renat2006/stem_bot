import { randomUUID } from "node:crypto";
import { GameTemplateSchema, syncWarehouseItems, TeamRoundStateSchema } from "@stem/shared";
import { and, desc, eq, inArray, lte } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import {
  type AuctionRow,
  auctions,
  captainRequests,
  cardStock,
  type EventRow,
  events,
  ledger,
  marketListings,
  members,
  proposals,
  teams,
} from "../../db/schema.js";

export type Reader = Db | Tx;

export async function loadEvent(db: Reader, eventId: string) {
  const [event] = await db.select().from(events).where(eq(events.id, eventId));
  if (!event) throw new Error(`Event ${eventId} not found`);
  return event;
}

export async function settleSingleAuctionLot(
  tx: Tx,
  event: EventRow,
  lot: AuctionRow,
  now = new Date(),
): Promise<{
  winnerTeamId: string | null;
  sellerTeamId: string | null;
  sellerGain: number;
  returnedToSeller: boolean;
}> {
  const template = GameTemplateSchema.parse(event.template);
  const incomingPenalties = lot.statPenalties ?? {};
  await tx.update(auctions).set({ status: "settled", endsAt: now }).where(eq(auctions.id, lot.id));

  if (lot.leaderTeamId) {
    const [winner] = await tx.select().from(teams).where(eq(teams.id, lot.leaderTeamId));
    let sellerGain = 0;
    if (winner) {
      const card = template.cards.find((c) => c.id === lot.cardId);
      const slotEmpty = card ? !winner.equipped[card.slotId] : false;
      const nextEquipped =
        card && slotEmpty ? { ...winner.equipped, [card.slotId]: card.id } : winner.equipped;
      const nextInventory = card && slotEmpty ? winner.inventory : [...winner.inventory, lot.cardId];
      const nextBadges = winner.badges.includes("Победитель торгов")
        ? winner.badges
        : [...winner.badges, "Победитель торгов"];
      const prevRound = TeamRoundStateSchema.parse(winner.roundState ?? {});
      const syncedWarehouse = syncWarehouseItems(
        winner.inventory,
        prevRound.warehouseItems,
        event.currentDay,
      );
      const nextEquippedPenalties = { ...prevRound.equippedCardPenalties };
      if (card && slotEmpty && Object.keys(incomingPenalties).length > 0) {
        nextEquippedPenalties[card.slotId] = incomingPenalties;
      }
      const nextWarehouseItems =
        card && slotEmpty
          ? syncedWarehouse
          : [
              ...syncedWarehouse,
              {
                id: `wh-${randomUUID()}`,
                cardId: lot.cardId,
                storedDay: event.currentDay,
                idleDays: 0,
                statPenalties: incomingPenalties,
                lastDecayedDay: 0,
              },
            ];

      await tx
        .update(teams)
        .set({
          heldCurrency: Math.max(0, winner.heldCurrency - lot.currentBid),
          equipped: nextEquipped,
          inventory: nextInventory,
          badges: nextBadges,
          roundState: {
            ...prevRound,
            warehouseItems: nextWarehouseItems,
            equippedCardPenalties: nextEquippedPenalties,
          },
        })
        .where(eq(teams.id, winner.id));
    }

    if (lot.sellerTeamId) {
      const [seller] = await tx.select().from(teams).where(eq(teams.id, lot.sellerTeamId));
      if (seller) {
        const fee = Math.floor((lot.currentBid * template.features.p2pFeePercent) / 100);
        sellerGain = Math.max(1, lot.currentBid - fee);
        await tx
          .update(teams)
          .set({ currency: seller.currency + sellerGain })
          .where(eq(teams.id, seller.id));
      }
    }

    return {
      winnerTeamId: winner?.id ?? null,
      sellerTeamId: lot.sellerTeamId ?? null,
      sellerGain,
      returnedToSeller: false,
    };
  }

  if (lot.sellerTeamId) {
    const [seller] = await tx.select().from(teams).where(eq(teams.id, lot.sellerTeamId));
    if (seller) {
      const prevRound = TeamRoundStateSchema.parse(seller.roundState ?? {});
      const syncedWarehouse = syncWarehouseItems(
        seller.inventory,
        prevRound.warehouseItems,
        event.currentDay,
      );
      await tx
        .update(teams)
        .set({
          inventory: [...seller.inventory, lot.cardId],
          roundState: {
            ...prevRound,
            warehouseItems: [
              ...syncedWarehouse,
              {
                id: `wh-${randomUUID()}`,
                cardId: lot.cardId,
                storedDay: event.currentDay,
                idleDays: 0,
                statPenalties: incomingPenalties,
                lastDecayedDay: 0,
              },
            ],
          },
        })
        .where(eq(teams.id, seller.id));
      return {
        winnerTeamId: null,
        sellerTeamId: seller.id,
        sellerGain: 0,
        returnedToSeller: true,
      };
    }
  }

  return { winnerTeamId: null, sellerTeamId: null, sellerGain: 0, returnedToSeller: false };
}

export async function settleExpiredAuctions(db: Db, eventId: string, now = new Date()): Promise<boolean> {
  const expired = await db
    .select({ id: auctions.id })
    .from(auctions)
    .where(and(eq(auctions.eventId, eventId), eq(auctions.status, "open"), lte(auctions.endsAt, now)));

  if (expired.length === 0) return false;

  return db.transaction(async (tx) => {
    const [event] = await tx.select().from(events).where(eq(events.id, eventId)).for("update");
    if (!event) return false;
    const due = await tx
      .select()
      .from(auctions)
      .where(and(eq(auctions.eventId, eventId), eq(auctions.status, "open"), lte(auctions.endsAt, now)));
    if (due.length === 0) return false;

    let version = event.version;
    for (const lot of due) {
      const res = await settleSingleAuctionLot(tx, event, lot, now);
      if (res.winnerTeamId) {
        version += 1;
        await tx.insert(ledger).values({
          eventId,
          version,
          teamId: res.winnerTeamId,
          kind: "auction-won",
          amount: -lot.currentBid,
          data: { cardId: lot.cardId, bid: lot.currentBid },
        });
      }
      if (res.sellerTeamId && res.sellerGain > 0) {
        version += 1;
        await tx.insert(ledger).values({
          eventId,
          version,
          teamId: res.sellerTeamId,
          kind: "team-auction-sold",
          amount: res.sellerGain,
          data: { cardId: lot.cardId, bid: lot.currentBid },
        });
      }
    }
    await tx.update(events).set({ version }).where(eq(events.id, eventId));
    return true;
  });
}

export async function loadEventGraph(
  db: Reader,
  eventId: string,
  feedTeamId: string | null,
  feedAll: boolean,
) {
  const [
    event,
    teamRows,
    memberRows,
    stockRows,
    proposalRows,
    captainRequestRows,
    listingRows,
    auctionRows,
    feedRows,
  ] = await Promise.all([
    loadEvent(db, eventId),
    db.select().from(teams).where(eq(teams.eventId, eventId)).orderBy(teams.createdAt),
    db.select().from(members).where(eq(members.eventId, eventId)).orderBy(members.joinedAt),
    db.select().from(cardStock).where(eq(cardStock.eventId, eventId)),
    db
      .select()
      .from(proposals)
      .where(and(eq(proposals.eventId, eventId), eq(proposals.status, "open")))
      .orderBy(desc(proposals.createdAt)),
    db
      .select()
      .from(captainRequests)
      .where(and(eq(captainRequests.eventId, eventId), eq(captainRequests.status, "pending")))
      .orderBy(desc(captainRequests.createdAt)),
    db
      .select()
      .from(marketListings)
      .where(and(eq(marketListings.eventId, eventId), eq(marketListings.status, "open")))
      .orderBy(desc(marketListings.createdAt)),
    db
      .select()
      .from(auctions)
      .where(eq(auctions.eventId, eventId))
      .orderBy(desc(auctions.createdAt))
      .limit(12),
    feedAll || feedTeamId
      ? db
          .select()
          .from(ledger)
          .where(
            feedAll
              ? eq(ledger.eventId, eventId)
              : and(eq(ledger.eventId, eventId), inArray(ledger.teamId, [feedTeamId ?? ""])),
          )
          .orderBy(desc(ledger.id))
          .limit(150)
      : Promise.resolve([]),
  ]);
  return {
    event,
    teamRows,
    memberRows,
    stockRows,
    proposalRows,
    captainRequestRows,
    listingRows,
    auctionRows,
    feedRows,
  };
}

export async function findMember(db: Reader, eventId: string, userId: number) {
  const [member] = await db
    .select()
    .from(members)
    .where(and(eq(members.eventId, eventId), eq(members.userId, userId)));
  return member ?? null;
}

export async function activeEventId(db: Reader): Promise<string | null> {
  const [event] = await db.select({ id: events.id }).from(events).orderBy(desc(events.createdAt)).limit(1);
  return event?.id ?? null;
}
