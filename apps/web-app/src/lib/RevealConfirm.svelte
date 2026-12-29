<script lang="ts">
  import { onMount } from "svelte";
  import { enhance } from "$app/forms";

  import { appMessages } from "@wishalia/i18n/messages/app";
  import Icon from "@wishalia/ui/Icon.svelte";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  /**
   * Asks before « Je l'ai reçu » lifts a wish's secret, on a list whose secret lifts wish by wish
   * (docs/management-app.md). Asked for every such wish, given or not: asking only for the given
   * ones would tell the owner which they are (anti-spoil). One dialog for the page. Without
   * JavaScript, the server answers with this same question, already open.
   */
  let {
    asked = $bindable(null),
    onconfirm,
  }: {
    asked: { id: string; title: string } | null;
    onconfirm: (id: string) => void;
  } = $props();

  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).revealConfirm);
  const id = $props.id();
  let dialog = $state<HTMLDialogElement>();
  let mounted = $state(false);
  onMount(() => {
    dialog?.removeAttribute("open");
    mounted = true;
  });
  $effect(() => {
    if (mounted && asked && dialog && !dialog.open) dialog.showModal();
  });
</script>

<dialog
  bind:this={dialog}
  open={!mounted && asked !== null}
  class="confirm"
  aria-labelledby="{id}-titre"
  aria-describedby="{id}-aide"
  onclose={() => (asked = null)}
>
  {#if asked}
    {@const item = asked}
    <h2 id="{id}-titre"><Icon name="giftOpen" />{m.title(item.title)}</h2>
    <p id="{id}-aide">{m.help}</p>
    <form
      method="POST"
      action="?/status"
      use:enhance={({ cancel }) => {
        cancel();
        dialog?.close();
        onconfirm(item.id);
      }}
    >
      <input type="hidden" name="itemId" value={item.id} />
      <input type="hidden" name="status" value="received" />
      <div class="buttons">
        <button type="button" class="secondary" onclick={() => dialog?.close()}>{m.cancel}</button>
        <button type="submit">{m.confirm}</button>
      </div>
    </form>
  {/if}
</dialog>

<style>
  .confirm {
    width: min(32rem, calc(100vw - 2rem));
    padding: 1.5rem;
    border: 1px solid var(--border);
    border-radius: 16px;
    background: var(--surface);
    color: var(--text);
  }
  .confirm::backdrop {
    background: rgb(0 0 0 / 0.55);
  }
  h2 {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin: 0 0 0.75rem;
    font-size: 1.3rem;
  }
  p {
    margin: 0;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.75rem;
    margin-top: 1.25rem;
  }
  @media (max-width: 30rem) {
    .buttons {
      flex-direction: column;
    }
    .buttons button {
      width: 100%;
    }
  }
</style>
