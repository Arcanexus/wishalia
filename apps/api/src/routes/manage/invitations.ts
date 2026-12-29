import { schema } from "@wishalia/db";
import { asc, eq, lt } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { mayCreateAccount } from "../../auth/auth.js";
import { invitationMail, type Mailer } from "../../auth/mailer.js";
import type { Config } from "../../config.js";
import { first, HttpError, notFound, parse } from "../../http.js";
import { createRateLimiter } from "../../rate-limit.js";
import { hashToken, newToken } from "../../tokens.js";
import type { ManageDeps } from "./index.js";

type InvitationRow = typeof schema.accountInvitations.$inferSelect;

/** Long enough for a relative who reads their emails once a week. */
export const INVITATION_DAYS = 14;
const DAY_MS = 24 * 3600 * 1000;
/** An address whose invitation ended that long ago is forgotten. */
const FORGET_DAYS = 30;
/** Emails to people who asked for nothing: a few at a time. */
export const INVITATIONS_PER_MINUTE = 5;

const invitationInput = z
  .object({
    email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
    name: z.string().trim().min(1).max(80),
  })
  .strict();
const invitationParams = z.object({ invitationId: z.uuid() });

/** Never its link: it goes to the invited person's mailbox, and only there. */
const shown = (row: InvitationRow, now: Date) => ({
  id: row.id,
  email: row.email,
  name: row.name,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
  expired: row.expiresAt.getTime() <= now.getTime(),
});

/**
 * The relatives invited to have an account (docs/authentication.md, « Inviting a relative »): by
 * the owners of the server only, who see one another's. Not in the API v1.
 */
export const accountInvitationRoutes: FastifyPluginAsync<
  ManageDeps & { config: Config; mailer: Mailer | undefined }
> = async (app, { config, db, now, mailer }) => {
  const { accountInvitations, users } = schema;
  const limiter = createRateLimiter(INVITATIONS_PER_MINUTE);

  /** The owner asking, and the way their emails go; anyone else is refused. */
  const inviting = (request: { user: { id: string; displayName: string; email: string } | null }) => {
    const { user } = request;
    if (!user || !mayCreateAccount(config, user.email)) throw new HttpError(403, "owner_only");
    if (!mailer) throw new HttpError(409, "email_off");
    return { user, mailer };
  };

  /** A fresh link, in place of any former one, then its email. */
  async function invite(
    asked: ReturnType<typeof inviting>,
    { email, name }: { email: string; name: string },
    locale: Parameters<typeof invitationMail>[2],
  ) {
    const at = now();
    if (!limiter.hit(asked.user.id, at).allowed) throw new HttpError(429, "rate_limited");
    const token = newToken();
    const values = {
      name,
      tokenHash: hashToken(token),
      inviterId: asked.user.id,
      createdAt: at,
      expiresAt: new Date(at.getTime() + INVITATION_DAYS * DAY_MS),
    };
    const row = first(
      await db
        .insert(accountInvitations)
        .values({ email, ...values })
        .onConflictDoUpdate({ target: accountInvitations.email, set: values })
        .returning(),
    );
    const url = new URL(`/invitation/${token}`, config.APP_ORIGIN).toString();
    try {
      await asked.mailer.send(
        invitationMail(
          config.APP_NAME,
          { to: email, name, inviter: asked.user.displayName, url, days: INVITATION_DAYS },
          locale,
        ),
      );
    } catch (failure) {
      app.log.error({ err: failure }, "invitation email not sent");
      // Kept in the list, to be sent again
      throw new HttpError(502, "email_failed");
    }
    return shown(row, at);
  }

  app.get("/invitations", async (request) => {
    inviting(request);
    const at = now();
    const rows = await db.select().from(accountInvitations).orderBy(asc(accountInvitations.createdAt));
    return rows.map((row) => shown(row, at));
  });

  app.post("/invitations", async (request, reply) => {
    const asked = inviting(request);
    const input = parse(invitationInput, request.body);
    await db
      .delete(accountInvitations)
      .where(lt(accountInvitations.expiresAt, new Date(now().getTime() - FORGET_DAYS * DAY_MS)));
    const [account] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
    if (account) throw new HttpError(409, "has_account");
    return reply.status(201).send(await invite(asked, input, request.locale));
  });

  /** The email again, with a new link good for as long: the former one stops. */
  app.post("/invitations/:invitationId/resend", async (request) => {
    const asked = inviting(request);
    const { invitationId } = parse(invitationParams, request.params);
    const [row] = await db.select().from(accountInvitations).where(eq(accountInvitations.id, invitationId));
    if (!row) throw notFound();
    return invite(asked, row, request.locale);
  });

  /** Its link stops, and its address is forgotten. */
  app.delete("/invitations/:invitationId", async (request, reply) => {
    inviting(request);
    const { invitationId } = parse(invitationParams, request.params);
    const gone = await db
      .delete(accountInvitations)
      .where(eq(accountInvitations.id, invitationId))
      .returning({ id: accountInvitations.id });
    if (gone.length === 0) throw notFound();
    return reply.status(204).send();
  });
};
