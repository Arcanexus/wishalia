<script lang="ts">
  import Icon from "@wishalia/ui/Icon.svelte";

  /** The way back at the top of a page, the same everywhere: an arrow and where it goes. */
  let {
    href,
    label,
  }: {
    /** Resolved by the caller. */
    href: string;
    label: string;
  } = $props();
</script>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the caller -->
<p class="back"><a {href}><Icon name="chevronLeft" size="1.2rem" />{label}</a></p>

<style>
  .back {
    margin: 0 0 0.5rem;
  }
  a {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    min-height: 44px;
    font-weight: 600;
    text-decoration: none;
  }
  a:hover {
    text-decoration: underline;
  }
</style>
