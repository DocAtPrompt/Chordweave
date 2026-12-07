import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/**
 * Vor dem Beenden (⌘Q, Fenster schließen): `prepare` sichert den Autosave, löst Töne und wartet, bis die Note-Offs bei
 * Rust sind; danach darf die App enden (auch wenn `prepare` scheitert – Rust beendet spätestens nach dem Nachlauf).
 */
export function onBeforeExit(prepare: () => Promise<void> | void): Promise<unknown> {
  return listen("before-exit", async () => {
    try {
      await prepare();
    } catch (err) {
      console.error("Vorbereitung zum Beenden", err);
    } finally {
      void invoke("exit_ready");
    }
  });
}

/** Beenden aus dem eigenen Menüeintrag (Windows/Linux): wie Fenster schließen – Rust fragt per before-exit. */
export const requestQuit = () => invoke<void>("app_quit");
