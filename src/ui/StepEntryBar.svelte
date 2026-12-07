<script lang="ts">
  import { fmt, t } from "../i18n/locale.svelte";
  import { positionText } from "../i18n/format/position";
  import { STEP_LENGTHS, dottedAllowed } from "../input/stepEntry";
  import { inputState, setMonitor, setStepDotted, setStepEntry, setStepLength, stepBack, stepRest } from "../inputService.svelte";
  import { project } from "../store/project.svelte";
  import { barPosition } from "../transport/barPosition";
  import Icon from "./Icon.svelte";

  /**
   * Leiste der Schritt-Eingabe – direkt über der Melodiespur (eingebunden von der Timeline). Keine Props; rendert nur,
   * solange die Schritt-Eingabe an ist. Notenwerte 16tel … Ganze, punktiert, Pause (Taste 0), ⌫ zurück (Backspace),
   * Anzeige der Marke, Mithören (dieselbe Einstellung wie in den Aufnahme-Einstellungen), „Fertig“ (bzw. Esc). Tasten:
   * `input/stepEntry.ts`, `melodyActions`.
   */
  const dotted = $derived(inputState.stepDotted && dottedAllowed(inputState.stepLength));
  const mark = $derived(positionText(fmt(), barPosition(project.barMap, inputState.stepCursor)));
</script>

{#if inputState.stepOn}
  <div class="wrap">
  <div class="step-bar" role="toolbar" aria-label={t("melodyInput.step")}>
    <span class="title" title={t("melodyInput.step")}><Icon name="pencil" size={13} /><span class="lbl">{t("melodyInput.step")}</span></span>
    <div class="pills" role="group" aria-label={t("melodyInput.lengthLabel")}>
      {#each STEP_LENGTHS as l (l)}
        <button class="pill" class:on={inputState.stepLength === l} aria-pressed={inputState.stepLength === l} aria-label={t(`melodyInput.lengths.${l}`)} title={t(`melodyInput.lengths.${l}`)} onclick={() => setStepLength(l)}
        ><span class="lbl">{t(`melodyInput.lengths.${l}`)}</span><span class="short" aria-hidden="true">{t(`bar2c.stepLengthsShort.${l}`)}</span></button>
      {/each}
    </div>
    <button
      class="pill" class:on={dotted} aria-pressed={dotted}
      disabled={!dottedAllowed(inputState.stepLength)} title={dottedAllowed(inputState.stepLength) ? t("melodyInput.dotted") : t("melodyInput.dottedOff")}
      aria-label={t("melodyInput.dotted")}
      onclick={() => setStepDotted(!inputState.stepDotted)}
    ><span class="lbl">{t("melodyInput.dotted")}</span><span class="short" aria-hidden="true">{t("bar2c.stepDottedShort")}</span></button>
    <button class="sm" onclick={stepRest} title={t("melodyInput.restTitle")}>{t("bar2c.stepRest")}</button>
    <button class="sm" onclick={stepBack} aria-label={t("melodyInput.back")} title={t("melodyInput.backTitle")}><Icon name="delete" size={14} /><span class="lbl">{t("bar2c.stepBack")}</span></button>
    <span class="mark" title={t("melodyInput.lane.cursor")}>{t("bar2c.stepMark", { position: mark })}</span>
    <button
      class="pill icon-btn sm monitor" class:on={inputState.monitor} aria-pressed={inputState.monitor}
      aria-label={t("melodyInput.monitor")} title={t("melodyInput.monitorTitle")}
      onclick={() => setMonitor(!inputState.monitor)}
    ><Icon name="headphones" size={14} /></button>
    <button class="primary sm done" onclick={() => setStepEntry(false)} title={t("bar2c.stepDoneTitle")}>{t("bar2c.stepDone")}</button>
  </div>
  </div>
{/if}

<style>
  /* Kompakt nach der eigenen Breite (brach sonst schon bei 1440 px Fensterbreite um) */
  .wrap { container-type: inline-size; }
  .short { display: none; }
  @container (max-width: 940px) {
    .lbl { display: none; }
    .short { display: inline; }
    .pills { gap: 0; }
    .pills .pill { padding: 2px 6px; }
  }
  .step-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-1) var(--sp-2);
    padding: var(--sp-1) var(--sp-2);
    background: var(--panel-2);
    border: 1px solid var(--accent-ring);
    border-radius: var(--radius);
  }
  .title { display: inline-flex; align-items: center; gap: 5px; font-size: var(--fs-sm); font-weight: 600; color: var(--accent-ink); }
  .sm { font-size: var(--fs-sm); padding: 2px 8px; }
  .mark { font-family: var(--font-mono); font-size: var(--fs-sm); color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  /* rechts in der Leiste: Mithören, dann „Fertig“ */
  .monitor { margin-left: auto; padding: 0; }
</style>
