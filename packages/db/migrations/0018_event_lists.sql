CREATE TABLE "event_members" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"revealed_at" timestamp with time zone,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_members_event_id_user_id_pk" PRIMARY KEY("event_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "invite_token_hash" text;--> statement-breakpoint
ALTER TABLE "wish_lists" ADD COLUMN "event_id" uuid;--> statement-breakpoint
ALTER TABLE "event_members" ADD CONSTRAINT "event_members_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_members" ADD CONSTRAINT "event_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_members_user_idx" ON "event_members" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "wish_lists" ADD CONSTRAINT "wish_lists_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "events_invite_idx" ON "events" USING btree ("invite_token_hash");--> statement-breakpoint
CREATE INDEX "wish_lists_event_idx" ON "wish_lists" USING btree ("event_id");--> statement-breakpoint
-- Every event's organiser is its first member, and keeps the secret they had lifted
INSERT INTO "event_members" ("event_id", "user_id", "revealed_at", "joined_at")
  SELECT "id", "owner_id", "revealed_at", "created_at" FROM "events";--> statement-breakpoint
ALTER TABLE "events" DROP COLUMN "revealed_at";
