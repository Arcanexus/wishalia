ALTER TABLE "wishes" ADD COLUMN "origin_id" uuid;--> statement-breakpoint
ALTER TABLE "wishes" ADD COLUMN "carries_gifts" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wishes" ADD CONSTRAINT "wishes_origin_id_wishes_id_fk" FOREIGN KEY ("origin_id") REFERENCES "public"."wishes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wishes_origin_idx" ON "wishes" USING btree ("origin_id") WHERE "wishes"."origin_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "wishes" ADD CONSTRAINT "wishes_origin" CHECK (NOT "wishes"."carries_gifts" OR "wishes"."origin_id" IS NOT NULL);