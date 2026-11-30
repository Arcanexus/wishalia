CREATE TYPE "public"."event_visibility" AS ENUM('private', 'public');--> statement-breakpoint
ALTER TABLE "share_links" DROP CONSTRAINT "share_links_open_list";--> statement-breakpoint
ALTER TABLE "event_members" ADD COLUMN "left_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "visibility" "event_visibility" DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE "share_links" ADD CONSTRAINT "share_links_open_list" CHECK ("share_links"."open_token" IS NULL OR ("share_links"."scope" = 'list' AND "share_links"."list_id" IS NOT NULL) OR ("share_links"."scope" = 'event' AND "share_links"."event_id" IS NOT NULL));