<script lang="ts">
  import { enhance } from "$app/forms";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";

  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";
  import Icon from "@wishalia/ui/Icon.svelte";
  import LanguageButtons from "@wishalia/ui/LanguageButtons.svelte";
  import Logo from "@wishalia/ui/Logo.svelte";

  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).authorize);
  const back = $derived(form && "back" in form ? form.back : undefined);
  const heading = $derived(
    back
      ? form && "accepted" in form && form.accepted
        ? m.accepted
        : m.refused
      : data.request
        ? m.title(data.request.name ?? m.unnamed)
        : m.gone,
  );

  // The answer is given: back to the application, by itself
  $effect(() => {
    if (back) window.location.assign(back);
  });
</script>

<svelte:head>
  <title>{heading} · {data.appName}</title>
</svelte:head>

<main id="contenu" class="welcome">
  <div class="brand">
    <Logo size={72} />
    <p class="name">{data.appName}</p>
    <LanguageButtons returnPath={page.url.pathname + page.url.search} />
  </div>

  <div class="card">
    <h1>{heading}</h1>
    {#if back}
      <p role="status">{m.goBack}</p>
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the application's own address -->
      <a class="button wide" href={back} rel="external">{m.back}</a>
    {:else if !data.request}
      <p>{m.goneHelp}</p>
      <a class="button secondary" href={resolve("/(app)")}>{m.home}</a>
    {:else}
      <p><strong>{data.request.site ? m.from(data.request.site) : m.fromDevice}</strong> {m.doubt}</p>
      {#if form && "error" in form}
        <p class="notice error" role="alert">{m.failed}</p>
      {/if}
      <p id="droits">{m.will}</p>
      <ul aria-labelledby="droits">
        <li><Icon name="eye" /><span>{m.reads}</span></li>
        {#if data.request.writes}
          <li><Icon name="pencil" /><span>{m.writes}</span></li>
        {/if}
      </ul>
      <p class="never"><Icon name="lock" /><span>{m.never}</span></p>
      <form method="POST" action="?/answer&{data.request.query}" use:enhance>
        {#if data.request.writes}
          <label class="choice">
            <input type="checkbox" name="readOnly" />
            <span><strong>{m.readOnly.name}</strong><span class="muted">{m.readOnly.help}</span></span>
          </label>
        {/if}
        <div class="answers">
          <button type="submit" name="accept" value="true">{m.accept}</button>
          <button type="submit" name="accept" value="false" class="secondary">{m.refuse}</button>
        </div>
      </form>
      {#if data.me}<p class="muted help">{m.account(data.me)}</p>{/if}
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
  h1,
  strong {
    overflow-wrap: anywhere;
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 0 0 1rem;
  }
  li,
  .never {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    margin: 0 0 0.6rem;
  }
  li :global(svg),
  .never :global(svg) {
    flex: none;
    margin-top: 0.15rem;
  }
  .choice {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    min-height: 48px;
    padding: 0.75rem 0;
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
  .answers {
    display: grid;
    gap: 0.75rem;
    margin-top: 0.5rem;
  }
  .wide {
    width: 100%;
  }
  .help {
    font-size: 0.95rem;
    margin: 1rem 0 0;
  }
  .notice {
    margin: 0 0 1rem;
  }
</style>
