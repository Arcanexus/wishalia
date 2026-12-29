DROP INDEX "share_addresses_current_idx";--> statement-breakpoint
ALTER TABLE "share_addresses" ADD COLUMN "replaced_by" text;--> statement-breakpoint
-- A link had one address: those given up lead to the one it has now (docs/addresses.md)
UPDATE "share_addresses" AS "former" SET "replaced_by" = "current"."address"
FROM "share_addresses" AS "current"
WHERE "former"."released_at" IS NOT NULL
  AND "current"."released_at" IS NULL
  AND "current"."share_link_id" = "former"."share_link_id";
