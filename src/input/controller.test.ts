import { describe, expect, it } from "vitest";
import { isRealtime, parseMessage } from "../midi/messages";
import { chordSymbol, chroma, makeChord, normalizeKey, voiceChord, type Chord, type Key } from "../theory";
import {
  ControllerResolver, chordTarget, emptyControllerMap, exportControllerMap, fifthKey, findSlot, migrateLearned,
  normalizePortName, padsForChord, parseControllerMap, portConnected, portMatches, resolveTarget, scaleKnob,
  setFieldTarget, setKnobTarget, setSource, setZone, toggleTargetKind, unknownPorts, zoneChord,
  type ControllerEvent, type ControllerMap, type ControllerMessage, type LearnedSource, type ResolveContext,
} from "./controller";

const C: Key = { tonic: "C", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };
const ctx = (key: Key = C, sevenths = false, patternCount = 3): ResolveContext => ({ key, sevenths, patternCount });

// Typprüfung: Nachrichten aus midi/messages.ts passen strukturell zu ControllerMessage
const msg = (bytes: number[]): ControllerMessage => {
  const m = parseMessage(bytes);
  if (!m) throw new Error("ungültige Nachricht");
  const c: ControllerMessage = m;
  return c;
};
const src = (number: number, type: LearnedSource["type"] = "note", channel = 10, port = "mpk"): LearnedSource => ({ port, channel, type, number });
const sym = (c: Chord | null) => (c ? chordSymbol(c) : null);
const zoneSymbols = (key: Key, sevenths: boolean) => Array.from({ length: 12 }, (_, i) => sym(zoneChord(i, key, sevenths)));
const chordOf = (e: ControllerEvent) => (e.kind === "chordOn" ? chordSymbol(e.chord) : `(${e.kind})`);

describe("Akkord-Zone", () => {
  it("belegt in C-Dur weiße Tasten mit Stufen, schwarze mit Zwischendominanten und ♭VII", () => {
    expect(zoneSymbols(C, false)).toEqual(["C", "A7", "Dm", "B7", "Em", "F", "D7", "G", "E7", "Am", "B♭", "B°"]);
  });
  it("spielt mit Vierklängen Septakkorde (♭VII als Dominantseptakkord)", () => {
    expect(zoneSymbols(C, true)).toEqual(["Cmaj7", "A7", "Dm7", "B7", "Em7", "Fmaj7", "D7", "G7", "E7", "Am7", "B♭7", "Bm7♭5"]);
  });
  it("belegt in a-Moll die schwarzen Tasten mit V7/iv, V7/V, V7/VI, V7 und ii°", () => {
    expect(zoneSymbols(Am, false)).toEqual(["Am", "A7", "B°", "B7", "C", "Dm", "C7", "Em", "E7", "F", "B°", "G"]);
    expect(zoneSymbols(Am, true)[10]).toBe("Bm7♭5");
  });
  it("nimmt in Modi die Stufen des Modus, schwarze Tasten nach Tongeschlecht", () => {
    expect(zoneSymbols({ tonic: "D", scale: "dorian" }, false)).toEqual(["Dm", "D7", "Em", "E7", "F", "G", "F7", "Am", "A7", "B°", "E°", "C"]);
    expect(zoneSymbols({ tonic: "G", scale: "mixolydian" }, false)).toEqual(["G", "E7", "Am", "F♯7", "B°", "C", "A7", "Dm", "B7", "Em", "F", "F"]);
  });
  it("schreibt wie das Tastatur-Spiel (Kreuz-Tonarten mit Kreuzen)", () => {
    expect(zoneSymbols({ tonic: "E", scale: "major" }, false)).toEqual(["E", "C♯7", "F♯m", "D♯7", "G♯m", "A", "F♯7", "B", "G♯7", "C♯m", "D", "D♯°"]);
    expect(zoneSymbols({ tonic: "Eb", scale: "minor" }, false)[11]).toBe("D♭");
  });

  const TONICS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
  const MAJOR_ROOTS = [0, 9, 2, 11, 4, 5, 2, 7, 4, 9, 10, 11];
  const MAJOR_Q = ["maj", "7", "m", "7", "m", "maj", "7", "maj", "7", "m", "maj", "dim"];
  const MINOR_ROOTS = [0, 0, 2, 2, 3, 5, 3, 7, 7, 8, 2, 10];
  const MINOR_Q = ["m", "7", "dim", "7", "maj", "m", "7", "m", "7", "maj", "dim", "maj"];
  for (const [scale, roots, qualities] of [["major", MAJOR_ROOTS, MAJOR_Q], ["minor", MINOR_ROOTS, MINOR_Q]] as const) {
    it(`stimmt in allen 17 Grundtönen (${scale}) und schreibt ohne Doppelvorzeichen`, () => {
      for (const tonic of TONICS) {
        const key = normalizeKey({ tonic, scale });
        const t = chroma(key.tonic);
        for (let i = 0; i < 12; i++) {
          const c = zoneChord(i, key, false);
          expect(c, `${tonic} ${scale} ${i}`).not.toBeNull();
          expect(c!.root, `${tonic} ${scale} ${i}`).not.toMatch(/##|bb/);
          expect((chroma(c!.root) - t + 12) % 12, `${tonic} ${scale} ${i}`).toBe(roots[i]);
          expect(c!.quality, `${tonic} ${scale} ${i}`).toBe(qualities[i]);
        }
      }
    });
  }
  it("liefert in allen Kirchentonarten zwölf Akkorde ohne Doppelvorzeichen", () => {
    for (const scale of ["dorian", "phrygian", "lydian", "mixolydian", "locrian", "harmonicMinor", "melodicMinor"]) {
      for (const tonic of TONICS) {
        const key = normalizeKey({ tonic, scale });
        for (const sevenths of [false, true]) {
          for (let i = 0; i < 12; i++) {
            const c = zoneChord(i, key, sevenths);
            expect(c, `${tonic} ${scale} ${i}`).not.toBeNull();
            expect(c!.root, `${tonic} ${scale} ${i}`).not.toMatch(/##|bb/);
          }
        }
      }
    }
  });
  it("lässt Stufen ohne Akkord in kürzeren Skalen leer", () => {
    const hira = { tonic: "C", scale: "hirajoshi" };
    expect(zoneChord(9, hira, false)).toBeNull(); // 6. Stufe gibt es nicht
    expect(zoneChord(0, hira, false)).not.toBeNull();
    expect(zoneChord(12, C, false)).toBeNull();
    expect(zoneChord(-1, C, false)).toBeNull();
  });
});

describe("ControllerResolver – Zone", () => {
  it("spielt Akkorde in der Zone (C3–H3) mit Velocity und löst sie per Note-Off", () => {
    const r = new ControllerResolver();
    const map = emptyControllerMap();
    const on = r.handle(msg([0x90, 50, 127]), "mpk", map, ctx());
    expect(on).toMatchObject({ kind: "chordOn", velocity: 1, slot: "zone", oneShot: false });
    expect(chordOf(on)).toBe("Dm");
    const id = on.kind === "chordOn" ? on.id : "";
    expect(r.handle(msg([0x80, 50, 0]), "mpk", map, ctx())).toEqual({ kind: "chordOff", id, slot: "zone" });
    // Doppeltes Note-Off: nicht mehr gehalten → normal weiter
    expect(r.handle(msg([0x80, 50, 0]), "mpk", map, ctx())).toEqual({ kind: "pass" });
  });
  it("lässt Tasten außerhalb der Zone, abgeschaltete Zone und fremde Ports durch", () => {
    const r = new ControllerResolver();
    const map = emptyControllerMap();
    expect(r.handle(msg([0x90, 60, 100]), "mpk", map, ctx())).toEqual({ kind: "pass" });
    expect(r.handle(msg([0x90, 47, 100]), "mpk", map, ctx())).toEqual({ kind: "pass" });
    expect(r.handle(msg([0x90, 48, 100]), "mpk", setZone(map, { enabled: false }), ctx())).toEqual({ kind: "pass" });
    expect(r.handle(msg([0x90, 48, 100]), "fm1", setZone(map, { port: "mpk" }), ctx())).toEqual({ kind: "pass" });
    expect(r.handle(msg([0x90, 48, 100]), "mpk", setZone(map, { port: "mpk" }), ctx()).kind).toBe("chordOn");
  });
  it("verschiebt die Zone mit der Start-Note und begrenzt sie auf den MIDI-Bereich", () => {
    const map = setZone(emptyControllerMap(), { start: 60 });
    expect(chordOf(new ControllerResolver().handle(msg([0x90, 67, 100]), "a", map, ctx()))).toBe("G");
    expect(setZone(map, { start: 127 }).zone.start).toBe(116);
    expect(setZone(map, { start: -3 }).zone.start).toBe(0);
  });
  it("löst einen gehaltenen Akkord auch nach Abschalten der Zone", () => {
    const r = new ControllerResolver();
    const map = emptyControllerMap();
    r.handle(msg([0x90, 48, 100]), "a", map, ctx());
    expect(r.handle(msg([0x80, 48, 0]), "a", setZone(map, { enabled: false }), ctx()).kind).toBe("chordOff");
  });
  it("meldet Stufen ohne Akkord als stumm und schluckt die Taste", () => {
    const r = new ControllerResolver();
    const e = r.handle(msg([0x90, 57, 100]), "a", emptyControllerMap(), ctx({ tonic: "C", scale: "hirajoshi" }));
    expect(e).toMatchObject({ kind: "unresolved", slot: "zone", reason: "noChordForDegree" });
    expect(r.handle(msg([0x80, 57, 0]), "a", emptyControllerMap(), ctx()).kind).toBe("chordOff");
  });
  it("lässt Echtzeit-Nachrichten und Pitchbend durch", () => {
    const r = new ControllerResolver();
    expect(r.handle(msg([0xf8]), "a", emptyControllerMap(), ctx())).toEqual({ kind: "pass" });
    expect(r.handle(msg([0xe0, 0, 64]), "a", emptyControllerMap(), ctx())).toEqual({ kind: "pass" });
  });
  it("gibt beim Zurücksetzen alle gehaltenen Akkorde frei", () => {
    const r = new ControllerResolver();
    const map = emptyControllerMap();
    r.handle(msg([0x90, 48, 100]), "a", map, ctx());
    r.handle(msg([0x90, 52, 100]), "a", map, ctx());
    expect(r.releaseAll()).toHaveLength(2);
    expect(r.handle(msg([0x80, 48, 0]), "a", map, ctx())).toEqual({ kind: "pass" });
  });
});

function mapWith(...entries: [LearnedSource, Parameters<typeof setFieldTarget>[2], number?][]): ControllerMap {
  let map = emptyControllerMap();
  entries.forEach(([s, target, i], k) => {
    const ref = { kind: "field" as const, bank: "A" as const, index: i ?? k };
    map = setSource(map, ref, s).map;
    map = setFieldTarget(map, ref, target);
  });
  return map;
}

describe("ControllerResolver – Felder", () => {
  it("spielt Stufen-Felder in der aktuellen Tonart und hat Vorrang vor der Zone", () => {
    const map = mapWith([src(48, "note", 1), { kind: "degree", roman: "V7/V" }]);
    const r = new ControllerResolver();
    const on = r.handle(msg([0x90, 48, 64]), "mpk", map, ctx());
    expect(on).toMatchObject({ kind: "chordOn", slot: { kind: "field", bank: "A", index: 0 } });
    expect(chordOf(on)).toBe("D7");
    expect(chordOf(r.handle(msg([0x90, 48, 64]), "mpk", map, ctx({ tonic: "F", scale: "major" })))).toBe("G7");
    // anderer Port: Feld greift nicht, die Zone schon
    expect(r.handle(msg([0x90, 48, 64]), "fm1", map, ctx())).toMatchObject({ kind: "chordOn", slot: "zone" });
  });
  it("spielt feste Akkorde mit Lage", () => {
    const fixed = makeChord("Eb", "maj7", { inversion: 1, octave: 3 });
    const map = mapWith([src(36), { kind: "chord", chord: fixed }]);
    const on = new ControllerResolver().handle(msg([0x99, 36, 100]), "mpk", map, ctx());
    expect(on.kind === "chordOn" && on.chord).toEqual(fixed);
  });
  it("löst Aktionen bei Note-On aus und schluckt das Note-Off", () => {
    const map = mapWith([src(37), { kind: "action", action: "playStop" }]);
    const r = new ControllerResolver();
    expect(r.handle(msg([0x99, 37, 100]), "mpk", map, ctx())).toEqual({ kind: "action", action: "playStop", slot: { kind: "field", bank: "A", index: 0 } });
    expect(r.handle(msg([0x89, 37, 0]), "mpk", map, ctx())).toMatchObject({ kind: "consumed" });
  });
  it("löst Aktionen per CC nur bei der Flanke < 64 → ≥ 64 aus (pro Quelle)", () => {
    const map = mapWith([src(20, "cc", 1), { kind: "action", action: "take" }], [src(21, "cc", 1), { kind: "action", action: "undo" }]);
    const r = new ControllerResolver();
    const kinds = (bytes: number[][]) => bytes.map((b) => r.handle(msg(b), "mpk", map, ctx()).kind);
    expect(kinds([[0xb0, 20, 127], [0xb0, 21, 127], [0xb0, 20, 100], [0xb0, 20, 0], [0xb0, 20, 64], [0xb0, 21, 90]]))
      .toEqual(["action", "action", "consumed", "consumed", "action", "consumed"]);
  });
  it("löst Aktionen per Program Change aus", () => {
    const map = mapWith([src(4, "program", 1), { kind: "action", action: "keyUp" }]);
    expect(new ControllerResolver().handle(msg([0xc0, 4]), "mpk", map, ctx())).toMatchObject({ kind: "action", action: "keyUp" });
    expect(new ControllerResolver().handle(msg([0xc0, 5]), "mpk", map, ctx())).toEqual({ kind: "pass" });
  });
  it("hält Akkorde per CC ≥ 64 und löst sie bei < 64", () => {
    const map = mapWith([src(64, "cc", 1), { kind: "degree", roman: "IV" }]);
    const r = new ControllerResolver();
    const on = r.handle(msg([0xb0, 64, 127]), "mpk", map, ctx());
    expect(chordOf(on)).toBe("F");
    expect(r.handle(msg([0xb0, 64, 120]), "mpk", map, ctx()).kind).toBe("consumed");
    expect(r.handle(msg([0xb0, 64, 0]), "mpk", map, ctx())).toMatchObject({ kind: "chordOff", id: on.kind === "chordOn" ? on.id : "" });
  });
  it("spielt Akkorde per Program Change als Einzelanschlag", () => {
    const map = mapWith([src(2, "program", 1), { kind: "degree", roman: "vi" }]);
    const on = new ControllerResolver().handle(msg([0xc0, 2]), "mpk", map, ctx());
    expect(on).toMatchObject({ kind: "chordOn", oneShot: true });
  });
  it("löst einen gehaltenen Akkord auch, wenn das Feld inzwischen umbelegt wurde", () => {
    const map = mapWith([src(36), { kind: "degree", roman: "I" }]);
    const r = new ControllerResolver();
    const on = r.handle(msg([0x99, 36, 100]), "mpk", map, ctx());
    const changed = setFieldTarget(map, { bank: "A", index: 0 }, { kind: "action", action: "take" });
    expect(r.handle(msg([0x89, 36, 0]), "mpk", changed, ctx())).toMatchObject({ kind: "chordOff", id: on.kind === "chordOn" ? on.id : "?" });
    // gehaltene Zonen-Taste, die inzwischen ein Feld ist
    r.handle(msg([0x90, 50, 100]), "mpk", map, ctx());
    let learned = setSource(map, { kind: "field", bank: "B", index: 0 }, src(50, "note", 1)).map;
    learned = setFieldTarget(learned, { bank: "B", index: 0 }, { kind: "action", action: "undo" });
    expect(r.handle(msg([0x80, 50, 0]), "mpk", learned, ctx())).toMatchObject({ kind: "chordOff", slot: "zone" });
  });
  it("schluckt gelernte Felder ohne Ziel", () => {
    let map = emptyControllerMap();
    map = setSource(map, { kind: "field", bank: "B", index: 2 }, src(40)).map;
    expect(new ControllerResolver().handle(msg([0x99, 40, 100]), "mpk", map, ctx())).toEqual({ kind: "consumed", slot: { kind: "field", bank: "B", index: 2 } });
  });
});

describe("Regler", () => {
  it("skaliert BPM linear 40–240, Lautstärke 0–1, Pattern in gleich großen Bereichen", () => {
    expect([0, 64, 127].map((v) => scaleKnob("bpm", v, 3))).toEqual([40, 141, 240]);
    expect([0, 127].map((v) => scaleKnob("volume", v, 3))).toEqual([0, 1]);
    expect([0, 42, 43, 85, 86, 127].map((v) => scaleKnob("pattern", v, 3))).toEqual([0, 0, 1, 1, 2, 2]);
    expect(scaleKnob("pattern", 127, 1)).toBe(0);
    expect(scaleKnob("pattern", 127, 0)).toBe(0);
  });
  it("meldet gelernte Regler mit skaliertem Wert", () => {
    let map = emptyControllerMap();
    map = setSource(map, { kind: "knob", index: 0 }, src(70, "cc", 1)).map;
    const r = new ControllerResolver();
    expect(r.handle(msg([0xb0, 70, 127]), "mpk", map, ctx()).kind).toBe("consumed"); // ohne Ziel
    map = setKnobTarget(map, 0, "bpm");
    expect(r.handle(msg([0xb0, 70, 127]), "mpk", map, ctx())).toEqual({ kind: "knob", target: "bpm", value: 240, raw: 127, slot: { kind: "knob", index: 0 } });
  });
});

describe("Lernen", () => {
  it("lernt ein Feld aus der nächsten Nachricht und schluckt sie", () => {
    const r = new ControllerResolver();
    r.learn({ kind: "field", bank: "A", index: 2 });
    expect(r.learning).toEqual({ kind: "field", bank: "A", index: 2 });
    // Note-Off und Pitchbend lernen nicht (werden normal behandelt)
    expect(r.handle(msg([0x80, 70, 0]), "mpk", emptyControllerMap(), ctx())).toEqual({ kind: "pass" });
    const e = r.handle(msg([0x99, 36, 100]), "mpk", emptyControllerMap(), ctx());
    expect(e).toMatchObject({ kind: "learned", slot: { kind: "field", bank: "A", index: 2 }, replaced: null });
    if (e.kind !== "learned") return;
    expect(e.map.fields.find((f) => f.bank === "A" && f.index === 2)!.source).toEqual(src(36));
    expect(r.learning).toBeNull();
    expect(r.handle(msg([0x89, 36, 0]), "mpk", e.map, ctx())).toMatchObject({ kind: "consumed" });
  });
  it("leert bei Doppelbelegung das alte Feld und meldet es", () => {
    let map = mapWith([src(36), { kind: "action", action: "take" }, 2]);
    const r = new ControllerResolver();
    r.learn({ kind: "field", bank: "B", index: 0 });
    const e = r.handle(msg([0x99, 36, 100]), "mpk", map, ctx());
    expect(e).toMatchObject({ kind: "learned", replaced: { kind: "field", bank: "A", index: 2 } });
    if (e.kind !== "learned") return;
    expect(e.source).toEqual(src(36));
    map = e.map;
    expect(map.fields.find((f) => f.bank === "A" && f.index === 2)).toMatchObject({ source: null, target: null });
    expect(findSlot(map, src(36))).toEqual({ kind: "field", bank: "B", index: 0 });
  });
  it("lernt Regler nur aus Controllern und setzt die Flanke", () => {
    const r = new ControllerResolver();
    r.learn({ kind: "knob", index: 3 });
    expect(r.handle(msg([0x90, 60, 100]), "mpk", emptyControllerMap(), ctx())).toEqual({ kind: "pass" });
    const e = r.handle(msg([0xb1, 74, 30]), "mpk", emptyControllerMap(), ctx());
    expect(e).toMatchObject({ kind: "learned", slot: { kind: "knob", index: 3 } });
  });
  it("übernimmt die CC-Flanke beim Lernen (Loslassen löst nichts aus)", () => {
    const r = new ControllerResolver();
    r.learn({ kind: "field", bank: "A", index: 0 });
    const e = r.handle(msg([0xb0, 20, 127]), "mpk", emptyControllerMap(), ctx());
    if (e.kind !== "learned") throw new Error(e.kind);
    const map = setFieldTarget(e.map, { kind: "field", bank: "A", index: 0 }, { kind: "action", action: "take" });
    expect(r.handle(msg([0xb0, 20, 0]), "mpk", map, ctx()).kind).toBe("consumed");
    expect(r.handle(msg([0xb0, 20, 127]), "mpk", map, ctx()).kind).toBe("action");
  });
  it("setzt die Start-Note der Zone per Anschlag", () => {
    const r = new ControllerResolver();
    r.learn({ kind: "zoneStart" });
    const e = r.handle(msg([0x90, 60, 100]), "fm1", emptyControllerMap(), ctx());
    expect(e).toMatchObject({ kind: "learned", slot: "zone", replaced: null, source: null });
    if (e.kind === "learned") expect(e.map.zone.start).toBe(60);
  });
  it("legt einen Akkord auf das angeschlagene Pad (auch auf ein noch ungelerntes)", () => {
    const target = { kind: "degree" as const, roman: "ii7" };
    const map = mapWith([src(40), { kind: "action", action: "undo" }, 5]);
    const r = new ControllerResolver();
    r.learn({ kind: "assign", target });
    const e = r.handle(msg([0x99, 40, 100]), "mpk", map, ctx());
    expect(e).toMatchObject({ kind: "learned", slot: { kind: "field", bank: "A", index: 5 } });
    if (e.kind !== "learned") return;
    expect(e.map.fields.find((f) => f.index === 5 && f.bank === "A")!.target).toEqual(target);
    r.learn({ kind: "assign", target });
    const e2 = r.handle(msg([0x99, 41, 100]), "mpk", e.map, ctx());
    expect(e2).toMatchObject({ kind: "learned", slot: { kind: "field", bank: "A", index: 0 } });
  });
  it("meldet ein volles Raster beim Belegen", () => {
    let map = emptyControllerMap();
    for (const [i, f] of emptyControllerMap().fields.entries()) map = setSource(map, { kind: "field", bank: f.bank, index: f.index }, src(i)).map;
    const r = new ControllerResolver();
    r.learn({ kind: "assign", target: { kind: "action", action: "take" } });
    expect(r.handle(msg([0x99, 99, 100]), "mpk", map, ctx())).toEqual({ kind: "learnFailed", reason: "noFreePad" });
  });
  it("bricht das Lernen ab", () => {
    const r = new ControllerResolver();
    r.learn({ kind: "knob", index: 0 });
    r.learn(null);
    expect(r.handle(msg([0xb0, 1, 1]), "a", emptyControllerMap(), ctx())).toEqual({ kind: "pass" });
  });
});

describe("Stufe oder fest", () => {
  it("belegt als Stufe, wenn darstellbar, sonst fest", () => {
    expect(chordTarget(makeChord("D", "7"), C)).toEqual({ kind: "degree", roman: "V7/V" });
    expect(chordTarget(makeChord("E", "m", { inversion: 1, octave: 3 }), C)).toEqual({ kind: "degree", roman: "iii" });
    const slash = makeChord("C", "maj", { bass: "D" });
    expect(chordTarget(slash, C)).toEqual({ kind: "chord", chord: slash });
    const custom = makeChord("C", "maj", { customNotes: [48, 52, 55] });
    expect(chordTarget(custom, C).kind).toBe("chord");
    expect(chordTarget(makeChord("D", "7"), C, "chord")).toEqual({ kind: "chord", chord: makeChord("D", "7") });
  });
  it("löst Stufen in der Tonart mit deren Schreibweise auf", () => {
    expect(sym(resolveTarget({ kind: "degree", roman: "V7/vi" }, { tonic: "Ab", scale: "major" }))).toBe("C7");
    expect(sym(resolveTarget({ kind: "degree", roman: "♭VII" }, { tonic: "E", scale: "major" }))).toBe("D");
    expect(resolveTarget({ kind: "degree", roman: "unsinn" }, C)).toBeNull();
    expect(resolveTarget({ kind: "action", action: "take" }, C)).toBeNull();
  });
  it("schaltet zwischen Stufe und fest um", () => {
    const fixed = toggleTargetKind({ kind: "degree", roman: "IV" }, { tonic: "G", scale: "major" });
    expect(fixed.kind === "chord" && chordSymbol(fixed.chord)).toBe("C");
    expect(toggleTargetKind(fixed, { tonic: "G", scale: "major" })).toEqual({ kind: "degree", roman: "IV" });
    const slash = { kind: "chord" as const, chord: makeChord("C", "maj", { bass: "D" }) };
    expect(toggleTargetKind(slash, C)).toEqual(slash);
  });
  it("findet Pads zu einem Akkord (Bank B = P9–P16)", () => {
    let map = mapWith([src(1), { kind: "degree", roman: "V7" }], [src(2), { kind: "chord", chord: makeChord("G", "7", { inversion: 2 }) }]);
    map = setSource(map, { kind: "field", bank: "B", index: 3 }, src(3)).map;
    map = setFieldTarget(map, { kind: "field", bank: "B", index: 3 }, { kind: "degree", roman: "V7" });
    expect(padsForChord(map, makeChord("G", "7"), C)).toEqual([1, 2, 12]);
    expect(padsForChord(map, makeChord("G", "maj"), C)).toEqual([]);
  });
});

describe("Tonart-Schritte", () => {
  it("geht im Quintenzirkel auf und ab, Tongeschlecht bleibt", () => {
    const walk = (key: Key, dir: 1 | -1, n: number) => {
      const out: string[] = [];
      for (let i = 0; i < n; i++) out.push((key = fifthKey(key, dir)).tonic);
      return out;
    };
    expect(walk(C, 1, 12)).toEqual(["G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F", "C"]);
    expect(walk(C, -1, 3)).toEqual(["F", "Bb", "Eb"]);
    expect(walk(Am, 1, 12)).toEqual(["E", "B", "F#", "C#", "G#", "Eb", "Bb", "F", "C", "G", "D", "A"]);
    expect(fifthKey({ tonic: "D", scale: "dorian" }, 1)).toEqual({ tonic: "A", scale: "dorian" });
  });
});

describe("Export/Import", () => {
  const full = (): ControllerMap => {
    let map = mapWith(
      [src(36), { kind: "degree", roman: "ii7" }],
      [src(37), { kind: "chord", chord: makeChord("F#", "m7b5", { inversion: 1, extensions: ["9"] }) }],
      [src(20, "cc", 1), { kind: "action", action: "record" }],
    );
    map = setSource(map, { kind: "knob", index: 0 }, src(70, "cc", 1)).map;
    map = setKnobTarget(map, 0, "pattern");
    return setZone(map, { start: 60, port: "mpk", enabled: false });
  };
  it("exportiert und importiert verlustfrei", () => {
    const map = full();
    expect(parseControllerMap(exportControllerMap(map, { keepPorts: true }))).toEqual({ map, error: null });
    expect(parseControllerMap(JSON.parse(exportControllerMap(map, { keepPorts: true })))).toEqual({ map, error: null });
  });
  it("feste Pad-Akkorde der neuen Darstellung behalten ihren Klang (gespielte Oberstimmen, Bass-Oktave)", () => {
    // eingespielt C/E: E2 | G3 C4 (aus der Timeline auf das Pad gelegt)
    const played: Chord = { ...makeChord("C", "maj", { inversion: 1, octave: 3 }), split: true, upper: [7, 12], bassOctave: 2, pinned: true };
    const map = mapWith([src(36), { kind: "chord", chord: played }]);
    for (const text of [exportControllerMap(map, { keepPorts: true }), JSON.stringify(map)]) {
      const back = parseControllerMap(JSON.parse(text)).map!;
      const t = back.fields.find((f) => f.target?.kind === "chord")!.target as { kind: "chord"; chord: Chord };
      expect(voiceChord(t.chord)).toEqual([40, 55, 60]);
      expect(t.chord).toMatchObject({ split: true, upper: [7, 12], bassOctave: 2 });
    }
    // ohne Kennzeichen in der alten Darstellung (Felder der neuen Darstellung entfallen)
    const legacy = parseControllerMap(JSON.parse(JSON.stringify(mapWith([src(36), { kind: "chord", chord: { ...played, split: undefined } }])))).map!;
    const lt = legacy.fields.find((f) => f.target?.kind === "chord")!.target as { kind: "chord"; chord: Chord };
    expect(lt.chord.upper).toBeUndefined();
    expect(lt.chord.split).toBeUndefined();
  });
  it("ergänzt fehlende Felder und Regler leer", () => {
    const { map } = parseControllerMap({ version: 2, fields: [], knobs: [], zone: { enabled: true, start: 48, port: "" } });
    expect(map).toEqual(emptyControllerMap());
  });
  const broken = (patch: (o: Record<string, unknown>) => void) => {
    const o = JSON.parse(exportControllerMap(full(), { keepPorts: true })) as Record<string, unknown>;
    patch(o);
    return parseControllerMap(o);
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- absichtlich kaputte Daten
  type O = Record<string, any>;
  const cases: [string, (o: O) => void][] = [
    ["neuere Version", (o) => (o.version = 3)],
    ["Version fehlt", (o) => delete o.version],
    ["Felder keine Liste", (o) => (o.fields = {})],
    ["zu viele Felder", (o) => (o.fields = Array.from({ length: 17 }, () => o.fields[0]))],
    ["Bank unbekannt", (o) => (o.fields[0].bank = "C")],
    ["Index zu groß", (o) => (o.fields[0].index = 8)],
    ["Feld doppelt", (o) => (o.fields[1].index = o.fields[0].index)],
    ["Kanal 0", (o) => ((o.fields[0].source as Record<string, unknown>).channel = 0)],
    ["Note 128", (o) => ((o.fields[0].source as Record<string, unknown>).number = 128)],
    ["Quellentyp", (o) => ((o.fields[0].source as Record<string, unknown>).type = "pitchBend")],
    ["Stufe unlesbar", (o) => (o.fields[0].target = { kind: "degree", roman: "XYZ" })],
    ["Aktion unbekannt", (o) => (o.fields[2].target = { kind: "action", action: "explode" })],
    ["Akkord kaputt", (o) => (o.fields[1].target = { kind: "chord", chord: { root: "H", quality: "maj" } })],
    ["Akkord-Qualität", (o) => (((o.fields[1].target as Record<string, Record<string, unknown>>).chord).quality = "mega")],
    ["Zielart", (o) => (o.fields[0].target = { kind: "macro" })],
    ["Regler mit Note", (o) => ((o.knobs[0].source as Record<string, unknown>).type = "note")],
    ["Reglerziel", (o) => (o.knobs[0].target = "pan")],
    ["Zone-Start", (o) => (o.zone.start = 120)],
    ["Zone fehlt", (o) => delete o.zone],
    ["Doppelbelegung", (o) => (o.fields[1].source = o.fields[0].source)],
  ];
  for (const [name, patch] of cases) {
    it(`lehnt ungültige Daten ab: ${name}`, () => {
      const r = broken(patch as (o: Record<string, unknown>) => void);
      expect(r.map).toBeNull();
      expect(r.error).toMatchObject({ path: expect.any(String), issue: { code: expect.any(String) } });
    });
  }
  it("liefert Prüffehler als Pfad und Code", () => {
    expect(broken((o) => (o.version = 3)).error).toEqual({ path: "version", issue: { code: "newerVersion" } });
    expect(broken((o) => delete o.version).error).toEqual({ path: "version", issue: { code: "unknownVersion" } });
    expect(broken((o) => ((o as O).fields[0].index = 8)).error).toEqual({
      path: "fields[0].index", issue: { code: "notIntegerBetween", min: 0, max: 7 },
    });
    expect(broken((o) => ((o as O).fields[1].index = (o as O).fields[0].index)).error).toEqual({ path: "fields[1]", issue: { code: "fieldDuplicate" } });
    expect(broken((o) => ((o as O).fields[0].target = { kind: "degree", roman: "XYZ" })).error).toEqual({
      path: "fields[0].target.roman", issue: { code: "notRoman" },
    });
    expect(broken((o) => ((o as O).fields[1].source = (o as O).fields[0].source)).error).toEqual({
      path: "fields", issue: { code: "sourceDuplicate", source: { type: "note", number: 36, channel: 10 } },
    });
    expect(broken((o) => delete o.zone).error).toEqual({ path: "zone", issue: { code: "notObject" } });
    expect(parseControllerMap("{").error).toEqual({ path: "", issue: { code: "invalidJson" } });
    expect(parseControllerMap([]).error).toEqual({ path: "", issue: { code: "notObject" } });
  });
  it("wirft nie, auch nicht bei Müll", () => {
    const junk: unknown[] = [null, undefined, 5, "", "{", "[]", "null", [], {}, { version: 1 }, { version: 1, fields: [null], knobs: [], zone: {} },
      { version: 1, fields: [{ bank: "A", index: 0, source: null, target: { kind: "chord", chord: null } }], knobs: [], zone: { enabled: true, start: 48, port: "" } },
      JSON.stringify({ version: 1, fields: "x" }), Object.create(null)];
    for (const j of junk) {
      const r = parseControllerMap(j);
      expect(r.map).toBeNull();
      expect(r.error).toMatchObject({ path: expect.any(String), issue: { code: expect.any(String) } });
    }
  });
});

describe("Migration des alten Übernehmen-Schalters", () => {
  it("legt den gelernten Übernehmen-Schalter als Aktion auf das erste freie Feld", () => {
    let map = mapWith([src(36), { kind: "degree", roman: "I" }]);
    map = migrateLearned(map, { port: "mpk", channel: 1, type: "cc", number: 64 });
    expect(map.fields.find((f) => f.bank === "A" && f.index === 1)).toMatchObject({
      source: { port: "mpk", channel: 1, type: "cc", number: 64 }, target: { kind: "action", action: "take" },
    });
  });
  it("ändert nichts ohne Schalter oder wenn die Quelle schon belegt ist", () => {
    const map = mapWith([src(36), { kind: "degree", roman: "I" }]);
    expect(migrateLearned(map, null)).toEqual(map);
    expect(migrateLearned(map, src(36))).toEqual(map);
  });
});

describe("ControllerResolver – Belegung ändert sich während eine Taste gehalten wird", () => {
  it("reicht das Note-Off einer normal durchgereichten Note weiter, auch wenn die Note inzwischen belegt ist", () => {
    const r = new ControllerResolver();
    const free = setZone(emptyControllerMap(), { enabled: false });
    expect(r.handle(msg([0x90, 60, 100]), "mpk", free, ctx())).toEqual({ kind: "pass" });
    const bound = mapWith([src(60, "note", 1, "mpk"), { kind: "degree", roman: "IV" }]);
    expect(r.handle(msg([0x80, 60, 0]), "mpk", bound, ctx())).toEqual({ kind: "pass" });
    // Danach gilt die Belegung
    expect(r.handle(msg([0x90, 60, 100]), "mpk", bound, ctx()).kind).toBe("chordOn");
    expect(r.handle(msg([0x80, 60, 0]), "mpk", bound, ctx()).kind).toBe("chordOff");
  });
  it("ein veralteter Durchreich-Eintrag (Note-Off verloren) schluckt das Note-Off eines späteren Akkord-Triggers nicht", () => {
    const r = new ControllerResolver();
    const free = setZone(emptyControllerMap(), { enabled: false });
    expect(r.handle(msg([0x90, 60, 100]), "mpk", free, ctx())).toEqual({ kind: "pass" }); // Note-Off kommt nie
    const bound = mapWith([src(60, "note", 1, "mpk"), { kind: "degree", roman: "IV" }]);
    const on = r.handle(msg([0x90, 60, 100]), "mpk", bound, ctx());
    expect(on.kind).toBe("chordOn");
    expect(r.handle(msg([0x80, 60, 0]), "mpk", bound, ctx())).toEqual({ kind: "chordOff", id: on.kind === "chordOn" ? on.id : "", slot: { kind: "field", bank: "A", index: 0 } });
    // ebenso in der Zone
    const zone = setZone(emptyControllerMap(), { start: 48 });
    expect(r.handle(msg([0x90, 50, 100]), "mpk", free, ctx())).toEqual({ kind: "pass" });
    expect(r.handle(msg([0x90, 50, 100]), "mpk", zone, ctx()).kind).toBe("chordOn");
    expect(r.handle(msg([0x80, 50, 0]), "mpk", zone, ctx()).kind).toBe("chordOff");
  });
  it("ebenso, wenn die Zone während des Haltens auf die Note verschoben wird", () => {
    const r = new ControllerResolver();
    const map = setZone(emptyControllerMap(), { start: 48 });
    expect(r.handle(msg([0x90, 62, 100]), "mpk", map, ctx())).toEqual({ kind: "pass" });
    expect(r.handle(msg([0x80, 62, 0]), "mpk", setZone(map, { start: 60 }), ctx())).toEqual({ kind: "pass" });
  });
});

describe("Portnamen statt Port-IDs (Portabilität)", () => {
  it("normalisiert Portnamen (Windows-Präfix, ALSA-Suffix, Groß-/Kleinschreibung, Leerraum)", () => {
    expect(normalizePortName("2- MPK mini 3")).toBe("mpk mini 3");
    expect(normalizePortName("MPK mini 3 MIDI 1 20:0")).toBe("mpk mini 3 midi 1");
    expect(normalizePortName("  IAC-Treiber   Bus 1 ")).toBe("iac-treiber bus 1");
    expect(normalizePortName("FM-1")).toBe("fm-1");
    expect(portMatches("", "irgendwas")).toBe(true);
    expect(portMatches("MPK mini 3", "3- mpk MINI 3")).toBe(true);
    expect(portMatches("MPK mini 3", "FM-1")).toBe(false);
  });
  it("erkennt eine gelernte Quelle am Namen auch auf einem anderen Rechner (anderes Präfix)", () => {
    const r = new ControllerResolver();
    const map = mapWith([src(36, "note", 10, "MPK mini 3"), { kind: "degree", roman: "IV" }]);
    expect(chordOf(r.handle(msg([0x99, 36, 100]), "2- MPK mini 3", map, ctx()))).toBe("F");
    expect(r.handle(msg([0x89, 36, 0]), "2- MPK mini 3", map, ctx()).kind).toBe("chordOff");
    expect(r.handle(msg([0x99, 36, 100]), "FM-1", map, ctx())).toEqual({ kind: "pass" });
  });
  it("Quelle ohne Namen (\"\") gilt für jeden Eingang; ein passender Name hat Vorrang", () => {
    const map = mapWith([src(36, "note", 10, ""), { kind: "degree", roman: "I" }]);
    expect(findSlot(map, src(36, "note", 10, "irgendein Gerät"))).toEqual({ kind: "field", bank: "A", index: 0 });
    // Von Hand (z. B. aus einer Migration) beide vorhanden: exakter Name vor „beliebig“
    const both: ControllerMap = { ...map, fields: map.fields.map((f) => (f.bank === "A" && f.index === 3 ? { ...f, source: src(36, "note", 10, "FM-1"), target: { kind: "degree", roman: "V" } } : f)) };
    expect(findSlot(both, src(36, "note", 10, "fm-1"))).toEqual({ kind: "field", bank: "A", index: 3 });
    expect(findSlot(both, src(36, "note", 10, "MPK"))).toEqual({ kind: "field", bank: "A", index: 0 });
  });
  it("Doppelbelegung: \"\" überlappt mit jedem Namen, verschiedene Namen nicht", () => {
    let map = mapWith([src(36, "note", 10, "MPK"), { kind: "degree", roman: "I" }]);
    const other = setSource(map, { kind: "field", bank: "A", index: 1 }, src(36, "note", 10, "FM-1"));
    expect(other.replaced).toBeNull();
    const any = setSource(map, { kind: "field", bank: "A", index: 1 }, src(36, "note", 10, ""));
    expect(any.replaced).toEqual({ kind: "field", bank: "A", index: 0 });
    map = any.map;
    expect(map.fields[0].source).toBeNull();
  });
  it("die Zone gilt für den Eingang mit passendem Namen", () => {
    const r = new ControllerResolver();
    const map = setZone(emptyControllerMap(), { port: "MPK mini 3" });
    expect(r.handle(msg([0x90, 48, 100]), "MPK mini 3 20:0", map, ctx()).kind).toBe("chordOn");
    expect(r.handle(msg([0x90, 50, 100]), "FM-1", map, ctx())).toEqual({ kind: "pass" });
  });
  it("exportiert standardmäßig ohne Portnamen, auf Wunsch mit", () => {
    let map = mapWith([src(36, "note", 10, "MPK"), { kind: "degree", roman: "I" }]);
    map = setSource(map, { kind: "knob", index: 0 }, src(70, "cc", 1, "MPK")).map;
    map = setZone(map, { port: "MPK" });
    const plain = parseControllerMap(exportControllerMap(map)).map!;
    expect(plain.version).toBe(2);
    expect(plain.fields[0].source?.port).toBe("");
    expect(plain.knobs[0].source?.port).toBe("");
    expect(plain.zone.port).toBe("");
    expect(parseControllerMap(exportControllerMap(map, { keepPorts: true })).map).toEqual(map);
  });
  it("behält beim Export Namen, wo das Weglassen eine Doppelbelegung ergäbe", () => {
    let map = mapWith([src(36, "note", 10, "MPK"), { kind: "degree", roman: "I" }], [src(36, "note", 10, "FM-1"), { kind: "degree", roman: "V" }]);
    map = setSource(map, { kind: "field", bank: "A", index: 2 }, src(40, "note", 10, "MPK")).map;
    const out = parseControllerMap(exportControllerMap(map));
    expect(out.error).toBeNull();
    expect(out.map!.fields.slice(0, 3).map((f) => f.source?.port)).toEqual(["MPK", "FM-1", ""]);
  });
  it("lehnt in Dateien Überlappungen mit \"\" ab", () => {
    const map = mapWith([src(36, "note", 10, "MPK"), { kind: "degree", roman: "I" }]);
    const o = JSON.parse(exportControllerMap(map, { keepPorts: true })) as { fields: { source: LearnedSource | null }[] };
    o.fields[1].source = src(36, "note", 10, "");
    expect(parseControllerMap(o).map).toBeNull();
  });
  it("meldet unbekannte Portnamen einer Belegung und ob ein Port verbunden ist", () => {
    let map = mapWith([src(36, "note", 10, "MPK"), { kind: "degree", roman: "I" }], [src(37, "note", 10, ""), { kind: "degree", roman: "V" }]);
    map = setZone(map, { port: "Launchkey" });
    expect(unknownPorts(map, ["2- mpk"])).toEqual(["Launchkey"]);
    expect(unknownPorts(map, [])).toEqual(["MPK", "Launchkey"]);
    expect(portConnected("", [])).toBe(true);
    expect(portConnected("MPK", ["MPK 20:0"])).toBe(true);
    expect(portConnected("MPK", ["FM-1"])).toBe(false);
  });
  it("migriert Version 1 (Port-IDs) über bekannte Namen, unbekannte → beliebiger Eingang", () => {
    const v1 = {
      version: 1,
      fields: [
        { bank: "A", index: 0, source: { port: "id-1", channel: 10, type: "note", number: 36 }, target: { kind: "degree", roman: "I" } },
        { bank: "A", index: 1, source: { port: "id-x", channel: 10, type: "note", number: 37 }, target: null },
      ],
      knobs: [{ index: 0, source: { port: "id-1", channel: 1, type: "cc", number: 70 }, target: "bpm" }],
      zone: { enabled: true, start: 48, port: "id-1" },
    };
    const names = (id: string) => (id === "id-1" ? "MPK mini 3" : undefined);
    const r = parseControllerMap(v1, { portName: names });
    expect(r.error).toBeNull();
    expect(r.map!.version).toBe(2);
    expect(r.map!.fields[0].source).toEqual({ port: "MPK mini 3", channel: 10, type: "note", number: 36 });
    expect(r.map!.fields[1].source?.port).toBe("");
    expect(r.map!.knobs[0].source?.port).toBe("MPK mini 3");
    expect(r.map!.zone.port).toBe("MPK mini 3");
    // Ohne Namen: alles „beliebig“; zwei unbekannte IDs mit derselben Nachricht → die spätere Quelle entfällt
    const dup = structuredClone(v1);
    dup.fields[1].source = { port: "id-y", channel: 10, type: "note", number: 36 };
    const r2 = parseControllerMap(dup);
    expect(r2.error).toBeNull();
    expect(r2.map!.fields[0].source?.port).toBe("");
    expect(r2.map!.fields[1].source).toBeNull();
  });
});

describe("Nachrichtentypen", () => {
  it("passt zu midi/messages", () => {
    const m = parseMessage([0xf8]);
    expect(m && isRealtime(m)).toBe(true);
  });
});
