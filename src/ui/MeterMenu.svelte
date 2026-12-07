<script lang="ts">
  import { meterText } from "../i18n/format/meter";
  import { fmt, t } from "../i18n/locale.svelte";
  import { inputState } from "../inputService.svelte";
  import { metersEqual } from "../meter";
  import { project } from "../store/project.svelte";
  import { meterChoices, meterValue } from "./meterDialogs";
  import { showToast } from "./toast.svelte";

  // Taktart: mit Gruppierung; ändert den Abschnitt an der Bezugsstelle (`setSectionMeter`, ein Verlaufsschritt),
  // gesperrt während der Aufnahme.
  const CHOICES = meterChoices();
  const recording = $derived(inputState.recording);
  const current = $derived(project.meterAtReference);
</script>

<div class="menu-col meter-menu">
  <strong class="menu-title">{t("bar2c.meterLabel")}</strong>
  <span class="menu-hint">{t("bar2c.sectionHint")}</span>
  <div class="meters" role="group" aria-label={t("meters.header")}>
    {#each CHOICES as m (meterValue(m))}
      <button
        class="pill" aria-pressed={metersEqual(current, m)} disabled={recording}
        onclick={() => {
          if (!project.setSectionMeter(m)) showToast(t("common.notWhileRecording"), "error");
        }}
      >{meterText(fmt(), m)}</button>
    {/each}
  </div>
</div>

<style>
  .meter-menu { width: 260px; }
  .meters { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--sp-1); }
  .meters .pill { font-family: var(--font-mono); font-size: var(--fs-sm); padding: 3px 4px; }
</style>
