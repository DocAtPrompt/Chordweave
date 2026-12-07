import { barBeats, splitBar, type Meter } from "./meter";

/**
 * Längen in 4/4-Vierteln (Vorlagen, Generator, Modulations-Routen) als Taktanteile auf eine Taktart umrechnen:
 * 4 = ein Takt, 2 = ein halber Takt, 8 = zwei Takte. Abgebildet werden die **Positionen** (Anfang
 * und Ende jedes Akkords), die Längen sind ihre Differenzen – so bleiben Taktanfänge Taktanfänge, auch bei
 * gemischten Längen. Position = Taktnummer × Taktlänge + Rest im Takt: die Taktmitte folgt den Zählzeiten
 * (`splitBar`: 6/8 → 1½, 3/4 → 2, 7/8 2+2+3 → 2), jeder andere Rest anteilig (auf ½ gerundet). Mindestlänge ½.
 */
export function barShares(beats: readonly number[], m: Meter): number[] {
  const [first] = splitBar(m, 2);
  const length = barBeats(m);
  const scale = length / 4;
  const map = (p: number) => {
    const bar = Math.floor(p / 4);
    const rest = p - bar * 4;
    const within = rest === 2 ? first : Math.round(rest * scale * 2) / 2;
    return bar * length + within;
  };
  let at = 0;
  let mapped = 0;
  return beats.map((b) => {
    at += Math.max(0, b);
    const end = Math.max(mapped + 0.5, map(at));
    const out = end - mapped;
    mapped = end;
    return out;
  });
}
