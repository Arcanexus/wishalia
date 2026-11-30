<script lang="ts">
  import { resolve } from "$app/paths";
  import { appMessages } from "@wishalia/i18n/messages/app";
  import Icon from "@wishalia/ui/Icon.svelte";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  const i18n = useI18n();
  const all = $derived(appMessages(i18n.locale));
  const m = $derived(all.joinEvent);
  const invitation = $derived(data.invitation);
</script>

<svelte:head>
  <title>{m.title} · {data.appName}</title>
</svelte:head>

<h1>{m.title}</h1>

{#if !invitation}
  <p class="notice" role="alert">{m.gone}</p>
{:else}
  <section class="card join" aria-labelledby="evenement-invite">
    <h2 id="evenement-invite"><Icon name="calendar" />{invitation.name}</h2>
    <p class="muted when">
      {all.eventKinds[invitation.kind]} · {i18n.fmt.day(invitation.date)}
    </p>
    <p class="by"><Icon name="user" />{m.by(invitation.organizer.displayName)}</p>

    {#if invitation.joined}
      <p>{m.already}</p>
      <a class="button" href={resolve("/(app)/evenements/[id]", { id: invitation.id })}>{m.open}</a>
    {:else}
      <p>{m.help}</p>
      <form method="POST" action="?/join">
        {#if data.lists.length > 0}
          <label for="liste-apportee">{m.bring}</label>
          <select id="liste-apportee" name="listId">
            <option value="">{m.later}</option>
            {#each data.lists as list (list.id)}
              <option value={list.id}>{list.event ? `${list.name} (${list.event})` : list.name}</option>
            {/each}
          </select>
        {/if}
        {#if form?.join?.error}
          <p class="notice error" role="alert">
            {form.join.error === "invitation_not_found" ? m.gone : m.failed}
          </p>
        {/if}
        <button type="submit"><Icon name="people" />{m.submit}</button>
      </form>
    {/if}
  </section>
{/if}

<style>
  .join h2,
  .by {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .join h2 {
    margin: 0;
  }
  .when {
    margin: 0.25rem 0 0.75rem;
  }
  form {
    display: grid;
    gap: 0.75rem;
    margin-top: 1rem;
  }
  button {
    justify-self: start;
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }
</style>
