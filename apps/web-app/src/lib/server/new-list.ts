import type { NewListValues, WishEvent } from "#lib/types.ts";

import { eventIn, type EventForm } from "./events.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the API takes for a new list (docs/api.md): its event is one there is, or a new one. */
export interface NewList {
  name: string;
  eventId?: string;
  event?: EventForm;
}

/**
 * The fields of a new list (#lib/NewListFields.svelte): its name, and the event it is for, none, one
 * there is or one made with it. Returns what the API takes, or what is wrong, with what was typed.
 */
export function newListIn(form: FormData): {
  values: NewListValues;
  list?: NewList;
  error?: string;
  /** The fields the error is about: those of the list, or those of its new event. */
  about?: "list" | "event";
} {
  const name = String(form.get("name") ?? "").trim();
  const eventId = String(form.get("eventId") ?? "");
  const event = eventIn(form, "event.");
  const values: NewListValues = { name, eventId, event: event.values };
  if (!name || name.length > 100) return { values, error: "invalid_name", about: "list" };
  if (eventId === "new") {
    return event.fields
      ? { values, list: { name, event: event.fields } }
      : { values, error: event.error, about: "event" };
  }
  if (!eventId) return { values, list: { name } };
  if (!UUID.test(eventId)) return { values, error: "invalid_request", about: "list" };
  return { values, list: { name, eventId } };
}

/** The errors of the API that are about the event of a new list. */
export const aboutEvent = (code: string) => code === "event_over" || code === "would_lift_secret";

/** The events a new list can be for: those the person is in and whose day is not over. */
export const eventsToCome = (events: readonly WishEvent[]) =>
  events
    .filter((event) => !event.over && !event.left)
    .map(({ id, name, kind, date }) => ({ id, name, kind, date }));
