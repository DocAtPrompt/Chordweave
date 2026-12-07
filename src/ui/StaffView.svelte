<script lang="ts">
  import { t } from "../i18n/locale.svelte";
  import { staffChord } from "../notation";
  import { type Chord, type Key, shownSymbol } from "../theory";
  import { drawGrandStaff, loadVexFlow, loadedVexFlow, type VexFlowModule } from "./vexflow";

  interface Props {
    chord: Chord;
    /** Klingende Töne (Voicing, Lage, Umkehrung, eigene Töne). */
    notes: number[];
    tonality: Key;
  }
  let { chord, notes, tonality }: Props = $props();

  let host = $state<HTMLDivElement | null>(null);
  let vf = $state.raw<VexFlowModule | null>(loadedVexFlow());
  let failed = $state(false);
  /** Erhöht durch „Erneut versuchen“: lädt bzw. zeichnet neu. */
  let attempt = $state(0);

  const staff = $derived(staffChord(notes, tonality, chord));
  const symbol = $derived(shownSymbol(chord));

  // VexFlow beim ersten Anzeigen nachladen (bzw. nach „Erneut versuchen“).
  $effect(() => {
    void attempt;
    if (vf) return;
    let cancelled = false;
    loadVexFlow().then(
      (mod) => {
        if (!cancelled) vf = mod;
      },
      (err: unknown) => {
        console.error("VexFlow konnte nicht geladen werden", err);
        if (!cancelled) failed = true;
      },
    );
    return () => {
      cancelled = true;
    };
  });

  // Neu zeichnen bei Akkord/Tönen/Tonart; Farben folgen dem Theme über currentColor ohne Neuzeichnen.
  $effect(() => {
    void attempt;
    if (!vf || !host) return;
    try {
      drawGrandStaff(vf, host, staff, symbol);
      // Ein früherer Zeichenfehler (anderer Akkord) gilt nicht mehr.
      failed = false;
    } catch (err) {
      console.error("Notenbild konnte nicht gezeichnet werden", err);
      failed = true;
    }
  });

  function retry() {
    failed = false;
    attempt++;
  }
</script>

<div class="staff">
  <!-- Bildrolle nur am Notenbild; Status und Knopf stehen daneben (ein Knopf in role="img" wäre unerreichbar). -->
  <div
    class="host" class:hidden={!vf || failed} bind:this={host}
    role="img" aria-label={t("display.staffLabel", { chord: symbol })}
  ></div>
  {#if failed}
    <p class="state" role="status">{t("display.staffError")}</p>
    <button onclick={retry}>{t("display.retry")}</button>
  {:else if !vf}
    <p class="state" role="status">{t("display.staffLoading")}</p>
  {/if}
</div>

<style>
  .staff { color: var(--text); display: flex; flex-direction: column; align-items: center; gap: var(--sp-2); }
  .host { width: 100%; display: flex; justify-content: center; }
  .host.hidden { display: none; }
  .host :global(svg) { width: 100%; max-width: 200px; height: auto; max-height: 280px; display: block; }
  /* VexFlow zeichnet schwarz: alle gefüllten bzw. gestrichenen Elemente in der Textfarbe (beide Themes). */
  .host :global(svg[fill]:not([fill="none"])),
  .host :global(svg [fill]:not([fill="none"])) { fill: currentColor; }
  .host :global(svg[stroke]:not([stroke="none"])),
  .host :global(svg [stroke]:not([stroke="none"])) { stroke: currentColor; }
  .state { color: var(--muted); font-size: var(--fs-sm); margin: 24px 0; text-align: center; }
</style>
