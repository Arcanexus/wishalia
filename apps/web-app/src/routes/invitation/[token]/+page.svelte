<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";

  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";
  import LanguageButtons from "@wishalia/ui/LanguageButtons.svelte";
  import Logo from "@wishalia/ui/Logo.svelte";

  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).accountInvitation);
</script>

<svelte:head>
  <title>{m.title(data.appName)} · {data.appName}</title>
</svelte:head>

<main id="contenu" class="welcome">
  <div class="brand">
    <Logo size={72} />
    <p class="name">{data.appName}</p>
    <LanguageButtons returnPath={page.url.pathname} />
  </div>

  <div class="card">
    <h1>{m.title(data.appName)}</h1>
    {#if !data.invitation}
      <p class="notice" role="status">{m.gone}</p>
      <p>{m.already}</p>
      <a class="button secondary" href={resolve("/connexion")}>{m.signIn}</a>
    {:else if data.signedInAs}
      <p class="notice" role="status">{m.signedIn(data.signedInAs, data.invitation.name)}</p>
      <form method="POST" action="/deconnexion">
        <button type="submit" class="secondary wide">{m.signOut}</button>
      </form>
    {:else}
      <p>{m.invites(data.invitation.inviter, data.appName)}</p>
      {#if form?.error}
        <p class="notice error" role="alert">{m.errors[form.error] ?? m.failed}</p>
      {/if}
      <form method="POST" action="?/accept">
        <label for="prenom">{m.name}</label>
        <input
          id="prenom"
          name="name"
          required
          maxlength="80"
          autocomplete="given-name"
          value={form?.name ?? data.invitation.name}
          aria-describedby="prenom-aide"
          aria-invalid={form?.error === "invalid_name" ? "true" : undefined}
        />
        <p id="prenom-aide" class="muted help">{m.nameHelp}</p>
        <button type="submit" class="wide">{m.accept}</button>
      </form>
      <p class="muted help">{m.account(data.invitation.email)}</p>
    {/if}
  </div>
</main>

<style>
  .welcome {
    max-width: 28rem;
    margin: 0 auto;
    padding: 2.5rem 1rem 3rem;
  }
  .brand {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 1.5rem;
  }
  .name {
    font-family: "Nunito Variable", system-ui, sans-serif;
    font-weight: 800;
    font-size: 1.6rem;
    margin: 0;
  }
  .help {
    font-size: 0.95rem;
    margin: 0.4rem 0 1rem;
  }
  .wide {
    width: 100%;
  }
  .notice {
    margin: 0 0 1rem;
  }
</style>
