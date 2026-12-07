// Zufallsfolgen für die Fuzz-Tests der Harmonisierung: alle Tonika-Schreibweisen × Skalen × Taktarten (mit
// Gruppierungen), Tonart- und Taktartwechsel, verkürzte Takte, N.C., festgenagelte Akkorde, Melodie mit Auftakt, Pausen
// und über Taktgrenzen gehaltenen Tönen (meist leitereigen).
import { Random } from "../generator/random";
import { METERS, groupingsFor, type Meter } from "../meter";
import { KEY_TONICS, makeChord, scalePcs, type Key, type Quality } from "../theory";
import { distributeNotes, type AbsNote } from "../store/melody";
import { itemKeys, normalizeChanges, startBeats, totalBeats, type TimelineItem } from "../store/progression";

const SCALE_IDS = ["major", "minor", "major", "minor", "dorian", "mixolydian", "phrygian", "lydian", "harmonicMinor"];
const ROOTS = ["C", "D", "E", "F", "G", "A", "B", "Bb", "Eb", "F#"];
const QUALITY_POOL: Quality[] = ["maj", "m", "7", "maj7", "m7"];

/** Alle Taktarten, Gruppierungen einzeln. */
export function meterPool(): Meter[] {
  const out: Meter[] = [];
  for (const m of METERS) {
    const gs = groupingsFor(m);
    if (gs.length > 1) for (const g of gs) out.push({ ...m, groups: [...g] });
    else out.push(m);
  }
  return out;
}

/** Zufallsquelle als Funktion (gleicher Seed → gleiche Folge). */
export function randomSource(seed: number): () => number {
  const r = new Random(seed);
  return () => r.next();
}

export interface FuzzProject {
  items: TimelineItem[];
  key: Key;
  meter: Meter;
}

/** Zufällige Folge mit Melodie (aufgeräumt wie nach einem `commit`). */
export function randomProject(rnd: () => number, opts: { pinned?: boolean; changes?: boolean } = {}): FuzzProject {
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
  const meters = meterPool();
  const meter = pick(meters);
  const key: Key = { tonic: pick(KEY_TONICS), scale: pick(SCALE_IDS) };
  const n = 2 + Math.floor(rnd() * 9);
  let items: TimelineItem[] = [];
  for (let i = 0; i < n; i++) {
    const beats = 0.5 * (1 + Math.floor(rnd() * 14));
    const nc = rnd() < 0.4;
    const root = pick(ROOTS);
    const chord = nc ? null : makeChord(root, pick(QUALITY_POOL), {
      split: true, ...(opts.pinned !== false && rnd() < 0.15 ? { pinned: true } : {}),
    });
    const it: TimelineItem = { id: `i${i}`, chord, beats };
    if (opts.changes !== false && i > 0 && rnd() < 0.15) it.key = { tonic: pick(KEY_TONICS), scale: pick(SCALE_IDS) };
    if (opts.changes !== false && i > 0 && rnd() < 0.15) it.meter = pick(meters);
    items.push(it);
  }
  const norm = normalizeChanges(items, key, meter);
  items = norm.items;
  const total = totalBeats(items);
  const keys = itemKeys(items, norm.startKey);
  const starts = startBeats(items);
  const keyAtT = (t: number) => {
    let k = keys[0];
    for (let i = 0; i < items.length && starts[i] <= t + 1e-9; i++) k = keys[i];
    return k;
  };
  const notes: AbsNote[] = [];
  let t = rnd() < 0.5 ? 0.25 * Math.floor(rnd() * 8) : 0;
  let pitch = 60 + Math.floor(rnd() * 12);
  while (t < total - 1e-9) {
    const len = Math.min(total - t, pick([0.25, 0.5, 0.5, 0.75, 1, 1, 1, 1.5, 2, 3, 4]));
    if (rnd() < 0.8) {
      const sc = [...scalePcs(keyAtT(t))];
      pitch = Math.max(50, Math.min(86, pitch + pick([-4, -2, -1, 0, 1, 2, 3, 5, -5])));
      if (rnd() < 0.9) while (!sc.includes(((pitch % 12) + 12) % 12)) pitch++;
      notes.push({ start: t, beats: len, pitch, velocity: 90 });
    }
    t += len;
  }
  items = distributeNotes(items.map((i) => ({ ...i, melody: undefined })), notes);
  return { items, key: norm.startKey, meter: norm.startMeter };
}
