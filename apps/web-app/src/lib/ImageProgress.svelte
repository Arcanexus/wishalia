<script lang="ts">
  import { appMessages } from "@wishalia/i18n/messages/app";
  import { useI18n } from "@wishalia/ui/i18n.ts";

  import type { Progress } from "#lib/image-input.ts";

  /**
   * The bar shown while an image is added (docs/images.md): how much of the file is sent when the
   * browser knows it, then a moving bar while the server reads and keeps it (or fetches it from
   * its address). The image itself shows next to it when it comes from the device. A screen
   * reader hears each step once, not every percent.
   */
  let { progress, preview = null }: { progress: Progress | null; preview?: string | null } = $props();

  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).imageProgress);
  const percent = $derived(
    progress?.phase === "sending" && progress.fraction !== null ? Math.round(progress.fraction * 100) : null,
  );
  const step = $derived(
    !progress
      ? ""
      : progress.phase === "sending"
        ? m.sending
        : progress.phase === "preparing"
          ? m.preparing
          : progress.phase === "fetching"
            ? m.fetching
            : m.saving,
  );
</script>

<!-- The step, said once each time it changes -->
<div role="status" class="visually-hidden">{step}</div>
{#if progress}
  <div class="progress" aria-hidden="true">
    {#if preview}<img src={preview} alt="" width="56" height="56" />{/if}
    <div class="bar">
      <p>
        <span>{step}</span>
        {#if percent !== null}<span class="percent">{percent} %</span>{/if}
      </p>
      <!-- Without a value, the bar moves: the length is not known -->
      {#if percent !== null}
        <progress max="100" value={percent}></progress>
      {:else}
        <progress></progress>
      {/if}
    </div>
  </div>
{/if}

<style>
  .progress {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin: 0.75rem 0;
    padding: 0.75rem;
    border: 2px solid var(--action);
    border-radius: 12px;
    background: var(--surface);
  }
  img {
    width: 3.5rem;
    height: 3.5rem;
    object-fit: cover;
    border-radius: 8px;
    flex: none;
  }
  .bar {
    flex: 1;
    min-width: 0;
  }
  p {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    margin: 0 0 0.4rem;
    font-weight: 600;
  }
  .percent {
    font-variant-numeric: tabular-nums;
  }
  progress {
    display: block;
    width: 100%;
    height: 0.9rem;
    accent-color: var(--action);
  }
</style>
