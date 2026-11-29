CREATE TABLE "share_addresses" (
	"address" text PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"share_link_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone,
	CONSTRAINT "share_addresses_form" CHECK ("share_addresses"."address" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("share_addresses"."address") BETWEEN 4 AND 40)
);
--> statement-breakpoint
ALTER TABLE "share_addresses" ADD CONSTRAINT "share_addresses_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_addresses" ADD CONSTRAINT "share_addresses_share_link_id_share_links_id_fk" FOREIGN KEY ("share_link_id") REFERENCES "public"."share_links"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "share_addresses_current_idx" ON "share_addresses" USING btree ("share_link_id") WHERE "share_addresses"."released_at" IS NULL;--> statement-breakpoint
CREATE INDEX "share_addresses_link_idx" ON "share_addresses" USING btree ("share_link_id");