// Aktionen der Stimmführungs-Bedienung (Kopfleiste, Dialoge, Timeline): dünne Hülle um die Store-Aktionen mit den
// Sperren der übrigen Bedienung (Aufnahme, Export) und den Vorschauen.
import { t } from "../i18n/locale.svelte";
import { exportBusy, inputLock, stopTemplatePreview, templatePreview } from "../services.svelte";
import { project } from "../store/project.svelte";
import { showToast } from "./toast.svelte";
import { ui } from "./uiState.svelte";
import { REVOICE_PREVIEW } from "./voiceDialogs";

/** Während Aufnahme bzw. Export gesperrt (Toast wie bei den übrigen Aktionen). */
function blocked(): boolean {
  if (inputLock.recording || project.keyLocked) {
    showToast(t("common.notWhileRecording"), "error");
    return true;
  }
  return exportBusy();
}

/** „Neu führen“ (Kopfleiste): öffnet den Vergleich; alte Darstellung: Neu führen ohne Vergleich. */
export function openRevoice(): void {
  if (blocked()) return;
  if (project.legacyVoicing) {
    project.revoice();
    return;
  }
  if (!project.leadStyle || !project.items.length) return;
  ui.revoiceOpen = true;
}

/** Läuft das Anhören eines Bass-Vorschlags, endet es (Fenster geschlossen, übernommen, abgelehnt). */
export function stopBassPreview(): void {
  if (templatePreview.id?.startsWith("bass:")) stopTemplatePreview();
}

/** Läuft eine Vorschau des Dialogs „Neu führen“, endet sie. */
export function stopRevoicePreview(): void {
  if (templatePreview.id === REVOICE_PREVIEW.before || templatePreview.id === REVOICE_PREVIEW.after) stopTemplatePreview();
}

export function closeRevoice(): void {
  stopRevoicePreview();
  ui.revoiceOpen = false;
}

/** „Auf neue Stimmführung umstellen …“ (Kopfleiste, alte Projekte): öffnet die Rückfrage. */
export function openMigration(): void {
  if (blocked() || !project.legacyVoicing) return;
  ui.migrateOpen = true;
}

/**
 * Antwort auf die Rückfrage: umstellen (ein Verlaufsschritt; während der Aufnahme gesperrt – die Rückfrage bleibt)
 * bzw. so lassen (bis zum nächsten Öffnen keine Rückfrage).
 */
export function closeMigration(migrate: boolean): void {
  if (migrate) {
    if (blocked() || !project.migrateVoicing()) return;
  } else {
    project.declineMigration();
  }
  ui.migrateOpen = false;
}
