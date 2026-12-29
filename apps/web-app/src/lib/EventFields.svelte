<script lang="ts">
  import { appMessages } from "@wishalia/i18n/messages/app";
  import { DEFAULT_REVEAL_DELAY_DAYS } from "@wishalia/domain";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  import { EVENT_KINDS } from "./format.ts";

  /** The fields of an event, shared by the creation and the settings forms. */
  let {
    values = null,
    error = null,
    frozen = false,
    required = true,
    prefix = "",
  }: {
    values?: { name: string; kind: string; date: string; revealDelayDays: number | string } | null;
    error?: string | null;
    /** Once the secret is lifted, the date and the delay no longer change. */
    frozen?: boolean;
    /** Not while the form can go without them: a new list for no event. */
    required?: boolean;
    /** In front of the fields' names, in a form that has others (#lib/NewListFields.svelte). */
    prefix?: string;
  } = $props();

  const i18n = useI18n();
  const all = $derived(appMessages(i18n.locale));
  const m = $derived(all.eventFields);
  // What is typed stays in the fields when an error appears, until other values come
  let name = $derived(values?.name ?? "");
  let date = $derived(values?.date ?? "");
  let delay = $derived(values?.revealDelayDays ?? DEFAULT_REVEAL_DELAY_DAYS);
  const field = (which: string) =>
    error === `invalid_${which}` ||
    (error === "would_lift_secret" && (which === "date" || which === "delay")) ||
    (error === "event_over" && which === "date")
      ? "true"
      : undefined;
</script>

{#if error}
  <p class="notice error" role="alert">{m.errors[error] ?? m.failed}</p>
{/if}
<div class="fields">
  <div class="wide">
    <label for="event-name">{m.name}</label>
    <input
      id="event-name"
      name="{prefix}name"
      {required}
      maxlength="100"
      placeholder={m.namePlaceholder}
      bind:value={name}
      aria-invalid={field("name")}
    />
  </div>
  <div>
    <label for="event-kind">{m.kind}</label>
    <select id="event-kind" name="{prefix}kind">
      {#each EVENT_KINDS as kind (kind)}
        <option value={kind} selected={(values?.kind ?? "other") === kind}>{all.eventKinds[kind]}</option>
      {/each}
    </select>
  </div>
  <div>
    <label for="event-date">{m.date}</label>
    <input
      id="event-date"
      name="{prefix}date"
      type="date"
      {required}
      readonly={frozen}
      bind:value={date}
      aria-invalid={field("date")}
    />
  </div>
  <div class="wide">
    <label for="event-delay">{m.delay}</label>
    <div class="delay">
      <input
        id="event-delay"
        name="{prefix}revealDelayDays"
        type="number"
        inputmode="numeric"
        min="0"
        max="365"
        {required}
        readonly={frozen}
        bind:value={delay}
        aria-describedby="event-delay-aide"
        aria-invalid={field("delay")}
      />
      <span>{m.delayUnit}</span>
    </div>
    <p id="event-delay-aide" class="muted help">
      {frozen ? m.frozen : m.delayHelp}
    </p>
  </div>
</div>

<style>
  .fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
    margin-bottom: 1rem;
  }
  .wide {
    grid-column: 1 / -1;
  }
  .delay {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  .delay input {
    width: 6rem;
  }
  .help {
    font-size: 0.95rem;
    margin: 0.4rem 0 0;
  }
  .notice {
    margin: 0 0 1rem;
  }
  @media (max-width: 30rem) {
    .fields {
      grid-template-columns: 1fr;
    }
  }
</style>
