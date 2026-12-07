<script lang="ts">
  import { ICONS, type IconName } from "./icons";

  // Lucide-Symbol als eingebettetes SVG. Beschriftung übernimmt der Knopf (`aria-label`/`title`), das Symbol selbst ist
  // für Screenreader unsichtbar. `fill`: gefüllte Form (z. B. „currentColor“ für den Aufnahme-Punkt), sonst nur Umriss
  // wie in Lucide.
  let { name, size = 16, stroke = 2, fill = "none" }: { name: IconName; size?: number; stroke?: number; fill?: string } = $props();
</script>

<svg
  class="icon"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  {fill}
  stroke="currentColor"
  stroke-width={stroke}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  focusable="false"
>
  {#each ICONS[name] as [tag, attrs], i (i)}
    <svelte:element this={tag} {...attrs} />
  {/each}
</svg>

<style>
  .icon { display: inline-block; flex: none; vertical-align: middle; }
</style>
