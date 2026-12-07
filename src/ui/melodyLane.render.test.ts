import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";

// Melodiespur serverseitig gerendert (kein DOM): Balken nach Tonhöhe, Kennzeichen je Note, Marke, Aufnahme.
vi.mock("./melodyActions", () => ({ addNoteAt: () => {}, clickLane: () => {}, selectNote: () => {}, setNoteLength: () => {} }));

const { default: MelodyLane } = await import("./MelodyLane.svelte");
const { LANE_HEIGHT } = await import("./melodyLane");

const n = (start: number, beats: number, pitch: number) => ({ start, beats, pitch, velocity: 100 });
const bars = [{ start: 0, length: 4 }, { start: 4, length: 4 }];
const base = { ppb: 36, width: 288, bars, selected: null, cursor: null, end: 8 };

/** Attribute der Notenbalken in Reihenfolge. */
function noteTags(html: string): string[] {
  return [...html.matchAll(/<button[^>]*class="note\b[^"]*"[^>]*>/g)].map((m) => m[0]);
}
const styleOf = (tag: string, prop: string) => Number(new RegExp(`${prop}: ([\\d.]+)px`).exec(tag)?.[1]);

describe("Melodiespur", () => {
  it("Balken auf derselben Zeitachse wie die Akkorde, hohe Töne oben", () => {
    const { body } = render(MelodyLane, { props: { ...base, notes: [n(0, 1, 60), n(1, 0.5, 67)] } });
    const tags = noteTags(body);
    expect(tags).toHaveLength(2);
    expect(styleOf(tags[0], "left")).toBe(0);
    expect(styleOf(tags[1], "left")).toBe(36);
    expect(styleOf(tags[1], "width")).toBe(17);
    expect(styleOf(tags[1], "top")).toBeLessThan(styleOf(tags[0], "top"));
    expect(body).toContain(`height: ${LANE_HEIGHT}px`);
    // Taktlinien aus der Takt-Abbildung
    expect(body.match(/class="barline\b/g)).toHaveLength(2);
  });

  it("Kennzeichen je Note für die Markierung „Reibung“ (vorerst keine)", () => {
    const plain = noteTags(render(MelodyLane, { props: { ...base, notes: [n(0, 1, 60)] } }).body);
    expect(plain[0]).toContain('data-mark="none"');
    const marked = noteTags(render(MelodyLane, { props: { ...base, notes: [n(0, 1, 60), n(1, 1, 62)], marks: [null, "friction"] } }).body);
    expect(marked[0]).not.toContain("friction");
    expect(marked[1]).toContain('data-mark="friction"');
    expect(marked[1]).toMatch(/class="note[^"]*friction/);
  });

  it("ausgewählte Note, Einfügemarke und laufende Aufnahme", () => {
    const { body } = render(MelodyLane, {
      props: { ...base, notes: [n(0, 1, 60), n(2, 1, 62)], selected: 2, cursor: 3, live: [n(4, 0.5, 65)], punch: { from: 4, end: 8 } },
    });
    const tags = noteTags(body);
    expect(tags[0]).not.toMatch(/selected/);
    expect(tags[1]).toMatch(/selected/);
    expect(body).toMatch(/class="cursor\b[^"]*"[^>]*left: 108px/);
    expect(body).toMatch(/class="note live\b/);
    expect(body).toMatch(/class="punch\b[^"]*"[^>]*left: 144px; width: 144px/);
  });

  it("Clock mit Vorlauf: das Band beginnt am Auswahlanfang", () => {
    const { body } = render(MelodyLane, { props: { ...base, notes: [], punch: { from: 2, end: 8, replaceFrom: 4 } } });
    expect(body).toMatch(/class="punch\b[^"]*"[^>]*left: 144px; width: 144px/);
  });

  it("ohne Melodie: leere Spur in der Standardlage", () => {
    const { body } = render(MelodyLane, { props: { ...base, notes: [] } });
    expect(noteTags(body)).toHaveLength(0);
    expect(body).toMatch(/class="lane\b/);
  });
});
