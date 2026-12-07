// Vorschau in der Taktlage auch für Reharmonisierung und Modulations-Route: `playChords` baut die Vorschau ab Beat 0
// und stellt über `project.previewAtPlace` den stummen Vorlauf der Timeline davor (Anfang des Pattern-Abschnitts bis
// vor das erste gespielte Element). Jedes gespielte Element liegt dann im Takt wie nach dem Übernehmen (`replaceRange`
// bzw. `insertRoute`) – mit Taktartwechseln, verkürzten Takten und N.C.
import { expect, it } from "vitest";
import { METERS, type Meter } from "../meter";
import { sectionBarIndices } from "../pattern/render";
import { buildPalette, type Chord, type Key } from "../theory";
import { rangePreview } from "../ui/rangePreview";
import { ProjectStore } from "./project.svelte";
import { barMap, insertItems, startBeats, withMeters, type TimelineItem } from "./progression";

function mulberry(seed: number): () => number {
  let t = seed >>> 0;
  return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), t | 1); r ^= r + Math.imul(r ^ (r >>> 7), r | 61); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}

/** Taktlage des Elements i: Abstand zum Taktanfang, Taktlänge bis höchstens zum Ende von Element last, Abschnitt, Taktart. */
function barPos(items: TimelineItem[], meter: Meter, i: number, last: number): string {
  const starts = startBeats(items);
  const s = starts[i];
  const end = starts[last] + items[last].beats;
  const bars = barMap(items, meter);
  const sec = sectionBarIndices(bars);
  let b = 0;
  while (b + 1 < bars.length && bars[b + 1].start <= s + 1e-9) b++;
  const bar = bars[b];
  return `${s - bar.start}|${Math.min(bar.length, end - bar.start)}|${sec[b]}|${bar.meter.num}/${bar.meter.den}${bar.meter.groups ?? ""}`;
}

it("Reharmonisierung und Modulations-Route: Taktlage der Vorschau wie nach dem Übernehmen", () => {
  const rand = mulberry(41);
  const R = (n: number) => Math.floor(rand() * n);
  const pick = <T,>(a: readonly T[]) => a[R(a.length)];
  const fails: string[] = [];
  const cnt = { reharm: 0, route: 0, offset: 0 };
  for (let run = 0; run < 600; run++) {
    const key: Key = { tonic: "C", scale: "major" };
    const pal = buildPalette(key, true).flatMap((r) => r.entries.map((e) => e.chord));
    const chord = (): Chord => ({ ...pick(pal) });
    const p = new ProjectStore();
    p.key = key;
    p.voiceLeading = "off";
    p.meter = pick(METERS);
    const init = Array.from({ length: 2 + R(6) }, chord);
    p.insertMany(init, init.map(() => pick([1, 1.5, 2, 3, 4, 6])), "append");
    if (rand() < 0.3) p.insertNc(R(p.items.length + 1), pick([2, 4]));
    if (p.items.length > 2 && rand() < 0.4) p.setMeterChange(1 + R(p.items.length - 1), pick(METERS));
    const cs = Array.from({ length: 1 + R(3) }, chord);
    const bs = cs.map(() => pick([1, 2, 3, 4]));
    let preview: { items: TimelineItem[]; meter: Meter; start?: number };
    let firstAfter: number;
    let tag: string;
    if (R(2)) {
      // Reharmonisierung des Bereichs [from, to] (wie ReharmPanel.listen → playChords)
      const from = R(p.items.length);
      const to = Math.min(p.items.length - 1, from + R(2));
      const rp = rangePreview(p.items, p.meter, from, to, cs, bs);
      const items = withMeters(insertItems([], 0, rp.chords, rp.beats), rp.meters);
      preview = p.previewAtPlace(items, rp.meter, { at: from, remove: to - from + 1 }, null);
      firstAfter = Math.max(0, from - 1);
      if (!p.replaceRange(from, to, cs, bs)) continue;
      tag = `run ${run} reharm ${from}-${to}`;
      cnt.reharm++;
    } else {
      // Modulations-Route nach dem Bezugsakkord (wie ModulatePanel.listen → playChords)
      p.select(p.items[R(p.items.length)].id);
      const place = p.insertPlace("route", bs, null);
      const ref = place.at > 0 ? p.items[place.at - 1] : null;
      const chords = [...(ref ? [ref.chord] : []), ...cs];
      const beats = [...(ref ? [ref.beats] : []), ...bs];
      preview = p.previewAtPlace(insertItems([], 0, chords, beats), p.meterAtReference, place, null);
      firstAfter = Math.max(0, place.at - 1);
      if (!p.insertRoute(cs, bs, null)) continue;
      tag = `run ${run} route at ${place.at}${place.fill ? " fill" : ""}`;
      cnt.route++;
    }
    const start = preview.start ?? 0;
    if (start) cnt.offset++;
    const leadN = startBeats(preview.items).findIndex((s) => s >= start - 1e-9);
    if (preview.items.slice(0, leadN).some((it) => it.chord)) fails.push(`${tag}: Vorlauf klingt`);
    const played = preview.items.length - leadN;
    const after = p.items as TimelineItem[];
    const lastAfter = Math.min(after.length - 1, firstAfter + played - 1);
    for (let k = 0; k < played && firstAfter + k <= lastAfter; k++) {
      const g = barPos(preview.items, preview.meter, leadN + k, preview.items.length - 1);
      const w = barPos(after, p.meter, firstAfter + k, lastAfter);
      if (g !== w) {
        fails.push(`${tag} #${k}: ${g} statt ${w}`);
        break;
      }
    }
  }
  expect(fails.slice(0, 10)).toEqual([]);
  expect(Math.min(cnt.reharm, cnt.route, cnt.offset)).toBeGreaterThan(80);
}, 60_000);
