import { describe, expect, it } from "vitest";
import { startBeats, type TimelineItem } from "../store/progression";
import type { Meter } from "../meter";
import { makeChord } from "../theory";
import {
  BADGE_GAP, BADGE_PX, BLOCK_PAD, MIN_TEXT_PX, badgeMode, badgesWidth, flagChanges, flagEntries, flagWindowFor, fnTone, laneCollapsed, showLength,
} from "./timelineMarks";

const G = { tonic: "G", scale: "major" };
const item = (id: string, beats: number, extra: Partial<TimelineItem> = {}): TimelineItem => ({ id, chord: makeChord("C", "maj"), beats, ...extra });

describe("Fähnchen der Wechsel-Zeile", () => {
  it("je Wechselakkord ein Eintrag am Akkordanfang; Tonart und Taktart am selben Akkord fallen zusammen", () => {
    const items = [item("a", 4), item("b", 2, { key: G }), item("c", 3, { key: G, meter: { num: 3, den: 4 } }), item("d", 4)];
    const flags = flagEntries(items, startBeats(items));
    expect(flags.map((f) => f.id)).toEqual(["b", "c"]);
    expect(flags[0]).toMatchObject({ index: 1, at: 4, key: G });
    expect(flags[0].meter).toBeUndefined();
    expect(flags[1]).toMatchObject({ index: 2, at: 6, key: G, meter: { num: 3, den: 4 } });
  });

  it("Platz bis zum nächsten Fähnchen begrenzt die Breite; das letzte ist unbegrenzt", () => {
    const items = [item("a", 1, { key: G }), item("b", 1), item("c", 1, { meter: { num: 7, den: 8 } })];
    const flags = flagEntries(items, startBeats(items));
    expect(flags.map((f) => f.room)).toEqual([2, Infinity]);
  });

  it("ohne Wechsel: keine Fähnchen", () => {
    const items = [item("a", 4), item("b", 4)];
    expect(flagEntries(items, startBeats(items))).toEqual([]);
  });
});

describe("Abzeichen am Akkord", () => {
  it("ohne Abzeichen: nichts", () => {
    expect(badgeMode(10, 0)).toBe("none");
    expect(badgeMode(500, 0)).toBe("none");
  });

  it("passen sie samt Anfang der Stufen-Zeile hinein: unten rechts, sonst ein Punkt", () => {
    const exact = (n: number) => 2 * BLOCK_PAD + badgesWidth(n) + BADGE_GAP + MIN_TEXT_PX;
    for (const n of [1, 2, 3]) {
      expect(badgeMode(exact(n), n)).toBe("inline");
      expect(badgeMode(exact(n) - 1, n)).toBe("dot");
    }
    // 36 px je Beat (Timeline), Block 3 px schmaler: ein Beat ist zu schmal, zwei reichen für zwei Abzeichen
    expect(badgeMode(33, 1)).toBe("dot");
    expect(badgeMode(69, 2)).toBe("inline");
    expect(badgeMode(69, 3)).toBe("dot");
  });

  it("Breite der Abzeichen-Reihe", () => {
    expect(badgesWidth(0)).toBe(0);
    expect(badgesWidth(1)).toBe(BADGE_PX);
    expect(badgesWidth(3)).toBe(3 * BADGE_PX + 2 * BADGE_GAP);
  });

  it("Längenzahl nur mit Platz neben den Abzeichen", () => {
    expect(showLength(54, 0)).toBe(true);
    expect(showLength(53, 0)).toBe(false);
    expect(showLength(54, 1)).toBe(false);
    expect(showLength(54 + BADGE_PX + BADGE_GAP, 1)).toBe(true);
  });
});

describe("Funktionsstreifen und Melodiespur", () => {
  it("Funktion → Bedeutungsfarbe, ohne Funktion grau", () => {
    expect([fnTone("T"), fnTone("S"), fnTone("D"), fnTone(null), fnTone(undefined)]).toEqual(["t", "s", "d", "none", "none"]);
  });

  it("ohne Melodie schrumpft die Spur – nicht während der Melodie-Eingabe", () => {
    expect(laneCollapsed(0, 0, false)).toBe(true);
    expect(laneCollapsed(1, 0, false)).toBe(false);
    expect(laneCollapsed(0, 1, false)).toBe(false);
    expect(laneCollapsed(0, 0, true)).toBe(false);
  });
});

describe("Fähnchen-Fenster", () => {
  it("vorbelegt mit der geltenden Tonart und Taktart (Kopie in Normalform), Wirkung „neu deuten“", () => {
    const meter = { num: 7, den: 8, groups: [9] } as const;
    const state = flagWindowFor("x", G, { ...meter, groups: [...meter.groups] }, "meter");
    expect(state).toEqual({ kind: "flag", itemId: "x", tab: "meter", tonic: "G", scale: "major", mode: "reinterpret", meter: { num: 7, den: 8 } });
  });
});

// Übernehmen im Fähnchen-Fenster: geänderte Tonart und Taktart zusammen, der gewählte Reiter immer (Taktart: auch
// unverändert als „Taktanfang hier“), ein unveränderter anderer Reiter nicht.
describe("Fähnchen-Fenster: was Übernehmen setzt", () => {
  const C = { tonic: "C", scale: "major" };
  const M44: Meter = { num: 4, den: 4 };
  const M34: Meter = { num: 3, den: 4 };
  it("nur der gewählte Reiter, wenn der andere unverändert ist", () => {
    expect(flagChanges(flagWindowFor("x", C, M44, "meter"), C, M44)).toEqual({ meter: M44 });
    expect(flagChanges({ ...flagWindowFor("x", C, M44, "key"), tonic: "G" }, C, M44)).toEqual({ key: { key: G, mode: "reinterpret" } });
  });
  it("beide, wenn der andere Reiter geändert wurde", () => {
    const state = { ...flagWindowFor("x", C, M44, "meter"), tonic: "G", mode: "transpose" as const, meter: M34 };
    expect(flagChanges(state, C, M44)).toEqual({ key: { key: G, mode: "transpose" }, meter: M34 });
    expect(flagChanges({ ...state, tab: "key" }, C, M44)).toEqual({ key: { key: G, mode: "transpose" }, meter: M34 });
  });
  it("gleiche Tonart in anderer Schreibweise der Normalform zählt als unverändert; Gruppierung als Änderung", () => {
    const m78: Meter = { num: 7, den: 8 };
    const state = { ...flagWindowFor("x", C, m78, "key"), meter: { num: 7, den: 8, groups: [3, 2, 2] } as Meter };
    expect(flagChanges(state, C, m78)).toEqual({ key: { key: C, mode: "reinterpret" }, meter: { num: 7, den: 8, groups: [3, 2, 2] } });
    expect(flagChanges(flagWindowFor("x", C, m78, "key"), C, { num: 7, den: 8, groups: [2, 2, 3] } as Meter)).toEqual({ key: { key: C, mode: "reinterpret" } });
  });
});

