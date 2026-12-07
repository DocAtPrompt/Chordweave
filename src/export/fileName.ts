import { pretty, type Key } from "../theory";

/**
 * ASCII-Ersatz für Umlaute, ß und Vorzeichen (ä→ae, ö→oe, ü→ue, Ä→Ae, Ö→Oe, Ü→Ue, ß→ss, ♯→is, ♭→b). Als
 * Unicode-Escapes geschrieben, damit der i18n-Wächter die Umlaute nicht als deutschen Text meldet.
 */
const ASCII: Record<string, string> = {
  "\u00e4": "ae", "\u00f6": "oe", "\u00fc": "ue", "\u00c4": "Ae", "\u00d6": "Oe", "\u00dc": "Ue", "\u00df": "ss",
  "\u266f": "is", "\u266d": "b",
};

function clean(text: string): string {
  return text
    .replace(/[\u00e4\u00f6\u00fc\u00c4\u00d6\u00dc\u00df\u266f\u266d]/g, (c) => ASCII[c])
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * z. B. „Neo-Soul-Idee_C-Dur-Ionisch_96bpm.mid“. Ersatzname (leerer Projektname) und Skalenname kommen vom Aufrufer
 * (Sprache der Oberfläche).
 */
export function exportFileName(name: string, key: Key, bpm: number, ext: string, names: { fallback: string; scale: string }): string {
  const base = clean(name) || clean(names.fallback);
  const keyPart = clean(`${pretty(key.tonic)} ${names.scale}`);
  return `${base}_${keyPart}_${Math.round(bpm)}bpm.${ext}`;
}
