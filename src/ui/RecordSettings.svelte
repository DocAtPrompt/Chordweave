<script lang="ts">
  import { t } from "../i18n/locale.svelte";
  import { inputState, setGrid, setMelodyGrid, setMonitor } from "../inputService.svelte";
  import { recordGrids } from "./barStatus";
  import { uiSettings } from "./uiSettings.svelte";

  // Aufnahme-Einstellungen: Raster passend zur Art (Akkord-Raster in `:input` gemerkt, Melodie-Raster nur für die
  // Sitzung) und Mithören. Vorzähler und Metronom bleiben fest eingebaut.
  // während der Aufnahme deren Art (auch über die Controller-Aktion gestartet), sonst die gemerkte Stellung
  const kind = $derived(inputState.recording ? inputState.recKind : uiSettings.recordKind);
  const melodyRec = $derived(inputState.recording && inputState.recKind === "melody");
</script>

<div class="menu-col rec-settings">
  <strong class="menu-title">{t("bar2c.recSettings")} · {t(`bar2c.recordKinds.${kind}`)}</strong>
  {#if kind === "chords"}
    <span class="menu-label" id="rec-grid-chords">{t("input.gridLabel")}</span>
    <div class="pills" role="group" aria-labelledby="rec-grid-chords">
      {#each recordGrids("chords") as g (g)}
        <button class="pill" class:on={inputState.grid === g} aria-pressed={inputState.grid === g} onclick={() => setGrid(g)}>{t(`input.grids.${g}`)}</button>
      {/each}
    </div>
  {:else}
    <span class="menu-label" id="rec-grid-melody">{t("melodyInput.gridLabel")}</span>
    <div class="pills" role="group" aria-labelledby="rec-grid-melody">
      {#each recordGrids("melody") as g (g)}
        <button class="pill" class:on={inputState.melodyGrid === g} aria-pressed={inputState.melodyGrid === g} disabled={melodyRec} onclick={() => setMelodyGrid(g)}>{t(`melodyInput.grids.${g}`)}</button>
      {/each}
    </div>
  {/if}
  <label class="menu-check" title={t("melodyInput.monitorTitle")}>
    <input type="checkbox" checked={inputState.monitor} onchange={(e) => setMonitor(e.currentTarget.checked)} /> {t("melodyInput.monitor")}
  </label>
  <span class="menu-hint">{t("bar2c.countInHint")}</span>
</div>

<style>
  .rec-settings { width: 260px; }
</style>
