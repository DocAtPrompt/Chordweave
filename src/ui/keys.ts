import { KEY_TONICS } from "../theory";

/** Grundtöne der Tonart-Auswahl (Kopfleiste, Modulations-Helfer). */
export const TONICS = KEY_TONICS;

export function tonicLabel(t: string): string {
  return t.replace("#", "♯").replace("b", "♭");
}
