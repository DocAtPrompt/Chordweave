<script lang="ts">
  // Rückfrage zur Umstellung alter Projekte: nach dem Öffnen einer Datei bzw. dem Start mit einem alten Autosave
  // (`project.migrationPending`) und über die Kopfleiste. Eigener Dialog statt `confirm` (Mac-App, Tastatur).
  import { t } from "../i18n/locale.svelte";
  import { project } from "../store/project.svelte";
  import { migrationOpen } from "./uiState.svelte";
  import { closeMigration } from "./voiceActions";
  import { focusOnOpen } from "./dialogFocus";

  const open = $derived(migrationOpen());
  const style = $derived(t(`header.voiceLeadingStyles.${project.voiceLeading}`));
  /** War „Auto-Stimmführung“ aus, wird nur umgestellt, nicht neu geführt. */
  const off = $derived(project.voiceLeading === "off");

  /** Fokus beim Öffnen auf „Umstellen …“ (Enter stellt um) – beim Laden wie über die Kopfleiste. */
  const focusPrimary = focusOnOpen("button.primary");
</script>

{#if open}
  <div class="backdrop" role="presentation">
    <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="migrate-title" aria-describedby="migrate-text" tabindex="-1" use:focusPrimary>
      <h2 id="migrate-title">{t("voicing.migrate.title")}</h2>
      <div id="migrate-text">
        <p>{t("voicing.migrate.intro")}</p>
        <p>{t("voicing.migrate.changes")}</p>
        <p>{off ? t("voicing.migrate.styleOff") : t("voicing.migrate.style", { style })} {t("voicing.migrate.undo")}</p>
        <p class="hint">{t("voicing.migrate.later")}</p>
        <p class="question">{off ? t("voicing.migrate.questionOff") : t("voicing.migrate.question")}</p>
      </div>
      <div class="actions">
        <button type="button" onclick={() => closeMigration(false)}>{t("voicing.migrate.no")}</button>
        <button type="button" class="primary" onclick={() => closeMigration(true)}>{off ? t("voicing.migrate.yesOff") : t("voicing.migrate.yes")}</button>
      </div>
    </div>
  </div>
{/if}

<style>
  /* Rahmen, Titel und Fußzeile: gemeinsame Dialog-Stile in app.css */
  .dialog { width: min(480px, calc(100vw - 32px)); gap: var(--sp-2); }
  h2 { margin: 0; font-size: var(--fs-lg); font-weight: 600; }
  p { margin: 0 0 var(--sp-2); font-size: var(--fs-md); line-height: 1.5; }
  .hint { color: var(--muted); font-size: var(--fs-sm); }
  .question { font-weight: 600; margin: var(--sp-1) 0 0; }
</style>
