import { schema } from "@wishalia/db";
import { LOCALE_CHOICES, parseLocale } from "@wishalia/i18n";
import { eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { first, parse, userId } from "../../http.js";
import type { ManageDeps } from "./index.js";

/** What a person changes about themselves: their name, how the apps look and speak to them. */
export const mePatch = z
  .object({
    displayName: z.string().trim().min(1).max(80),
    theme: z.enum(["auto", "neutral", "christmas"]),
    mode: z.enum(["device", "light", "dark"]),
    // « auto »: the browser's language (docs/i18n.md), stored as null
    locale: z.enum(LOCALE_CHOICES as [string, ...string[]]),
  })
  .partial()
  .strict();

type UserRow = typeof schema.users.$inferSelect;

interface Features {
  images: boolean;
  invitations: boolean;
  mcp: boolean;
}

const me = (row: UserRow, features: Features, publicOrigin: string) => ({
  id: row.id,
  displayName: row.displayName,
  email: row.email,
  theme: row.theme,
  mode: row.mode,
  locale: parseLocale(row.locale) ?? "auto",
  /**
   * What this server offers them: images need the S3 bucket and imgproxy (docs/images.md), only an
   * owner invites (docs/authentication.md), and assistants need the API's host (docs/mcp.md).
   */
  features,
  /** The guests' host, before a readable address (docs/addresses.md): « https://wish.example.com ». */
  publicOrigin,
});

export const meRoutes: FastifyPluginAsync<
  ManageDeps & { publicOrigin: string; mcp: boolean; invites: (email: string | null) => boolean }
> = async (app, { db, images, publicOrigin, mcp, invites }) => {
  const origin = new URL(publicOrigin).origin;
  const answer = (row: UserRow) =>
    me(row, { images: images !== null, invitations: invites(row.email), mcp }, origin);
  /** The signed-in person and their display settings: what the app shows in its header. */
  app.get("/me", async (request) => {
    return answer(
      first(
        await db
          .select()
          .from(schema.users)
          .where(eq(schema.users.id, userId(request))),
      ),
    );
  });

  /** The settings follow the person on every device (docs/branding.md, « Theme settings »). */
  app.patch("/me", async (request) => {
    const { locale, ...patch } = parse(mePatch, request.body);
    const rows = await db
      .update(schema.users)
      .set(locale === undefined ? patch : { ...patch, locale: locale === "auto" ? null : locale })
      .where(eq(schema.users.id, userId(request)))
      .returning();
    return answer(first(rows));
  });
};
