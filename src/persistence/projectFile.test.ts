import { describe, expect, it } from "vitest";
import { expandVoiceGrid } from "../pattern/model";
import { presetCopy } from "../pattern/presets";
import { makeChord } from "../theory";
import { MAX_PATTERN_NAME } from "../pattern/model";
import {
  MAX_GRIPS_PER_INSTRUMENT, MAX_PROJECT_NAME, PROJECT_VERSION, parseProject, serializeProject, type ProjectData,
} from "./projectFile";

function sample(): ProjectData {
  const hold = presetCopy("hold");
  const bossa = expandVoiceGrid(presetCopy("bossa"));
  return {
    version: PROJECT_VERSION,
    name: "Test",
    key: { tonic: "Eb", scale: "dorian" },
    sevenths: true,
    bpm: 96,
    meter: { num: 4, den: 4 },
    loop: { enabled: true, start: 0, end: 8 },
    voiceLeading: "jazzPop", autoRevoice: false,
    items: [
      { id: "a", chord: makeChord("Eb", "m7", { extensions: ["9"], split: true }), beats: 4 },
      { id: "b", chord: makeChord("Ab", "7", { bass: "C", customNotes: [48, 60], split: true }), beats: 4, patternId: bossa.id },
    ],
    patterns: [hold, bossa],
    defaultPatternId: hold.id,
    soundId: "piano",
    melodySoundId: "lead", melodyVolume: 0.5, melodyMuted: false, chordsMuted: false, melodyAsTop: false,
    seed: 42,
  };
}

/**
 * Rohdaten einer älteren Version: v1/v2 `beatsPerBar` statt `meter`; v1–v3 `autoVoiceLead` statt der Felder der
 * Stimmführung (an den Akkorden keine).
 */
function legacy(raw: any, version: 1 | 2 | 3): any {
  const { meter, voiceLeading, autoRevoice: _a, legacyVoicing: _l, rejectedBass: _r, ...rest } = raw;
  const items = raw.items.map((it: any) => {
    const { rotation: _ro, upper: _u, bassOctave: _b, top: _t, pinned: _p, ...chord } = it.chord;
    return { ...it, chord };
  });
  const old = { ...rest, items, version, autoVoiceLead: voiceLeading !== "off" };
  return version === 3 ? { ...old, meter } : { ...old, beatsPerBar: 4 };
}

/** Erwartetes Ergebnis einer alten Datei: alte Darstellung (ohne `split`), Kennzeichen gesetzt. */
function asLegacy(data: ProjectData): ProjectData {
  return {
    ...data,
    legacyVoicing: true,
    items: data.items.map((it) => {
      const { split: _s, ...chord } = it.chord!;
      return { ...it, chord };
    }),
  };
}

const mutate = (f: (d: any) => void) => {
  const d = JSON.parse(serializeProject(sample()));
  f(d);
  return parseProject(JSON.stringify(d));
};

describe("Projektdatei", () => {
  it("übersteht einen Roundtrip", () => {
    const data = sample();
    expect(parseProject(serializeProject(data))).toEqual({ ok: true, data });
  });
  it("lehnt kein JSON ab", () => {
    expect(parseProject("{kaputt")).toEqual({ ok: false, error: { code: "invalid", detail: null } });
  });
  it("meldet neuere Versionen", () => {
    expect(mutate((d) => (d.version = 6))).toEqual({ ok: false, error: { code: "newerVersion" } });
  });
  it("benennt ungültige Felder", () => {
    const cases: [(d: any) => void, string][] = [
      [(d) => (d.version = 0), "version"],
      [(d) => (d.bpm = 500), "bpm"],
      [(d) => (d.key.scale = "blues"), "key.scale"],
      [(d) => (d.key.tonic = "H"), "key.tonic"],
      [(d) => (d.items[0].chord.quality = "maj9"), "items[0].chord.quality"],
      [(d) => (d.items[0].chord.extensions = ["9", "9"]), "items[0].chord.extensions"],
      [(d) => (d.items[1].chord.customNotes = [200]), "items[1].chord.customNotes[0]"],
      [(d) => (d.items[1].patternId = "fehlt"), "items[1].patternId"],
      [(d) => (d.items[1].id = "a"), "items"],
      [(d) => (d.patterns[0].steps = d.patterns[0].steps.slice(1)), "patterns[0].steps"],
      [(d) => (d.patterns[1].voiceGrid.voices = [[]]), "patterns[1].voiceGrid.voices"],
      [(d) => (d.patterns[0].mode = "wild"), "patterns[0].mode"],
      [(d) => (d.defaultPatternId = "x"), "defaultPatternId"],
      [(d) => (d.meter.num = 8), "meter.num"],
    ];
    for (const [f, path] of cases) {
      const r = mutate(f);
      expect(r.ok, path).toBe(false);
      if (!r.ok) expect(r.error.code === "invalid" ? r.error.detail?.path : null, path).toContain(path);
    }
  });
  it("liefert Prüffehler als Code mit Parametern", () => {
    expect(mutate((d) => (d.patterns[0].steps = d.patterns[0].steps.slice(1)))).toEqual({
      ok: false,
      error: { code: "invalid", detail: { path: "patterns[0].steps", issue: { code: "expectedSteps", n: 16 } } },
    });
    expect(mutate((d) => (d.bpm = 500))).toEqual({
      ok: false,
      error: { code: "invalid", detail: { path: "bpm", issue: { code: "notNumberBetween", min: 40, max: 240 } } },
    });
    expect(mutate((d) => (d.version = 0))).toMatchObject({ error: { detail: { path: "version", issue: { code: "unknownVersion" } } } });
    expect(parseProject("[]")).toEqual({ ok: false, error: { code: "invalid", detail: { path: "", issue: { code: "notObject" } } } });
  });
  it("übernimmt nur bekannte Felder", () => {
    const r = mutate((d) => (d.fremd = 1));
    expect(r.ok && "fremd" in r.data).toBe(false);
  });
  it("kürzt zu lange Namen statt die Datei abzulehnen", () => {
    const r = mutate((d) => {
      d.name = "n".repeat(1000);
      d.patterns[0].name = "p".repeat(1000);
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.name).toHaveLength(MAX_PROJECT_NAME);
      expect(r.data.patterns[0].name).toHaveLength(MAX_PATTERN_NAME);
    }
    expect(mutate((d) => (d.name = 5)).ok).toBe(false);
  });
});

describe("Projektdatei – gemerkte Griffe", () => {
  const withGrips = (grips: unknown) => mutate((d) => (d.grips = grips));
  const detail = (r: ReturnType<typeof parseProject>) => (!r.ok && r.error.code === "invalid" ? r.error.detail : null);

  it("alte Dateien ohne grips laden unverändert (Feld fehlt)", () => {
    const r = parseProject(serializeProject(sample()));
    expect(r.ok && "grips" in r.data).toBe(false);
  });

  it("übersteht einen Roundtrip mit Griffen für Gitarre und Ukulele", () => {
    const data: ProjectData = { ...sample(), grips: { guitar: { "C|maj||": "x35553", "C|7|9,13|": "x-10-12-12-11-x" }, ukulele: { "A|m||": "2003" } } };
    expect(parseProject(serializeProject(data))).toEqual({ ok: true, data });
  });

  it("leere Instrumente bzw. leeres grips entfallen", () => {
    const r = withGrips({ guitar: {}, ukulele: {} });
    expect(r.ok && r.data.grips).toBe(undefined);
    const r2 = withGrips({ guitar: { "C|maj||": "x32010" }, ukulele: {} });
    expect(r2.ok && r2.data.grips).toEqual({ guitar: { "C|maj||": "x32010" } });
  });

  it("unbekannte Instrumente werden ignoriert", () => {
    const r = withGrips({ banjo: { a: "1" }, guitar: { "C|maj||": "x32010" } });
    expect(r.ok && r.data.grips).toEqual({ guitar: { "C|maj||": "x32010" } });
  });

  it("inhaltlich unpassende, aber gültige Griffe bleiben (die Anzeige ignoriert sie)", () => {
    const r = withGrips({ guitar: { "C|maj||": "022000" } });
    expect(r.ok && r.data.grips).toEqual({ guitar: { "C|maj||": "022000" } });
  });

  it("nur kaputte Grundstruktur → Prüffehler mit Pfad", () => {
    expect(detail(withGrips([]))).toEqual({ path: "grips", issue: { code: "notObject" } });
    expect(detail(withGrips("x"))).toEqual({ path: "grips", issue: { code: "notObject" } });
    expect(detail(withGrips({ guitar: "x32010" }))).toEqual({ path: "grips.guitar", issue: { code: "notObject" } });
    expect(detail(withGrips({ ukulele: [] }))).toEqual({ path: "grips.ukulele", issue: { code: "notObject" } });
  });

  it("ungültige Einträge werden still verworfen, gültige bleiben", () => {
    const r = withGrips({
      guitar: {
        "C|maj||": "x32010",
        "D|maj||": 5, // kein Text
        "E|maj||": "x-3-2-0-1-0-0-0-0", // zu lang
        "F|maj||": "x3201", // falsche Saitenzahl
        "G|maj||": "x3201y", // falsches Zeichen
        "A|maj||": "0-0-0-16-0-0", // Bund > 15
        "B|maj||": "x-1-5-9-x-x", // unspielbar
        [`${"x".repeat(65)}|maj||`]: "x32010", // Schlüssel zu lang
        k: "x32010", // kein Akkordschlüssel
        "__proto__": "x32010", // kein Akkordschlüssel (verändert auch nicht die Erbkette des Objekts)
      },
      ukulele: { "C|maj||": "x32010" }, // Gitarrengriff auf der Ukulele
    });
    expect(r.ok && r.data.grips).toEqual({ guitar: { "C|maj||": "x32010" } });
  });

  it("Griff-Texte werden auf die Normalform von gripId gebracht", () => {
    const r = withGrips({ guitar: { "C|maj||": "x-3-2-0-1-0", "C|7|9,13|": "x-10-12-12-11-x" }, ukulele: { "A|m||": "2-0-0-0" } });
    expect(r.ok && r.data.grips).toEqual({ guitar: { "C|maj||": "x32010", "C|7|9,13|": "x-10-12-12-11-x" }, ukulele: { "A|m||": "2000" } });
  });

  it("höchstens 512 Einträge je Instrument (weitere werden verworfen)", () => {
    const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`C|maj|${i}|`, "x32010"]));
    const r = withGrips({ guitar: many(MAX_GRIPS_PER_INSTRUMENT + 3) });
    expect(r.ok && Object.keys(r.data.grips!.guitar!)).toEqual(Object.keys(many(MAX_GRIPS_PER_INSTRUMENT)));
  });

  it("Schlüssel __proto__ ändert die Erbkette des Objekts nicht und wird kein Eintrag", () => {
    const r = parseProject(serializeProject(sample()).replace(/}\s*$/, ', "grips": { "guitar": { "__proto__": "x32010", "C|maj||": "x35553" } } }'));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Object.getPrototypeOf(r.data.grips!.guitar)).toBe(Object.prototype);
      expect(Object.keys(r.data.grips!.guitar!)).toEqual(["C|maj||"]);
    }
  });
});

describe("Projektdatei v2 – Tonartwechsel", () => {
  const G = { tonic: "G", scale: "major" };
  const detail = (r: ReturnType<typeof parseProject>) => (!r.ok && r.error.code === "invalid" ? r.error.detail : null);


  it("übersteht einen Roundtrip mit Wechseln", () => {
    const data = sample();
    data.items[1] = { ...data.items[1], key: G };
    expect(parseProject(serializeProject(data))).toEqual({ ok: true, data });
  });

  it("schreibt die Felder eines Akkords in fester Reihenfolge (Vergleich „ungesichert“ per Text)", () => {
    const data = sample();
    const { id, chord, beats, patternId } = data.items[1];
    const scrambled = { ...data, items: [data.items[0], { key: { scale: "major", tonic: "G" }, patternId, beats, chord, id } as never] };
    const ordered = { ...data, items: [data.items[0], { id, chord, beats, patternId, key: G }] };
    const text = serializeProject(scrambled);
    expect(text).toBe(serializeProject(ordered));
    expect(Object.keys(JSON.parse(text).items[1])).toEqual(["id", "chord", "beats", "patternId", "key"]);
    expect(Object.keys(JSON.parse(text).items[1].key)).toEqual(["tonic", "scale"]);
    expect(Object.keys(JSON.parse(text).items[0])).toEqual(["id", "chord", "beats"]);
  });

  it("liest v1 unverändert (Wechsel-Felder aus v1 werden nicht gelesen)", () => {
    const data = sample();
    const raw = legacy(JSON.parse(serializeProject(data)), 1);
    raw.items[1].key = G;
    const r = parseProject(JSON.stringify(raw));
    expect(r).toEqual({ ok: true, data: asLegacy(data) });
    expect(r.ok && r.data.items.some((i) => "key" in i)).toBe(false);
  });

  it("Prüffehler mit Pfad", () => {
    expect(detail(mutate((d) => (d.items[1].key = "G")))).toEqual({ path: "items[1].key", issue: { code: "notObject" } });
    expect(detail(mutate((d) => (d.items[1].key = { tonic: "H", scale: "major" })))).toEqual({ path: "items[1].key.tonic", issue: { code: "notNote" } });
    expect(detail(mutate((d) => (d.items[1].key = { tonic: "G", scale: "blues" })))).toEqual({ path: "items[1].key.scale", issue: { code: "unknownValue" } });
  });

  it("Tonika kanonisch (Anfangstonart und Wechsel), sonst Prüffehler", () => {
    const r = mutate((d) => {
      d.key = { tonic: "c", scale: "major" };
      d.items[1].key = { tonic: "Fbb", scale: "major" };
    });
    expect(r.ok && r.data.key).toEqual({ tonic: "C", scale: "major" });
    expect(r.ok && r.data.items[1].key).toEqual({ tonic: "Eb", scale: "major" });
    const r2 = mutate((d) => (d.items[1].key = { tonic: "B##", scale: "minor" }));
    expect(r2.ok && r2.data.items[1].key).toEqual({ tonic: "C#", scale: "minor" });
    expect(detail(mutate((d) => (d.key = { tonic: "C4", scale: "major" })))).toEqual({ path: "key.tonic", issue: { code: "notNote" } });
    expect(detail(mutate((d) => (d.items[1].key = { tonic: "C###", scale: "major" })))).toEqual({ path: "items[1].key.tonic", issue: { code: "notNote" } });
  });

  it("bereinigt beim Laden (redundant, am ersten Akkord, Schreibweise)", () => {
    const r = mutate((d) => {
      d.items[0].key = { tonic: "D#", scale: "major" };
      d.items[1].key = { tonic: "Eb", scale: "major" };
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.key).toEqual({ tonic: "Eb", scale: "major" });
      expect(r.data.items.map((i) => i.key)).toEqual([undefined, undefined]);
      expect(r.data.items.some((i) => "key" in i)).toBe(false);
    }
    const r2 = mutate((d) => (d.items[1].key = { tonic: "A#", scale: "major" }));
    expect(r2.ok && r2.data.items[1].key).toEqual({ tonic: "Bb", scale: "major" });
  });
});

describe("Projektdatei v3 – Taktarten", () => {
  const G = { tonic: "G", scale: "major" };
  const M34 = { num: 3, den: 4 } as const;
  const M78b = { num: 7, den: 8, groups: [3, 2, 2] };
  const detail = (r: ReturnType<typeof parseProject>) => (!r.ok && r.error.code === "invalid" ? r.error.detail : null);
  const raw = () => JSON.parse(serializeProject(sample()));

  it("schreibt Version 5 mit meter statt beatsPerBar", () => {
    expect(PROJECT_VERSION).toBe(5);
    const r = raw();
    expect(r.version).toBe(5);
    expect(r.meter).toEqual({ num: 4, den: 4 });
    expect("beatsPerBar" in r).toBe(false);
  });

  it("übersteht einen Roundtrip mit Anfangstaktart, Taktartwechseln und halben Längen", () => {
    const data = sample();
    data.meter = { num: 6, den: 8 };
    data.items[0] = { ...data.items[0], beats: 1.5 };
    data.items[1] = { ...data.items[1], beats: 3.5, key: G as never, meter: M78b as never };
    data.loop = { enabled: true, start: 1.5, end: 5 };
    expect(parseProject(serializeProject(data))).toEqual({ ok: true, data });
  });

  it("feste Feldreihenfolge je Akkord: id, chord, beats, patternId?, key?, meter?; meter: num, den, groups?", () => {
    const data = sample();
    const { id, chord, beats, patternId } = data.items[1];
    const scrambled = { ...data, items: [data.items[0], { meter: { groups: [3, 2, 2], den: 8, num: 7 }, key: { scale: "major", tonic: "G" }, patternId, beats, chord, id } as never] };
    const text = serializeProject(scrambled);
    expect(Object.keys(JSON.parse(text).items[1])).toEqual(["id", "chord", "beats", "patternId", "key", "meter"]);
    expect(Object.keys(JSON.parse(text).items[1].meter)).toEqual(["num", "den", "groups"]);
    expect(Object.keys(JSON.parse(text).meter)).toEqual(["num", "den"]);
    const onlyMeter = serializeProject({ ...data, items: [{ meter: { den: 4, num: 3 }, beats, chord, id } as never] });
    expect(Object.keys(JSON.parse(onlyMeter).items[0])).toEqual(["id", "chord", "beats", "meter"]);
  });

  it("liest v2: beatsPerBar 4 → 4/4, Tonartwechsel ja, Taktartwechsel nicht", () => {
    const data = sample();
    data.items[1] = { ...data.items[1], key: G as never };
    const old = legacy(JSON.parse(serializeProject(data)), 2);
    old.items[1].meter = M34;
    const r = parseProject(JSON.stringify(old));
    expect(r).toEqual({ ok: true, data: asLegacy(data) });
    expect(r.ok && r.data.version).toBe(5);
    expect(detail(parseProject(JSON.stringify({ ...old, beatsPerBar: 3 })))).toEqual({
      path: "beatsPerBar", issue: { code: "notNumberBetween", min: 4, max: 4 },
    });
    expect(detail(parseProject(JSON.stringify({ ...old, beatsPerBar: undefined })))).toMatchObject({ path: "beatsPerBar" });
  });

  it("v1/v2/v3 → v4 → v4: gleicher Stand", () => {
    for (const v of [1, 2, 3] as const) {
      const r1 = parseProject(JSON.stringify(legacy(raw(), v)));
      expect(r1.ok).toBe(true);
      if (!r1.ok) continue;
      expect(parseProject(serializeProject(r1.data))).toEqual(r1);
    }
  });

  it("Prüffehler mit Pfad für die Anfangstaktart", () => {
    const cases: [(d: any) => void, unknown][] = [
      [(d) => delete d.meter, { path: "meter", issue: { code: "notObject" } }],
      [(d) => (d.meter = "4/4"), { path: "meter", issue: { code: "notObject" } }],
      [(d) => (d.meter.den = 2), { path: "meter.den", issue: { code: "onlyValues", values: [4, 8] } }],
      [(d) => (d.meter.num = 8), { path: "meter.num", issue: { code: "onlyValues", values: [2, 3, 4, 5, 6, 7] } }],
      [(d) => (d.meter = { num: 4, den: 8 }), { path: "meter.num", issue: { code: "onlyValues", values: [5, 6, 7, 9, 12] } }],
    ];
    for (const [f, d] of cases) expect(detail(mutate(f))).toEqual(d);
  });

  it("Prüffehler mit Pfad für Taktartwechsel", () => {
    expect(detail(mutate((d) => (d.items[1].meter = 7)))).toEqual({ path: "items[1].meter", issue: { code: "notObject" } });
    expect(detail(mutate((d) => (d.items[1].meter = { num: 11, den: 8 })))).toMatchObject({ path: "items[1].meter.num" });
  });

  it("Längen und Loop in ½-Schritten", () => {
    expect(mutate((d) => (d.items[0].beats = 0.5)).ok).toBe(true);
    expect(detail(mutate((d) => (d.items[0].beats = 2.25)))).toEqual({
      path: "items[0].beats", issue: { code: "notHalfBetween", min: 0.5, max: 64 },
    });
    expect(detail(mutate((d) => (d.items[0].beats = 0)))).toMatchObject({ path: "items[0].beats" });
    expect(detail(mutate((d) => (d.items[0].beats = 64.5)))).toMatchObject({ path: "items[0].beats" });
    expect(mutate((d) => (d.loop.end = 7.5)).ok).toBe(true);
    expect(detail(mutate((d) => (d.loop.start = 0.25)))).toEqual({
      path: "loop.start", issue: { code: "notHalfBetween", min: 0, max: 512 * 64 },
    });
  });

  it("ungültige Gruppierung → Vorgabe (kein Fehler); Bereinigung beim Laden", () => {
    const r = mutate((d) => {
      d.meter = { num: 7, den: 8, groups: [4, 3] };
      d.items[0].meter = { num: 3, den: 4 };
      d.items[0].beats = 3; // b auf einem Taktanfang: sein Wechsel auf die geltende Taktart entfällt
      d.items[1].meter = { num: 3, den: 4, groups: [3] };
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.meter).toEqual(M34);
    expect(r.data.items.some((i) => "meter" in i)).toBe(false);
    const r2 = mutate((d) => (d.items[1].meter = { num: 6, den: 8, groups: [2, 2, 2] }));
    expect(r2.ok && r2.data.items[1].meter).toEqual({ num: 6, den: 8 });
    const r3 = mutate((d) => (d.meter = { num: 5, den: 8, groups: [3, 2] }));
    expect(r3.ok && r3.data.meter).toEqual({ num: 5, den: 8 });
    // mitten im Takt bleibt der Wechsel auf die geltende Taktart als „Taktanfang hier“
    const r4 = mutate((d) => {
      d.meter = { num: 3, den: 4 };
      d.items[1].meter = { num: 3, den: 4 };
    });
    expect(r4.ok && r4.data.items[1].meter).toEqual({ num: 3, den: 4 });
  });

  it("jede ungültige Gruppierung (auch der Form nach) → Vorgabe, nur die Taktart selbst ist ein Prüffehler", () => {
    const bad: unknown[] = ["2+2+3", [0, 7], [2.5], ["x"], [2, "x", 3], [2, 0, 5], Array(13).fill(1), null, {}, 7, [-1, 8]];
    for (const groups of bad) {
      const r = mutate((d) => {
        d.meter = { num: 7, den: 8, groups };
        d.items[1].meter = { num: 5, den: 8, groups };
        d.patterns.push({ ...JSON.parse(JSON.stringify(presetCopy("groups78"))), meter: { num: 7, den: 8, groups } });
      });
      expect(r.ok, JSON.stringify(groups)).toBe(true);
      if (!r.ok) continue;
      expect(r.data.meter).toEqual({ num: 7, den: 8 });
      expect(r.data.items[1].meter).toEqual({ num: 5, den: 8 });
      expect(r.data.patterns.at(-1)!.meter).toEqual({ num: 7, den: 8 });
    }
    // Gültige Gruppierung bleibt; x/4 mit Gruppierung → ohne.
    const ok = mutate((d) => (d.meter = { num: 3, den: 4, groups: ["x"] }));
    expect(ok.ok && ok.data.meter).toEqual({ num: 3, den: 4 });
    expect(detail(mutate((d) => (d.items[1].meter = { num: 11, den: 8, groups: [0] })))).toMatchObject({ path: "items[1].meter.num" });
  });
});

describe("Pattern-Taktart", () => {
  it("Pattern ohne Taktart (alte Daten) → 4/4", () => {
    const r = mutate((d) => {
      delete d.patterns[0].meter;
      delete d.patterns[1].meter;
    });
    expect(r.ok && r.data.patterns.map((p) => p.meter)).toEqual([{ num: 4, den: 4 }, { num: 4, den: 4 }]);
    const v2 = parseProject(JSON.stringify(legacy(JSON.parse(serializeProject(sample())), 2)));
    expect(v2.ok).toBe(true);
  });
  it("Taktart-Patterns überstehen den Roundtrip; Schrittzahl = Takte × Schritte je Takt der Pattern-Taktart", () => {
    const data = sample();
    data.patterns.push(presetCopy("groups78"), expandVoiceGrid(presetCopy("ballad68")), presetCopy("waltz34"));
    expect(parseProject(serializeProject(data))).toEqual({ ok: true, data });
    const r = mutate((d) => (d.patterns[0].meter = { num: 3, den: 4 }));
    expect(r).toMatchObject({ ok: false, error: { code: "invalid", detail: { path: "patterns[0].steps" } } });
    const short = mutate((d) => {
      d.patterns[0].meter = { num: 3, den: 4 };
      d.patterns[0].steps = d.patterns[0].steps.slice(0, 11);
    });
    expect(short).toEqual({
      ok: false,
      error: { code: "invalid", detail: { path: "patterns[0].steps", issue: { code: "expectedSteps", n: 12 } } },
    });
  });
  it("ungültige Pattern-Taktart → Prüffehler mit Pfad; Gruppierung normalisiert", () => {
    expect(mutate((d) => (d.patterns[0].meter = { num: 8, den: 4 }))).toMatchObject({
      ok: false, error: { detail: { path: "patterns[0].meter.num" } },
    });
    expect(mutate((d) => (d.patterns[1].meter = "4/4"))).toMatchObject({ ok: false, error: { detail: { path: "patterns[1].meter" } } });
    const r = mutate((d) => {
      d.patterns[0].meter = { num: 7, den: 8, groups: [2, 2, 3] };
      d.patterns[0].steps = d.patterns[0].steps.slice(0, 14);
    });
    expect(r.ok && r.data.patterns[0].meter).toEqual({ num: 7, den: 8 });
  });
});
