// Test-Helfer: feste Zufallsszenarien für den Byte-Vergleich des MIDI-Exports ohne Melodie (er bleibt byte-gleich wie
// vor der Melodie-Spur). Die Prüfsummen in `midiFileReference.fixture.json` stammen vom Stand vor der Melodie-Spur im
// MIDI-Export – Szenarien nur ändern, wenn die Prüfsummen auf jenem Stand neu erzeugt werden.
import type { Meter } from "../meter";
import type { Key } from "../theory";
import type { NoteEvent } from "../transport/events";

export interface ReferenceScenario {
  events: NoteEvent[];
  opts: { bpm: number; start: number; end: number; name: string; keys: { time: number; key: Key }[]; timeSigs: { time: number; sig: Meter }[] };
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TONICS = ["C", "G", "D", "F", "Bb", "Eb", "A", "E"];
const METERS: Meter[] = [{ num: 4, den: 4 }, { num: 3, den: 4 }, { num: 6, den: 8 }, { num: 7, den: 8, groups: [2, 2, 3] }];

export function referenceScenarios(count = 40): ReferenceScenario[] {
  return Array.from({ length: count }, (_, s) => {
    const r = rng(1000 + s);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
    const events: NoteEvent[] = [];
    let t = 0;
    const n = 2 + Math.floor(r() * 10);
    for (let i = 0; i < n; i++) {
      const beats = 0.5 * (1 + Math.floor(r() * 8));
      const root = 48 + Math.floor(r() * 24);
      for (const iv of [0, 4, 7]) events.push({ midi: root + iv, time: t, duration: beats - 0.02, velocity: 0.5 + r() * 0.5, part: "chord" });
      if (r() < 0.5) events.push({ midi: root - 12, time: t, duration: beats - 0.02, velocity: 0.8, part: "bass" });
      t += beats;
    }
    const start = r() < 0.5 ? 0 : 0.5 * Math.floor(r() * (t / 0.5) * 0.5);
    const end = Math.max(start + 0.5, r() < 0.5 ? t : start + 0.5 * Math.ceil(r() * ((t - start) / 0.5)));
    const keys = [{ time: 0, key: { tonic: pick(TONICS), scale: r() < 0.7 ? "major" : "minor" } }];
    if (r() < 0.4) keys.push({ time: 0.5 * Math.floor(r() * ((end - start) / 0.5)), key: { tonic: pick(TONICS), scale: "major" } });
    const timeSigs = [{ time: 0, sig: pick(METERS) }];
    if (r() < 0.4) timeSigs.push({ time: 0.5 * Math.floor(r() * ((end - start) / 0.5)), sig: pick(METERS) });
    return { events, opts: { bpm: 60 + Math.floor(r() * 120), start, end, name: `Szenario ${s}`, keys, timeSigs } };
  });
}
