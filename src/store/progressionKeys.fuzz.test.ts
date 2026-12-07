import { describe, expect, it } from "vitest";
import { Interval } from "tonal";
import { Random } from "../generator/random";
import {
  SCALES, analyze, buildPalette, chroma, effectiveSemis, keysEqual, makeChord, normalizeKey, transpose, transposeKey, voiceChord,
  type Chord, type Key,
} from "../theory";
import {
  insertItems, keyAt, keySections, normalizeKeys, removeItem, replaceItems, setKeyAt, transposeItems, transposeSection,
  type TimelineItem,
} from "./progression";

// Fuzz der Tonartwechsel-Funktionen über zufällige Folgen mit Wechseln.
const TONICS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
/** Rohe Tonarten (auch D♯-Dur u. Ä., wie sie eine Datei enthalten könnte). */
const RAW: Key[] = SCALES.flatMap((s) => TONICS.map((t) => ({ tonic: t, scale: s.id })));
/** Tonarten, wie die App sie führt (normalizeKey), ohne Doppelte. */
const ALL = [...new Map(RAW.map((k) => normalizeKey(k)).map((k) => [`${k.tonic}|${k.scale}`, k])).values()];
const RUNS = 1000;

function fuzz(seed: number) {
  const r = new Random(seed);
  const rnd = (n: number) => Math.floor(r.next() * n);
  const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
  /** Zufällige Folge aus Palettenakkorden; etwa jeder dritte Akkord mit Wechsel. */
  function randomSeq(len: number, startKey: Key, raw = false): TimelineItem[] {
    const chords: Chord[] = [];
    const own: (Key | undefined)[] = [];
    let k = startKey;
    for (let i = 0; i < len; i++) {
      const key = rnd(3) === 0 ? pick(raw ? RAW : ALL) : undefined;
      if (key) k = key;
      own.push(key);
      const pal = buildPalette(normalizeKey(k), rnd(2) === 0).flatMap((row) => row.entries.map((e) => e.chord));
      const c = { ...pick(pal), octave: 2 + rnd(4) };
      if (rnd(6) === 0) c.bass = pick(["C", "E", "G", "Bb", "F#", "Ab"]);
      chords.push(c);
    }
    const items = insertItems([], 0, chords, chords.map(() => 1 + rnd(6)));
    return items.map((it, i) => (own[i] ? { ...it, key: own[i] } : it));
  }
  /** Bereinigte zufällige Folge mit 1–8 Akkorden. */
  function normalized() {
    const s0 = pick(ALL);
    return normalizeKeys(randomSeq(1 + rnd(8), s0), s0);
  }
  return { rnd, pick, randomSeq, normalized };
}

const keysById = (items: TimelineItem[], start: Key) => new Map(items.map((it, i) => [it.id, keyAt(items, start, i)]));
const kstr = (k: Key) => `${k.tonic} ${k.scale}`;

describe("Fuzz: Tonartwechsel in der Folge", () => {
  it("normalizeKeys: idempotent, Regeln erfüllt, Deutung je Akkord unverändert (auch rohe Tonarten)", () => {
    const { rnd, pick, randomSeq } = fuzz(987654);
    const fails: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const start = pick(RAW);
      const items = randomSeq(rnd(8), start, true);
      const a = normalizeKeys(items, start);
      const b = normalizeKeys(a.items, a.startKey);
      if (b.items !== a.items || b.startKey !== a.startKey) fails.push(`${n}: nicht idempotent`);
      if (a.items[0]?.key) fails.push(`${n}: Wechsel am ersten Akkord`);
      let cur = a.startKey;
      for (const it of a.items) {
        if (!it.key) continue;
        if (keysEqual(it.key, cur)) fails.push(`${n}: redundant`);
        if (kstr(normalizeKey(it.key)) !== kstr(it.key)) fails.push(`${n}: nicht normalisiert ${kstr(it.key)}`);
        cur = it.key;
      }
      if (kstr(normalizeKey(a.startKey)) !== kstr(a.startKey)) fails.push(`${n}: Anfangstonart nicht normalisiert`);
      items.forEach((_, i) => {
        if (!keysEqual(keyAt(items, start, i), keyAt(a.items, a.startKey, i))) fails.push(`${n}: Deutung geändert @${i}`);
      });
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 30_000);

  it("Löschen bzw. Bereich löschen: übrige Akkorde behalten ihre Tonart", () => {
    const { rnd, normalized } = fuzz(13);
    const fails: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const { items, startKey } = normalized();
      const before = keysById(items, startKey);
      const from = rnd(items.length);
      const to = from + rnd(items.length - from);
      const out = normalizeKeys(n % 2 ? removeItem(items, items[from].id) : replaceItems(items, from, to, [], []), startKey);
      out.items.forEach((it, i) => {
        if (!keysEqual(keyAt(out.items, out.startKey, i), before.get(it.id)!)) fails.push(`${n}: ${from}–${to} @${i}`);
      });
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 30_000);

  it("Ersetzen: Akkorde vor und nach dem Bereich behalten ihre Tonart", () => {
    const { rnd, pick, normalized } = fuzz(14);
    const fails: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const { items, startKey } = normalized();
      const before = keysById(items, startKey);
      const from = rnd(items.length);
      const to = from + rnd(items.length - from);
      const added = Array.from({ length: 1 + rnd(4) }, () => makeChord(pick(["C", "D", "E"]), "maj"));
      const out = normalizeKeys(replaceItems(items, from, to, added, added.map(() => 1 + rnd(6))), startKey);
      out.items.forEach((it, i) => {
        if (before.has(it.id) && !keysEqual(keyAt(out.items, out.startKey, i), before.get(it.id)!)) fails.push(`${n}: ${from}–${to} @${i}`);
      });
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 30_000);

  it("Auswahl transponieren: eigener Abschnitt in der transponierten Tonart, Stufen gleich; außerhalb unverändert; hin und zurück", () => {
    const { rnd, normalized } = fuzz(15);
    const fails: string[] = [];
    let unwritable = 0;
    let total = 0;
    for (let n = 0; n < RUNS; n++) {
      const { items, startKey } = normalized();
      const before = keysById(items, startKey);
      const from = rnd(items.length);
      const to = from + rnd(items.length - from);
      const s = rnd(23) - 11;
      const eff = effectiveSemis(s);
      const there = transposeItems(items, startKey, from, to, s);
      there.items.forEach((it, i) => {
        const old = keyAt(items, startKey, i);
        const now = keyAt(there.items, there.startKey, i);
        if (i < from || i > to) {
          if (it.chord !== items[i].chord) fails.push(`${n}: außerhalb Akkord geändert @${i}`);
          if (!keysEqual(now, before.get(it.id)!)) fails.push(`${n}: außerhalb Tonart geändert @${i}`);
        } else if (eff) {
          if (!keysEqual(now, transposeKey(old, eff))) fails.push(`${n}: Tonart @${i} ${kstr(now)} statt ${kstr(transposeKey(old, eff))}`);
          const d = voiceChord(it.chord!).map((x, j) => x - voiceChord(items[i].chord!)[j]);
          const edge = items[i].chord!.octave === 7 || items[i].chord!.octave === 1;
          if (d.some((x) => x !== eff) && !edge) fails.push(`${n}: Abstand ${d}`);
          if (/##|bb/.test(it.chord!.root) || /##|bb/.test(it.chord!.bass ?? "")) fails.push(`${n}: Doppelvorzeichen ${it.chord!.root}`);
          total++;
          if (analyze(it.chord!, now).roman !== analyze(items[i].chord!, old).roman) {
            // Stufe in der neuen Tonart nur mit Doppelvorzeichen schreibbar → enharmonisch gedeutet
            if (/##|bb/.test(transpose(now.tonic, Interval.distance(old.tonic, items[i].chord!.root)))) unwritable++;
            else fails.push(`${n}: Stufe @${i} ${items[i].chord!.root}${items[i].chord!.quality} in ${kstr(old)} → ${it.chord!.root} in ${kstr(now)}`);
          }
        }
      });
      const back = transposeItems(there.items, there.startKey, from, to, -s);
      back.items.forEach((it, i) => {
        if (voiceChord(it.chord!).join() !== voiceChord(items[i].chord!).join()) fails.push(`${n}: zurück Töne @${i}`);
        const k0 = keyAt(items, startKey, i);
        const k1 = keyAt(back.items, back.startKey, i);
        if (chroma(k0.tonic) !== chroma(k1.tonic) || k0.scale !== k1.scale) fails.push(`${n}: zurück Tonart @${i} ${kstr(k0)} → ${kstr(k1)}`);
      });
    }
    expect(fails.slice(0, 10)).toEqual([]);
    expect(unwritable / total).toBeLessThan(0.02);
  }, 30_000);

  it("Abschnitt transponieren: andere Abschnitte unverändert, Abschnitt in der Zieltonart, Stufen fast immer gleich", () => {
    const { rnd, pick, normalized } = fuzz(16);
    const fails: string[] = [];
    let roman = 0;
    let total = 0;
    for (let n = 0; n < RUNS; n++) {
      const { items, startKey } = normalized();
      const before = keysById(items, startKey);
      const index = rnd(items.length);
      const old = keyAt(items, startKey, index);
      const target = rnd(3) ? normalizeKey({ tonic: pick(TONICS), scale: old.scale }) : pick(ALL);
      const r = transposeSection(items, startKey, index, target);
      const sec = keySections(items, startKey).find((x) => index >= x.start && index < x.end)!;
      r.items.forEach((it, i) => {
        if (i >= index && i < sec.end) {
          if (!keysEqual(keyAt(r.items, r.startKey, i), normalizeKey(target))) fails.push(`${n}: Abschnitt-Tonart`);
          if (target.scale === old.scale) {
            total++;
            if (analyze(it.chord!, keyAt(r.items, r.startKey, i)).roman !== analyze(items[i].chord!, old).roman) roman++;
          }
        } else {
          if (it.chord !== items[i].chord) fails.push(`${n}: außerhalb Akkord @${i}`);
          if (!keysEqual(keyAt(r.items, r.startKey, i), before.get(it.id)!)) fails.push(`${n}: außerhalb Tonart @${i}`);
        }
      });
    }
    expect(fails.slice(0, 10)).toEqual([]);
    // Stufen, die in der Zieltonart nur mit Doppelvorzeichen schreibbar wären, werden enharmonisch gedeutet
    expect(roman / total).toBeLessThan(0.02);
  }, 30_000);

  it("Tonart ab hier (neu deuten): nur der Abschnitt ab dem Akkord ändert seine Deutung", () => {
    const { rnd, pick, normalized } = fuzz(17);
    const fails: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const { items, startKey } = normalized();
      const before = keysById(items, startKey);
      const index = rnd(items.length);
      const k = pick(ALL);
      const r = setKeyAt(items, startKey, index, k);
      const end = keySections(items, startKey).find((x) => index >= x.start && index < x.end)!.end;
      r.items.forEach((it, i) => {
        const now = keyAt(r.items, r.startKey, i);
        if (i >= index && i < end) {
          if (!keysEqual(now, k)) fails.push(`${n}: Abschnitt`);
        } else if (!keysEqual(now, before.get(it.id)!)) fails.push(`${n}: außerhalb @${i}`);
      });
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 30_000);
});
