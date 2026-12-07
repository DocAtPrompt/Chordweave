// Zufallsszenarien für den Regressionsbeleg „Projekte ohne Melodie und ohne N.C. klingen und verhalten sich wie vor der
// Melodiespur“: neue Darstellung (Datei v4), Tonart- und Taktartwechsel, Stile, Nachführen. Nur Schnittstellen, die es
// vor der Melodiespur schon gab. Derselbe Code lief auf diesem Stand und erzeugte die Prüfsummen in
// `splitEvents.fixture.json` (Ablauf im Kopf von `splitEvents.test.ts`). Nicht ändern, ohne die Prüfsummen auf dem
// alten Stand neu zu erzeugen.
import { Random } from "../generator/random";
import { renderEvents } from "../pattern/render";
import { expandVoiceGrid } from "../pattern/model";
import { presetCopy } from "../pattern/presets";
import { contentHash } from "../persistence/contentHash";
import { parseProject, serializeProject } from "../persistence/projectFile";
import { EXTENSION_ORDER, VOICINGS, makeChord, type Chord, type Key, type Quality } from "../theory";
import type { Meter } from "../meter";
import { ProjectStore } from "./project.svelte";

const ROOTS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const QUALITIES: Quality[] = ["maj", "m", "dim", "aug", "sus4", "6", "7", "maj7", "m7", "m7b5", "dim7", "7sus4"];
const KEYS: Key[] = [{ tonic: "G", scale: "major" }, { tonic: "A", scale: "minor" }, { tonic: "Eb", scale: "major" }];
const METERS: Meter[] = [{ num: 4, den: 4 }, { num: 3, den: 4 }, { num: 6, den: 8 }, { num: 7, den: 8, groups: [2, 2, 3] }];

/**
 * Projekt als Text ohne Versionsnummer, IDs der Elemente durch ihre Position ersetzt (neue IDs enthalten die Uhrzeit):
 * Feldreihenfolge zählt (der „ungesichert“-Vergleich läuft über den Text).
 */
function fileText(p: ProjectStore): string {
  const data = JSON.parse(serializeProject(p.toData()));
  delete data.version;
  const idx = new Map<string, string>(data.items.map((it: { id: string }, i: number) => [it.id, `#${i}`]));
  for (const it of data.items) it.id = idx.get(it.id);
  if (data.rejectedBass) data.rejectedBass = data.rejectedBass.map((k: string) => k.replace(/^[^@]*/, (id) => idx.get(id) ?? "?"));
  return JSON.stringify(data);
}

/** Prüfsummen eines Szenarios: nach dem Laden und nach jeder Aktion die Noten-Ereignisse und der Dateitext. */
export function splitScenario(seed: number, steps = 30): string[] {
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
  const hold = { ...presetCopy("hold"), id: "p-hold" };
  const grid = { ...expandVoiceGrid(presetCopy("bossa")), id: "p-grid" };
  const extra0 = presetCopy(pick(["arpUp16", "eighths", "popStrum", "waltz34", "arp68"]));
  const extra = { ...(extra0.voiceGrid ? expandVoiceGrid(extra0) : extra0), id: "p-extra" };
  const patterns = [hold, grid, extra];
  const n = 2 + rnd(10);
  const file = {
    version: 4,
    name: `S${seed}`,
    key: pick(KEYS),
    sevenths: true,
    bpm: 80 + rnd(60),
    meter: pick(METERS),
    loop: { enabled: true, start: 0, end: 0 },
    voiceLeading: pick(["classical", "jazzPop", "off"] as const),
    autoRevoice: rnd(3) === 0,
    items: Array.from({ length: n }, (_, i) => ({
      id: `i${i}`,
      chord: chord(),
      beats: (1 + rnd(16)) / 2,
      ...(rnd(4) === 0 ? { patternId: pick(patterns).id } : {}),
      ...(i > 0 && rnd(6) === 0 ? { key: pick(KEYS) } : {}),
      ...(i > 0 && rnd(6) === 0 ? { meter: pick(METERS) } : {}),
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
    out.push(`${label}:${contentHash(JSON.stringify(events))}:${contentHash(fileText(p))}`);
  };
  record("load");
  const anyId = () => (p.items.length ? pick(p.items).id : null);
  for (let s = 0; s < steps; s++) {
    const op = rnd(24);
    const len = p.items.length;
    switch (op) {
      case 0: p.append(chord()); break;
      case 1: p.insertAt(rnd(len + 1), chord()); break;
      case 2: p.insertAt(rnd(len + 1), chord(), (1 + rnd(8)) / 2, false, [36 + rnd(12), 60 + rnd(5), 64 + rnd(5), 67 + rnd(5)]); break;
      case 3: {
        const cs = Array.from({ length: 1 + rnd(4) }, chord);
        p.insertMany(cs, cs.map(() => 1 + rnd(4)), pick(["append", "afterSelection", "replace"] as const), undefined,
          rnd(2) ? pick(KEYS) : null, rnd(2) ? pick(METERS) : null);
        break;
      }
      case 4: if (len) {
        const from = rnd(len);
        const to = Math.min(len - 1, from + rnd(3));
        const cs = Array.from({ length: 1 + rnd(3) }, chord);
        p.replaceRange(from, to, cs, cs.map(() => (1 + rnd(8)) / 2));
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
        const c = p.selected.chord as Chord;
        p.setCurrent({ ...c, ...pick([{ inversion: rnd(4) }, { octave: 2 + rnd(5) }, { voicing: pick(VOICINGS) }, { quality: pick(QUALITIES) }]) });
      } break;
      case 10: p.revoice(); break;
      case 11: p.transposeSelection(rnd(11) - 5); break;
      case 12: if (len) p.setKeyChange(rnd(len), pick(KEYS), pick(["transpose", "reinterpret"] as const)); break;
      case 13: p.undo(); break;
      case 14: p.redo(); break;
      case 15: { const id = anyId(); if (id) p.resize(id, (1 + rnd(16)) / 2, rnd(2) === 0); } break;
      case 16: if (len) p.setMeterChange(rnd(len), pick(METERS)); break;
      case 17: { const id = anyId(); if (id) p.setInversion(id, rnd(4)); } break;
      case 18: { const id = anyId(); if (id) p.setOctave(id, 2 + rnd(5)); } break;
      case 19: { const id = anyId(); if (id) p.setTop(id, rnd(2) ? rnd(12) : null); } break;
      case 20: { const s0 = p.bassSuggestions; if (s0.length) { const x = pick(s0); if (rnd(2)) p.acceptBassSuggestion(x.index); else p.rejectBassSuggestion(x.index); } } break;
      case 21: p.setVoiceLeading(pick(["classical", "jazzPop", "off"] as const)); break;
      case 22: p.setAutoRevoice(rnd(2) === 0); break;
      case 23: if (p.selectionRange) p.removeRange(); break;
    }
    record(`${s}/${op}`);
  }
  return out;
}
