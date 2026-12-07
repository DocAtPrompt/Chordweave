import type { Fmt } from "../fmt";

/** Prozent: „12 %“ (DE) / „12%“ (EN). */
export function percentText(f: Fmt, n: number, digits = 0): string {
  return f.t("units.percent", { n: f.num(n, digits) });
}

/** Millisekunden: „40 ms“. */
export function msText(f: Fmt, n: number, digits = 0): string {
  return f.t("units.ms", { n: f.num(n, digits) });
}

/** Sekunden: „1,5 s“ (DE) / „1.5 s“ (EN). */
export function secondsText(f: Fmt, n: number, digits = 0): string {
  return f.t("units.seconds", { n: f.num(n, digits) });
}
