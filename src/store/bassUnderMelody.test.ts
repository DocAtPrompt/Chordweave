// Bass-Vorschläge unter der Melodie: das Übernehmen bringt keinen Akkord über die Melodie, der vorher darunter lag –
// mit und ohne „automatisch nachführen“; Vorschläge, die das nicht schaffen, erscheinen nicht.
import { describe, expect, it } from "vitest";
import { HARMONY_VARIANTS, voiceChord } from "../theory";
import { TEST_MELODIES, parseMelody } from "../testing/melodies";
import { ProjectStore, defaultProjectData } from "./project.svelte";
import { melodyLimits } from "./harmonize";
import { distributeNotes } from "./melody";
import type { TimelineItem } from "./progression";

/** Indizes der Akkorde, deren Spitzenton nicht unter dem tiefsten Melodieton liegt (außer als Melodieton selbst). */
function over(items: readonly TimelineItem[]): boolean[] {
  const lim = melodyLimits(items);
  return items.map((it, i) => {
    const l = lim[i];
    if (!it.chord || l?.ceiling === undefined) return false;
    const v = voiceChord(it.chord);
    const top = v[v.length - 1];
    return top >= l.ceiling && top !== l.top;
  });
}

describe("Bass-Vorschlag übernehmen unter der Melodie", () => {
  it("kein zusätzlicher Akkord über der Melodie (alle Test-Melodien × Stufen × je Takt/½ Takt, mit und ohne Nachführen)", () => {
    let count = 0;
    const worse: string[] = [];
    for (const auto of [true, false]) {
      for (const m of TEST_MELODIES) {
        const notes = parseMelody(m.text, m.meter);
        const len = Math.ceil(notes.reduce((e, x) => Math.max(e, x.start + x.beats), 0) / 4 - 1e-9);
        const items = distributeNotes(Array.from({ length: len }, (_, i): TimelineItem => ({ id: `nc${i}`, chord: null, beats: 4 })), notes);
        for (const variant of HARMONY_VARIANTS) {
          for (const rhythm of ["bar", "half"] as const) {
            const p = new ProjectStore({ ...defaultProjectData(), key: m.key, items, autoRevoice: auto });
            p.applyHarmonize(p.harmonizePlan({ variant, rhythm })!);
            for (const s of p.bassSuggestions) {
              const q = new ProjectStore({ ...defaultProjectData(), key: m.key, items: JSON.parse(JSON.stringify(p.items)), autoRevoice: auto, voiceLeading: p.voiceLeading });
              const before = over(q.items);
              expect(q.acceptBassSuggestion(s.index)).toBe(true);
              count++;
              const after = over(q.items);
              const bad = after.map((o, i) => o && !before[i] ? i : -1).filter((i) => i >= 0);
              if (bad.length) worse.push(`${auto} ${m.id} ${variant} ${rhythm} @${s.index}: ${bad.join(",")}`);
            }
          }
        }
      }
    }
    expect(count).toBeGreaterThan(50);
    expect(worse).toEqual([]);
  }, 300_000);
});
