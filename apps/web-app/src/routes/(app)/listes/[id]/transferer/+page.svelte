<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { enhance } from "$app/forms";
  import { resolve } from "$app/paths";
  import { appMessages } from "@wishalia/i18n/messages/app";
  import Icon from "@wishalia/ui/Icon.svelte";
  import ListBadge from "@wishalia/ui/ListBadge.svelte";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  import NewListFields from "#lib/NewListFields.svelte";

  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  const i18n = useI18n();
  const all = $derived(appMessages(i18n.locale));
  const t = $derived(all.transfer);

  const failed = $derived(form?.transfer ?? null);
  // The other lists first, then this one: a copy may stay on it. The common case is chosen at first
  const others = $derived(data.lists.filter((list) => list.id !== data.list.id));
  const here = $derived(data.lists.find((list) => list.id === data.list.id));
  let target = $state(untrack(() => form?.transfer?.target || (others[0]?.id ?? "new")));
  // The wish the person came from, the only one there is, or what was ticked before a refusal
  const ticked = new SvelteSet<string>(
    untrack(() => {
      const asked = form?.transfer?.itemIds ?? (data.ticked ? [data.ticked] : []);
      const known = data.wishes.map((wish) => wish.id);
      return known.length === 1 ? known : known.filter((id) => asked.includes(id));
    }),
  );
  const tick = (id: string, on: boolean) => (on ? ticked.add(id) : ticked.delete(id));
  // All at once: never those that already went on elsewhere, each is asked for on its own
  const staying = $derived(data.wishes.filter((wish) => !wish.continuedIn));
  const everyone = $derived(staying.length > 0 && staying.every((wish) => ticked.has(wish.id)));
  const tickAll = (on: boolean) => {
    for (const wish of on ? staying : data.wishes) tick(wish.id, on);
  };
  const missing = $derived(staying.filter((wish) => !wish.state));
  const tickMissing = () => {
    ticked.clear();
    for (const wish of missing) ticked.add(wish.id);
  };
  let busy = $state(false);
  let hydrated = $state(false);
  onMount(() => (hydrated = true));
  const back = $derived(resolve("/(app)/listes/[id]", { id: data.list.id }));
</script>

<svelte:head>
  <title>{t.title} · {data.appName}</title>
</svelte:head>

<p class="back">
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
  <a href={back}><Icon name="chevronLeft" size="1.2rem" />{t.back(data.list.name)}</a>
</p>
<h1>{t.title}</h1>

{#if failed && failed.about === "transfer"}
  <p class="notice error" role="alert">{t.errors[failed.error] ?? t.failed}</p>
{/if}

{#if data.wishes.length === 0}
  <p class="card empty">{t.none}</p>
{:else}
  <form
    method="POST"
    use:enhance={() => {
      busy = true;
      return async ({ update }) => {
        await update({ reset: false });
        busy = false;
      };
    }}
  >
    <fieldset class="card" aria-labelledby="envies-choisies">
      <div class="top">
        <h2 id="envies-choisies">{t.wishes}</h2>
        {#if hydrated}
          {#if staying.length > 1}
            <label class="pick all">
              <input
                type="checkbox"
                checked={everyone}
                indeterminate={ticked.size > 0 && !everyone}
                onchange={(event) => tickAll(event.currentTarget.checked)}
              />
              <span>{t.all}</span>
            </label>
          {/if}
          <p class="muted count" role="status">{t.selected(ticked.size)}</p>
        {/if}
      </div>
      {#if hydrated && missing.length > 0 && missing.length < staying.length}
        <!-- After an event, what was not given: the reason most people come here -->
        <button type="button" class="secondary missing" onclick={tickMissing}>
          {t.missing(missing.length)}
        </button>
      {/if}
      <ul class="wishes">
        {#each data.wishes as wish (wish.id)}
          <li>
            <label class="pick">
              <input
                type="checkbox"
                name="itemIds"
                value={wish.id}
                checked={ticked.has(wish.id)}
                onchange={(event) => tick(wish.id, event.currentTarget.checked)}
              />
              {#if wish.image}
                <img src={wish.image} alt="" width="48" height="48" loading="lazy" decoding="async" />
              {:else}
                <span class="blank" aria-hidden="true">
                  <Icon name={wish.kind === "series" ? "series" : "gift"} />
                </span>
              {/if}
              <span class="words">
                <span class="name">{wish.title}</span>
                {#if wish.continuedIn}
                  <span class="muted small">{t.continuedIn(wish.continuedIn)}</span>
                {:else if wish.state}
                  <span class="muted small state">
                    <Icon name={wish.state === "received" ? "giftOpen" : "check"} size="1rem" />
                    {wish.state === "received" ? all.list.receivedState : t.complete}
                  </span>
                {/if}
              </span>
              {#if wish.priceCents !== null}
                <span class="price">{i18n.fmt.money(wish.priceCents)}</span>
              {/if}
            </label>
          </li>
        {/each}
      </ul>
    </fieldset>

    <fieldset class="card" aria-labelledby="vers-la-liste">
      <h2 id="vers-la-liste">{t.legend}</h2>
      <div class="targets">
        {#each others as list (list.id)}
          <label class="pick target">
            <input type="radio" name="listId" value={list.id} bind:group={target} />
            <ListBadge picture={list} size="small" />
            <span>{list.name}</span>
          </label>
        {/each}
        {#if here}
          <label class="pick target">
            <input type="radio" name="listId" value={here.id} bind:group={target} />
            <ListBadge picture={here} size="small" />
            <span>{t.here(here.name)}</span>
          </label>
        {/if}
        <label class="pick target">
          <input type="radio" name="listId" value="new" bind:group={target} />
          <span class="blank small-blank" aria-hidden="true"><Icon name="plus" /></span>
          <span>{t.newList}</span>
        </label>
      </div>
      <div class="new">
        <NewListFields
          events={data.events}
          values={failed?.values ?? null}
          error={failed?.about === "list" ? failed.error : null}
          eventError={failed?.about === "event" ? failed.error : null}
          required={target === "new"}
        />
      </div>
    </fieldset>

    <div class="ways">
      <div class="way">
        <button
          type="submit"
          name="how"
          value="move"
          aria-describedby="transferer-aide"
          disabled={busy || (hydrated && (ticked.size === 0 || target === data.list.id))}
        >
          <Icon name="moveTo" />{t.move}
        </button>
        <p id="transferer-aide" class="muted">
          {target === data.list.id ? t.errors.same_list : t.moveHelp}
        </p>
      </div>
      <div class="way">
        <button
          type="submit"
          name="how"
          value="copy"
          class="secondary"
          aria-describedby="dupliquer-aide"
          disabled={busy || (hydrated && ticked.size === 0)}
        >
          <Icon name="copy" />{t.copy}
        </button>
        <p id="dupliquer-aide" class="muted">{t.copyHelp}</p>
      </div>
    </div>
  </form>
{/if}

<style>
  .back {
    margin: 0 0 0.5rem;
  }
  .back a {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    min-height: 44px;
    font-weight: 600;
    text-decoration: none;
  }
  .back a:hover {
    text-decoration: underline;
  }
  h1 {
    margin: 0 0 1rem;
  }
  h2 {
    margin: 0;
    font-size: 1.25rem;
  }
  fieldset {
    min-width: 0;
    margin: 0 0 1rem;
    padding: 1rem;
  }
  .empty {
    padding: 1rem;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 1rem;
  }
  .top h2 {
    margin-right: auto;
  }
  .count,
  .help {
    margin: 0;
  }
  .help,
  .small,
  .way p {
    font-size: 0.95rem;
  }
  .wishes {
    list-style: none;
    margin: 0.75rem 0 0;
    padding: 0;
  }
  .wishes li + li {
    border-top: 1px solid var(--border);
  }
  .pick {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 48px;
    margin: 0;
    padding: 0.4rem 0.5rem;
    border-radius: 10px;
    font-weight: 400;
    cursor: pointer;
  }
  .pick input {
    width: 1.4rem;
    height: 1.4rem;
    min-height: 1.4rem;
    margin: 0;
    flex: none;
    accent-color: var(--action);
  }
  .pick img,
  .blank {
    flex: none;
    width: 48px;
    height: 48px;
    border-radius: 8px;
    object-fit: cover;
  }
  .blank {
    display: grid;
    place-items: center;
    border: 1px solid var(--border);
    color: var(--text-2);
  }
  .small-blank {
    width: 40px;
    height: 40px;
  }
  .words {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .name {
    font-weight: 600;
  }
  .state {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }
  .missing {
    margin: 0.5rem 0;
  }
  .price {
    font-weight: 700;
    white-space: nowrap;
  }
  .targets {
    display: grid;
    gap: 0.25rem;
    margin-top: 0.5rem;
  }
  .target:has(input:checked) {
    outline: 2px solid var(--action);
    font-weight: 600;
  }
  .new {
    margin-top: 1rem;
  }
  /* Only for a new list: decided by the choice itself, with or without JavaScript */
  fieldset:not(:has(input[value="new"]:checked)) .new {
    display: none;
  }
  .ways {
    display: grid;
    gap: 1rem;
  }
  @media (min-width: 40rem) {
    .ways {
      grid-template-columns: 1fr 1fr;
    }
  }
  .way button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    min-width: 12rem;
  }
  .way p {
    margin: 0.4rem 0 0;
  }
  @media (max-width: 30rem) {
    .way button {
      width: 100%;
    }
  }
</style>
