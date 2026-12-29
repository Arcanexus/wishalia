<script lang="ts">
  import { enhance } from "$app/forms";
  import { appMessages } from "@wishalia/i18n/messages/app";
  import Icon from "@wishalia/ui/Icon.svelte";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  import IconButton from "./IconButton.svelte";
  import type { AccountInvitation } from "./types.ts";

  /**
   * « Inviter un proche » in an owner's settings (docs/authentication.md): a name and an address,
   * and the relative gets an email whose button makes their account. Below, those not used yet.
   */
  let {
    invitations,
    result = null,
  }: {
    invitations: AccountInvitation[];
    result?: {
      error?: string;
      name?: string;
      email?: string;
      sent?: { name: string; email: string };
      cancelled?: string;
    } | null;
  } = $props();

  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).inviteRelative);
  let sending = $state(false);
</script>

<section class="card" aria-labelledby="inviter">
  <h2 id="inviter"><Icon name="invite" />{m.title}</h2>
  <p class="muted">{m.help}</p>

  <div role="status">
    {#if result?.sent}
      <p class="notice">{m.sent(result.sent.name, result.sent.email)}</p>
    {:else if result?.cancelled !== undefined}
      <p class="notice">{m.cancelled(result.cancelled)}</p>
    {/if}
  </div>
  {#if result?.error}
    <p class="notice error" role="alert">{m.errors[result.error] ?? m.failed}</p>
  {/if}

  <form
    method="POST"
    action="?/invite"
    use:enhance={() => {
      sending = true;
      return async ({ update }) => {
        await update();
        sending = false;
      };
    }}
  >
    <div class="fields">
      <div>
        <label for="proche-nom">{m.name}</label>
        <input
          id="proche-nom"
          name="name"
          required
          maxlength="80"
          autocomplete="off"
          placeholder={m.namePlaceholder}
          value={result?.name ?? ""}
          aria-invalid={result?.error === "invalid_name" ? "true" : undefined}
        />
      </div>
      <div>
        <label for="proche-email">{m.email}</label>
        <input
          id="proche-email"
          name="email"
          type="email"
          inputmode="email"
          required
          maxlength="254"
          autocomplete="off"
          value={result?.email ?? ""}
          aria-invalid={result?.error === "invalid_email" ? "true" : undefined}
        />
      </div>
    </div>
    <button type="submit" disabled={sending}>{sending ? m.sending : m.send}</button>
  </form>

  {#if invitations.length > 0}
    <h3>{m.pending(invitations.length)}</h3>
    <ul>
      {#each invitations as invitation (invitation.id)}
        <li>
          <div class="who">
            <strong>{invitation.name}</strong>
            <span class="muted">
              {invitation.email} · {invitation.expired
                ? m.expired
                : m.until(i18n.fmt.date(invitation.expiresAt))}
            </span>
          </div>
          <div class="tools">
            <form method="POST" action="?/resendInvitation" use:enhance>
              <input type="hidden" name="id" value={invitation.id} />
              <IconButton icon="reload" label={m.resend.label(invitation.name)} tip={m.resend.tip} />
            </form>
            <form method="POST" action="?/cancelInvitation" use:enhance>
              <input type="hidden" name="id" value={invitation.id} />
              <input type="hidden" name="name" value={invitation.name} />
              <IconButton icon="trash" label={m.cancel.label(invitation.name)} tip={m.cancel.tip} danger />
            </form>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .card {
    margin-bottom: 1.5rem;
  }
  h2 {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  h3 {
    font-size: 1.1rem;
    margin: 1.5rem 0 0.25rem;
  }
  .notice {
    margin: 0 0 1rem;
  }
  .fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
    margin-bottom: 1rem;
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding: 0.75rem 0;
    border-top: 1px solid var(--border);
  }
  .who {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .tools {
    display: flex;
    gap: 0.5rem;
  }
  @media (max-width: 30rem) {
    .fields {
      grid-template-columns: 1fr;
    }
  }
</style>
