<script lang="ts">
  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  import JoinEvent from "#lib/JoinEvent.svelte";

  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).joinEvent);
</script>

<svelte:head>
  <title>{m.title} · {data.appName}</title>
</svelte:head>

<h1>{m.title}</h1>
<JoinEvent
  invitation={data.invitation}
  lists={data.lists}
  error={form?.join?.error ?? null}
  gone={m.goneEvent}
/>
