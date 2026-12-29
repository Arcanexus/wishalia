<script lang="ts">
  import { appMessages } from "@wishalia/i18n/messages/app";
  import { viewMessages } from "@wishalia/i18n/messages/view";
  import { useI18n } from "@wishalia/ui/i18n.ts";
  import EventGauge from "@wishalia/ui/public/EventGauge.svelte";
  import ItemCard from "@wishalia/ui/public/ItemCard.svelte";
  import SeriesCard from "@wishalia/ui/public/SeriesCard.svelte";
  import type { PublicEvent, PublicItem } from "@wishalia/ui/public/types.ts";
  import { cardsOf, gauge, volumesOf } from "@wishalia/ui/public/view.ts";
  import type { Snippet } from "svelte";

  import Gifts from "./Gifts.svelte";
  import type { Gift, WishEvent } from "./types.ts";

  /**
   * What the owner was given, once the secret is lifted: the very cards, badges and gauges of the
   * guests' view, and under each one who gave how much, with the words they left (docs/events.md).
   */
  let {
    items,
    total = items,
    gifts,
    events,
    scope,
    extra,
    limit = Infinity,
  }: {
    items: PublicItem[];
    /** What the gauge counts, when a search hides some of the cards. */
    total?: PublicItem[];
    gifts: Record<string, Gift[]>;
    events: Pick<WishEvent, "id" | "name" | "kind" | "date">[];
    scope: "list" | "event";
    /** What the page adds to each card, volumes included: the owner's buttons. */
    extra?: Snippet<[PublicItem]>;
    /** How many cards are drawn, on a long list (docs/management-app.md). */
    limit?: number;
  } = $props();

  const i18n = useI18n();
  const v = $derived(viewMessages(i18n.locale).page);
  const m = $derived(appMessages(i18n.locale).gifts);
  const overall = $derived(gauge(total));
  const inside = $derived(volumesOf(items));
  // The events name the parts of a pool's bar; nothing more is given here
  const named = $derived(events.map((event): PublicEvent => ({ ...event, open: false })));
  /** The card already names who gave: the lines under it only when they say more. */
  const detailed = (id: string) =>
    (gifts[id] ?? []).some((gift) => gift.amountCents !== null || gift.message || (gift.units ?? 1) > 1);
</script>

{#snippet details(item: PublicItem)}
  {#if detailed(item.id)}
    <!-- « mine »: in a series, it takes the whole line under the volume -->
    <div class="mine"><Gifts gifts={gifts[item.id] ?? []} none="" /></div>
  {/if}
{/snippet}

{#snippet volume(item: PublicItem)}
  {@render details(item)}
  {@render extra?.(item)}
{/snippet}

{#if overall}
  <EventGauge gauge={overall} label={scope === "event" ? v.gaugeEvent : v.gaugeList} />
{/if}
{#if items.length === 0}
  <p class="muted">{m.nothing}</p>
{:else}
  <ul class="gift-cards">
    {#each cardsOf(items).slice(0, limit) as item (item.id)}
      {#if item.kind === "series"}
        <SeriesCard series={item} volumes={inside.get(item.id) ?? []} events={named} {scope} {volume}>
          {@render extra?.(item)}
        </SeriesCard>
      {:else}
        <ItemCard {item} events={named} {scope}>
          {@render details(item)}
          {#snippet footer()}{@render extra?.(item)}{/snippet}
        </ItemCard>
      {/if}
    {/each}
  </ul>
{/if}

<style>
  .gift-cards {
    list-style: none;
    padding: 0;
    margin: 1rem 0 1.5rem;
    display: grid;
    gap: 1rem;
  }
</style>
