ALTER TABLE "auctions" ADD COLUMN "seller_team_id" text;--> statement-breakpoint
ALTER TABLE "auctions" ADD COLUMN "stat_penalties" jsonb DEFAULT '{}'::jsonb NOT NULL;