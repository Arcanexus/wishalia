<script lang="ts">
  import { hasAddressRoom, MAX_LIST_ADDRESSES } from "@wishalia/domain";
  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  import AddressEditor from "./AddressEditor.svelte";
  import type { AddressAnswer, ReadableAddress } from "./types.ts";

  /**
   * The easy-to-type addresses of a share link, or of a public list's or event's open link
   * (docs/addresses.md): each with its copy button and its pencil, then a button for one more, as
   * long as the list or event has room (MAX_LIST_ADDRESSES for all its links together).
   */
  let {
    uid,
    linkId = null,
    addresses,
    used,
    kind = "list",
    suggestion,
    origin,
    answer = null,
  }: {
    /** Makes the ids of these editors unique on the page. */
    uid: string;
    /** The share link's id, sent with the forms; null for an open link (the page knows it). */
    linkId?: string | null;
    addresses: ReadableAddress[];
    /** How many the list or event has, all its links together. */
    used: number;
    kind?: "list" | "event";
    suggestion: string;
    /** The guests' host: « https://wish.example.com ». */
    origin: string;
    /** What a form about this link answered. */
    answer?: AddressAnswer | null;
  } = $props();

  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).readableAddress);
  const failureOf = (replaces: string | null) =>
    answer?.error && (answer.replaces ?? null) === replaces
      ? { error: answer.error, typed: answer.typed ?? "", suggestions: answer.suggestions ?? [] }
      : null;
  // The suggestion once: a second address is the person's own idea
  const next = $derived(addresses.some((one) => one.address === suggestion) ? "" : suggestion);
</script>

<p class="visually-hidden" role="status">
  {answer?.saved ? m.saved(answer.saved) : answer?.removed ? m.removed : ""}
</p>
{#each addresses as { address, url }, n (address)}
  <AddressEditor
    uid="{uid}-{n}"
    {linkId}
    current={address}
    currentUrl={url}
    suggestion={address}
    {origin}
    failure={failureOf(address)}
  />
{/each}
{#if hasAddressRoom(used)}
  {#key addresses.length}
    <AddressEditor
      uid="{uid}-plus"
      {linkId}
      current={null}
      currentUrl={null}
      suggestion={next}
      addLabel={addresses.length > 0 ? m.addMore : m.add}
      {origin}
      failure={failureOf(null)}
    />
  {/key}
{:else}
  <p class="muted full">{m.full[kind](MAX_LIST_ADDRESSES)}</p>
{/if}

<style>
  .full {
    margin: 0.5rem 0 0;
    font-size: 0.95rem;
  }
</style>
