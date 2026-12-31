<script lang="ts">
  import { enhance } from "$app/forms";

  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";
  import Icon from "@wishalia/ui/Icon.svelte";

  import IconButton from "#lib/IconButton.svelte";
  import type { ConnectedApp } from "#lib/types.ts";

  /** The assistants of the settings (docs/mcp.md): the address to give them, and those connected. */
  let {
    address,
    apps,
    result,
  }: {
    address: string;
    apps: ConnectedApp[];
    result: { disconnected: string } | { error: string } | null;
  } = $props();

  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).settings);
  const day = (iso: string) => i18n.fmt.date(iso);
  let copied = $state(false);
</script>

<section class="card" aria-labelledby="assistants">
  <h2 id="assistants">{m.apps}</h2>
  <p class="muted" id="assistants-aide">{m.appsHelp}</p>
  <label for="assistants-adresse" class="visually-hidden">{m.appsAddress}</label>
  <input
    id="assistants-adresse"
    type="text"
    readonly
    value={address}
    aria-describedby="assistants-aide"
    onfocus={(event) => event.currentTarget.select()}
  />
  <button
    type="button"
    class="secondary copy"
    onclick={async () => {
      await navigator.clipboard.writeText(address);
      copied = true;
    }}
  >
    <Icon name={copied ? "check" : "copy"} />{copied ? m.addressCopied : m.copyAddress}
  </button>
  <p class="muted key">{m.appsKey}</p>

  {#if apps.length > 0}
    <h3>{m.appsConnected}</h3>
    <ul>
      {#each apps as app (app.id)}
        {@const name = app.name ?? m.unnamedApp}
        <li>
          <div>
            <strong>{name}</strong>
            <span class="muted">
              {app.site ? `${app.site} · ` : ""}{m.connectedOn(day(app.connectedAt))}{app.readOnly
                ? m.readOnlyTag
                : ""}{app.lastUsedAt ? ` · ${m.appUsedOn(day(app.lastUsedAt))}` : ""}
            </span>
          </div>
          <form method="POST" action="?/disconnectApp" use:enhance>
            <input type="hidden" name="id" value={app.id} />
            <input type="hidden" name="name" value={name} />
            <IconButton icon="unlink" label={m.disconnectLabel(name)} tip={m.disconnect} danger />
          </form>
        </li>
      {/each}
    </ul>
  {/if}
  {#if result && "error" in result}
    <p class="notice error" role="alert">{m.disconnectFailed}</p>
  {/if}
  <div role="status">
    {#if result && "disconnected" in result}
      <p class="notice">{m.disconnected(result.disconnected)}</p>
    {/if}
  </div>
</section>

<style>
  .card {
    margin-bottom: 1.5rem;
  }
  .copy {
    margin-top: 0.75rem;
  }
  .key {
    margin: 0.75rem 0 0;
  }
  h3 {
    font-size: 1.1rem;
    margin-top: 1.25rem;
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 0 0 1rem;
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding: 0.75rem 0;
    border-top: 1px solid var(--border);
  }
  li div {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .notice {
    margin: 0;
  }
</style>
