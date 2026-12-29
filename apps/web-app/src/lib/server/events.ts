import { fail, type RequestEvent } from "@sveltejs/kit";

import { DEFAULT_REVEAL_DELAY_DAYS } from "@wishalia/domain";

import { apiJson } from "#lib/server/api.ts";
import type { EventKind, Gift, HistoryEntry } from "#lib/types.ts";

type FormEvent = Pick<RequestEvent, "request">;

const KINDS: readonly EventKind[] = ["birthday", "christmas", "other"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface EventForm {
  name: string;
  kind: EventKind;
  date: string;
  revealDelayDays: number;
}

/**
 * The fields of an event in a form (#lib/EventFields.svelte, whose names start with `prefix`),
 * checked enough to say what is wrong in plain words; the API checks them again. Returns the
 * fields, or what is wrong, always with what was typed.
 */
export function eventIn(form: FormData, prefix = "") {
  const read = (field: string) => form.get(`${prefix}${field}`);
  const values = {
    name: String(read("name") ?? "").trim(),
    kind: String(read("kind") ?? "other") as EventKind,
    date: String(read("date") ?? ""),
    revealDelayDays: String(read("revealDelayDays") ?? DEFAULT_REVEAL_DELAY_DAYS).trim(),
  };
  const delay = Number(values.revealDelayDays);
  const error =
    !values.name || values.name.length > 100
      ? "invalid_name"
      : !DATE.test(values.date) || Number.isNaN(Date.parse(values.date))
        ? "invalid_date"
        : !Number.isInteger(delay) || delay < 0 || delay > 365
          ? "invalid_delay"
          : !KINDS.includes(values.kind)
            ? "invalid_request"
            : null;
  if (error) return { values, error };
  return { values, fields: { ...values, revealDelayDays: delay } satisfies EventForm };
}

/** The event form of a page: its fields, or a failure that keeps what was typed. */
export async function readEventForm(event: FormEvent, key: "create" | "update" | "newEvent") {
  const form = await event.request.formData();
  const { values, fields, error } = eventIn(form);
  if (!fields) return { failure: fail(400, { [key]: { error, ...values } }) };
  return { fields, form };
}

/**
 * Who gave what to an item for some events (null: for none), or for all of them without `eventIds`,
 * from its history: the contributions and reservations, without the withdrawn ones. The API only
 * gives these entries once the secret that keeps them is lifted (anti-spoil): before, the list is
 * empty.
 */
export function giftsFor(history: readonly HistoryEntry[], eventIds?: readonly (string | null)[]): Gift[] {
  const withdrawn = new Set(
    history
      .filter((entry) => entry.type === "contribution_withdrawn")
      .map((entry) => entry.payload.contributionId),
  );
  return history
    .filter(
      (entry) =>
        (entry.type === "contribution_added" || entry.type === "reserved") &&
        (!eventIds || eventIds.includes((entry.payload.eventId as string | undefined) ?? null)) &&
        !withdrawn.has(entry.payload.contributionId),
    )
    .map((entry) => ({
      eventId: typeof entry.payload.eventId === "string" ? entry.payload.eventId : null,
      name: typeof entry.payload.name === "string" ? entry.payload.name : null,
      amountCents: typeof entry.payload.amountCents === "number" ? entry.payload.amountCents : null,
      units: typeof entry.payload.units === "number" ? entry.payload.units : null,
      message: typeof entry.payload.message === "string" ? entry.payload.message : null,
    }));
}

/** The most items the API gives the history of at once. */
const HISTORIES_PER_CALL = 500;

/** The histories of items, by item id, in one call however long the list is (docs/api.md). */
export async function historiesOf(
  event: Parameters<typeof apiJson>[0],
  itemIds: readonly string[],
): Promise<Record<string, HistoryEntry[]>> {
  const calls: Promise<Record<string, HistoryEntry[]>>[] = [];
  for (let start = 0; start < itemIds.length; start += HISTORIES_PER_CALL) {
    const body = { itemIds: itemIds.slice(start, start + HISTORIES_PER_CALL) };
    calls.push(apiJson(event, "/manage/items/histories", { method: "POST", body }));
  }
  return Object.assign({}, ...(await Promise.all(calls))) as Record<string, HistoryEntry[]>;
}
