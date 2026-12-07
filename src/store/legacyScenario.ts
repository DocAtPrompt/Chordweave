// Zufallsszenarien für den Vergleich „alte Projekte klingen nach dem Update exakt wie vorher“. Nur Schnittstellen, die
// es vor der getrennten Bass-Stimme schon gab: Datei v3 lesen, laden, Store-Aktionen, Noten rendern. Derselbe Code lief
// auf diesem Stand und erzeugte die Prüfsummen in `legacyEvents.fixture.json` (Ablauf im Kopf von
// `legacyEvents.test.ts`). Nicht ändern, ohne die Prüfsummen auf dem alten Stand neu zu erzeugen.
import { Random } from "../generator/random";
import { renderEvents } from "../pattern/render";
import { expandVoiceGrid } from "../pattern/model";
import { presetCopy } from "../pattern/presets";
import { contentHash } from "../persistence/contentHash";
import { parseProject } from "../persistence/projectFile";
import { EXTENSION_ORDER, VOICINGS, makeChord, type Chord, type Key, type Quality } from "../theory";
import { ProjectStore } from "./project.svelte";

const ROOTS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const QUALITIES: Quality[] = ["maj", "m", "dim", "aug", "sus4", "6", "7", "maj7", "m7", "m7b5", "dim7", "7sus4"];
const KEYS: Key[] = [{ tonic: "G", scale: "major" }, { tonic: "A", scale: "minor" }, { tonic: "Eb", scale: "major" }];

/** Text mit sortierten Schlüsseln (Feldreihenfolge egal). */
function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x,
  );
}

/** Prüfsummen eines Szenarios: nach dem Laden und nach jeder Aktion die Noten-Ereignisse und die Akkorde. */
export function legacyScenario(seed: number, steps = 24): string[] {
  const r = new Random(seed);
  const rnd = (n: number) => Math.floor(r.next() * n);
  const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
  const chord = (): Chord => {
    const c = makeChord(pick(ROOTS), pick(QUALITIES), {
      voicing: pick(VOICINGS),
      inversion: rnd(4),
      octave: 2 + rnd(5),
      extensions: rnd(3) === 0 ? [pick(EXTENSION_ORDER)] : [],
    });
    if (rnd(8) === 0) c.bass = pick(ROOTS);
    if (rnd(12) === 0) c.customNotes = [48 + rnd(12), 60 + rnd(12), 64 + rnd(12)];
    return c;
  };
  const hold = presetCopy("hold");
  const grid = expandVoiceGrid(presetCopy("bossa"));
  const extra = presetCopy(pick(["arpUp16", "eighths", "popStrum", "waltz34", "arp68"]));
  const patterns = [hold, grid, extra.voiceGrid ? expandVoiceGrid(extra) : extra];
  const n = 2 + rnd(10);
  const file = {
    version: 3,
    name: `L${seed}`,
    key: pick(KEYS),
    sevenths: true,
    bpm: 80 + rnd(60),
    meter: pick([{ num: 4, den: 4 }, { num: 3, den: 4 }, { num: 6, den: 8 }]),
    loop: { enabled: true, start: 0, end: 0 },
    autoVoiceLead: rnd(3) !== 0,
    items: Array.from({ length: n }, (_, i) => ({
      id: `i${i}`,
      chord: chord(),
      beats: 1 + rnd(8),
      ...(rnd(4) === 0 ? { patternId: pick(patterns).id } : {}),
    })),
    patterns,
    defaultPatternId: pick(patterns).id,
    soundId: "keys",
    seed,
  };
  const parsed = parseProject(JSON.stringify(file));
  if (!parsed.ok) throw new Error(`Szenario ${seed} ungültig: ${JSON.stringify(parsed.error)}`);
  const p = new ProjectStore(parsed.data);
  const out: string[] = [];
  const record = (label: string) => {
    const events = renderEvents(p.items, {
      patterns: p.patterns, defaultPatternId: p.defaultPatternId, bpm: p.bpm, seed: p.seed, meter: p.meter,
    });
    out.push(`${label}:${contentHash(JSON.stringify(events))}:${contentHash(canonical(p.items.map((i) => i.chord)))}`);
  };
  record("load");
  const anyId = () => (p.items.length ? pick(p.items).id : null);
  for (let s = 0; s < steps; s++) {
    const op = rnd(15);
    const len = p.items.length;
    switch (op) {
      case 0: p.append(chord()); break;
      case 1: p.insertAt(rnd(len + 1), chord()); break;
      case 2: p.insertAt(rnd(len + 1), chord(), 1 + rnd(4), false); break;
      case 3: {
        const k = 1 + rnd(4);
        const cs = Array.from({ length: k }, chord);
        p.insertMany(cs, cs.map(() => 1 + rnd(4)), pick(["append", "afterSelection", "replace"] as const), rnd(4) !== 0);
        break;
      }
      case 4: if (len) {
        const from = rnd(len);
        const to = Math.min(len - 1, from + rnd(3));
        const cs = Array.from({ length: 1 + rnd(3) }, chord);
        p.replaceRange(from, to, cs, cs.map(() => 1 + rnd(4)));
      } break;
      case 5: {
        const cs = Array.from({ length: 1 + rnd(3) }, chord);
        p.insertRoute(cs, cs.map(() => 2), rnd(2) ? pick(KEYS) : null);
        break;
      }
      case 6: { const id = anyId(); if (id) p.move(id, rnd(len + 1)); } break;
      case 7: { const id = anyId(); if (id) p.remove(id); } break;
      case 8: { const id = anyId(); p.select(id); if (id && rnd(2)) { const j = anyId(); if (j) p.extendSelection(j); } } break;
      case 9: if (p.selected) {
        const c = p.selected.chord!; // alte Szenarien kennen kein N.C.
        p.setCurrent({ ...c, ...pick([{ inversion: rnd(4) }, { octave: 2 + rnd(5) }, { voicing: pick(VOICINGS) }, { quality: pick(QUALITIES) }]) });
      } break;
      case 10: p.revoice(); break;
      case 11: p.transposeSelection(rnd(11) - 5); break;
      case 12: if (len) p.setKeyChange(rnd(len), pick(KEYS), "transpose"); break;
      case 13: p.undo(); break;
      case 14: p.redo(); break;
    }
    record(`${s}/${op}`);
  }
  return out;
}
