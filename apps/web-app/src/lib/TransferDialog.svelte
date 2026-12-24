<script lang="ts">
  import { enhance } from "$app/forms";
  import { appMessages } from "@wishalia/i18n/messages/app";
  import Icon from "@wishalia/ui/Icon.svelte";
  import ListBadge from "@wishalia/ui/ListBadge.svelte";
  import { useI18n } from "@wishalia/ui/i18n.ts";
  import { tick } from "svelte";

  import type { List } from "./types.ts";

  /**
   * « Vers une autre liste » (docs/move-copy.md): a row of the « ⋯ » menu that opens a modal dialog
   * to choose a list, then move the wish there with everything given to it, or copy it there with
   * nothing given. The words never depend on what was given (anti-spoil). Escape closes it too.
   */
  let {
    item,
    listId,
    lists,
  }: {
    item: { id: string; title: string };
    /** The list the wish is on: a copy may stay there, a move may not. */
    listId: string;
    /** The lists of the owner that are not archived, this one included. */
    lists: List[];
  } = $props();

  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).transfer);
  const id = $props.id();
  let dialog = $state<HTMLDialogElement>();
  let busy = $state(false);
  /**
   * Made at its first opening, never before: a list has one per wish, each with every list to
   * choose from, and they were more than half of the page (docs/architecture.md#performance).
   */
  let opened = $state(false);
  const open = async () => {
    opened = true;
    await tick();
    dialog?.showModal();
  };
  const others = $derived(lists.filter((list) => list.id !== listId));
  const here = $derived(lists.find((list) => list.id === listId));
  // The first other list is chosen at first: the common case is a move
  let chosen = $state<string | null>(null);
  const target = $derived(chosen ?? others[0]?.id ?? listId);
  /** Moves the dialog to the end of the page, out of a « ⋯ » menu that closes. */
  const onBody = (node: HTMLDialogElement) => {
    document.body.append(node);
    return { destroy: () => node.remove() };
  };
</script>

<button
  type="button"
  class="menu-item"
  aria-label={m.openLabel(item.title)}
  aria-haspopup="dialog"
  onclick={open}
>
  <Icon name="moveTo" />{m.open}
</button>

{#if opened}
  <dialog bind:this={dialog} use:onBody class="transfer" aria-labelledby="{id}-titre">
    <h2 id="{id}-titre">{m.title(item.title)}</h2>
    <form
      method="POST"
      action="?/transfer"
      use:enhance={() => {
        busy = true;
        return async ({ update }) => {
          dialog?.close();
          busy = false;
          await update();
        };
      }}
    >
      <input type="hidden" name="itemId" value={item.id} />
      <input type="hidden" name="title" value={item.title} />
      <fieldset>
        <legend>{m.legend}</legend>
        {#each others as list (list.id)}
          <label class="choice">
            <input
              type="radio"
              name="listId"
              value={list.id}
              checked={target === list.id}
              onchange={() => (chosen = list.id)}
            />
            <ListBadge picture={list} size="small" />
            <span>{list.name}</span>
          </label>
        {/each}
        {#if here}
          <label class="choice">
            <input
              type="radio"
              name="listId"
              value={here.id}
              checked={target === here.id}
              onchange={() => (chosen = here.id)}
            />
            <ListBadge picture={here} size="small" />
            <span>{m.here(here.name)}</span>
          </label>
        {/if}
      </fieldset>

      <div class="ways">
        <div class="way">
          <button
            type="submit"
            name="how"
            value="move"
            aria-label={m.moveLabel(item.title)}
            aria-describedby="{id}-deplacer"
            disabled={busy || target === listId}
          >
            <Icon name="moveTo" />{m.move}
          </button>
          <p id="{id}-deplacer" class="muted">{target === listId ? m.sameList : m.moveHelp}</p>
        </div>
        <div class="way">
          <button
            type="submit"
            name="how"
            value="copy"
            class="secondary"
            aria-label={m.copyLabel(item.title)}
            aria-describedby="{id}-dupliquer"
            disabled={busy}
          >
            <Icon name="copy" />{m.copy}
          </button>
          <p id="{id}-dupliquer" class="muted">{m.copyHelp}</p>
        </div>
      </div>
      <div class="buttons">
        <button type="button" class="secondary" onclick={() => dialog?.close()}>{m.cancel}</button>
      </div>
    </form>
  </dialog>
{/if}

<style>
  .transfer {
    width: min(34rem, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    overflow: auto;
    padding: 1.5rem;
    border: 1px solid var(--border);
    border-radius: 16px;
    background: var(--surface);
    color: var(--text);
  }
  .transfer::backdrop {
    background: rgb(0 0 0 / 0.55);
  }
  h2 {
    margin: 0 0 1rem;
    font-size: 1.3rem;
    overflow-wrap: anywhere;
  }
  fieldset {
    border: 0;
    padding: 0;
    margin: 0 0 1rem;
  }
  legend {
    padding: 0;
    font-weight: 600;
    margin-bottom: 0.35rem;
  }
  .choice {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 48px;
    padding: 0.25rem 0.5rem;
    border-radius: 10px;
    font-weight: 400;
    cursor: pointer;
  }
  .choice:has(input:checked) {
    outline: 2px solid var(--action);
    font-weight: 600;
  }
  .choice input {
    width: 1.4rem;
    height: 1.4rem;
    min-height: 1.4rem;
    margin: 0;
    flex: none;
    accent-color: var(--action);
  }
  .ways {
    display: grid;
    gap: 1rem;
  }
  .way button {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 10rem;
    justify-content: center;
  }
  .way p {
    margin: 0.4rem 0 0;
    font-size: 0.95rem;
  }
  .buttons {
    display: flex;
    justify-content: flex-end;
    margin-top: 1.25rem;
  }
  @media (max-width: 30rem) {
    .way button,
    .buttons button {
      width: 100%;
    }
  }
</style>
