import { describe, expect, it } from "vitest";
import { Random } from "../generator/random";
import { METERS, barBeats, groupingsFor, metersEqual, normalizeMeter, pulses, type Meter } from "../meter";
import { SCALES, keysEqual, makeChord, normalizeKey, type Key } from "../theory";
import {
  barMap, insertItems, itemKeys, itemMeters, moveItemChanged, normalizeChanges, removeItem, replaceItems, totalBeats,
  type TimelineItem,
} from "./progression";

// Fuzz der Taktartwechsel: zufällige Folgen mit Takt- und Tonartwechseln, Längen in ½-Schritten.
const RUNS = 1000;
const KEYS: Key[] = SCALES.slice(0, 4).flatMap((s) => ["C", "G", "Eb", "F#"].map((t) => normalizeKey({ tonic: t, scale: s.id })));
/** Alle Taktarten inkl. aller Gruppierungen sowie roher Formen (Vorgabe ausgeschrieben, ungültige Gruppierung). */
const RAW: Meter[] = [
  ...METERS,
  ...METERS.flatMap((m) => groupingsFor(m).map((groups) => ({ ...m, groups }))),
  { num: 7, den: 8, groups: [4, 3] },
  { num: 6, den: 8, groups: [2, 2, 2] },
];
const mstr = (m: Meter) => JSON.stringify(normalizeMeter(m));

function fuzz(seed: number) {
  const r = new Random(seed);
  const rnd = (n: number) => Math.floor(r.next() * n);
  const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
  /** Zufällige Folge: Längen ½ … 8, etwa jeder dritte Akkord mit Taktart-, jeder vierte mit Tonartwechsel. */
  function randomSeq(len: number): TimelineItem[] {
    const chords = Array.from({ length: len }, () => makeChord(pick(["C", "D", "E", "F", "G", "A", "Bb"]), pick(["maj", "m", "7"] as const)));
    const items = insertItems([], 0, chords, chords.map(() => (1 + rnd(16)) / 2));
    return items.map((it) => {
      let next = it;
      if (rnd(3) === 0) next = { ...next, meter: pick(RAW) };
      if (rnd(4) === 0) next = { ...next, key: pick(KEYS) };
      return next;
    });
  }
  function normalized() {
    return normalizeChanges(randomSeq(1 + rnd(10)), pick(KEYS), pick(RAW));
  }
  return { rnd, pick, randomSeq, normalized };
}

/** Prüft die Takt-Abbildung; liefert Fehlertexte. */
function checkBars(items: TimelineItem[], startMeter: Meter): string[] {
  const fails: string[] = [];
  const bars = barMap(items, startMeter);
  const total = totalBeats(items);
  if (!bars.length) return ["keine Takte"];
  if (bars[0].start !== 0) fails.push("Anfang ≠ 0");
  const meters = itemMeters(items, startMeter);
  let t = 0;
  const changeStarts = new Set<number>();
  const meterAtBeat = new Map<number, Meter>();
  items.forEach((it, i) => {
    if (i === 0 || it.meter) changeStarts.add(t);
    meterAtBeat.set(t, meters[i]);
    t += it.beats;
  });
  bars.forEach((b, i) => {
    if (i > 0 && b.start !== bars[i - 1].start + bars[i - 1].length) fails.push(`Lücke vor Takt ${i}`);
    const full = barBeats(b.meter);
    if (b.short ? !(b.length > 0 && b.length < full) : b.length !== full) fails.push(`Länge Takt ${i}`);
    if (b.short && !changeStarts.has(b.start + b.length)) fails.push(`verkürzt ohne Wechsel danach ${i}`);
    const expected = pulses(b.meter).filter((p) => p < b.length).map((p) => b.start + p);
    if (expected.join() !== b.pulses.join()) fails.push(`Zählzeiten ${i}`);
    const m = meterAtBeat.get(b.start);
    if (m && !metersEqual(m, b.meter)) fails.push(`Taktart Takt ${i}`);
  });
  for (const s of changeStarts) if (!bars.some((b) => b.start === s)) fails.push(`Wechsel bei ${s} beginnt keinen Takt`);
  const last = bars[bars.length - 1];
  if (last.short) fails.push("letzter Takt verkürzt");
  if (last.start + last.length < total || (total > 0 && last.start >= total)) fails.push("Ende");
  return fails;
}

/** Anfangszeiten der Takte. */
const barStarts = (items: TimelineItem[], startMeter: Meter) => barMap(items, startMeter).map((b) => b.start);

/** Je Akkord-ID: beginnt der Akkord einen Takt? */
function startsBar(items: TimelineItem[], startMeter: Meter): Map<string, boolean> {
  const starts = new Set(barStarts(items, startMeter));
  let t = 0;
  return new Map(
    items.map((it) => {
      const on = starts.has(t);
      t += it.beats;
      return [it.id, on];
    }),
  );
}

/**
 * Taktraster nach Löschen bzw. Verschieben des Akkords removed (Index im Original): Akkorde mit eigenem Taktartwechsel
 * beginnen weiter einen Takt; Akkorde in einem Abschnitt, der hinter dem Akkord (und ggf. hinter dem Ziel, Index limit)
 * mit einem Wechsel beginnt, behalten ihren Taktanfang-Status.
 */
function checkGrid(before: TimelineItem[], startBefore: Meter, after: TimelineItem[], startAfter: Meter, limit: number): string[] {
  const fails: string[] = [];
  const was = startsBar(before, startBefore);
  const now = startsBar(after, startAfter);
  let later = false;
  before.forEach((it, i) => {
    if (i > limit && it.meter) later = true;
    if (!now.has(it.id) || i <= limit) return;
    if (it.meter && !now.get(it.id)) fails.push(`Wechselakkord ${i} beginnt keinen Takt mehr`);
    if (later && now.get(it.id) !== was.get(it.id)) fails.push(`Akkord ${i} hinter dem Abschnitt: Taktanfang ${was.get(it.id)} → ${now.get(it.id)}`);
  });
  return fails;
}

const byId = (items: TimelineItem[], startKey: Key, startMeter: Meter) => {
  const k = itemKeys(items, startKey);
  const m = itemMeters(items, startMeter);
  return new Map(items.map((it, i) => [it.id, { key: k[i], meter: m[i] }]));
};

describe("Fuzz: Taktartwechsel in der Folge", () => {
  it("barMap: lückenlos, Wechsel beginnen Takte, verkürzt nur vor Wechseln, letzter Takt voll (roh und bereinigt)", () => {
    const { rnd, pick, randomSeq } = fuzz(4711);
    const fails: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const items = randomSeq(rnd(10));
      const start = pick(RAW);
      for (const f of checkBars(items, start)) fails.push(`${n} roh: ${f}`);
      const c = normalizeChanges(items, pick(KEYS), start);
      for (const f of checkBars(c.items, c.startMeter)) fails.push(`${n}: ${f}`);
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 30_000);

  it("Aufräumregeln: idempotent, Regeln erfüllt, Taktart und Tonart je Akkord unverändert", () => {
    const { rnd, pick, randomSeq } = fuzz(815);
    const fails: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const items = randomSeq(rnd(10));
      const sk = pick(KEYS);
      const sm = pick(RAW);
      const a = normalizeChanges(items, sk, sm);
      const b = normalizeChanges(a.items, a.startKey, a.startMeter);
      if (b.items !== a.items || b.startKey !== a.startKey || b.startMeter !== a.startMeter) fails.push(`${n}: nicht idempotent`);
      if (a.items[0]?.meter || a.items[0]?.key) fails.push(`${n}: Wechsel am ersten Akkord`);
      let cur = a.startMeter;
      if (mstr(cur) !== JSON.stringify(cur)) fails.push(`${n}: Anfangstaktart nicht normalisiert`);
      let t = 0;
      let section = 0;
      for (const it of a.items) {
        if (it.meter) {
          // gleiche Taktart nur als „Taktanfang hier“ (ohne den Wechsel läge der Akkord mitten im Takt)
          if (metersEqual(it.meter, cur) && (t - section) % barBeats(cur) === 0) fails.push(`${n}: redundant`);
          if (mstr(it.meter) !== JSON.stringify(it.meter)) fails.push(`${n}: nicht normalisiert`);
          cur = it.meter;
          section = t;
        }
        t += it.beats;
      }
      // Taktanfänge bleiben beim Aufräumen erhalten
      if (barStarts(items, sm).join() !== barStarts(a.items, a.startMeter).join()) fails.push(`${n}: Taktraster geändert`);
      const before = itemMeters(items, sm);
      const after = itemMeters(a.items, a.startMeter);
      const kb = itemKeys(items, sk);
      const ka = itemKeys(a.items, a.startKey);
      items.forEach((_, i) => {
        if (!metersEqual(before[i], after[i])) fails.push(`${n}: Taktart geändert @${i}`);
        if (!keysEqual(normalizeKey(kb[i]), ka[i])) fails.push(`${n}: Tonart geändert @${i}`);
      });
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 30_000);

  it("Verschieben deutet weder Tonart noch Taktart um (bewegter Akkord behält seine Wechsel bzw. nimmt die am Ziel an)", () => {
    const { rnd, normalized } = fuzz(99);
    const fails: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const { items, startKey, startMeter } = normalized();
      const before = byId(items, startKey, startMeter);
      const from = rnd(items.length);
      const to = rnd(items.length + 1);
      const moved = items[from];
      const r = moveItemChanged(items, startKey, startMeter, moved.id, to);
      const again = normalizeChanges(r.items, r.startKey, r.startMeter);
      if (again.items !== r.items) fails.push(`${n}: nicht bereinigt`);
      const after = byId(r.items, r.startKey, r.startMeter);
      const at = r.items.findIndex((i) => i.id === moved.id);
      for (const [id, b] of before) {
        const a = after.get(id)!;
        if (id === moved.id) {
          // mit eigenem Wechsel: behält ihn; ohne: nimmt Tonart/Taktart am Ziel an (= des Vorgängers bzw. Anfang)
          const prevK = at > 0 ? after.get(r.items[at - 1].id)!.key : r.startKey;
          const prevM = at > 0 ? after.get(r.items[at - 1].id)!.meter : r.startMeter;
          if (moved.meter ? !metersEqual(a.meter, moved.meter) : !metersEqual(a.meter, prevM)) fails.push(`${n}: bewegt Taktart`);
          if (moved.key ? !keysEqual(a.key, moved.key) : !keysEqual(a.key, prevK)) fails.push(`${n}: bewegt Tonart`);
          continue;
        }
        if (!metersEqual(a.meter, b.meter)) fails.push(`${n}: ${from}→${to} Taktart @${id}`);
        if (!keysEqual(a.key, b.key)) fails.push(`${n}: ${from}→${to} Tonart @${id}`);
      }
      for (const f of checkBars(r.items, r.startMeter)) fails.push(`${n}: ${f}`);
      for (const f of checkGrid(items, startMeter, r.items, r.startMeter, Math.max(from, to - 1))) fails.push(`${n}: ${from}→${to} ${f}`);
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 30_000);

  it("Löschen, Bereich löschen und Ersetzen: übrige Akkorde behalten Tonart und Taktart", () => {
    const { rnd, normalized } = fuzz(2024);
    const fails: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const { items, startKey, startMeter } = normalized();
      const before = byId(items, startKey, startMeter);
      const from = rnd(items.length);
      const to = from + rnd(items.length - from);
      const added = Array.from({ length: n % 3 === 2 ? 1 + rnd(4) : 0 }, () => makeChord("D", "m"));
      const raw =
        n % 3 === 0 ? removeItem(items, items[from].id) : replaceItems(items, from, to, added, added.map(() => (1 + rnd(16)) / 2));
      const out = normalizeChanges(raw, startKey, startMeter);
      const after = byId(out.items, out.startKey, out.startMeter);
      for (const [id, a] of after) {
        const b = before.get(id);
        if (!b) continue;
        if (!metersEqual(a.meter, b.meter)) fails.push(`${n}: Taktart @${id}`);
        if (!keysEqual(a.key, b.key)) fails.push(`${n}: Tonart @${id}`);
      }
      for (const f of checkBars(out.items, out.startMeter)) fails.push(`${n}: ${f}`);
      // Taktraster beim Löschen (Akkord bzw. Bereich): Abschnitte dahinter bleiben stehen
      if (n % 3 !== 2) for (const f of checkGrid(items, startMeter, out.items, out.startMeter, n % 3 === 0 ? from : to)) fails.push(`${n}: ${f}`);
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 30_000);
});
