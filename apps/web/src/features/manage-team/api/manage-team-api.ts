import type { LiveState } from "@stem/shared";
import { postJson } from "../../../shared/api/index.js";

export const rewardTeams = (teamIds: string[], amount: number, reason: string, comment?: string) =>
  postJson<LiveState>("/api/admin/reward", { teamIds, amount, reason, comment });
export const undoRewardBatch = () => postJson<LiveState>("/api/admin/reward/undo");
export const adjustTrack = (teamId: string, delta: number, reason?: string) =>
  postJson<LiveState>("/api/admin/track", { teamId, delta, reason });
export const createTeam = (name: string) => postJson<LiveState>("/api/admin/teams", { name });
export const setCaptain = (teamId: string, userId: number) =>
  postJson<LiveState>("/api/admin/captain", { teamId, userId });
export const removeMember = (userId: number) => postJson<LiveState>("/api/admin/remove-member", { userId });

export const renameTeam = (teamId: string, name: string) =>
  postJson<LiveState>("/api/admin/teams/rename", { teamId, name });

export const decideCaptainRequest = (requestId: string, decision: "approve" | "reject") =>
  postJson<LiveState>(`/api/admin/captain-requests/${encodeURIComponent(requestId)}/decision`, {
    decision,
  });
