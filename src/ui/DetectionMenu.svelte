<script lang="ts">
  import { detectionText } from "../i18n/format/detect";
  import { fitText } from "../i18n/format/fit";
  import { fmt, t } from "../i18n/locale.svelte";
  import { inputState } from "../inputService.svelte";
  import { project } from "../store/project.svelte";
  import { analyze, detectionLabel } from "../theory";

  // Erkennung im Detail: Akkord mit Stufe und Funktion, Ampel mit Grund, Erkennungs-Alternativen, zuletzt erkannt.
  const detection = $derived(inputState.detection);
  // Erkennung in der Arbeitstonart (wie detectChordInKey im Eingabe-Dienst).
  const analysis = $derived(detection?.chord ? analyze(detection.chord, project.workKey) : null);
  const fit = $derived(inputState.fit);
</script>

<div class="menu-col detect-menu">
  <strong class="menu-title">{t("bar2c.detectedTitle")}</strong>
  {#if detection?.label}
    <div class="now">
      <span class="sym">{detectionText(fmt(), detection.label)}</span>
      {#if analysis}
        <span class="rn">{analysis.roman}</span>
        {#if analysis.func}<span class="fn fn-{analysis.func}">{fmt().t(`functions.${analysis.func}`)}</span>{/if}
      {/if}
    </div>
    {#if detection.alternatives.length}
      <span class="menu-hint">{t("input.alternatives", { list: detection.alternatives.map(detectionLabel).join(", ") })}</span>
    {/if}
  {:else}
    <span class="menu-hint">{t("input.playHint")}</span>
  {/if}
  {#if fit}
    <span class="fit"><span class="fit-dot {fit.fit}" aria-hidden="true"></span>{fitText(fmt(), fit.reason)}</span>
  {/if}
  {#if inputState.lastChord}
    <span class="menu-label">{t("input.lastDetectedTitle")}</span>
    <span class="sym last">{detectionLabel(inputState.lastChord)}</span>
  {/if}
</div>

<style>
  .detect-menu { width: 260px; }
  .now { display: flex; align-items: baseline; gap: var(--sp-2); flex-wrap: wrap; }
  .sym { font-family: var(--font-chord); font-size: var(--fs-display-sm); font-weight: 600; line-height: 1.1; }
  .sym.last { font-size: var(--fs-xl); color: var(--muted); }
  .rn { font-size: var(--fs-md); font-weight: 600; }
  .fn { font-size: var(--fs-sm); }
  .fit { display: flex; align-items: center; gap: 6px; font-size: var(--fs-sm); }
</style>
