import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { confirm, open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { FileRef, OpenedFile, ProjectFileBackend, SavedFile } from "../../persistence/fileAccess";

/** Projektdatei der Desktop-App (Pfad statt Handle). */
export interface PathRef {
  readonly path: string;
  readonly name: string;
}

export function pathRef(path: string): PathRef {
  return { path, name: path.split(/[\\/]/).pop() ?? path };
}

export function isPathRef(ref: FileRef | null): ref is PathRef {
  return !!ref && "path" in ref;
}

export const readFile = (path: string) => invoke<string>("file_read", { path });
export const writeFile = (path: string, text: string) => invoke<void>("file_write", { path, text });
export const writeBytes = (path: string, bytes: Uint8Array) =>
  invoke<void>("file_write_bytes", bytes, { headers: { path: encodeURIComponent(path) } });
export const fileExists = (path: string) => invoke<boolean>("file_exists", { path });

/** Liest eine Datei als „geöffnet“ (für „Zuletzt geöffnet“ und den Finder). */
export async function openPath(path: string): Promise<OpenedFile> {
  const ref = pathRef(path);
  return { text: await readFile(path), name: ref.name, handle: ref };
}

/**
 * Dateizugriff über die nativen Dialoge. „Zuletzt geöffnet“ führt die App erst nach erfolgreichem Laden bzw.
 * Speichern (ungültige Dateien kommen nicht in die Liste).
 */
export function desktopFileBackend(): ProjectFileBackend {
  const openFilters = (description: string) => [{ name: description, extensions: ["chordweave", "json"] }];
  const saveFilters = (description: string) => [{ name: description, extensions: ["chordweave"] }];
  return {
    async open(description): Promise<OpenedFile | null> {
      const path = await open({ multiple: false, directory: false, filters: openFilters(description) });
      if (typeof path !== "string") return null;
      return openPath(path);
    },
    async save(text, fileName, ref, description): Promise<SavedFile | null> {
      let path = isPathRef(ref) ? ref.path : null;
      if (!path) {
        path = await save({ defaultPath: fileName, filters: saveFilters(description) });
        if (!path) return null;
      }
      await writeFile(path, text);
      const saved = pathRef(path);
      return { name: saved.name, handle: saved };
    },
  };
}

/** Ja/Nein als nativer Dialog. */
export function nativeAsk(message: string, labels: { ok: string; cancel: string }): Promise<boolean> {
  return confirm(message, { kind: "warning", okLabel: labels.ok, cancelLabel: labels.cancel });
}

/** Dateien aus Finder-Doppelklick, „Öffnen mit“ oder dem Dock (auch vor dem Laden der Seite übergebene). */
export async function onFilesOpened(cb: (paths: string[]) => void): Promise<void> {
  const take = async () => {
    const paths = await invoke<string[]>("files_take_opened");
    if (paths.length) cb(paths);
  };
  await listen("files-opened", () => void take());
  await take();
}

export const openExternal = (url: string) => openUrl(url);

/** Export über den Sichern-Dialog (statt Browser-Download); Pfad oder null bei Abbruch. */
export async function saveExport(blob: Blob, fileName: string): Promise<string | null> {
  const dot = fileName.lastIndexOf(".");
  const ext = dot > 0 ? fileName.slice(dot + 1) : "";
  const path = await save({ defaultPath: fileName, filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : [] });
  if (!path) return null;
  await writeBytes(path, new Uint8Array(await blob.arrayBuffer()));
  return path;
}
