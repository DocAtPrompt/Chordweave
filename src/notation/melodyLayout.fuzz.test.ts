// Fuzz: Leadsheet „mit Melodie“ – zufällige Folgen mit N.C., Takt- und Tonartwechseln,
// Melodien auf dem 16tel-Raster über Akkordwechsel gehalten, ganze Folge und Loop-Bereiche (`itemsInRange`).
import { describe, expect, it } from "vitest";
import { makeChord, type Key } from "../theory";
import { KEY_TONICS, SCALES } from "../theory/scales";
import { chroma } from "../theory/notes";
import { normalizeMeter, type Meter } from "../meter";
import { itemsInRange, totalBeats, type TimelineItem } from "../store/progression";
import { cleanNotes, distributeNotes, soundingMelody } from "../store/melody";
import { melodyLeadsheetLayout, type MelodyLeadsheet } from "./melodyLayout";

function mulberry(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const METERS: Meter[] = [
  { num: 4, den: 4 }, { num: 3, den: 4 }, { num: 2, den: 4 }, { num: 5, den: 4 }, { num: 6, den: 4 }, { num: 7, den: 4 },
  { num: 6, den: 8 }, { num: 9, den: 8 }, { num: 12, den: 8 }, { num: 5, den: 8, groups: [3, 2] }, { num: 5, den: 8, groups: [2, 3] },
  { num: 7, den: 8, groups: [2, 2, 3] }, { num: 7, den: 8, groups: [3, 2, 2] },
];
const ROOTS = ["C", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B", "Db"];
const VALID = new Set(["wd", "w", "hd", "h", "qd", "q", "8d", "8", "16"]);

/** Prüft ein Layout; Befunde je Art (höchstens drei Beispiele). */
function check(l: MelodyLeadsheet, notes: { start: number; beats: number; pitch: number }[], total: number, run: string, fail: (k: string, s: string) => void) {
  const bars = l.lines.flatMap((x) => x.bars);
  const shift = l.clef === "treble8vb" ? 12 : 0;
  let pending: { pitch: number; name: string } | null = null;
  for (const b of bars) {
    const parts = l.melody[b.index];
    const sum = parts.reduce((s, p) => s + p.beats, 0);
    if (Math.abs(sum - b.length) > 1e-6) fail("Summe ≠ Taktlänge", `${run} Takt ${b.index}: ${sum} statt ${b.length}`);
    const empty = !notes.some((n) => n.start < b.startBeat + b.length - 1e-9 && n.start + n.beats > b.startBeat + 1e-9);
    const midChord = b.events.some((e) => e.kind === "chord" && e.start && e.startBeat > 1e-9);
    const measure = empty && !b.short && !midChord;
    if (measure !== (parts.length === 1 && !!parts[0].measureRest)) fail("Ganztaktpause", `${run} Takt ${b.index} leer=${empty} kurz=${b.short}`);
    let pos = 0;
    for (const p of parts) {
      if (Math.abs(p.startBeat - pos) > 1e-6) fail("Lücke/Überlappung", `${run} Takt ${b.index} bei ${p.startBeat}`);
      pos = p.startBeat + p.beats;
      const d = String(p.duration).replace(/r$/, "");
      if (p.measureRest ? p.duration !== "wr" : !VALID.has(d)) fail("ungültiger Wert", `${run} ${p.duration}`);
      const abs = b.startBeat + p.startBeat;
      const sounding = notes.find((x) => x.start <= abs + 1e-9 && x.start + x.beats > abs + 1e-9);
      if (p.kind === "note" && (!sounding || sounding.pitch !== p.pitch)) fail("falsche Tonhöhe", `${run} Takt ${b.index} bei ${p.startBeat}`);
      if (p.kind === "rest" && sounding && abs < total - 1e-9) fail("Pause, wo Note klingt", `${run} Takt ${b.index} bei ${p.startBeat}`);
      if (p.kind === "note") {
        const s = p.staff!;
        if (chroma(s.name) !== (((p.pitch! + shift) % 12) + 12) % 12 || s.midi !== p.pitch! + shift) fail("Schreibweise ≠ Tonhöhe", `${run} ${s.name} ${p.pitch}`);
        if (/##|bb/.test(s.name)) fail("Doppelvorzeichen", `${run} ${s.name}`);
      }
      // Bögen: nur zwischen gleichen Tönen in gleicher Schreibweise, Fortsetzung ohne Vorzeichen
      if (pending) {
        if (p.kind !== "note" || !p.tiedIn || p.pitch !== pending.pitch || p.staff!.name !== pending.name) fail("Bogen ohne gleiches Ziel", `${run} Takt ${b.index} bei ${p.startBeat}`);
        if (p.kind === "note" && p.staff!.keyAccidental) fail("Vorzeichen an Fortsetzung", `${run} Takt ${b.index}`);
      } else if (p.kind === "note" && p.tiedIn) {
        fail("Fortsetzung ohne Bogen", `${run} Takt ${b.index} bei ${p.startBeat}`);
      }
      pending = p.kind === "note" && p.tieOut ? { pitch: p.pitch!, name: p.staff!.name } : null;
    }
  }
  if (pending) fail("Bogen am Schluss offen", run);
}

describe("Fuzz: Leadsheet mit Melodie", () => {
  it("Summe je Takt, Lückenlosigkeit, Ganztaktpausen, Bögen nur zwischen gleichen Tönen, kein Bogen am Schluss, Loop-Bereiche", () => {
    const rand = mulberry(6401);
    const R = (n: number) => Math.floor(rand() * n);
    const pick = <T,>(a: readonly T[]) => a[R(a.length)];
    const fails: Record<string, string[]> = {};
    const fail = (k: string, s: string) => void ((fails[k] ??= []).length < 3 && fails[k].push(s));
    for (let run = 0; run < 1500; run++) {
      const key: Key = { tonic: pick(KEY_TONICS), scale: pick(SCALES).id } as Key;
      const meter = normalizeMeter(pick(METERS));
      const n = 1 + R(8);
      let items: TimelineItem[] = Array.from({ length: n }, (_, i) => ({
        id: `i${i}`, chord: R(6) ? makeChord(pick(ROOTS), pick(["maj", "m", "7"] as const)) : null, beats: (1 + R(16)) / 2,
        ...(i > 0 && R(5) === 0 ? { meter: normalizeMeter(pick(METERS)) } : {}),
        ...(i > 0 && R(6) === 0 ? { key: { tonic: pick(KEY_TONICS), scale: pick(["major", "minor"] as const) } } : {}),
      }));
      const total = totalBeats(items);
      // manche Folgen mit langen, über Akkordwechsel gehaltenen Tönen und leeren Takten
      const long = R(3) === 0;
      const raw = Array.from({ length: R(long ? 6 : 24) }, () => ({
        start: R(total * 4) / 4, beats: (1 + R(long ? 40 : 20)) / 4, pitch: 40 + R(50), velocity: 90,
      }));
      items = distributeNotes(items, cleanNotes(raw));
      const notes = soundingMelody(items);
      check(melodyLeadsheetLayout(items, notes, meter, { key }), notes, total, `#${run}`, fail);
      // Loop-Bereich: hineinklingende Note steht am Bereichsanfang (Restlänge), sonst wie oben
      const start = R(total * 2) / 2;
      const end = Math.min(total, start + 0.5 + R(total * 2) / 2);
      if (end <= start) continue;
      const part = itemsInRange(items, start, end);
      const partNotes = soundingMelody(part);
      const held = notes.find((x) => x.start < start - 1e-9 && x.start + x.beats > start + 1e-9);
      if (held && !partNotes.some((x) => x.start === 0 && x.pitch === held.pitch && Math.abs(x.beats - (held.start + held.beats - start)) < 1e-9)) {
        fail("hineinklingende Note fehlt", `#${run} ${start}–${end}`);
      }
      check(melodyLeadsheetLayout(part, partNotes, meter, { key }), partNotes, totalBeats(part), `#${run} Bereich ${start}–${end}`, fail);
    }
    expect(fails).toEqual({});
  }, 120_000);
});
