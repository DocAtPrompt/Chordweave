import { Interval } from "tonal";
import { describe, expect, it } from "vitest";
import {
  SCALES, analyze, transpose, buildPalette, chroma, keysEqual, makeChord, normalizeKey, voiceChord, type Chord, type Key,
} from "../theory";
import {
  insertItems, itemKeys, keyAt, keySections, markInsertedKey, moveItem, moveItemKeyed, normalizeKeys, removeItem, replaceItems, sameItems, sameSound, setItemKey,
  transposeItems, transposeSection, type TimelineItem,
} from "./progression";

const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };
const D: Key = { tonic: "D", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };

const ch = (root: string, q: Chord["quality"] = "maj") => makeChord(root, q);

/** Akkorde mit Längen und optionalen Wechseln, z. B. ["C", "F", ["D", G], "G"]. */
function seq(spec: (string | [string, Key])[], beats = 4): TimelineItem[] {
  const items = insertItems([], 0, spec.map((s) => ch(typeof s === "string" ? s : s[0])), spec.map(() => beats));
  return items.map((it, i) => (Array.isArray(spec[i]) ? { ...it, key: (spec[i] as [string, Key])[1] } : it));
}
const roots = (items: TimelineItem[]) => items.map((i) => i.chord!.root);
const keys = (items: TimelineItem[]) => items.map((i) => (i.key ? `${i.key.tonic} ${i.key.scale}` : null));

describe("keyAt / keySections", () => {
  const items = seq(["C", "F", ["D", G], "G", ["A", Am], "E"]);
  it("geltende Tonart je Index", () => {
    expect([0, 1, 2, 3, 4, 5].map((i) => keyAt(items, C, i).tonic)).toEqual(["C", "C", "G", "G", "A", "A"]);
    expect(keyAt(items, C, -1)).toBe(C);
    expect(keyAt(items, C, 99).tonic).toBe("A");
    expect(keyAt([], C, 0)).toBe(C);
  });
  it("geltende Tonart aller Akkorde in einem Durchlauf (gleich keyAt je Index)", () => {
    expect(itemKeys(items, C)).toEqual(items.map((_, i) => keyAt(items, C, i)));
    expect(itemKeys([], C)).toEqual([]);
  });
  it("Abschnitte lückenlos, end exklusiv", () => {
    expect(keySections(items, C)).toEqual([
      { start: 0, end: 2, key: C },
      { start: 2, end: 4, key: G },
      { start: 4, end: 6, key: Am },
    ]);
    expect(keySections([], C)).toEqual([]);
    expect(keySections(seq(["C"]), C)).toEqual([{ start: 0, end: 1, key: C }]);
  });
});

describe("normalizeKeys", () => {
  it("Regel 1: Wechsel auf die ohnehin geltende Tonart entfällt", () => {
    const r = normalizeKeys(seq(["C", ["F", C], ["G", G], ["D", G], ["E", { tonic: "C", scale: "major" }]]), C);
    expect(keys(r.items)).toEqual([null, null, "G major", null, "C major"]);
  });
  it("Regel 2: Wechsel am ersten Akkord wird zur Anfangstonart", () => {
    const r = normalizeKeys(seq([["D", G], "G", ["C", G]]), C);
    expect(r.startKey).toEqual(G);
    expect(keys(r.items)).toEqual([null, null, null]);
  });
  it("Regel 3: Schreibweise ohne Doppelvorzeichen", () => {
    const r = normalizeKeys(seq(["C", ["Eb", { tonic: "D#", scale: "major" }], ["Eb", { tonic: "Eb", scale: "major" }]]), { tonic: "D#", scale: "minor" });
    expect(r.startKey).toEqual({ tonic: "D#", scale: "minor" });
    expect(keys(r.items)).toEqual([null, "Eb major", null]);
    expect(normalizeKeys([], { tonic: "G#", scale: "major" }).startKey).toEqual({ tonic: "Ab", scale: "major" });
  });
  it("C♯-Dur und D♭-Dur gelten als verschieden", () => {
    const r = normalizeKeys(seq(["C#", ["Db", { tonic: "Db", scale: "major" }]]), { tonic: "C#", scale: "major" });
    expect(keys(r.items)).toEqual([null, "Db major"]);
  });
  it("nichts zu tun → dieselben Arrays und Objekte", () => {
    const items = seq(["C", ["D", G], "G"]);
    const r = normalizeKeys(items, C);
    expect(r.items).toBe(items);
    expect(r.startKey).toBe(C);
    const empty: TimelineItem[] = [];
    expect(normalizeKeys(empty, C).items).toBe(empty);
  });
  it("leere Folge behält die Anfangstonart", () => {
    expect(normalizeKeys([], Am).startKey).toBe(Am);
  });
});

describe("sameSound (Klang ohne Tonart)", () => {
  it("Wechsel ändern den Klang nicht; Akkord, Länge, Pattern, Reihenfolge schon", () => {
    const items = seq(["C", "F"]);
    expect(sameSound(items, setItemKey(items, items[1].id, G))).toBe(true);
    expect(sameSound(items, [items[1], items[0]])).toBe(false);
    expect(sameSound(items, [items[0], { ...items[1], beats: 2 }])).toBe(false);
    expect(sameSound(items, [items[0], { ...items[1], patternId: "p" }])).toBe(false);
    expect(sameSound(items, [items[0], { ...items[1], chord: ch("G") }])).toBe(false);
    expect(sameSound(items, items.slice(0, 1))).toBe(false);
  });
});

describe("setItemKey / sameItems", () => {
  it("setzt und entfernt den Wechsel; sameItems vergleicht ihn", () => {
    const items = seq(["C", "F"]);
    const withKey = setItemKey(items, items[1].id, G);
    expect(withKey[1].key).toEqual(G);
    expect(sameItems(items, withKey)).toBe(false);
    expect(sameItems(withKey, setItemKey(withKey, items[1].id, { ...G }))).toBe(true);
    const removed = setItemKey(withKey, items[1].id, undefined);
    expect("key" in removed[1]).toBe(false);
    expect(setItemKey(items, items[1].id, undefined)).toBe(items);
  });
});

describe("Übergabe der Wechsel beim Bearbeiten", () => {
  it("Verschieben: der Wechsel wandert mit", () => {
    const items = seq(["C", ["D", G], "G", "A"]);
    const moved = moveItem(items, items[1].id, 4);
    expect(roots(moved)).toEqual(["C", "G", "A", "D"]);
    expect(keys(moved)).toEqual([null, null, null, "G major"]);
  });
  it("Löschen: der Wechsel geht auf den nächsten Akkord über (sofern ohne eigenen)", () => {
    const items = seq(["C", ["D", G], "G", ["A", Am]]);
    const r = removeItem(items, items[1].id);
    expect(keys(r)).toEqual([null, "G major", "A minor"]);
    const r2 = removeItem(seq(["C", ["D", G], ["A", Am]]), "x");
    expect(keys(r2)).toEqual([null, "G major", "A minor"]);
    const items3 = seq(["C", ["D", G], ["A", Am]]);
    expect(keys(removeItem(items3, items3[1].id))).toEqual([null, "A minor"]);
    const items4 = seq(["C", ["D", G]]);
    expect(keys(removeItem(items4, items4[1].id))).toEqual([null]);
  });
  it("Bereich löschen: der letzte Wechsel im Bereich gilt am Folgeakkord weiter", () => {
    const items = seq(["C", ["D", G], ["E", Am], "F", "G"]);
    const r = replaceItems(items, 1, 3, [], []);
    expect(roots(r)).toEqual(["C", "G"]);
    expect(keys(r)).toEqual([null, "A minor"]);
  });
  it("Bereich ersetzen: Wechsel nach Startzeit auf den neuen Akkord, der sie enthält; der spätere gilt", () => {
    // alte Starts relativ: 0 (C), 4 (D, G-Dur), 8 (E, A-Moll)
    const items = seq(["B", "C", ["D", G], ["E", Am], "F"]);
    const a = replaceItems(items, 1, 3, [ch("A"), ch("B"), ch("C")], [2, 4, 6]);
    // neue Starts: 0–2 A, 2–6 B, 6–12 C → G-Dur (4) auf B, A-Moll (8) auf C
    expect(keys(a)).toEqual([null, null, "G major", "A minor", null]);
    const b = replaceItems(items, 1, 3, [ch("A"), ch("B")], [2, 10]);
    // beide fallen auf B (2–12) → der spätere (A-Moll)
    expect(keys(b)).toEqual([null, null, "A minor", null]);
  });
  it("Bereich ersetzen kürzer: der letzte nicht untergebrachte Wechsel gilt über den Folgeakkord weiter", () => {
    const items = seq(["C", ["D", G], ["E", Am], "F"]);
    const r = replaceItems(items, 0, 2, [ch("A")], [4]);
    expect(roots(r)).toEqual(["A", "F"]);
    expect(keys(r)).toEqual([null, "A minor"]);
    // Folgeakkord mit eigenem Wechsel behält ihn
    const items2 = seq(["C", ["D", G], ["F", D]]);
    expect(keys(replaceItems(items2, 0, 1, [ch("A")], [4]))).toEqual([null, "D major"]);
  });
  it("Patterns werden weiter nach Startzeit übernommen", () => {
    const items = seq(["C", "D"]).map((it, i) => (i === 1 ? { ...it, patternId: "p" } : it));
    expect(replaceItems(items, 0, 1, [ch("A"), ch("B")], [4, 4]).map((i) => i.patternId)).toEqual([undefined, "p"]);
  });
});

describe("transposeSection", () => {
  it("setzt den Wechsel und verschiebt den Abschnitt (Stufen bleiben)", () => {
    const items = seq(["C", "F", "G", ["E", Am], "A"]);
    const r = transposeSection(items, C, 1, D);
    expect(roots(r.items)).toEqual(["C", "G", "A", "E", "A"]);
    expect(keys(r.items)).toEqual([null, "D major", null, "A minor", null]);
    expect(r.startKey).toBe(C);
  });
  it("am ersten Akkord: neue Anfangstonart", () => {
    const items = seq(["C", "F", "G", ["E", Am]]);
    const r = transposeSection(items, C, 0, { tonic: "Bb", scale: "major" });
    expect(roots(r.items)).toEqual(["Bb", "Eb", "F", "E"]);
    expect(r.startKey).toEqual({ tonic: "Bb", scale: "major" });
    // Lage: −2
    expect(voiceChord(r.items[0].chord!)[0]).toBe(voiceChord(items[0].chord!)[0] - 2);
  });
  it("kürzester Weg (C → A: −3)", () => {
    const items = seq(["C"]);
    const r = transposeSection(items, C, 0, { tonic: "A", scale: "major" });
    expect(voiceChord(r.items[0].chord!)[0]).toBe(voiceChord(items[0].chord!)[0] - 3);
  });
});

describe("transposeItems (Auswahl ± Halbtöne): die Auswahl wird ein eigener Abschnitt", () => {
  it("später Abschnitt: Wechsel am ersten gewählten Akkord in die transponierte Tonart, danach Rückkehr", () => {
    const items = seq(["C", "F", "G", "C"]);
    const r = transposeItems(items, C, 1, 2, 2);
    expect(roots(r.items)).toEqual(["C", "G", "A", "C"]);
    expect(keys(r.items)).toEqual([null, "D major", null, "C major"]);
    expect(r.startKey).toBe(C);
    // Stufen bleiben
    expect(r.items.map((it, i) => analyze(it.chord!, keyAt(r.items, r.startKey, i)).roman)).toEqual(["I", "IV", "V", "I"]);
  });
  it("Wechsel in der Auswahl werden mittransponiert, danach gilt die alte Tonart weiter", () => {
    const items = seq(["C", ["D", G], "G", "A", "B"]);
    const r = transposeItems(items, C, 1, 2, 2);
    expect(roots(r.items)).toEqual(["C", "E", "A", "A", "B"]);
    expect(keys(r.items)).toEqual([null, "A major", null, "G major", null]);
    const across = transposeItems(items, C, 0, 2, 2);
    expect(across.startKey).toEqual(D);
    expect(keys(across.items)).toEqual([null, "A major", null, "G major", null]);
  });
  it("Auswahl ab dem ersten Akkord: Anfangstonart transponiert (ganze Folge: nur sie ändert sich, kein Wechsel)", () => {
    const items = seq(["C", "F", "G"]);
    const all = transposeItems(items, C, 0, 2, 2);
    expect(all.startKey).toEqual(D);
    expect(roots(all.items)).toEqual(["D", "G", "A"]);
    expect(keys(all.items)).toEqual([null, null, null]);
    const part = transposeItems(items, C, 0, 1, 2);
    expect(part.startKey).toEqual(D);
    expect(roots(part.items)).toEqual(["D", "G", "G"]);
    expect(keys(part.items)).toEqual([null, null, "C major"]);
  });
  it("Schreibweise in der transponierten Tonart (+1: D♭-Dur)", () => {
    const items = seq(["C", "F", "G"]);
    const all = transposeItems(items, C, 0, 2, 1);
    expect(all.startKey).toEqual({ tonic: "Db", scale: "major" });
    expect(roots(all.items)).toEqual(["Db", "Gb", "Ab"]);
    const one = transposeItems(items, C, 1, 1, 1);
    expect(roots(one.items)).toEqual(["C", "Gb", "G"]);
    expect(keys(one.items)).toEqual([null, "Db major", "C major"]);
  });
  it("transponierter Abschnitt gleich dem vorigen → sein Wechsel entfällt (Aufräumregel)", () => {
    // G-Dur-Abschnitt −7 → C-Dur = Tonart davor
    const items = seq(["C", ["D", G], "G"]);
    const r = transposeItems(items, C, 1, 2, -7);
    expect(roots(r.items)).toEqual(["C", "G", "C"]);
    expect(keys(r.items)).toEqual([null, null, null]);
  });
  it("0 Halbtöne bzw. ungültiger Bereich → unverändert", () => {
    const items = seq(["C", "F"]);
    expect(transposeItems(items, C, 0, 1, 12).items).toBe(items);
    expect(transposeItems(items, C, 1, 0, 2).items).toBe(items);
  });
});

describe("Fuzz: Abschnitt-Transponieren und Aufräumregeln über alle Tonarten × Skalen", () => {
  const TONICS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
  const all = [...new Map(SCALES.flatMap((s) => TONICS.map((t) => normalizeKey({ tonic: t, scale: s.id }))).map((k) => [`${k.tonic}|${k.scale}`, k])).values()];
  const DOUBLE = /##|bb/;

  it("Abschnitt hin und zurück: Tonklassen und Lage wie vorher, Stufen gleich (außer nur mit Doppelvorzeichen schreibbar)", () => {
    const failures: string[] = [];
    let changedRoman = 0;
    let total = 0;
    for (const key of all) {
      const chords = buildPalette(key, true).flatMap((r) => r.entries.map((e) => e.chord)).slice(0, 12);
      const items = insertItems([], 0, chords, chords.map(() => 4));
      for (const tonic of ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]) {
        const target = normalizeKey({ tonic, scale: key.scale });
        if (keysEqual(target, key)) continue;
        const there = transposeSection(items, key, 0, target);
        const back = transposeSection(there.items, there.startKey, 0, key);
        const id = `${key.tonic} ${key.scale} → ${target.tonic}`;
        there.items.forEach((it, i) => {
          total++;
          if (DOUBLE.test(it.chord!.root)) failures.push(`${id}: ${it.chord!.root}`);
          if (analyze(it.chord!, there.startKey).roman !== analyze(items[i].chord!, key).roman) changedRoman++;
          if (voiceChord(back.items[i].chord!).join() !== voiceChord(items[i].chord!).join()) failures.push(`${id}: zurück ${items[i].chord!.root}`);
        });
        if (chroma(back.startKey.tonic) !== chroma(key.tonic) || back.startKey.scale !== key.scale) failures.push(`${id}: Tonart zurück`);
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
    expect(changedRoman / total).toBeLessThan(0.01);
  }, 30_000);

  // Ausnahme wie beim Stufen-Fuzz der Theorie: Stufen, die in der Zwischentonart nur mit Doppelvorzeichen schreibbar
  // wären (♭III in D♭-Dur → G♭-Dur = B𝄫), werden enharmonisch geschrieben und kommen so zurück (F♭ → A → E).
  it("ganze Folge hin und zurück transponiert: gleiche Grundton-Namen (Dur und Moll, alle Palettenakkorde)", () => {
    const failures: string[] = [];
    let unwritable = 0;
    let total = 0;
    for (const key of all.filter((k) => k.scale === "major" || k.scale === "minor")) {
      // ohne Palettenakkorde mit Doppelvorzeichen (Transponieren schreibt keine)
      const chords = buildPalette(key, true).flatMap((r) => r.entries.map((e) => e.chord)).filter((c) => !DOUBLE.test(c.root));
      const items = insertItems([], 0, chords, chords.map(() => 1));
      for (let s = 1; s <= 11; s++) {
        const there = transposeItems(items, key, 0, items.length - 1, s);
        const back = transposeItems(there.items, there.startKey, 0, items.length - 1, -s);
        if (!keysEqual(back.startKey, key)) continue;
        back.items.forEach((it, i) => {
          total++;
          if (it.chord!.root === items[i].chord!.root) return;
          if (DOUBLE.test(transpose(there.startKey.tonic, Interval.distance(key.tonic, items[i].chord!.root)))) unwritable++;
          else failures.push(`${key.tonic} ${key.scale} ±${s}: ${items[i].chord!.root}${items[i].chord!.quality} → ${there.items[i].chord!.root} → ${it.chord!.root}`);
        });
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
    // gemessen: 34 von 6 725
    expect(unwritable / total).toBeLessThan(0.01);
  }, 30_000);

  it("Aufräumregeln sind idempotent", () => {
    const pick = (i: number) => all[(i * 7919) % all.length];
    for (let n = 0; n < 300; n++) {
      const spec = Array.from({ length: 6 }, (_, i) => ((n + i) % 3 === 0 ? (["C", pick(n * 6 + i)] as [string, Key]) : "C"));
      const once = normalizeKeys(seq(spec), pick(n));
      const twice = normalizeKeys(once.items, once.startKey);
      expect(twice.items).toBe(once.items);
      expect(twice.startKey).toBe(once.startKey);
    }
  });
});

describe("moveItemKeyed: Verschieben deutet die übrigen Akkorde nicht um", () => {
  const ks = (r: { items: TimelineItem[] }) => keys(r.items);

  it("Wechselakkord nach hinten: Quelle wie Löschen, Ziel mit Rückkehr-Wechsel", () => {
    // C F | D(G) G A | E(Am) B
    const items = seq(["C", "F", ["D", G], "G", "A", ["E", Am], "B"]);
    const r = moveItemKeyed(items, C, items[2].id, 7);
    expect(roots(r.items)).toEqual(["C", "F", "G", "A", "E", "B", "D"]);
    expect(ks(r)).toEqual([null, null, "G major", null, "A minor", null, "G major"]);
    const r2 = moveItemKeyed(items, C, items[2].id, 6);
    expect(roots(r2.items)).toEqual(["C", "F", "G", "A", "E", "D", "B"]);
    expect(ks(r2)).toEqual([null, null, "G major", null, "A minor", "G major", "A minor"]);
  });

  it("an Position 0: wird Anfangstonart, der bisher erste Akkord wechselt in die alte Anfangstonart", () => {
    const items = seq(["C", "F", ["D", G], "G"]);
    const r = moveItemKeyed(items, C, items[2].id, 0);
    expect(r.startKey).toEqual(G);
    expect(roots(r.items)).toEqual(["D", "C", "F", "G"]);
    expect(ks(r)).toEqual([null, "C major", null, "G major"]);
  });

  it("Akkord ohne Wechsel nimmt die Tonart am Ziel an", () => {
    const items = seq(["C", "F", ["D", G], "G"]);
    const r = moveItemKeyed(items, C, items[1].id, 4);
    expect(roots(r.items)).toEqual(["C", "D", "G", "F"]);
    expect(ks(r)).toEqual([null, "G major", null, null]);
    expect(keyAt(r.items, r.startKey, 3)).toEqual(G);
  });

  it("an dieselbe Stelle: unverändert", () => {
    const items = seq(["C", ["D", G], "G"]);
    const r = moveItemKeyed(items, C, items[1].id, 1);
    expect(sameItems(r.items, items)).toBe(true);
    expect(moveItemKeyed(items, C, "x", 0).items).toBe(items);
  });

  it("Fuzz: übrige Akkorde behalten ihre Tonart, der bewegte Wechselakkord seine Wechsel-Tonart", () => {
    const pool: Key[] = [C, G, D, Am, { tonic: "Eb", scale: "major" }, { tonic: "F#", scale: "dorian" }];
    let seed = 12345;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let n = 0; n < 2000; n++) {
      const len = 1 + rnd(8);
      const spec = Array.from({ length: len }, () => (rnd(3) === 0 ? (["C", pool[rnd(pool.length)]] as [string, Key]) : "C"));
      const start = normalizeKeys(seq(spec), pool[rnd(pool.length)]);
      const items = start.items;
      const from = rnd(len);
      const moved = items[from];
      const movedKey = keyAt(items, start.startKey, from);
      const before = new Map(items.map((it, i) => [it.id, keyAt(items, start.startKey, i)]));
      const r = moveItemKeyed(items, start.startKey, moved.id, rnd(len + 1));
      const again = normalizeKeys(r.items, r.startKey);
      expect(again.items).toBe(r.items);
      r.items.forEach((it, i) => {
        const now = keyAt(r.items, r.startKey, i);
        if (it.id !== moved.id) expect(keysEqual(now, before.get(it.id)!), `${n}: ${it.id}`).toBe(true);
        else if (moved.key) expect(keysEqual(now, movedKey), `${n}: bewegt`).toBe(true);
      });
    }
  });
});

describe("markInsertedKey", () => {
  it("Wechsel am ersten eingefügten Akkord, Rückkehr am Folgeakkord ohne eigenen Wechsel", () => {
    const items = seq(["C", "F", "D", "G", "E"]);
    expect(keys(markInsertedKey(items, 2, 2, G, C))).toEqual([null, null, "G major", null, "C major"]);
    // Folgeakkord mit eigenem Wechsel bleibt; am Ende kein Rückkehr-Wechsel
    expect(keys(markInsertedKey(seq(["C", "F", "D", ["G", Am]]), 1, 2, G, C))).toEqual([null, "G major", null, "A minor"]);
    expect(keys(markInsertedKey(items, 3, 2, G, C))).toEqual([null, null, null, "G major", null]);
  });
  it("gleiche Tonart: Wechsel entfallen nach den Aufräumregeln", () => {
    const items = markInsertedKey(seq(["C", "F", "D", "G"]), 1, 2, C, C);
    expect(keys(normalizeKeys(items, C).items)).toEqual([null, null, null, null]);
  });
});
