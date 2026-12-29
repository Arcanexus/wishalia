<script lang="ts">
  import { untrack } from "svelte";
  import BackLink from "#lib/BackLink.svelte";
  import GiftCards from "#lib/GiftCards.svelte";
  import { enhance } from "$app/forms";
  import { invalidateAll } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  import { suggestAddress } from "@wishalia/domain";
  import { page } from "$app/state";

  import AddressEditor from "#lib/AddressEditor.svelte";
  import { autosave, type SaveState } from "#lib/autosave.ts";
  import EventFields from "#lib/EventFields.svelte";
  import IconButton from "#lib/IconButton.svelte";
  import SaveStatus from "#lib/SaveStatus.svelte";
  import Icon from "@wishalia/ui/Icon.svelte";

  import type { Item } from "#lib/types.ts";

  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();

  const event = $derived(data.event);
  const titles = $derived(
    new Map(
      [...data.selected, ...data.choices.flatMap((group) => group.items)].map((item) => [
        item.id,
        item.title,
      ]),
    ),
  );

  // What was typed, after a refusal of the settings form; the event otherwise
  type Values = { name: string; kind: string; date: string; revealDelayDays: string | number };
  const typedValues = $derived(
    form?.update && "kind" in form.update ? (form.update as unknown as Values) : (event as Values),
  );

  const i18n = useI18n();
  const all = $derived(appMessages(i18n.locale));
  const m = $derived(all.event);

  // Saved as it changes (docs/management-app.md, « Saved as you go »); the fields start once, so
  // that a reload after a save never overwrites what is being typed
  const startValues = untrack(() => typedValues);
  let saveState = $state<SaveState>(
    untrack(() => (form?.update && "error" in form.update ? "error" : "idle")),
  );
  let updateError = $state<string | null>(
    untrack(() => (form?.update && "error" in form.update ? String(form.update.error) : null)),
  );

  // A shared event (docs/events.md): its people, its invitation link (organiser), the person's lists
  const shared = $derived(event.people.length > 1);
  const organizing = $derived(event.role === "organizer");
  const inviteUrl = $derived(form?.invite && "url" in form.invite ? String(form.invite.url) : null);
  let copied = $state(false);
  async function copyInvite() {
    if (!inviteUrl) return;
    await navigator.clipboard.writeText(inviteUrl);
    copied = true;
  }
  const listError = $derived(form?.lists && "error" in form.lists ? String(form.lists.error) : null);
  const inviteError = $derived(form?.invite && "error" in form.invite ? String(form.invite.error) : null);
  const leaveError = $derived(form?.leave && "error" in form.leave ? String(form.leave.error) : null);
  const visibilityError = $derived(
    form?.visibility && "error" in form.visibility ? String(form.visibility.error) : null,
  );

  // The secret (docs/events.md): by hand from the day after the event, by itself at the end of the delay
  const dayAfter = $derived(
    new Date(Date.parse(`${event.date}T00:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  );

  // The easy-to-type address of a public event's open link (docs/addresses.md)
  const me = $derived(page.data.me as { displayName: string; publicOrigin?: string } | undefined);
  type AddressAnswer = {
    error?: string;
    typed?: string;
    suggestions?: string[];
    saved?: string;
    removed?: boolean;
  };
  const addressForm = $derived((form?.address ?? null) as AddressAnswer | null);
  const addressFailure = $derived(
    addressForm?.error
      ? {
          error: addressForm.error,
          typed: addressForm.typed ?? "",
          suggestions: addressForm.suggestions ?? [],
        }
      : null,
  );
  const ra = $derived(all.readableAddress);
</script>

<svelte:head>
  <title>{event.name} · {data.appName}</title>
</svelte:head>

<BackLink href={resolve("/(app)/evenements")} label={m.back} />
<div class="heading">
  <div>
    <h1>{event.name}</h1>
    <p class="muted when">{all.eventKinds[event.kind]} · {i18n.fmt.day(event.date)}</p>
  </div>
  {#if !event.left && !event.over}
    <a class="button secondary" href="{resolve('/(app)/partage')}?evenement={event.id}">
      {m.share}
    </a>
  {/if}
</div>

{#snippet inEvent(item: Item)}
  {#if item.throughList}
    <!-- In it with its whole list: the list leaves the event, not one of its wishes -->
    <span class="muted through">
      <Icon name="list" />{m.throughList(data.listNames[item.listId] ?? "")}
    </span>
  {:else if !event.over}
    <form method="POST" action="?/removeItem" use:enhance>
      <input type="hidden" name="itemId" value={item.id} />
      <button type="submit" class="secondary" aria-label={m.removeLabel(item.title)}>
        {m.remove}
      </button>
    </form>
  {/if}
{/snippet}

{#snippet secret()}
  <section class="card secret" id="secret" aria-labelledby="secret-titre">
    <h2 id="secret-titre">{m.secret}</h2>
    {#if shared && !event.left}<p class="muted small">{m.sharedSecret}</p>{/if}
    {#if event.secretLifted}
      <p>{m.lifted}</p>
    {:else}
      {#if event.left}
        <p>{m.leftKept}</p>
      {/if}
      {#if event.canReveal}
        <p>{m.liftHelp}</p>
        {#if event.autoRevealOn}<p class="auto">
            <Icon name="clock" />{m.autoOn(i18n.fmt.date(event.autoRevealOn))}
          </p>{/if}
        <form method="POST" action="?/reveal" use:enhance>
          <label class="check">
            <input type="checkbox" name="confirm" value="oui" required />
            <span>{m.liftConfirm}</span>
          </label>
          <button type="submit" class="accent">{m.lift}</button>
        </form>
      {:else}
        {#if event.autoRevealOn === event.date}
          <p class="auto"><Icon name="clock" />{m.dayAfter(i18n.fmt.date(dayAfter))}</p>
        {:else}
          <p>{m.kept}<strong>{i18n.fmt.date(dayAfter)}</strong>.</p>
        {/if}
        {#if event.autoRevealOn && event.autoRevealOn !== event.date}<p class="auto">
            <Icon name="clock" />{m.autoOn(i18n.fmt.date(event.autoRevealOn))}
          </p>{/if}
      {/if}
    {/if}
    {#if form?.reveal && "error" in form.reveal}
      <p class="notice error" role="alert">{m.errors[form.reveal.error] ?? m.errors.too_early}</p>
    {/if}
  </section>
{/snippet}

{#if event.left}
  <p class="notice" role="status">{m.leftNote}</p>
  {@render secret()}
  {#if event.visibility === "public" && !event.over}
    <form method="POST" action="?/rejoin" use:enhance>
      <button type="submit" class="secondary with-icon"><Icon name="people" />{m.rejoin}</button>
    </form>
  {/if}
{:else}
  <section class="card people" aria-labelledby="personnes-titre">
    <div class="row">
      <h2 id="personnes-titre"><Icon name="people" />{m.people}</h2>
      {#if organizing && !event.over}
        <form method="POST" action="?/invite" use:enhance>
          <IconButton icon="invite" label={m.invite.label} tip={m.invite.tip} />
        </form>
      {/if}
    </div>
    <ul class="names">
      {#each event.people as person, index (index)}
        <li>
          <Icon name="user" />
          <span>{person.displayName}</span>
          {#if person.me}<span class="tag">{m.you}</span>{/if}
          {#if person.organizer}<span class="tag">{m.organizer}</span>{/if}
        </li>
      {/each}
    </ul>
    {#if inviteUrl}
      <div class="invite" role="status">
        <label for="invitation">{m.inviteLink}</label>
        <div class="copy">
          <input id="invitation" readonly value={inviteUrl} />
          <IconButton icon="copy" label={m.copy.label} tip={m.copy.tip} onclick={copyInvite} />
          <form method="POST" action="?/stopInvite" use:enhance>
            <IconButton icon="close" label={m.inviteStop.label} tip={m.inviteStop.tip} danger />
          </form>
        </div>
        <p class="muted small">{copied ? m.copied : ""} {m.inviteCopyNow}</p>
      </div>
    {:else if form?.invite && "stopped" in form.invite}
      <p class="muted" role="status">{m.inviteStopped}</p>
    {:else if organizing && !event.over}
      <p class="muted small">
        {m.inviteHelp}
        {#if page.data.me?.features?.invitations}
          <a href="{resolve('/(app)/reglages')}#inviter">{m.inviteAccount}</a>
        {/if}
      </p>
    {:else if organizing}
      <p class="muted small with-icon"><Icon name="frozen" />{m.overNobody}</p>
    {/if}
    {#if inviteError}
      <p class="notice error" role="alert">{m.errors[inviteError] ?? m.failed}</p>
    {/if}
  </section>

  {@render secret()}

  <div role="status" class="visually-hidden">
    {#if form?.items && "added" in form.items}{m.added(titles.get(form.items.added) ?? m.theWish)}{/if}
    {#if form?.items && "removed" in form.items}{m.removed(titles.get(form.items.removed) ?? m.theWish)}{/if}
    {#if form?.update && "saved" in form.update}{m.saved}{/if}
  </div>
  {#if form?.items && "error" in form.items}
    <p class="notice error" role="alert">
      {m.errors[form.items.error] ?? m.failed}
    </p>
  {/if}

  <section aria-labelledby="listes-titre" class="lists">
    <h2 id="listes-titre">{m.lists}</h2>
    {#if event.over}
      <p class="muted small with-icon"><Icon name="frozen" />{all.frozen.event}</p>
    {:else}
      <p class="muted small">{m.listsHelp}</p>
    {/if}
    {#if event.lists.length === 0}
      <p class="muted">{m.noLists}</p>
    {:else}
      <ul class="items">
        {#each event.lists as list (list.id)}
          <li class="card item compact">
            <a class="title" href={resolve("/(app)/listes/[id]", { id: list.id })}>
              <Icon name="list" />{list.name}
            </a>
            {#if !event.over}
              <form method="POST" action="?/detachList" use:enhance>
                <input type="hidden" name="listId" value={list.id} />
                <IconButton icon="unlink" label={m.detach.label(list.name)} tip={m.detach.tip} />
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if data.attachable.length > 0}
      <form method="POST" action="?/attachList" class="attach" use:enhance>
        <label for="liste-a-rattacher">{m.attachChoose}</label>
        <div class="line">
          <select id="liste-a-rattacher" name="listId" required>
            {#each data.attachable as list (list.id)}
              <option value={list.id}>{list.event ? `${list.name} (${list.event})` : list.name}</option>
            {/each}
          </select>
          <button type="submit">{m.attach}</button>
        </div>
      </form>
    {/if}
    {#if listError}
      <p class="notice error" role="alert">{m.errors[listError] ?? m.failed}</p>
    {/if}
  </section>

  <section aria-labelledby="choisies-titre">
    <h2 id="choisies-titre">{m.wishes(data.selected.length)}</h2>
    {#if data.selected.length === 0}
      <p class="muted">{m.none}</p>
    {:else if data.given}
      <!-- The secret is lifted: the guests' own view, with who gave what (docs/events.md) -->
      <GiftCards items={data.given.items} gifts={data.given.gifts} events={[event]} scope="event">
        {#snippet extra(card)}
          {@const item = data.selected.find((candidate) => candidate.id === card.id)}
          {#if item && !item.parentId}<div class="in-event">{@render inEvent(item)}</div>{/if}
        {/snippet}
      </GiftCards>
    {:else}
      <ul class="items">
        {#each data.selected as item (item.id)}
          <li class="card item">
            <div class="text">
              <h3>{item.title}</h3>
              {#if item.priceCents !== null}<p class="muted meta">
                  {i18n.fmt.money(item.priceCents)}
                </p>{/if}
            </div>
            {@render inEvent(item)}
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  {#if data.choices.length > 0}
    <section aria-labelledby="ajouter-titre" class="choices">
      <h2 id="ajouter-titre">{m.addWishes}</h2>
      {#each data.choices as group (group.list.id)}
        <h3 class="list-name">{group.list.name}</h3>
        <ul class="items">
          {#each group.items as item (item.id)}
            <li class="card item compact">
              <span class="title">{item.title}</span>
              <form method="POST" action="?/addItem" use:enhance>
                <input type="hidden" name="itemId" value={item.id} />
                <button type="submit" aria-label={m.addLabel(item.title)}>{m.add}</button>
              </form>
            </li>
          {/each}
        </ul>
      {/each}
    </section>
  {/if}

  {#if organizing}
    <details class="card settings" open={Boolean(form?.update && "error" in form.update)}>
      <summary>{m.settings}</summary>
      <form
        method="POST"
        action="?/update"
        use:autosave={{
          onState: (state) => {
            saveState = state;
            // Back to what is saved, after a refusal: nothing is wrong any more
            if (state === "saved") updateError = null;
          },
          onResult: async (result) => {
            if (result.type === "success") {
              updateError = null;
              await invalidateAll();
              return true;
            }
            updateError =
              result.type === "failure"
                ? String((result.data?.update as { error?: string } | undefined)?.error ?? "failed")
                : null;
            return false;
          },
        }}
      >
        <input type="hidden" name="frozen" value={event.dateFrozen ? "1" : "0"} />
        <EventFields values={startValues} error={updateError} frozen={event.dateFrozen} />
        <SaveStatus state={saveState} error={updateError ? all.autosave.refused : null} />
      </form>

      <form method="POST" action="?/visibility" class="visibility" use:enhance>
        <fieldset>
          <legend>{m.visibility}</legend>
          <label class="choice">
            <input
              type="radio"
              name="visibility"
              value="private"
              checked={event.visibility === "private"}
              onchange={(change) => change.currentTarget.form?.requestSubmit()}
            />
            <span>
              <strong><Icon name="lock" />{m.private.name}</strong>
              <span class="muted small">{m.private.help}</span>
            </span>
          </label>
          <label class="choice">
            <input
              type="radio"
              name="visibility"
              value="public"
              checked={event.visibility === "public"}
              disabled={event.over && event.visibility !== "public"}
              onchange={(change) => change.currentTarget.form?.requestSubmit()}
            />
            <span>
              <strong><Icon name="globe" />{m.public.name}</strong>
              <span class="muted small">{m.public.help}</span>
            </span>
          </label>
          <noscript><button type="submit" class="secondary">{all.autosave.save}</button></noscript>
        </fieldset>
        {#if visibilityError}
          <p class="notice error" role="alert">{m.errors[visibilityError] ?? m.failed}</p>
        {/if}
      </form>

      {#if event.visibility === "public" && event.openUrl}
        <section class="open-link" aria-labelledby="evenement-lien">
          <h3 id="evenement-lien">{m.openLink}</h3>
          <input class="address" readonly value={event.openUrl} aria-labelledby="evenement-lien" />
          <p class="muted small">{m.openLinkHelp}</p>
          {#if !event.over}
            <h4>{ra.title}</h4>
            {#key `${event.openAddress}`}
              <AddressEditor
                uid="evenement-{event.id}"
                current={event.openAddress}
                currentUrl={event.openAddressUrl}
                suggestion={suggestAddress(event.name, me?.displayName ?? "") ?? ""}
                origin={me?.publicOrigin ?? ""}
                failure={addressFailure}
                saved={Boolean(addressForm && "saved" in addressForm && addressForm.saved)}
                removed={Boolean(addressForm && "removed" in addressForm && addressForm.removed)}
              />
            {/key}
          {/if}
        </section>
      {/if}
    </details>
  {:else}
    <p class="muted small settings">{m.organizerOnly}</p>
    <!-- Its lists stay with it once it is over: there is nothing left to leave with -->
    {#if !event.over}<details class="card leave" open={Boolean(leaveError)}>
        <summary><Icon name="leave" />{m.leave}</summary>
        <p>{m.leaveHelp}</p>
        <p class="muted small">{event.visibility === "public" ? m.leavePublic : m.leavePrivate}</p>
        <form method="POST" action="?/leave" use:enhance>
          <label class="check">
            <input type="checkbox" name="confirm" value="oui" required />
            <span>{m.leaveConfirm}</span>
          </label>
          <button type="submit" class="danger with-icon"><Icon name="leave" />{m.leave}</button>
        </form>
        {#if leaveError}
          <p class="notice error" role="alert">{m.errors[leaveError] ?? m.failed}</p>
        {/if}
      </details>{/if}
  {/if}
{/if}

<style>
  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
  }
  .when {
    margin: 0;
  }
  .secret {
    margin: 1.5rem 0 2rem;
  }
  .secret p {
    margin-top: 0;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 48px;
    font-weight: 600;
    margin-bottom: 0.75rem;
  }
  .check input {
    width: 1.5rem;
    min-height: 1.5rem;
    height: 1.5rem;
    accent-color: var(--action);
  }
  .items {
    list-style: none;
    padding: 0;
    margin: 0 0 1.5rem;
    display: grid;
    gap: 0.75rem;
  }
  .item {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .compact {
    padding: 0.75rem 1rem;
  }
  .text {
    flex: 1 1 16rem;
    min-width: 0;
  }
  h3 {
    font-size: 1.15rem;
    margin: 0;
    overflow-wrap: anywhere;
  }
  .title {
    flex: 1 1 12rem;
    overflow-wrap: anywhere;
  }
  .list-name {
    color: var(--text-2);
    margin: 1rem 0 0.5rem;
  }
  .meta {
    margin: 0.25rem 0 0;
  }
  .settings {
    margin-top: 2rem;
  }
  summary {
    min-height: 48px;
    display: flex;
    align-items: center;
    cursor: pointer;
    font-weight: 600;
  }
  .settings form {
    margin-top: 1rem;
  }
  .notice {
    margin: 0 0 1rem;
  }
  .people {
    margin: 1.5rem 0 0;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  .row h2,
  .lists h2 {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
  }
  .names {
    list-style: none;
    padding: 0;
    margin: 0.75rem 0 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.25rem;
  }
  .names li {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2rem;
  }
  .tag {
    padding: 0.05rem 0.55rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    font-size: 0.85rem;
    font-weight: 600;
  }
  .invite {
    margin-top: 1rem;
  }
  .copy {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .copy input {
    flex: 1 1 auto;
    min-width: 0;
    font-family: ui-monospace, monospace;
    font-size: 0.9rem;
  }
  .small {
    font-size: 0.95rem;
  }
  .lists {
    margin-bottom: 2rem;
  }
  .lists .title {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-weight: 600;
  }
  .attach .line {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .attach select {
    flex: 1 1 14rem;
  }
  .auto {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .visibility {
    margin-top: 1.5rem;
  }
  .visibility fieldset {
    border: 0;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  .visibility legend {
    font-weight: 600;
    padding: 0;
    margin-bottom: 0.5rem;
  }
  .choice {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    min-height: 48px;
    padding: 0.25rem 0;
  }
  .choice input {
    width: 1.25rem;
    min-height: 1.25rem;
    height: 1.25rem;
    margin-top: 0.2rem;
    accent-color: var(--action);
  }
  .choice > span {
    display: grid;
    gap: 0.15rem;
    font-weight: 400;
  }
  .choice :global(svg) {
    vertical-align: -0.15em;
    margin-right: 0.35rem;
  }
  .open-link {
    margin-top: 1.5rem;
  }
  .open-link h3,
  .open-link h4 {
    margin: 0 0 0.5rem;
  }
  .open-link h4 {
    margin-top: 1rem;
  }
  .address {
    width: 100%;
    font-family: ui-monospace, monospace;
    font-size: 0.9rem;
  }
  .leave {
    margin-top: 1rem;
  }
  .leave summary {
    gap: 0.5rem;
  }
  .with-icon {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }
  .in-event {
    margin-top: 0.75rem;
  }
  .through {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
</style>
