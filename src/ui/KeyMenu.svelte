<script lang="ts">
  import { dynKey } from "../i18n/fmt";
  import { t } from "../i18n/locale.svelte";
  import { inputState } from "../inputService.svelte";
  import { project } from "../store/project.svelte";
  import { SCALES, SCALE_GROUPS } from "../theory";
  import { TONICS, tonicLabel } from "./keys";

  // Tonart: Grundton und Skala in einem Fenster; ändert den Abschnitt an der Bezugsstelle (`setSectionKey`, neu
  // deuten), gesperrt während der Aufnahme.
  const recording = $derived(inputState.recording);
  const key = $derived(project.keyAtReference);
</script>

<div class="menu-col key-menu">
  <strong class="menu-title">{t("bar2c.keyLabel")}</strong>
  <span class="menu-hint">{t("bar2c.sectionHint")}</span>
  <div class="tonics" role="group" aria-label={t("header.tonic")}>
    {#each TONICS as tonic (tonic)}
      <button
        class="pill" aria-pressed={key.tonic === tonic} disabled={recording}
        onclick={() => project.setSectionKey({ tonic, scale: project.keyAtReference.scale })}
      >{tonicLabel(tonic)}</button>
    {/each}
  </div>
  <label class="menu-field">
    <span>{t("header.scale")}</span>
    <select
      value={key.scale}
      disabled={recording}
      onchange={(e) => project.setSectionKey({ tonic: project.keyAtReference.tonic, scale: e.currentTarget.value })}
    >
      {#each SCALE_GROUPS as g (g)}
        <optgroup label={t(dynKey(`scaleGroups.${g}`))}>
          {#each SCALES.filter((s) => s.group === g) as s (s.id)}<option value={s.id}>{t(dynKey(`scales.${s.id}`))}</option>{/each}
        </optgroup>
      {/each}
    </select>
  </label>
</div>

<style>
  .key-menu { width: 280px; }
  .tonics { display: grid; grid-template-columns: repeat(6, 1fr); gap: var(--sp-1); }
  .tonics .pill { padding: 3px 0; font-family: var(--font-chord); font-size: var(--fs-md); }
</style>
