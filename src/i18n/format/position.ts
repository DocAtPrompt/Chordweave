import type { Fmt } from "../fmt";

/** Wiedergabeposition: „Takt 3 · 2“ / „Bar 3 · 2“ (aus `barPosition`). */
export function positionText(f: Fmt, p: { bar: number; beat: number }): string {
  return f.t("transport.position", { bar: p.bar, beat: p.beat });
}
