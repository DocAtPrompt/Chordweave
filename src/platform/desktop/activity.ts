import { invoke } from "@tauri-apps/api/core";

/** Zeitkritische Aktivität (kein App Nap) an/aus. */
export const setActivity = (on: boolean) => invoke<void>("activity_set", { on });
