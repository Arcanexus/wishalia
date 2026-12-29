<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { applyAction, deserialize, enhance } from "$app/forms";
  import { invalidate, invalidateAll } from "$app/navigation";
  import { resolve } from "$app/paths";

  import { appMessages } from "@wishalia/i18n/messages/app";
  import { isLive, volumeLabel } from "@wishalia/domain";
  import { useI18n } from "@wishalia/ui/i18n.ts";
  import { ICONS } from "@wishalia/ui/icons.ts";
  import { followLive, holding } from "@wishalia/ui/live.ts";

  import BackLink from "#lib/BackLink.svelte";
  import Cropper from "#lib/Cropper.svelte";
  import IconButton from "#lib/IconButton.svelte";
  import ImageProgress from "#lib/ImageProgress.svelte";
  import {
    fromTransfer,
    IMAGE_TYPES,
    isTyping,
    postAction,
    readClipboard,
    type Pasted,
    type Progress,
  } from "#lib/image-input.ts";
  import { shrinkPhoto } from "#lib/photo.ts";
  import { itemStage } from "#lib/stage.ts";

  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();

  const item = $derived(data.item);
  const on = $derived(data.me.features?.images ?? false);
  const own = $derived(data.images.images.filter((image) => !image.volume));
  const proposals = $derived(own.filter((image) => image.source === "page"));
  const mine = $derived(own.find((image) => image.source === "upload"));
  // A series (docs/series.md) has no page of its own: it offers every image of its volumes
  const isSeries = $derived(item.kind === "series");
  const fromVolumes = $derived(
    data.images.images.flatMap((image) => {
      if (!image.volume) return [];
      const volume = image.volume;
      const nth = data.images.images.filter((other) => other.volume?.id === volume.id).indexOf(image) + 1;
      return [{ ...image, label: m.ofVolume(volumeLabel(volume.title, item.title), nth) }];
    }),
  );
  const chosen = $derived(data.images.images.find((image) => image.id === data.images.imageId));

  const i18n = useI18n();
  const m = $derived(appMessages(i18n.locale).image);
  const message = $derived(form?.image && "done" in form.image ? m.done[form.image.done] : null);
  // A refusal of the server, or one found here (an empty clipboard, a refused read)
  let localError = $state<string | null>(null);
  const problem = $derived(
    localError
      ? (m.errors[localError] ?? m.failed)
      : form?.image && "error" in form.image
        ? (m.errors[form.image.error] ?? m.failed)
        : null,
  );

  // While Wishalia reads the link, the page follows it live (docs/live-updates.md): the images
  // of the page show up as soon as the worker has them
  const completing = $derived(isLive(itemStage(item)));
  $effect(() => {
    if (!completing) return;
    const follower = untrack(() =>
      followLive({
        url: resolve("/(app)/listes/[id]/suivi", { id: item.listId }),
        reload: () => invalidate("wishalia:item"),
        canReload: () => !sending && !holding(),
      }),
    );
    return () => follower.stop();
  });

  let mounted = $state(false);
  // The « Coller » button needs the browser to read the clipboard on demand (Clipboard.read)
  let canReadClipboard = $state(false);
  onMount(() => {
    mounted = true;
    canReadClipboard = typeof navigator.clipboard?.read === "function";
  });

  // Adding an image (docs/images.md): a file, a pasted or dropped image, or an address
  let progress = $state<Progress | null>(null);
  const sending = $derived(progress !== null);
  let preview = $state<string | null>(null);
  let address = $state(untrack(() => (form?.image && "url" in form.image ? String(form.image.url) : "")));
  let dragging = $state(false);
  let fileForm = $state<HTMLFormElement>();
  let urlForm = $state<HTMLFormElement>();
  let fileInput = $state<HTMLInputElement>();

  /** The action's answer, applied as `enhance` would: the page reloads after a success. */
  async function finish(text: string) {
    const result = deserialize(text);
    if (result.type === "success") await invalidateAll();
    await applyAction(result);
  }

  async function sendFile(file: File) {
    if (progress || !fileForm) return;
    localError = null;
    preview = URL.createObjectURL(file);
    progress = { phase: "preparing" };
    try {
      // A big photo is made lighter on the device first: quicker to send, on any connection
      const lighter = await shrinkPhoto(file);
      const data = new FormData();
      data.set("image", lighter, lighter === file ? file.name : "photo.jpg");
      await finish(await postAction(fileForm.action, data, (step) => (progress = step)));
    } catch {
      localError = "failed";
    } finally {
      progress = null;
      if (preview) URL.revokeObjectURL(preview);
      preview = null;
      if (fileInput) fileInput.value = "";
    }
  }

  async function sendUrl(url: string) {
    if (progress || !urlForm) return;
    localError = null;
    if (!url.trim()) {
      localError = "no_url";
      return;
    }
    // The server fetches it: how long, only the site knows
    progress = { phase: "fetching" };
    try {
      const data = new FormData();
      data.set("url", url.trim());
      await finish(await postAction(urlForm.action, data, () => undefined));
      if (form?.image && "done" in form.image) address = "";
    } catch {
      localError = "failed";
    } finally {
      progress = null;
    }
  }

  function take(found: Pasted) {
    if ("file" in found) return void sendFile(found.file);
    address = found.url;
    void sendUrl(found.url);
  }

  /** Ctrl+V anywhere on the page: an image is added at once; an address too, unless typed in a field. */
  function onPaste(event: ClipboardEvent) {
    if (!on || progress) return;
    const found = fromTransfer(event.clipboardData);
    if (!found) return;
    const inAddress = event.target instanceof HTMLInputElement && event.target.name === "url";
    if ("url" in found && isTyping(event.target) && !(inAddress && !address.trim())) return;
    event.preventDefault();
    take(found);
  }

  async function pasteFromButton() {
    localError = null;
    try {
      const found = await readClipboard(navigator.clipboard);
      if (found) take(found);
      else localError = "no_paste";
    } catch {
      localError = "paste_denied";
    }
  }

  function onDrop(event: DragEvent) {
    dragging = false;
    const found = fromTransfer(event.dataTransfer);
    if (!found || progress) return;
    event.preventDefault();
    take(found);
  }
</script>

<svelte:window onpaste={onPaste} />

<svelte:head>
  <title>{m.title(item.title)} · {data.appName}</title>
</svelte:head>

<BackLink href={resolve("/(app)/listes/[id]", { id: item.listId })} label={m.back} />
<h1>{m.title(item.title)}</h1>

<div role="status" class="visually-hidden">{message ?? ""}</div>
{#if message}<p class="notice" aria-hidden="true">{message}</p>{/if}
{#if problem}<p class="notice error" role="alert">{problem}</p>{/if}

{#if !on}
  <p class="notice">{m.off}</p>
{:else}
  <section class="card current" aria-labelledby="actuelle-titre">
    <h2 id="actuelle-titre">{m.current}</h2>
    {#if item.image}
      <img src={item.image.medium} alt={m.currentAlt(item.title)} width="240" height="240" />
      <form method="POST" action="?/remove" use:enhance>
        <button type="submit" class="secondary">{m.remove}</button>
      </form>
    {:else}
      <p class="muted">{m.none}</p>
    {/if}
  </section>

  {#if chosen && mounted}
    <section class="card" aria-labelledby="cadrer-titre">
      <h2 id="cadrer-titre">{m.crop}</h2>
      <!-- Another image, another frame: the cropper starts again -->
      {#key chosen.id}
        <Cropper src={chosen.sources.large} crop={data.images.crop} title={item.title} />
      {/key}
    </section>
  {/if}

  <section class="card" aria-labelledby="page-titre">
    <h2 id="page-titre">{isSeries ? m.volumes : m.page}</h2>
    {#if isSeries}
      <p class="muted hint">{fromVolumes.length > 0 ? m.volumesHelp : m.noVolumeImage}</p>
    {:else if item.enrichment === "pending"}
      <p class="muted">{m.reading}</p>
    {:else if proposals.length === 0 && !mine}
      <p class="muted">
        {item.url ? m.noneOnPage : m.addLink}
      </p>
    {/if}
    {#if proposals.length > 0 || mine || fromVolumes.length > 0}
      <!-- A tap on an image is the choice, saved at once; without JavaScript, a button -->
      <form
        method="POST"
        action="?/choose"
        onchange={(event) => event.currentTarget.requestSubmit()}
        use:enhance={() =>
          async ({ update }) =>
            update({ reset: false })}
      >
        <fieldset>
          <legend class="visually-hidden">{m.choose}</legend>
          <div class="choices">
            {#if mine}
              <label class="choice">
                <input
                  type="radio"
                  name="imageId"
                  value={mine.id}
                  checked={mine.id === data.images.imageId}
                />
                <img src={mine.sources.small} alt="" width="192" height="192" loading="lazy" />
                <span>{m.yours}</span>
              </label>
            {/if}
            {#each proposals as image, index (image.id)}
              <label class="choice">
                <input
                  type="radio"
                  name="imageId"
                  value={image.id}
                  checked={image.id === data.images.imageId}
                />
                <img src={image.sources.small} alt="" width="192" height="192" loading="lazy" />
                <span>{m.nth(index + 1)}</span>
              </label>
            {/each}
            {#each fromVolumes as image (image.id)}
              <label class="choice">
                <input
                  type="radio"
                  name="imageId"
                  value={image.id}
                  checked={image.id === data.images.imageId}
                />
                <img src={image.sources.small} alt="" width="192" height="192" loading="lazy" />
                <span>{image.label}</span>
              </label>
            {/each}
          </div>
        </fieldset>
        <noscript><button type="submit">{m.show}</button></noscript>
      </form>
    {/if}
  </section>

  <section
    class="card add"
    class:dragging
    aria-labelledby="envoyer-titre"
    aria-describedby="ajout-aide"
    ondragover={(event) => {
      if (!event.dataTransfer || progress) return;
      event.preventDefault();
      dragging = true;
    }}
    ondragleave={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) dragging = false;
    }}
    ondrop={onDrop}
  >
    <h2 id="envoyer-titre">{m.upload}</h2>
    <p class="muted hint" id="ajout-aide">{m.uploadHelp}</p>
    {#if dragging}<p class="drop" aria-hidden="true">{m.drop}</p>{/if}

    <div class="ways">
      <!-- Without JavaScript: the file field and its button; with it, the file goes at once -->
      <form
        bind:this={fileForm}
        method="POST"
        action="?/upload"
        enctype="multipart/form-data"
        onsubmit={(event) => {
          const file = fileInput?.files?.[0];
          if (!file) return;
          event.preventDefault();
          void sendFile(file);
        }}
      >
        <label class="button picker" class:busy={sending}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {#each ICONS.image as d (d)}<path {d} />{/each}
          </svg>
          <span>{m.file}</span>
          <input
            bind:this={fileInput}
            id="image-fichier"
            class="visually-hidden"
            name="image"
            type="file"
            accept={IMAGE_TYPES.join(",")}
            aria-describedby="image-aide"
            disabled={sending}
            required
            onchange={(event) => {
              const file = event.currentTarget.files?.[0];
              // The photo chosen is sent at once
              if (file) void sendFile(file);
            }}
          />
        </label>
        <noscript><button type="submit">{m.send}</button></noscript>
      </form>
      {#if canReadClipboard}
        <IconButton icon="paste" label={m.pasteTip} tip={m.pasteTip} onclick={pasteFromButton} />
      {/if}
    </div>
    <p class="muted hint" id="image-aide">{m.fileHelp}</p>
    {#if mounted}<p class="muted hint">{m.pasteHelp}</p>{/if}

    <form
      bind:this={urlForm}
      method="POST"
      action="?/fromUrl"
      class="address"
      onsubmit={(event) => {
        event.preventDefault();
        void sendUrl(address);
      }}
    >
      <label for="image-adresse">{m.url}</label>
      <p class="muted hint" id="adresse-aide">{m.urlHelp}</p>
      <div class="row">
        <svg class="lead" viewBox="0 0 24 24" aria-hidden="true">
          {#each ICONS.link as d (d)}<path {d} />{/each}
        </svg>
        <input
          id="image-adresse"
          name="url"
          type="url"
          inputmode="url"
          autocomplete="off"
          spellcheck="false"
          placeholder={m.urlPlaceholder}
          aria-describedby="adresse-aide"
          maxlength="2048"
          disabled={sending}
          bind:value={address}
        />
        <IconButton icon="download" label={m.fetch} tip={m.fetch} />
      </div>
    </form>

    <ImageProgress {progress} {preview} />
    {#if mine}
      <form method="POST" action="?/forget" use:enhance class="forget">
        <p class="muted hint" id="retirer-aide">
          {item.url ? m.forgetWithLink : m.forgetNoLink}
        </p>
        <button type="submit" class="secondary" aria-describedby="retirer-aide">{m.forget}</button>
      </form>
    {/if}
  </section>
{/if}

<style>
  h1 {
    overflow-wrap: anywhere;
  }
  section {
    margin-bottom: 1rem;
  }
  h2 {
    font-size: 1.2rem;
    margin: 0 0 0.75rem;
  }
  .current img {
    display: block;
    width: 15rem;
    max-width: 100%;
    height: auto;
    aspect-ratio: 1;
    object-fit: cover;
    border-radius: 12px;
    margin-bottom: 0.75rem;
  }
  fieldset {
    border: 0;
    padding: 0;
    margin: 0 0 1rem;
  }
  .choices {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
    gap: 0.75rem;
  }
  .choice {
    display: grid;
    gap: 0.4rem;
    padding: 0.5rem;
    border: 2px solid var(--border);
    border-radius: 12px;
    cursor: pointer;
    font-weight: 400;
    position: relative;
  }
  .choice:has(input:checked) {
    border-color: var(--action);
    box-shadow: 0 0 0 2px var(--action);
  }
  .choice:has(input:focus-visible) {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
  .choice input {
    position: absolute;
    top: 0.9rem;
    left: 0.9rem;
    width: 1.4rem;
    height: 1.4rem;
    margin: 0;
    accent-color: var(--action);
  }
  .choice img {
    width: 100%;
    height: auto;
    aspect-ratio: 1;
    object-fit: cover;
    border-radius: 8px;
    background: var(--border);
  }
  .hint {
    margin: 0 0 0.5rem;
  }
  .add {
    position: relative;
  }
  .add.dragging {
    outline: 3px dashed var(--action);
    outline-offset: -3px;
  }
  .drop {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
    border-radius: inherit;
    background: color-mix(in srgb, var(--surface) 88%, transparent);
    font-size: 1.2rem;
    font-weight: 700;
    pointer-events: none;
    z-index: 1;
  }
  .ways {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 0.5rem;
  }
  .ways form {
    margin: 0;
  }
  .picker svg,
  .lead {
    width: 1.4rem;
    height: 1.4rem;
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .picker:has(input:focus-visible) {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
  .picker.busy {
    opacity: 0.6;
    cursor: progress;
  }
  .address {
    margin-top: 1rem;
  }
  .address label {
    display: block;
    margin-bottom: 0.25rem;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .row input {
    flex: 1;
    min-width: 0;
  }
  .forget {
    margin-top: 1.5rem;
    border-top: 1px solid var(--border);
    padding-top: 1rem;
  }
</style>
