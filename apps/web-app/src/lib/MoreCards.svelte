<script lang="ts">
  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  /**
   * The end of a long list drawn a part at a time (docs/management-app.md): the next part comes as
   * the page scrolls near it, or with the button. Without JavaScript, the link draws them all.
   */
  let { left, step, onmore }: { left: number; step: number; onmore: () => void } = $props();

  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).list);
  const near = (node: HTMLElement) => {
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onmore();
      },
      { rootMargin: "800px" },
    );
    watcher.observe(node);
    return { destroy: () => watcher.disconnect() };
  };
</script>

{#if left > 0}
  <!-- Drawn again at each part: it may still be near, and is then told so again -->
  {#key left}
    <!-- eslint-disable svelte/no-navigation-without-resolve -->
    <a
      class="button secondary"
      href="?tout"
      use:near
      onclick={(event) => {
        event.preventDefault();
        onmore();
      }}
    >
      {m.showMore(Math.min(step, left))}
    </a>
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
  {/key}
{/if}

<style>
  a {
    display: block;
    margin-top: 0.75rem;
    text-align: center;
  }
</style>
