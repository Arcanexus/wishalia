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

const id = (end: string) => `00000000-0000-4000-8000-${end.padStart(12, "0")}`;

describe("migration 0021 (since when a list is for its event)", () => {
  it("reads it from the history of the items, or from the list when it was empty", async () => {
    const client = new PGlite();
    const db = drizzle(client, { schema });
    const older = migrationsUpTo("0020_event_reveal_next_day");
    try {
      await migrate(db, { migrationsFolder: older });
      await db.execute(sql`INSERT INTO users (id, display_name) VALUES (${id("1")}, 'Alex')`);
      await db.execute(sql`INSERT INTO events (id, owner_id, name, date) VALUES
        (${id("e1")}, ${id("1")}, 'Noël', '2026-12-25'), (${id("e2")}, ${id("1")}, 'Fête', '2026-06-01')`);
      await db.execute(sql`INSERT INTO wish_lists (id, owner_id, name, event_id, created_at) VALUES
        (${id("a1")}, ${id("1")}, 'Noël', ${id("e1")}, '2026-11-01T00:00:00Z'),
        (${id("a2")}, ${id("1")}, 'Vide', ${id("e1")}, '2026-11-02T00:00:00Z'),
        (${id("a3")}, ${id("1")}, 'Sans événement', NULL, '2026-11-03T00:00:00Z')`);
      await db.execute(
        sql`INSERT INTO wishes (id, list_id, title) VALUES (${id("b1")}, ${id("a1")}, 'Vélo')`,
      );
      const entry = (
        event: string,
        at: string,
      ) => sql`INSERT INTO item_events (wish_id, type, payload, visibility, at)
        VALUES (${id("b1")}, 'added_to_event', ${JSON.stringify({ eventId: id(event), listId: id("a1") })}::jsonb, 'owner', ${at})`;
      await db.execute(entry("e1", "2026-11-30T09:00:00Z"));
      await db.execute(entry("e2", "2026-12-05T09:00:00Z"));
      // Chosen for the event on its own, before its list: not the day the list entered it
      await db.execute(sql`INSERT INTO item_events (wish_id, type, payload, visibility, at)
        VALUES (${id("b1")}, 'added_to_event', ${JSON.stringify({ eventId: id("e1") })}::jsonb, 'owner', '2026-12-10T09:00:00Z')`);

      await migrate(db, { migrationsFolder });

      const lists = await db.select().from(schema.wishLists).orderBy(schema.wishLists.id);
      expect(lists.map((list) => list.eventSince)).toEqual([
        new Date("2026-11-30T09:00:00Z"),
        new Date("2026-11-02T00:00:00Z"),
        null,
      ]);
    } finally {
      rmSync(older, { recursive: true, force: true });
      await client.close();
    }
  }, 30_000);
});
