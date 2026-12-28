ALTER TABLE "wish_lists" ADD COLUMN "event_since" timestamp with time zone;--> statement-breakpoint
-- Since when a list is for its event: the last time its items entered it with their list. A list that
-- was empty then has no such entry, and none of its gifts is older than the list itself.
UPDATE "wish_lists" SET "event_since" = coalesce((
  SELECT max("item_events"."at") FROM "item_events"
  WHERE "item_events"."type" = 'added_to_event'
    AND "item_events"."payload" ->> 'listId' = "wish_lists"."id"::text
    AND "item_events"."payload" ->> 'eventId' = "wish_lists"."event_id"::text
), "wish_lists"."created_at")
WHERE "wish_lists"."event_id" IS NOT NULL;
