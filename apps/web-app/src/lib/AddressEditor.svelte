<script lang="ts">
  import { untrack } from "svelte";
  import { enhance } from "$app/forms";

  import { addressProblem, normalizeAddress } from "@wishalia/domain";
  import { appMessages } from "@wishalia/i18n/messages/app";
  import Icon from "@wishalia/ui/Icon.svelte";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  import IconButton from "./IconButton.svelte";

  /**
   * One easy-to-type address of a share link or of an open link (docs/addresses.md), or the button
   * to add one (AddressList): « wish.example.com/noel-de-lea ». Shown with its copy button; the
   * chain opens the field, filled with a suggestion from the name. The address is shown as it will be typed
   * while the person writes, and the page says plainly that such an address can be guessed.
   */
  let {
    uid,
    linkId = null,
    current,
    currentUrl,
    suggestion,
    origin,
    addLabel = "",
    failure = null,
  }: {
    /** Makes the ids of this editor unique on the page. */
    uid: string;
    /** The share link's id, sent with the form; null for a list's open link (the page knows it). */
    linkId?: string | null;
    /** The address shown here; null for the one to add. */
    current: string | null;
    currentUrl: string | null;
    suggestion: string;
    /** The guests' host: « https://wish.example.com ». */
    origin: string;
    /** The words of the button that adds one. */
    addLabel?: string;
    failure?: { error: string; typed: string; suggestions: string[] } | null;
  } = $props();

  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).readableAddress);
  const host = $derived.by(() => {
    try {
      return new URL(origin).host;
    } catch {
      return "";
    }
  });

  let editing = $state(untrack(() => failure !== null));
  let typed = $state(untrack(() => failure?.typed ?? current ?? suggestion));
  const normalized = $derived(normalizeAddress(typed));
  const problem = $derived(typed.trim() ? addressProblem(normalized) : null);
  let copied = $state(false);

  async function copy() {
    if (!currentUrl) return;
    await navigator.clipboard.writeText(currentUrl);
    copied = true;
  }

  const done = () => {
    return async ({ result, update }: { result: { type: string }; update: () => Promise<void> }) => {
      await update();
      if (result.type === "success") editing = false;
    };
  };
</script>

<div class="readable">
  {#if current && currentUrl}
    <p class="current">
      <Icon name="link" />
      <!-- The owner opens their own link: their device is marked, nothing is spoiled -->
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
      <a href={currentUrl} target="_blank" rel="noopener"><span class="host">{host}/</span>{current}</a>
      <span class="tools">
        <IconButton icon={copied ? "check" : "copy"} label={m.copy(current)} tip={m.copyTip} onclick={copy} />
        <IconButton
          icon="pencil"
          label={m.edit(current)}
          tip={m.editTip}
          expanded={editing}
          controls="{uid}-editeur"
          onclick={() => (editing = !editing)}
        />
      </span>
    </p>
  {:else if !editing}
    <button type="button" class="secondary add" aria-expanded="false" onclick={() => (editing = true)}>
      <Icon name="link" />{addLabel}
    </button>
  {/if}

  <p class="visually-hidden" role="status">
    {copied ? m.copied : ""}
  </p>

  {#if editing}
    <div class="editor" id="{uid}-editeur">
      <form method="POST" action="?/address" use:enhance={done}>
        {#if linkId}<input type="hidden" name="id" value={linkId} />{/if}
        <input type="hidden" name="replaces" value={current ?? ""} />
        <label for="{uid}-adresse">{m.title}</label>
        <div class="prefixed" class:invalid={problem !== null || failure !== null}>
          <span class="prefix" aria-hidden="true">{host}/</span>
          <input
            id="{uid}-adresse"
            name="address"
            bind:value={typed}
            maxlength="60"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
            aria-invalid={problem !== null || failure !== null ? "true" : undefined}
            aria-describedby="{uid}-aide {uid}-apercu {uid}-attention"
          />
        </div>
        <p id="{uid}-aide" class="muted help">{m.help}</p>
        <p id="{uid}-apercu" class="preview" aria-live="polite">
          {#if problem}
            <Icon name="warning" />{m.errors[problem]}
          {:else if normalized}
            {m.preview} <strong>{host}/{normalized}</strong>
          {/if}
        </p>
        {#if failure}
          <p class="notice error" role="alert">{m.errors[failure.error] ?? m.failed}</p>
        {/if}
        <p id="{uid}-attention" class="caution"><Icon name="eye" /><span>{m.warning}</span></p>
        <div class="buttons">
          <button type="submit" disabled={problem !== null || !normalized}>{m.save}</button>
          <button type="button" class="secondary" onclick={() => (editing = false)}>
            <Icon name="close" />{m.cancel}
          </button>
        </div>
      </form>

      {#if failure && failure.suggestions.length > 0}
        <div class="free">
          <p>{m.takenTry}</p>
          <ul>
            {#each failure.suggestions as free (free)}
              <li>
                <form method="POST" action="?/address" use:enhance={done}>
                  {#if linkId}<input type="hidden" name="id" value={linkId} />{/if}
                  <input type="hidden" name="replaces" value={current ?? ""} />
                  <input type="hidden" name="address" value={free} />
                  <button type="submit" class="secondary" aria-label={m.use(free)}>{free}</button>
                </form>
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if current}
        <form method="POST" action="?/removeAddress" use:enhance={done} class="remove">
          {#if linkId}<input type="hidden" name="id" value={linkId} />{/if}
          <input type="hidden" name="address" value={current} />
          <button type="submit" class="secondary">
            <Icon name="trash" />{m.remove}
          </button>
          <span class="muted">{m.removeHelp}</span>
        </form>
      {/if}
    </div>
  {/if}
</div>

<style>
  .readable {
    margin-top: 0.5rem;
  }
  .readable :global(.icon) {
    flex: none;
  }
  .current {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.6rem;
    margin: 0;
    font-size: 1.1rem;
    font-weight: 600;
  }
  .current a {
    overflow-wrap: anywhere;
  }
  .host {
    font-weight: 400;
    color: var(--text-2);
  }
  .tools {
    display: inline-flex;
    gap: 0.4rem;
    margin-left: auto;
  }
  .editor {
    margin-top: 0.75rem;
    padding: 1rem;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--bg);
  }
  .editor label {
    font-weight: 600;
  }
  .prefixed {
    display: flex;
    align-items: stretch;
    margin-top: 0.35rem;
    border: 2px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
    overflow: hidden;
  }
  .prefixed:focus-within {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
  .prefixed.invalid {
    border-color: var(--danger);
  }
  .prefix {
    display: flex;
    align-items: center;
    padding: 0 0.1rem 0 0.75rem;
    color: var(--text-2);
    white-space: nowrap;
    max-width: 55%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .prefixed input {
    flex: 1;
    min-width: 6rem;
    border: 0;
    border-radius: 0;
    padding-left: 0.1rem;
    outline: none;
  }
  .help,
  .preview,
  .caution {
    margin: 0.5rem 0 0;
    font-size: 0.95rem;
  }
  .preview {
    min-height: 1.5em;
    overflow-wrap: anywhere;
  }
  .preview :global(.icon) {
    vertical-align: -0.2em;
    margin-right: 0.35rem;
  }
  .caution {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
    padding: 0.6rem 0.75rem;
    border-radius: 10px;
    background: var(--surface);
    border: 1px solid var(--border);
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
  .free ul {
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0.4rem 0 0;
    padding: 0;
  }
  .free p {
    margin: 0.75rem 0 0;
  }
  .remove {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    margin-top: 1rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--border);
  }
</style>
