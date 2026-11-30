import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";

import { migrationsFolder } from "./migrate.js";
import * as schema from "./schema.js";

/** The migrations up to one of them, as an older release shipped them. */
function migrationsUpTo(tag: string): string {
  const folder = mkdtempSync(join(tmpdir(), "wishalia-migrations-"));
  cpSync(migrationsFolder, folder, { recursive: true });
  const journalPath = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
  const end = journal.entries.findIndex((entry) => entry.tag === tag);
  journal.entries = journal.entries.slice(0, end + 1);
  writeFileSync(journalPath, JSON.stringify(journal));
  return folder;
}

describe("migration 0018 (events of lists, people of an event)", () => {
  it("makes every organiser the first person of their event, keeping the secret they lifted", async () => {
    const client = new PGlite();
    const db = drizzle(client, { schema });
    const older = migrationsUpTo("0017_share_addresses");
    try {
      await migrate(db, { migrationsFolder: older });
      await db.execute(sql`INSERT INTO users (id, display_name) VALUES
        ('00000000-0000-4000-8000-000000000001', 'Alex')`);
      await db.execute(sql`INSERT INTO events (id, owner_id, name, date, revealed_at) VALUES
        ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-000000000001', 'Noël', '2025-12-25', '2025-12-29T08:00:00Z'),
        ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-000000000001', 'Anniversaire', '2027-03-01', NULL)`);

      await migrate(db, { migrationsFolder });

      const members = await db.select().from(schema.eventMembers).orderBy(schema.eventMembers.eventId);
      expect(members.map(({ eventId, userId, revealedAt }) => ({ eventId, userId, revealedAt }))).toEqual([
        {
          eventId: "00000000-0000-4000-8000-0000000000e1",
          userId: "00000000-0000-4000-8000-000000000001",
          revealedAt: new Date("2025-12-29T08:00:00Z"),
        },
        {
          eventId: "00000000-0000-4000-8000-0000000000e2",
          userId: "00000000-0000-4000-8000-000000000001",
          revealedAt: null,
        },
      ]);
      const columns = await db.execute<{ column_name: string }>(
        sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'events'`,
      );
      expect(columns.rows.map((row) => row.column_name)).not.toContain("revealed_at");
    } finally {
      rmSync(older, { recursive: true, force: true });
      await client.close();
    }
  }, 30_000);
});
