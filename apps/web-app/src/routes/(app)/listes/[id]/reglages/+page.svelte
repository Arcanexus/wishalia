<script lang="ts">
  import { resolve } from "$app/paths";
  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  import BackLink from "#lib/BackLink.svelte";
  import ListSettings from "#lib/ListSettings.svelte";

  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  const i18n = useI18n();
  const all = $derived(appMessages(i18n.locale));
</script>

<svelte:head>
  <title>{all.listSettings.title} · {data.list.name} · {data.appName}</title>
</svelte:head>

<BackLink
  href={resolve("/(app)/listes/[id]", { id: data.list.id })}
  label={all.transfer.back(data.list.name)}
/>
<h1>{all.listSettings.title}</h1>

<div role="status" class="visually-hidden">
  {#if form?.reveal && "lifted" in form.reveal}
    {all.list.secretLifted}
  {:else if form?.revoke && "audience" in form.revoke}
    {all.share.revoked(form.revoke.audience)}
  {/if}
</div>

<ListSettings list={data.list} events={data.eventChoices} shareLinks={data.shareLinks} {form} />
