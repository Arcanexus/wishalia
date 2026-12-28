<script lang="ts">
  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  import Icon from "@wishalia/ui/Icon.svelte";

  import type { Gift, Given } from "./types.ts";

  /** Who gave what, and the words they left: only ever given once the secret is lifted. */
  let { gifts, given, none }: { gifts: Gift[]; given?: Given | undefined; none: string } = $props();

  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).gifts);
  const what = (gift: Gift) =>
    gift.amountCents !== null
      ? i18n.fmt.money(gift.amountCents)
      : gift.units !== null && gift.units > 1
        ? m.copies(gift.units)
        : m.gave;
  /** « 20 € sur 50 € », « 2 sur 4 »: how far it went; nothing for a gift given whole. */
  const sum = $derived.by(() => {
    if (given?.copies) return m.outOf(String(given.copies.given), String(given.copies.wanted));
    if (!given?.amounts) return null;
    const total = i18n.fmt.money(given.amounts.totalCents);
    const { targetCents } = given.amounts;
    return targetCents === null ? total : m.outOf(total, i18n.fmt.money(targetCents));
  });
</script>

{#snippet givers()}
  <ul class="gifts">
    {#each gifts as gift, index (index)}
      <li>
        <span><strong>{gift.name ?? m.anonymous}</strong>{m.what(what(gift))}</span>
        {#if gift.message}<blockquote>{m.quote(gift.message)}</blockquote>{/if}
      </li>
    {/each}
  </ul>
{/snippet}

{#if gifts.length === 0}
  <p class="muted none">{none}</p>
{:else if given}
  {@const state = given.complete ? m.complete : m.partial}
  <!-- Complete or not: an icon and its colour, its words on hover and for screen readers. The icon
       goes above the names with how much was given, or next to them for a gift given whole -->
  <div class="given" class:whole={!sum} class:complete={given.complete}>
    <p title={state}>
      <Icon name={given.complete ? "check" : "clock"} size="1.2rem" />
      <span class="visually-hidden">{state}</span>
      {#if sum}<span>{sum}</span>{/if}
    </p>
    {@render givers()}
  </div>
{:else}
  {@render givers()}
{/if}

<style>
  .none {
    margin: 0.25rem 0 0;
  }
  .gifts {
    margin: 0.5rem 0 0;
    padding-left: 1.25rem;
  }
  .given {
    margin-top: 0.5rem;
  }
  .given > p {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    font-weight: 600;
  }
  .given.complete > p {
    color: var(--link);
  }
  .given > .gifts {
    margin-top: 0.25rem;
  }
  .given.whole {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
  }
  .given.whole > p {
    min-height: 1.5em;
  }
  .given.whole > .gifts {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li + li {
    margin-top: 0.35rem;
  }
  blockquote {
    margin: 0.2rem 0 0;
    padding-left: 0.75rem;
    border-left: 3px solid var(--border);
    font-style: italic;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
</style>
