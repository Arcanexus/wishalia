<script lang="ts">
  import { DEFAULT_REVEAL_DELAY_DAYS } from "@wishalia/domain";
  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";
  import { onMount, untrack } from "svelte";

  import EventFields from "./EventFields.svelte";
  import type { EventKind, NewListValues } from "./types.ts";

  /**
   * The fields of a new list: its name, and the event it is for if there is one, chosen or made
   * with it (docs/events.md). The event's own fields only show once « a new event » is chosen, by
   * the style sheet alone, so also without JavaScript.
   */
  let {
    events,
    values = null,
    error = null,
    eventError = null,
    required = true,
  }: {
    /** The events to come the person is in. */
    events: { id: string; name: string; kind: EventKind; date: string }[];
    /** What was typed, after a refusal. */
    values?: NewListValues | null;
    error?: string | null;
    eventError?: string | null;
    /** Not while the form can go without a new list. */
    required?: boolean;
  } = $props();

  const i18n = useI18n();
  const all = $derived(appMessages(i18n.locale));
  const m = $derived(all.newList);
  const id = $props.id();
  // What is typed stays in the field when an error appears
  let name = $derived(values?.name ?? "");
  let chosen = $state(untrack(() => values?.eventId ?? ""));
  let hydrated = $state(false);
  onMount(() => (hydrated = true));
</script>

<div class="new-list">
  <label for="{id}-nom">{m.name}</label>
  <input
    id="{id}-nom"
    name="name"
    required={hydrated && required}
    maxlength="100"
    placeholder={all.home.newListPlaceholder}
    bind:value={name}
    aria-invalid={error === "invalid_name" ? "true" : undefined}
  />
  {#if error}
    <p class="notice error" role="alert">
      {error === "invalid_name"
        ? all.home.invalidName
        : (all.listEvent.errors[error] ?? all.listSettings.failed)}
    </p>
  {/if}
  <label for="{id}-evenement">{m.event}</label>
  <select id="{id}-evenement" name="eventId" bind:value={chosen}>
    <option value="">{m.none}</option>
    {#each events as event (event.id)}
      <option value={event.id}>{event.name} · {i18n.fmt.day(event.date)}</option>
    {/each}
    <option value="new">{m.create}</option>
  </select>
  <div class="event">
    <EventFields
      prefix="event."
      values={values?.event.name || values?.event.date
        ? values.event
        : { name: "", kind: "other", date: "", revealDelayDays: DEFAULT_REVEAL_DELAY_DAYS }}
      error={eventError}
      required={hydrated && required && chosen === "new"}
    />
  </div>
</div>

<style>
  .new-list {
    display: grid;
    gap: 0.4rem;
  }
  label + input,
  .notice {
    margin: 0 0 0.6rem;
  }
  .event {
    margin-top: 0.75rem;
    padding: 1rem 1rem 0;
    border: 1px solid var(--border);
    border-radius: 12px;
  }
  /* Only for a new event: decided by the choice itself, with or without JavaScript */
  .new-list:not(:has(option[value="new"]:checked)) .event {
    display: none;
  }
</style>
