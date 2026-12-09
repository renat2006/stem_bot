CREATE TABLE "captain_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"team_id" text NOT NULL,
	"from_user_id" bigint NOT NULL,
	"from_name" text NOT NULL,
	"from_username" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"decided_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "market_listings" ADD COLUMN "stat_penalties" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "captain_requests" ADD CONSTRAINT "captain_requests_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captain_requests" ADD CONSTRAINT "captain_requests_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "captain_requests_event_idx" ON "captain_requests" USING btree ("event_id","status");--> statement-breakpoint
CREATE INDEX "captain_requests_team_idx" ON "captain_requests" USING btree ("team_id","status");