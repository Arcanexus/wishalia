<script lang="ts">
  import { enhance } from "$app/forms";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";

  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";
  import ConfirmDelete from "#lib/ConfirmDelete.svelte";
  import Icon from "@wishalia/ui/Icon.svelte";
  import ListBadge from "@wishalia/ui/ListBadge.svelte";
  import IconButton from "#lib/IconButton.svelte";
  import NewListFields from "#lib/NewListFields.svelte";
  import QuickAdd from "#lib/QuickAdd.svelte";

  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).home);
  const removal = $derived(appMessages(i18n.locale).removal);
  const given = $derived(appMessages(i18n.locale).participations);

  /** What the person gave: an amount, or the copies they reserved. */
  const giftOf = (gift: { amountCents: number | null; units: number | null }) =>
    gift.amountCents !== null ? i18n.fmt.money(gift.amountCents) : given.reserved(gift.units ?? 1);

  const firstName = $derived(data.me.displayName.split(" ")[0] || data.me.displayName);
</script>

<svelte:head>
  <title>{m.title} · {data.appName}</title>
</svelte:head>

<h1>{m.hello(firstName)}</h1>

{#if page.url.searchParams.has("archivee")}
  <p class="notice" role="status">{m.archived}</p>
{:else if page.url.searchParams.has("supprimee")}
  <p class="notice" role="status">{m.deleted}</p>
{/if}
{#if form?.restore && "name" in form.restore}
  <p class="notice" role="status">{m.restored(form.restore.name)}</p>
{:else if form?.restore && "error" in form.restore}
  <p class="notice error" role="alert">{m.restoreFailed}</p>
{:else if form?.remove && "error" in form.remove}
  <p class="notice error" role="alert">{removal.failed}</p>
{/if}

<!-- The quick add goes to the first list that still changes (docs/frozen-lists.md) -->
<QuickAdd listName={data.lists.find((list) => !list.frozen)?.name ?? null} result={form?.add ?? null} />

<section aria-labelledby="listes-titre">
  <h2 id="listes-titre">{m.title}</h2>
  {#if data.lists.length === 0}
    <p class="muted">{m.none}</p>
  {:else}
    <ul class="lists">
      {#each data.lists as list (list.id)}
        <li>
          <a class="card list" href={resolve("/(app)/listes/[id]", { id: list.id })}>
            <ListBadge picture={list} size="medium" />
            <span class="text">
              <span class="name">{list.name}</span>
              <span class="muted">{m.count(list.itemCount)}</span>
              {#if list.event}
                <!-- Its event's day is its end date (docs/events.md) -->
                <span
                  class="muted ends"
                  title="{list.event.name} · {appMessages(i18n.locale).listEvent.endTip}"
                >
                  {#if list.frozen}
                    {@const state = appMessages(i18n.locale).frozen.state}
                    <span class="state" role="img" aria-label={state} title={state}>
                      <Icon name="frozen" size="1rem" />
                    </span>
                  {:else}
                    <Icon name="calendar" size="1rem" />
                  {/if}
                  <span>{i18n.fmt.shortDay(list.event.date)}</span>
                </span>
              {/if}
            </span>
            <span class="go" aria-hidden="true"><Icon name="chevronRight" /></span>
          </a>
        </li>
      {/each}
    </ul>
  {/if}

  <details class="card create" open={data.lists.length === 0 || Boolean(form?.createList)}>
    <summary><Icon name="plus" />{m.newList}</summary>
    <form method="POST" action="?/createList" use:enhance>
      <NewListFields
        events={data.events}
        values={form?.createList?.values ?? null}
        error={form?.createList?.about === "list" ? (form.createList.error ?? null) : null}
        eventError={form?.createList?.about === "event" ? (form.createList.error ?? null) : null}
      />
      <button type="submit"><Icon name="plus" />{m.create}</button>
    </form>
  </details>

  <p class="import">
    {m.importQuestion}
    <a href={resolve("/(app)/importer")}>{m.importLink}</a>
  </p>
</section>

<!-- The lists of others where the person gave, signed in: only their own gifts (docs/participations.md) -->
<section aria-labelledby="participations-titre" class="participations">
  <h2 id="participations-titre">{given.title}</h2>
  {#if data.participations.length === 0}
    <p class="muted">{given.none}</p>
  {:else}
    <p class="muted">{given.help}</p>
    <ul class="lists wide">
      {#each data.participations as one (one.key)}
        <li>
          <svelte:element
            this={one.url ? "a" : "div"}
            class="card list given"
            href={one.url ?? undefined}
            aria-label={one.url ? given.open(one.name) : undefined}
          >
            <span class="head">
              {#if one.picture}
                <ListBadge picture={one.picture} size="medium" />
              {:else}
                <span class="event-badge" aria-hidden="true"><Icon name="people" /></span>
              {/if}
              <span class="text">
                <span class="name">{one.name}</span>
                <span class="muted">{given.forWhom(i18n.fmt.list(one.owners))}</span>
              </span>
              {#if one.url}
                <span class="go" aria-hidden="true" title={given.openTip}><Icon name="external" /></span>
              {:else}
                <span class="go" role="img" aria-label={given.closed} title={given.closed}>
                  <Icon name="lock" />
                </span>
              {/if}
            </span>
            <span class="visually-hidden">{given.gifts(one.gifts.length)}</span>
            <ul class="gifts">
              {#each one.gifts as gift (gift.id)}
                <li>
                  <Icon name="gift" size="1rem" />
                  <span class="gift-title">
                    {gift.title}{#if one.kind === "event"}<span class="muted"> · {gift.listName}</span>{/if}
                  </span>
                  <span class="gift-what">{giftOf(gift)}</span>
                </li>
              {/each}
            </ul>
          </svelte:element>
        </li>
      {/each}
    </ul>
  {/if}
</section>

{#if data.archived.length > 0}
  <details class="archived">
    <summary>{m.archivedLists(data.archived.length)}</summary>
    <p class="muted">{m.archivedHelp}</p>
    <ul class="rows">
      {#each data.archived as list (list.id)}
        <li class="card row-item">
          <ListBadge picture={list} size="small" />
          <div class="text">
            <span class="name">{list.name}</span>
            <span class="muted">{m.count(list.itemCount)}</span>
          </div>
          <div class="buttons">
            <form method="POST" action="?/restoreList" use:enhance>
              <input type="hidden" name="listId" value={list.id} />
              <IconButton icon="restore" label={m.restore.label(list.name)} tip={m.restore.tip} />
            </form>
            <ConfirmDelete
              label={appMessages(i18n.locale).list.deleteLabel(list.name)}
              tip={appMessages(i18n.locale).list.deleteTip}
              title={removal.listTitle(list.name)}
              help={[removal.listHelp, removal.guests]}
              action="?/deleteList"
              fields={{ listId: list.id }}
            />
          </div>
        </li>
      {/each}
    </ul>
  </details>
{/if}

<style>
  .ends {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    overflow-wrap: normal;
  }
  .lists {
    list-style: none;
    padding: 0;
    margin: 0 0 1.5rem;
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  }
  /* A card per list: its picture, its name and count, an arrow; every card the same height */
  .list {
    display: flex;
    align-items: center;
    gap: 0.9rem;
    height: 100%;
    min-height: 5.5rem;
    padding: 1rem;
    color: var(--text);
    text-decoration: none;
  }
  .list:hover {
    border-color: var(--action);
  }
  .list:hover .name {
    text-decoration: underline;
  }
  .go {
    margin-left: auto;
    color: var(--text-2);
  }
  .name {
    overflow-wrap: anywhere;
    font-family: "Nunito Variable", system-ui, sans-serif;
    font-weight: 800;
    font-size: 1.2rem;
  }
  .state {
    display: inline-flex;
  }
  .create {
    padding: 0.5rem 1rem;
  }
  .create summary {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 48px;
    cursor: pointer;
    font-weight: 600;
  }
  .create form {
    margin: 0.5rem 0;
  }
  .create button {
    margin-top: 1rem;
  }
  .import {
    margin-top: 1.5rem;
  }
  .archived {
    margin-top: 2rem;
  }
  .participations {
    margin-top: 2rem;
  }
  /* A participation: its gifts under the list's name, the way back on the right */
  .wide {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
  }
  .given {
    flex-direction: column;
    align-items: stretch;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 0.9rem;
  }
  /* A link that no longer opens is no link: no hover */
  div.given:hover {
    border-color: var(--border);
  }
  div.given:hover .name {
    text-decoration: none;
  }
  .event-badge {
    flex: none;
    display: grid;
    place-items: center;
    width: 56px;
    height: 56px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--bg);
    color: var(--action);
  }
  .gifts {
    list-style: none;
    padding: 0.6rem 0 0;
    border-top: 1px solid var(--border);
    margin: 0;
    display: grid;
    gap: 0.25rem;
  }
  .gifts li {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
  }
  .gifts :global(svg) {
    flex: none;
    margin-top: 0.2em;
    color: var(--action);
  }
  .gift-title {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .gift-what {
    font-weight: 700;
    white-space: nowrap;
  }
  .archived summary {
    min-height: 48px;
    display: flex;
    align-items: center;
    cursor: pointer;
    font-weight: 600;
  }
  .rows {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.75rem;
  }
  .row-item {
    display: flex;
    align-items: center;
    gap: 0.9rem;
    padding: 1rem;
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
    flex: 1;
    overflow-wrap: anywhere;
  }
  .buttons {
    display: flex;
    gap: 0.5rem;
  }
</style>
