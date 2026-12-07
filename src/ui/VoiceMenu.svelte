<script lang="ts">
  import { t } from "../i18n/locale.svelte";
  import { inputState } from "../inputService.svelte";
  import { project } from "../store/project.svelte";
  import { openMigration, openRevoice } from "./voiceActions";
  import { VOICE_LEADING_ORDER } from "./voiceDialogs";

  // Stimmführung: Stil mit Kurzbeschreibung, „automatisch nachführen“, „Neu führen …“; im alten Projekt Kennzeichen,
  // alter Schalter und „Auf neue Stimmführung umstellen …“.
  let { close }: { close: () => void } = $props();
  const recording = $derived(inputState.recording);

  function run(action: () => void) {
    close();
    action();
  }
</script>

<div class="menu-col voice-menu">
  <strong class="menu-title">{t("header.voiceLeading")}</strong>
  {#if project.legacyVoicing}
    <span class="tag" title={t("header.legacyVoicingHint")}>{t("header.legacyVoicing")}</span>
    <span class="menu-hint">{t("header.legacyVoicingHint")}</span>
    <label class="menu-check">
      <input type="checkbox" checked={project.leadingOn} disabled={recording} onchange={(e) => project.setVoiceLeading(e.currentTarget.checked ? "jazzPop" : "off")} />
      {t("header.autoVoiceLead")}
    </label>
    <button onclick={() => run(openRevoice)} disabled={recording}>{t("header.revoice")}</button>
    <button class="primary" onclick={() => run(openMigration)} disabled={recording}>{t("header.migrateVoicing")}</button>
  {:else}
    <div class="styles" role="radiogroup" aria-label={t("header.voiceLeading")}>
      {#each VOICE_LEADING_ORDER as v (v)}
        <label class="style" class:on={project.voiceLeading === v}>
          <input type="radio" name="voice-leading" value={v} checked={project.voiceLeading === v} disabled={recording} onchange={() => project.setVoiceLeading(v)} />
          <span class="name">{t(`header.voiceLeadingStyles.${v}`)}</span>
          <span class="desc">{t(`header.voiceLeadingHints.${v}`)}</span>
        </label>
      {/each}
    </div>
    <label class="menu-check" title={t("header.autoRevoiceHint")}>
      <input type="checkbox" checked={project.autoRevoice} disabled={!project.leadingOn || recording} onchange={(e) => project.setAutoRevoice(e.currentTarget.checked)} />
      {t("header.autoRevoice")}
    </label>
    <button onclick={() => run(openRevoice)} disabled={!project.leadingOn || recording || !project.items.length} title={t("header.revoiceHint")}>{t("bar2c.revoiceDots")}</button>
  {/if}
</div>

<style>
  .voice-menu { width: 280px; }
  .tag { align-self: flex-start; font-size: var(--fs-xs); color: var(--warn); border: 1px solid currentColor; border-radius: var(--radius-sm); padding: 0 4px; }
  .styles { display: flex; flex-direction: column; gap: 2px; }
  .style {
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: var(--sp-2);
    padding: var(--sp-1) var(--sp-2);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .style:hover { background: var(--hover); }
  .style.on { background: var(--accent-soft); }
  .style input { grid-row: span 2; align-self: center; }
  .name { font-size: var(--fs-md); color: var(--text); }
  .desc { font-size: var(--fs-sm); color: var(--muted); }
</style>
