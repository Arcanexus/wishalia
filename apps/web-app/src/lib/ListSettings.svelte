<script lang="ts">
  import { page } from "$app/state";
  import HelpTip from "@wishalia/ui/HelpTip.svelte";
  import { untrack } from "svelte";
  import { enhance } from "$app/forms";
  import { invalidate } from "$app/navigation";

  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  import { autosave, type SaveState } from "./autosave.ts";
  import { DEFAULT_REVEAL_DELAY_DAYS, suggestAddress } from "@wishalia/domain";

  import AddressEditor from "./AddressEditor.svelte";
  import ConfirmDelete from "./ConfirmDelete.svelte";
  import EventFields from "./EventFields.svelte";
  import IconButton from "./IconButton.svelte";
  import Icon from "@wishalia/ui/Icon.svelte";
  import ListPictureSetting from "./ListPictureSetting.svelte";
  import SaveStatus from "./SaveStatus.svelte";
  import { resolve } from "$app/paths";
  import type { EventKind, List, ShareLink } from "./types.ts";

  /**
   * A list's settings, under its title once the cog asked for them (docs/management-app.md, « List settings »). At the top, what
   * makes the list and how it reaches the relatives: its name, private or public, its share links
   * and their easy-to-type addresses. Then its look, its event and its picture. At the bottom, the
   * danger zone: lifting the secret, cutting a link, archiving and deleting stay deliberate. Name,
   * visibility, theme and the secret's rule are saved as they change (docs/management-app.md).
   */
  let {
    list,
    events = [],
    shareLinks = [],
    form,
    open = $bindable(false),
  }: {
    list: List;
    /** The events the list may be for: those its owner organises or joined (docs/events.md). */
    events?: { id: string; name: string; kind: EventKind; date: string }[];
    /** Its active share links, each with its easy-to-type address (docs/addresses.md). */
    shareLinks?: ShareLink[];
    form: {
      listEvent?: { error?: string; saved?: boolean };
      newEvent?: {
        error?: string;
        name?: string;
        kind?: string;
        date?: string;
        revealDelayDays?: number | string;
      };
      settings?: { error?: string; saved?: boolean; name?: string };
      reveal?: { error?: string; lifted?: boolean };
      archive?: { error?: string };
      revoke?: { error?: string; audience?: string };
      remove?: { error?: string; itemId?: string; title?: string };
      address?: {
        id?: string;
        error?: string;
        typed?: string;
        suggestions?: string[];
        saved?: string;
        removed?: boolean;
      };
    } | null;
    open?: boolean;
  } = $props();

  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).listSettings);
  const removal = $derived(appMessages(i18n.locale).removal);
  const message = (code: string | undefined) => (code ? (m.errors[code] ?? m.failed) : null);
  // An item's deletion that failed says so next to the items, not here
  const listRemovalFailed = $derived(form?.remove?.error === "confirm");
  const failed = $derived(
    Boolean(
      form?.settings?.error ||
      form?.reveal?.error ||
      form?.archive?.error ||
      form?.listEvent?.error ||
      form?.newEvent?.error ||
      form?.revoke?.error ||
      listRemovalFailed,
    ),
  );
  const le = $derived(appMessages(i18n.locale).listEvent);
  const kinds = $derived(appMessages(i18n.locale).eventKinds);
  const newEventValues = $derived(
    form?.newEvent?.name !== undefined
      ? {
          name: form.newEvent.name ?? "",
          kind: form.newEvent.kind ?? "other",
          date: form.newEvent.date ?? "",
          revealDelayDays: form.newEvent.revealDelayDays ?? DEFAULT_REVEAL_DELAY_DAYS,
        }
      : null,
  );
  $effect(() => {
    if (failed || addressFailure) open = true;
  });
  const theme = $derived(list.theme ?? "none");
  // The name as it starts: a reload after a save never overwrites what is being typed
  const name = untrack(() => form?.settings?.name ?? list.name);
  // Two forms saved as they change: the name and who sees the list, then the look and the secret
  let saveState = $state<SaveState>(untrack(() => (form?.settings?.error ? "error" : "idle")));
  let error = $state<string | null>(untrack(() => form?.settings?.error ?? null));
  let displayState = $state<SaveState>("idle");
  let displayError = $state<string | null>(null);
  const settingsError = (result: { type: string; data?: Record<string, unknown> }) =>
    result.type === "failure"
      ? String((result.data?.settings as { error?: string } | undefined)?.error ?? "")
      : "";
  // The guide, for the « ? » next to a setting
  const help = $derived(String(page.data.help ?? ""));
  // The easy-to-type address of the public list (docs/addresses.md)
  const me = $derived(page.data.me as { displayName: string; publicOrigin?: string } | undefined);
  // What an address form answered, for the list's open link (its id) or one of its share links
  const addressForm = $derived(form?.address ?? null);
  const addressFailure = $derived(
    addressForm?.error
      ? {
          error: addressForm.error,
          typed: addressForm.typed ?? "",
          suggestions: addressForm.suggestions ?? [],
        }
      : null,
  );
  const failureFor = (id: string) => (addressForm?.id === id ? addressFailure : null);
  const savedFor = (id: string) => addressForm?.id === id && Boolean(addressForm.saved);
  const removedFor = (id: string) => addressForm?.id === id && Boolean(addressForm.removed);
  const suggestion = $derived(suggestAddress(list.name, me?.displayName ?? "") ?? "");
  const sh = $derived(appMessages(i18n.locale).share);
</script>

{#if open}
  <section class="settings card" id="reglages-liste" aria-labelledby="reglages-liste-titre" data-live-hold>
    <div class="top">
      <h2 id="reglages-liste-titre">{m.title}</h2>
      <IconButton icon="close" label={m.close} tip={m.close} onclick={() => (open = false)} />
    </div>

    <!-- What the list is called and how it reaches the relatives (docs/management-app.md, « List settings ») -->
    <section class="part first" aria-labelledby="liste-partage">
      <h3 id="liste-partage"><Icon name="share" />{m.identity}</h3>
      <form
        method="POST"
        action="?/settings"
        use:autosave={{
          onState: (state) => (saveState = state),
          onResult: async (result) => {
            if (result.type === "success") {
              error = null;
              await invalidate("wishalia:list");
              return true;
            }
            error = settingsError(result);
            return false;
          },
        }}
      >
        <label for="liste-nom">{m.name}</label>
        <input
          id="liste-nom"
          name="name"
          required
          maxlength="100"
          value={name}
          aria-invalid={error === "invalid_name" ? "true" : undefined}
        />

        <fieldset>
          <legend>
            {m.visibility}<HelpTip
              about={m.visibilityTip.about}
              text={m.visibilityTip.text}
              {help}
              topic="share"
            />
          </legend>
          <label class="choice">
            <input type="radio" name="visibility" value="private" checked={list.visibility === "private"} />
            <span>
              <strong>{m.private.name}</strong>
              <span class="muted">{m.private.help}</span>
            </span>
          </label>
          <label class="choice">
            <input type="radio" name="visibility" value="public" checked={list.visibility === "public"} />
            <span>
              <strong>{m.public.name}</strong>
              <span class="muted">{m.public.help}</span>
            </span>
          </label>
        </fieldset>

        <SaveStatus state={saveState} error={error ? message(error) : null} />
      </form>

      {#if list.visibility === "public" && list.openUrl}
        <!-- The public list's own address, and its easy-to-type one (docs/addresses.md) -->
        <div class="sub">
          <h4>{m.address}</h4>
          <label for="liste-adresse" class="visually-hidden">{m.address}</label>
          <input id="liste-adresse" class="address" readonly value={list.openUrl} />
          <p class="muted help">{m.addressHelp}</p>
          {#key `${list.openAddress}`}
            <AddressEditor
              uid="liste-{list.id}"
              current={list.openAddress}
              currentUrl={list.openAddressUrl}
              {suggestion}
              origin={me?.publicOrigin ?? ""}
              failure={failureFor(list.id)}
              saved={savedFor(list.id)}
              removed={removedFor(list.id)}
            />
          {/key}
        </div>
      {/if}

      <!-- Its share links, one per relative or group, each with its readable address -->
      <div class="sub">
        <h4>{m.shareLinks}</h4>
        <p class="muted help">{m.shareLinksHelp}</p>
        {#if shareLinks.length === 0}
          <p class="muted">{m.noShareLinks}</p>
        {:else}
          <ul class="links">
            {#each shareLinks as link (link.id)}
              <li>
                <p class="who"><Icon name="user" /><strong>{link.audience}</strong></p>
                {#if link.expiresAt}
                  <p class="muted until"><Icon name="clock" />{sh.expires(i18n.fmt.date(link.expiresAt))}</p>
                {/if}
                {#key `${link.id}:${link.address}`}
                  <AddressEditor
                    uid="lien-{link.id}"
                    linkId={link.id}
                    current={link.address}
                    currentUrl={link.addressUrl}
                    {suggestion}
                    origin={me?.publicOrigin ?? ""}
                    failure={failureFor(link.id)}
                    saved={savedFor(link.id)}
                    removed={removedFor(link.id)}
                  />
                {/key}
              </li>
            {/each}
          </ul>
        {/if}
        <a class="button secondary new-link" href="{resolve('/(app)/partage')}?liste={list.id}">
          <Icon name="plus" />{m.newShareLink}
        </a>
      </div>
    </section>

    <!-- Its picture, then how it looks and when the surprise lifts -->
    <ListPictureSetting {list} />

    <section class="part" aria-labelledby="liste-affichage">
      <h3 id="liste-affichage">{m.otherSettings}</h3>
      <form
        method="POST"
        action="?/settings"
        use:autosave={{
          onState: (state) => (displayState = state),
          onResult: async (result) => {
            if (result.type === "success") {
              displayError = null;
              // The theme lives on <html>, drawn by the server: a new one needs a fresh page
              if (document.querySelector<HTMLInputElement>("input[name=theme]:checked")?.value !== theme) {
                window.location.reload();
                return true;
              }
              await invalidate("wishalia:list");
              return true;
            }
            displayError = settingsError(result);
            return false;
          },
        }}
      >
        <fieldset>
          <legend>{m.theme}</legend>
          <p class="muted help">{m.themeHelp}</p>
          {#each ["none", "neutral", "christmas"] as const as value (value)}
            <label class="choice">
              <input type="radio" name="theme" {value} checked={theme === value} />
              <span>
                <strong>{m.themes[value].name}</strong><span class="muted">{m.themes[value].help}</span>
              </span>
            </label>
          {/each}
        </fieldset>

        <fieldset disabled={list.secretLifted}>
          <legend>
            {m.reveal}<HelpTip about={m.revealTip.about} text={m.revealTip.text} {help} topic="surprise" />
          </legend>
          <p class="muted help">{m.revealHelp}</p>
          <label class="choice">
            <input type="radio" name="revealMode" value="received" checked={list.revealMode === "received"} />
            <span>
              <strong>{m.revealReceived.name}</strong>
              <span class="muted">{m.revealReceived.help}</span>
            </span>
          </label>
          <label class="choice">
            <input type="radio" name="revealMode" value="manual" checked={list.revealMode === "manual"} />
            <span>
              <strong>{m.revealManual.name}</strong>
              <span class="muted">{m.revealManual.help}</span>
            </span>
          </label>
        </fieldset>

        <SaveStatus state={displayState} error={displayError ? message(displayError) : null} />
      </form>
    </section>

    <!-- The event the list is for (docs/events.md): its day is the list's end date -->
    <section class="part" aria-labelledby="liste-evenement">
      <h3 id="liste-evenement">{le.title}</h3>
      <p class="muted help">{le.help}</p>
      {#if list.event}
        <div class="current">
          <a class="event-link" href={resolve("/(app)/evenements/[id]", { id: list.event.id })}>
            <Icon name="calendar" />
            <span>
              <strong>{list.event.name}</strong>
              <span class="muted">{kinds[list.event.kind]} · {i18n.fmt.day(list.event.date)}</span>
            </span>
          </a>
          <form method="POST" action="?/listEvent" use:enhance>
            <input type="hidden" name="eventId" value="" />
            <IconButton icon="unlink" label={le.detach.label(list.event.name)} tip={le.detach.tip} />
          </form>
        </div>
      {/if}
      {#if events.some((one) => one.id !== list.event?.id)}
        <form method="POST" action="?/listEvent" class="choose" use:enhance>
          <label for="liste-evenement-choix">{le.choose}</label>
          <div class="line">
            <select id="liste-evenement-choix" name="eventId">
              {#if !list.event}<option value="">{le.none}</option>{/if}
              {#each events.filter((one) => one.id !== list.event?.id) as one (one.id)}
                <option value={one.id}>{one.name} · {i18n.fmt.day(one.date)}</option>
              {/each}
            </select>
            <button type="submit" class="secondary">{le.save}</button>
          </div>
        </form>
      {/if}
      {#if form?.listEvent?.error}
        <p class="notice error" role="alert">{le.errors[form.listEvent.error] ?? m.failed}</p>
      {/if}
      <details class="new-event" open={Boolean(form?.newEvent?.error)}>
        <summary><Icon name="plus" />{le.create}</summary>
        <form method="POST" action="?/newEvent" use:enhance>
          <EventFields values={newEventValues} error={form?.newEvent?.error ?? null} />
          <button type="submit">{le.createSubmit}</button>
        </form>
      </details>
    </section>

    <!-- The danger zone: what cuts the relatives' access or never comes back, each asked first -->
    <section class="part danger" aria-labelledby="liste-danger" aria-describedby="liste-danger-aide">
      <h3 id="liste-danger"><Icon name="warning" />{m.danger}</h3>
      <p id="liste-danger-aide" class="muted help">{m.dangerHelp}</p>
      {#if message(form?.archive?.error) || listRemovalFailed}
        <p class="notice error" role="alert">{message(form?.archive?.error ?? "confirm")}</p>
      {/if}

      {#if list.revealMode === "manual"}
        <div class="risk">
          <h4 id="liste-secret">{m.secret}</h4>
          {#if list.secretLifted}
            <p class="muted">{m.lifted}</p>
          {:else}
            <p class="muted">{m.liftHelp}</p>
            <form method="POST" action="?/reveal" use:enhance>
              {#if message(form?.reveal?.error)}
                <p class="notice error" role="alert">{message(form?.reveal?.error)}</p>
              {/if}
              <label class="choice">
                <input type="checkbox" name="confirm" value="oui" required />
                <span>{m.liftConfirm}</span>
              </label>
              <button type="submit" class="accent">{m.lift}</button>
            </form>
          {/if}
        </div>
      {/if}

      {#if shareLinks.length > 0}
        <div class="risk">
          <h4>{m.revokeTitle}</h4>
          <p class="muted">{m.revokeHelp}</p>
          {#if form?.revoke?.error}
            <p class="notice error" role="alert">{sh.revokeFailed}</p>
          {/if}
          <ul class="cuts">
            {#each shareLinks as link (link.id)}
              <li>
                <details>
                  <summary><Icon name="unlink" />{sh.revokeFor(link.audience)}</summary>
                  <form method="POST" action="?/revoke" use:enhance>
                    <input type="hidden" name="id" value={link.id} />
                    <p>{sh.revokeHelp(link.audience)}</p>
                    <button type="submit" class="accent">{sh.revokeFor(link.audience)}</button>
                  </form>
                </details>
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      <!-- Archive (it comes back from « Listes archivées ») and delete (a dialog asks first) -->
      <div class="risk end">
        <form method="POST" action="?/archive" use:enhance>
          <input type="hidden" name="confirm" value="oui" />
          <IconButton icon="archive" label={m.archiveLabel(list.name)} tip={m.archive} />
        </form>
        <p><strong>{m.archive}</strong><span class="muted">{m.archiveHelp}</span></p>
      </div>
      <div class="risk end">
        <ConfirmDelete
          label={m.deleteLabel(list.name)}
          tip={m.delete}
          title={removal.listTitle(list.name)}
          help={[removal.listHelp, removal.guests]}
          action="?/deleteList"
          fields={{}}
        />
        <p><strong>{m.delete}</strong><span class="muted">{m.deleteHelp}</span></p>
      </div>
    </section>
  </section>
{/if}

<style>
  .settings {
    margin: 0 0 1.5rem;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  .top h2 {
    margin: 0;
    font-size: 1.25rem;
  }
  form {
    margin-top: 0.75rem;
  }
  form > input,
  fieldset {
    margin-bottom: 1rem;
  }
  fieldset {
    border: 0;
    padding: 0;
  }
  fieldset:disabled {
    opacity: 1;
  }
  legend {
    padding: 0;
    font-weight: 600;
  }
  .help {
    margin: 0.25rem 0 0.5rem;
    font-size: 0.95rem;
  }
  .choice {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    min-height: 48px;
    padding: 0.35rem 0;
    font-weight: 400;
    cursor: pointer;
  }
  .choice input {
    width: 1.4rem;
    height: 1.4rem;
    min-height: 1.4rem;
    margin: 0.1rem 0 0;
    flex: none;
    accent-color: var(--action);
  }
  .choice > span {
    display: flex;
    flex-direction: column;
  }
  .address {
    font-family: ui-monospace, monospace;
    font-size: 0.9rem;
  }
  .part {
    border-top: 1px solid var(--border);
    margin-top: 1.25rem;
    padding-top: 0.5rem;
  }
  h3 {
    font-size: 1.1rem;
    margin: 0.5rem 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  h4 {
    font-size: 1rem;
    margin: 1rem 0 0.25rem;
  }
  /* Name and sharing first, set apart: what the owner comes for most */
  .first {
    border-top: 0;
    margin-top: 0.5rem;
    padding-top: 0;
  }
  .sub {
    margin-top: 0.25rem;
  }
  .first fieldset {
    margin-bottom: 0.25rem;
  }
  .links {
    list-style: none;
    margin: 0.5rem 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  .links li {
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 0.5rem 0.75rem;
  }
  .who {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
  }
  .until {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0.15rem 0 0;
    font-size: 0.95rem;
  }
  .new-link {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    margin-top: 0.25rem;
  }
  /* The danger zone, at the bottom: a red frame, a warning sign, each action spelled out */
  .danger {
    border: 2px solid var(--danger);
    border-radius: 14px;
    margin-top: 1.5rem;
    padding: 0.5rem 1rem 1rem;
  }
  .danger h3 {
    color: var(--danger);
  }
  .risk {
    border-top: 1px solid var(--border);
    margin-top: 0.75rem;
    padding-top: 0.5rem;
  }
  .risk h4 {
    margin-top: 0.25rem;
  }
  .end {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
  }
  .end p {
    margin: 0;
    display: flex;
    flex-direction: column;
  }
  .cuts {
    list-style: none;
    margin: 0.25rem 0 0;
    padding: 0;
  }
  .cuts summary {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 48px;
    cursor: pointer;
  }
  .current {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin: 0.5rem 0;
  }
  .event-link {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    color: var(--text);
    text-decoration: none;
  }
  .event-link > span {
    display: flex;
    flex-direction: column;
  }
  .choose .line {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .choose select {
    flex: 1 1 14rem;
  }
  .new-event summary {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 48px;
    cursor: pointer;
    font-weight: 600;
  }
</style>
