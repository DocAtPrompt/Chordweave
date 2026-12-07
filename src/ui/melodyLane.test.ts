import { describe, expect, it } from "vitest";
import { DEFAULT_RANGE, LANE_HEIGHT, dragLength, dragLimit, noteAt, noteEditFor, ownsArrows, pitchAtY, pitchRange, yOfPitch } from "./melodyLane";

const n = (start: number, beats: number, pitch: number) => ({ start, beats, pitch, velocity: 100 });
const key = (k: string, mods: Partial<{ shift: boolean; alt: boolean; meta: boolean; ctrl: boolean }> = {}) => ({
  key: k, shift: false, alt: false, meta: false, ctrl: false, ...mods,
});

describe("Melodiespur: Tonhöhen-Bereich", () => {
  it("ohne Melodie die Standardlage C4–C5", () => {
    expect(pitchRange([])).toEqual(DEFAULT_RANGE);
  });

  it("passt sich mit Rand an, mindestens eine Oktave", () => {
    expect(pitchRange([{ pitch: 55 }, { pitch: 79 }])).toEqual({ low: 53, high: 81 });
    const r = pitchRange([{ pitch: 64 }]);
    expect(r.high - r.low).toBe(12);
    expect(r.low).toBeLessThan(64);
    expect(r.high).toBeGreaterThan(64);
  });

  it("bleibt in 0–127", () => {
    expect(pitchRange([{ pitch: 0 }])).toEqual({ low: 0, high: 12 });
    expect(pitchRange([{ pitch: 127 }])).toEqual({ low: 115, high: 127 });
  });

  it("Höhe ↔ Tonhöhe: hohe Töne oben, Hin und zurück", () => {
    const r = { low: 60, high: 71 }; // 12 Zeilen à 4 px bei 48 px Höhe
    expect(yOfPitch(71, r, 48)).toBe(0);
    expect(yOfPitch(60, r, 48)).toBe(44);
    for (let p = 60; p <= 71; p++) expect(pitchAtY(yOfPitch(p, r, 48) + 1, r, 48)).toBe(p);
    expect(pitchAtY(-10, r, 48)).toBe(71);
    expect(pitchAtY(999, r, 48)).toBe(60);
    // Grundmaß der Spur (≈ 64 px): Hin und zurück auch mit nicht ganzzahliger Zeilenhöhe
    for (let p = 60; p <= 71; p++) expect(pitchAtY(yOfPitch(p, r) + 1, r)).toBe(p);
    expect(LANE_HEIGHT).toBe(64);
  });
});

describe("Melodiespur: Tasten", () => {
  it("↑/↓ Halbton, ⇧↑/⇧↓ Oktave", () => {
    expect(noteEditFor(key("ArrowUp"))).toEqual({ kind: "pitch", semis: 1 });
    expect(noteEditFor(key("ArrowDown", { shift: true }))).toEqual({ kind: "pitch", semis: -12 });
  });

  it("←/→ Länge, ⌥←/⌥→ Lage; ⇧←/⇧→ bleibt der Timeline (Bereich erweitern)", () => {
    expect(noteEditFor(key("ArrowRight"))).toEqual({ kind: "length", steps: 1 });
    expect(noteEditFor(key("ArrowLeft", { alt: true }))).toEqual({ kind: "move", steps: -1 });
    expect(noteEditFor(key("ArrowLeft", { shift: true }))).toBeNull();
  });

  it("Entf/Backspace löschen, Escape hebt auf, ⌘-Kürzel nie", () => {
    expect(noteEditFor(key("Delete"))).toEqual({ kind: "delete" });
    expect(noteEditFor(key("Backspace"))).toEqual({ kind: "delete" });
    expect(noteEditFor(key("Escape"))).toEqual({ kind: "deselect" });
    expect(noteEditFor(key("ArrowUp", { meta: true }))).toBeNull();
    expect(noteEditFor(key("z", { ctrl: true }))).toBeNull();
    expect(noteEditFor(key("1"))).toBeNull();
  });

  it("Pfeil-Bedienung anderer Elemente erkennen", () => {
    const el = (hit: boolean) => ({ closest: () => (hit ? {} : null) });
    expect(ownsArrows(el(true))).toBe(true);
    expect(ownsArrows(el(false))).toBe(false);
    expect(ownsArrows(null)).toBe(false);
    expect(ownsArrows({} as never)).toBe(false);
  });

  it("Trenner der Werkbank haben eigene Pfeil-Bedienung", async () => {
    const { ARROW_OWNERS } = await import("./melodyLane");
    expect(ARROW_OWNERS).toContain('[role="separator"]');
  });

  it("Note über ihren Beginn finden, Ziehlänge im Raster", () => {
    expect(noteAt([n(0, 1, 60), n(1, 1, 62)], 1)?.pitch).toBe(62);
    expect(noteAt([n(0, 1, 60)], null)).toBeNull();
    expect(dragLength(1.3)).toBe(1.25);
    expect(dragLength(0)).toBe(0.25);
    expect(dragLength(100)).toBe(64);
    // Ziehen höchstens bis zur nächsten Note bzw. zum Ende der Folge
    const ns = [n(0, 1, 60), n(2, 1, 62), n(3.5, 3, 64)];
    expect(dragLimit(ns, 0, 6)).toBe(2);
    expect(dragLimit(ns, 1, 6)).toBe(1.5);
    expect(dragLimit(ns, 2, 6)).toBe(3); // klingt schon über das Ende hinaus: höchstens ihre Länge
    expect(dragLength(5, dragLimit(ns, 0, 6))).toBe(2);
  });
});
