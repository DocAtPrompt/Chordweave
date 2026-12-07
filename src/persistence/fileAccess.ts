import { downloadBlob } from "../export/download";
import { FILE_EXTENSION, LEGACY_FILE_EXTENSION } from "./projectFile";

/** Minimale Typen der File System Access API (nicht in lib.dom enthalten). */
interface FilePickerAcceptType {
  description: string;
  accept: Record<string, string[]>;
}
interface FsWritable {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}
export interface FsFileHandle {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<FsWritable>;
}
interface FsWindow {
  showOpenFilePicker?: (o: { types: FilePickerAcceptType[]; multiple?: boolean }) => Promise<FsFileHandle[]>;
  showSaveFilePicker?: (o: { types: FilePickerAcceptType[]; suggestedName: string }) => Promise<FsFileHandle>;
}

/** Dateityp im Öffnen-/Speichern-Dialog; die Beschreibung kommt vom Aufrufer (Sprache der Oberfläche). */
function fileTypes(description: string): FilePickerAcceptType[] {
  return [{ description, accept: { "application/json": [FILE_EXTENSION, LEGACY_FILE_EXTENSION, ".json"] } }];
}

const fsWindow = () => window as unknown as FsWindow;

export function hasFileSystemAccess(): boolean {
  return typeof window !== "undefined" && !!fsWindow().showSaveFilePicker;
}

function aborted(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

/** Verweis auf eine Projektdatei: Handle der File System Access API (Browser) oder Pfad (Desktop-App). */
export type FileRef = FsFileHandle | { readonly path: string; readonly name: string };

export interface OpenedFile {
  text: string;
  name: string;
  handle: FileRef | null;
}

/** Eigener Dateizugriff (Desktop-App: native Dialoge und Pfade) statt File System Access API bzw. Download. */
export interface ProjectFileBackend {
  open(description: string): Promise<OpenedFile | null>;
  save(text: string, fileName: string, ref: FileRef | null, description: string): Promise<SavedFile | null>;
}

let backend: ProjectFileBackend | null = null;

export function setProjectFileBackend(b: ProjectFileBackend | null): void {
  backend = b;
}

function pickWithInput(): Promise<OpenedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = `${FILE_EXTENSION},${LEGACY_FILE_EXTENSION},.json,application/json`;
    input.onchange = async () => {
      const file = input.files?.[0];
      resolve(file ? { text: await file.text(), name: file.name, handle: null } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/** Öffnet eine Projektdatei; null bei Abbruch. description = Dateityp-Beschreibung im Dialog. */
export async function openProjectFile(description: string): Promise<OpenedFile | null> {
  if (backend) return backend.open(description);
  const w = fsWindow();
  if (!w.showOpenFilePicker) return pickWithInput();
  try {
    const [handle] = await w.showOpenFilePicker({ types: fileTypes(description) });
    const file = await handle.getFile();
    return { text: await file.text(), name: file.name, handle };
  } catch (err) {
    if (aborted(err)) return null;
    throw err;
  }
}

export interface SavedFile {
  name: string;
  handle: FileRef | null;
}

/**
 * Speichert in handle oder fragt nach einem Ziel; ohne API wird heruntergeladen. null bei Abbruch.
 * description = Dateityp-Beschreibung im Dialog.
 */
export async function saveProjectFile(
  text: string,
  suggestedName: string,
  handle: FileRef | null,
  description: string,
  fallbackName = "",
): Promise<SavedFile | null> {
  const w = fsWindow();
  const fileName = projectFileName(suggestedName, fallbackName);
  if (backend) return backend.save(text, fileName, handle, description);
  if (handle && "path" in handle) throw new Error("Pfad ohne Desktop-Dateizugriff");
  if (!w.showSaveFilePicker) {
    downloadBlob(new Blob([text], { type: "application/json" }), fileName);
    return { name: fileName, handle: null };
  }
  try {
    const target = handle ?? (await w.showSaveFilePicker({ types: fileTypes(description), suggestedName: fileName }));
    const writable = await target.createWritable();
    await writable.write(text);
    await writable.close();
    return { name: target.name, handle: target };
  } catch (err) {
    if (aborted(err)) return null;
    throw err;
  }
}

/** Projektname aus Dateiname („Idee.chordweave“ bzw. „Idee.chords.json“ → „Idee“). */
export function nameFromFile(fileName: string): string {
  return fileName.replace(/\.chordweave$|\.chords\.json$|\.json$/i, "") || fileName;
}

/**
 * Teil eines Dateinamens ohne Zeichen, die Dateisysteme nicht erlauben bzw. als Pfad deuten (`/ \ :`, unter Windows
 * zusätzlich `* ? " < > |`, Steuerzeichen → „-“); getrimmt, ohne führende Punkte (keine versteckte Datei).
 */
function safeFileBase(name: string): string {
  return name
    .trim()
    .replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, "-")
    .replace(/^\.+/, "")
    .trim();
}

/**
 * Dateiname zum Speichern: immer mit der aktuellen Endung; eine alte Endung wird ersetzt (Speichern einer früher
 * geöffneten „Lied.chords.json“ unter neuem Namen schlägt „Lied.chordweave“ vor). Unerlaubte Zeichen werden ersetzt
 * („AC/DC“ → „AC-DC“); bleibt nichts übrig, gilt `fallback` (Sprache der Oberfläche, vom Aufrufer).
 */
export function projectFileName(name: string, fallback = ""): string {
  const base = safeFileBase(name.replace(/\.chordweave$|\.chords\.json$|\.json$/i, ""));
  return `${base || safeFileBase(fallback) || "Chordweave"}${FILE_EXTENSION}`;
}
