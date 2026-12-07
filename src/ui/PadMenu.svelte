<script lang="ts">
  // Kontextmenü-Einträge für Akkorde (Palette, Zirkel): auf ein Pad legen bzw. Pad-Belegung entfernen.
  import { t } from "../i18n/locale.svelte";
  import { assignChordToPad, padLabels, removePadsFor } from "../inputService.svelte";
  import type { Chord } from "../theory";

  let { chord, close, onkeydown }: { chord: Chord; close: (refocus: boolean) => void; onkeydown?: (e: KeyboardEvent) => void } = $props();

  const pads = $derived(padLabels(chord));
</script>

<button role="menuitem" {onkeydown} onclick={() => { close(true); assignChordToPad(chord); }} title={t("padMenu.assignHint")}>
  {t("padMenu.assign")}
</button>
{#if pads.length}
  <button role="menuitem" {onkeydown} onclick={() => { close(true); removePadsFor(chord); }}>
    {t("padMenu.remove", { pads: pads.join(", ") })}
  </button>
{/if}
