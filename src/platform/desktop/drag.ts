import { invoke } from "@tauri-apps/api/core";
import { startDrag } from "@crabnebula/tauri-plugin-drag";

/** Legt die Datei an und startet das native Ziehen (Aufruf aus einem pointerdown/dragstart heraus). */
export async function dragFile(name: string, bytes: Uint8Array): Promise<void> {
  const { path, icon } = await invoke<{ path: string; icon: string }>("drag_prepare", bytes, {
    headers: { name: encodeURIComponent(name) },
  });
  await startDrag({ item: [path], icon, mode: "copy" });
}
