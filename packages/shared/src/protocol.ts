import type { LiveBalanceDashboard } from "./advisor.js";
import type { BalanceReport, TeamComputedStats } from "./engine.js";
import type { ParetoCheckResult } from "./engine3.js";
import type {
  AuctionLot,
  DiagnosisDayConfig,
  GameState,
  GameTemplate,
  MissionDayConfig,
  P2PListing,
  Team,
  TemplateLexicon,
} from "./schema.js";

export type MemberRole = "captain" | "member";

export interface ViewerInfo {
  userId: number | null;
  displayName: string;
  isAdmin: boolean;
  botSurface: "player" | "admin";
  teamId: string | null;
  role: MemberRole | null;
  assignedLevers?: number[];
  needsJoin: boolean;
  isProduction: boolean;
}

export interface TeamWithStats extends Team {
  computedStats: TeamComputedStats;
}

export interface TeamMemberInfo {
  userId: number;
  displayName: string;
  username: string | null;
  role: MemberRole;
}

export interface ProposalInfo {
  id: string;
  teamId: string;
  cardId: string;
  listingId?: string | null;
  fromName: string;
  createdAt: string;
}

export interface CaptainRequestInfo {
  id: string;
  teamId: string;
  teamName: string;
  fromUserId: number;
  fromName: string;
  fromUsername: string | null;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
}

export interface FeedEntry {
  id: number;
  version: number;
  teamId: string | null;
  kind: string;
  amount: number | null;
  text: string;
  createdAt: string;
}

export interface TemplateSummary {
  id: string;
  title: string;
  theme: string;
  eventTag: string;
  objectName: string;
  totalDays: number;
  currencyName: string;
  currencyIcon: string;
}

export interface LiveState {
  eventId: string;
  version: number;
  serverTime: string;
  gameState: GameState;
  teams: TeamWithStats[];
  listings: P2PListing[];
  auctions: AuctionLot[];
  liveBalance: LiveBalanceDashboard;
  viewer: ViewerInfo;
  proposals: ProposalInfo[];
  captainRequests?: CaptainRequestInfo[];
  feed: FeedEntry[];
  members: Record<string, TeamMemberInfo[]>;
}

export interface RulesPayload {
  rulesVersion: number;
  template: GameTemplate;
  availableTemplates: TemplateSummary[];
  balanceReport: BalanceReport;
  lexicon?: TemplateLexicon;
  currentMissionDay?: MissionDayConfig;
  currentDiagnosisDay?: DiagnosisDayConfig;
  paretoCheck?: ParetoCheckResult;
}

export type GameSnapshot = LiveState & RulesPayload;

export type ClientMessage =
  | { type: "auth"; initData?: string; devUser?: string; mode?: "projector" }
  | { type: "ping" };

export type ServerMessage =
  | ({ type: "snapshot" } & GameSnapshot)
  | ({ type: "state" } & LiveState)
  | ({ type: "rules" } & RulesPayload)
  | { type: "pong"; serverTime: string }
  | { type: "error"; message: string };
