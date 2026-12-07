/**
 * Gelernte MIDI-Quelle (Quelle eines Controller-Feldes, siehe controller.ts; früher der Übernehmen-Schalter). Als
 * einfaches Objekt für localStorage und Belegungsdateien.
 */
export interface LearnedControl {
  /** Portname des MIDI-Eingangs ("" = beliebig; der frühere Übernehmen-Schalter speicherte die Port-ID). */
  port: string;
  /** Kanal 1–16. */
  channel: number;
  type: "note" | "cc" | "program";
  /** Note, Controller bzw. Programm (0–127). */
  number: number;
}

const isInt = (x: unknown, lo: number, hi: number): x is number => typeof x === "number" && Number.isInteger(x) && x >= lo && x <= hi;

/**
 * Prüft einen gespeicherten Schalter (z. B. den früheren Übernehmen-Schalter aus localStorage für die Migration);
 * ungültig → null.
 */
export function parseLearned(x: unknown): LearnedControl | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if (typeof o.port !== "string" || !isInt(o.channel, 1, 16) || !isInt(o.number, 0, 127)) return null;
  if (o.type !== "note" && o.type !== "cc" && o.type !== "program") return null;
  return { port: o.port, channel: o.channel, type: o.type, number: o.number };
}
