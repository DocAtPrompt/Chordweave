import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import { makeChord, type Key } from "../theory";

// Timeline serverseitig gerendert (kein DOM): Wechsel-Zeile mit Fähnchen, Akkord-Block mit Funktionsstreifen und
// Abzeichen, N.C., Melodiespur ohne Melodie. Dienste und Eingabe als Attrappen (kein Audio).
const h = vi.hoisted(() => ({
  services: { player: { playing: false, position: 0 }, templatePreview: { id: null as string | null } },
  input: { recording: false, stepOn: false, stepCursor: 0, stepLength: "quarter", stepDotted: false, melodyLive: [], melodyPunch: null, melodyMode: false },
}));
vi.mock("../services.svelte", () => ({
  exportBusy: () => false,
  inputLock: { recording: false },
  isPreviewing: () => false,
  player: h.services.player,
  stopTemplatePreview: () => {},
  templatePreview: h.services.templatePreview,
  togglePlayItems: () => {},
}));
vi.mock("../inputService.svelte", () => ({
  inputState: h.input,
  offerChord: () => false,
  setStepDotted: () => {},
  setStepEntry: () => {},
  setStepLength: () => {},
}));
vi.mock("./melodyActions", () => ({ addNoteAt: () => {}, clickLane: () => {}, selectNote: () => {}, setNoteLength: () => {} }));
vi.mock("./uiPreview", () => ({ previewOnSelect: () => {} }));
vi.mock("./toast.svelte", () => ({ showToast: () => {} }));

const { default: Timeline } = await import("./Timeline.svelte");
const { project } = await import("../store/project.svelte");
const { setLocale } = await import("../i18n/locale.svelte");
const { uiSettings } = await import("./uiSettings.svelte");

const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };
const text = (html: string) => html.replace(/<!--[^>]*-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** Öffnende Tags der Akkord-Blöcke in Reihenfolge. */
const blocks = (html: string) => [...html.matchAll(/<div[^>]*class="block\b[^"]*"[^>]*>/g)].map((m) => m[0]);
/** Inhalt des Blocks mit der ID bis zum Griff zum Längenziehen. */
function blockBody(html: string, id: string): string {
  const at = html.indexOf(`data-id="${id}"`);
  return html.slice(at, html.indexOf('class="handle', at));
}

function load(items: Parameters<typeof project.load>[0]["items"]) {
  project.load({ ...project.toData(), key: C, meter: { num: 4, den: 4 }, voiceLeading: "off", items });
}

beforeEach(() => {
  setLocale("de");
  h.input.stepOn = false;
  h.input.melodyMode = false;
  h.services.player.playing = false;
  h.services.templatePreview.id = null;
});

describe("Abspielkopf", () => {
  it("bei der Wiedergabe der Timeline sichtbar, während einer Player-Vorschau nicht (Vorschau-Koordinaten)", () => {
    load([{ id: "a", chord: makeChord("C", "maj"), beats: 4 }]);
    h.services.player.playing = true;
    h.services.player.position = 1;
    expect(render(Timeline).body).toMatch(/class="playhead/);
    h.services.templatePreview.id = "library:x";
    expect(render(Timeline).body).not.toMatch(/class="playhead/);
  });
});

describe("Wechsel-Zeile", () => {
  it("Tonart- und Taktart-Fähnchen als Knöpfe am Wechselakkord; fallen sie zusammen, nebeneinander", () => {
    load([
      { id: "a", chord: makeChord("C", "maj"), beats: 4 },
      { id: "b", chord: makeChord("D", "maj"), beats: 4, key: G, meter: { num: 7, den: 8, groups: [3, 2, 2] } },
    ]);
    const html = render(Timeline).body;
    const group = /<span class="flags-at[^"]*" style="left: 144px[^"]*">([\s\S]*?)<\/span>/.exec(html)?.[1] ?? "";
    expect(group).toMatch(/<button class="flag[^"]*"[^>]*data-flag="key:b"[^>]*aria-haspopup="dialog"[^>]*>G Dur<\/button>/);
    expect(group).toMatch(/<button class="flag meter[^"]*"[^>]*data-flag="meter:b"[^>]*>7\/8 \(3\+2\+2\)<\/button>/);
    // Tonart ohne Pfeil (Text wie die Tonart, nicht „→ G Dur“)
    expect(group).not.toContain("→");
  });

  it("über jedem Akkord eine Stelle für einen neuen Wechsel (nicht im Tab-Weg, Tastatur über das Akkord-Menü)", () => {
    load([
      { id: "a", chord: makeChord("C", "maj"), beats: 4 },
      { id: "b", chord: makeChord("F", "maj"), beats: 2 },
    ]);
    const html = render(Timeline).body;
    const slots = [...html.matchAll(/<button class="slot[^"]*"[^>]*>/g)].map((m) => m[0]);
    expect(slots).toHaveLength(2);
    expect(slots[1]).toContain('data-slot="b"');
    expect(slots[1]).toContain('tabindex="-1"');
    expect(slots[1]).toContain('aria-label="Tonart- oder Taktartwechsel ab F setzen"');
    expect(slots[1]).toMatch(/left: 144px; width: 69px/);
  });
});

describe("Akkord-Block", () => {
  it("Funktionsstreifen nach der Funktion, Symbol, Stufe · Funktion", () => {
    load([
      { id: "a", chord: makeChord("C", "maj"), beats: 4 },
      { id: "b", chord: makeChord("F", "maj"), beats: 4 },
      { id: "c", chord: makeChord("G", "7"), beats: 4 },
    ]);
    const html = render(Timeline).body;
    const tags = blocks(html);
    expect(tags[0]).toMatch(/fn-t\b/);
    expect(tags[1]).toMatch(/fn-s\b/);
    expect(tags[2]).toMatch(/fn-d\b/);
    expect(text(blockBody(html, "c"))).toContain("G7");
    // ohne Leerzeichen zwischen den Tags: „V7 · D“ steht so im Text (Stufe · Funktion)
    expect(blockBody(html, "c").replace(/<[^>]*>/g, "")).toContain("V7 · D");
    expect(blockBody(html, "c")).toMatch(/class="fn fn-D\b/);
  });

  it("Abzeichen unten rechts: festgenagelt (Lucide-Pin); schmal nur ein Punkt, Hinweis für Bildschirmleser", () => {
    load([
      { id: "a", chord: makeChord("C", "maj", { pinned: true }), beats: 4 },
      { id: "b", chord: makeChord("F", "maj", { pinned: true }), beats: 1 },
    ]);
    const html = render(Timeline).body;
    const [wide, narrow] = blocks(html);
    expect(wide).toContain('data-badges="inline"');
    expect(blockBody(html, "a")).toMatch(/class="badge pinned[^"]*"[^>]*aria-label="festgenagelt"[\s\S]*<svg/);
    expect(narrow).toContain('data-badges="dot"');
    expect(blockBody(html, "b")).toMatch(/class="dot\b/);
    expect(blockBody(html, "b")).not.toMatch(/class="badge pinned/);
    expect(text(blockBody(html, "b"))).toContain("festgenagelt");
  });

  it("ohne Abzeichen weder Punkt noch Abzeichen", () => {
    load([{ id: "a", chord: makeChord("C", "maj"), beats: 1 }]);
    const html = render(Timeline).body;
    expect(blocks(html)[0]).toContain('data-badges="none"');
    expect(blockBody(html, "a")).not.toMatch(/class="(dot|badges)\b/);
  });

  it("N.C. schraffiert mit „N.C.“, ohne Funktion", () => {
    load([
      { id: "a", chord: makeChord("C", "maj"), beats: 4 },
      { id: "n", chord: null, beats: 4 },
    ]);
    const html = render(Timeline).body;
    expect(blocks(html)[1]).toMatch(/class="block nc fn-none/);
    expect(text(blockBody(html, "n"))).toContain("N.C.");
  });
});

describe("Melodiespur", () => {
  it("ohne Melodie eine Zeile mit „+ Melodie“, die Spur selbst fehlt", () => {
    load([{ id: "a", chord: makeChord("C", "maj"), beats: 4 }]);
    const html = render(Timeline).body;
    expect(html).toMatch(/class="lane-empty\b/);
    expect(html).toMatch(/<button class="add-melody[^"]*"[^>]*title="Melodie eingeben: Schritt-Eingabe einschalten[^"]*"[^>]*>[\s\S]*?Melodie<\/button>/);
    expect(html).not.toMatch(/class="lane[\s"]/);
  });

  it("ohne Akkorde: kein „+ Melodie“, der Hinweis steht in der Akkordspur", () => {
    load([]);
    const html = render(Timeline).body;
    expect(html).not.toMatch(/class="add-melody/);
    expect(html).toMatch(/class="track[^"]*"[^>]*>[\s\S]*?<p class="empty[^"]*">Akkorde aus der Palette/);
  });

  it("mit Schritt-Eingabe bzw. Melodie: volle Spur", () => {
    load([{ id: "a", chord: makeChord("C", "maj"), beats: 4 }]);
    h.input.stepOn = true;
    h.input.melodyMode = true;
    expect(render(Timeline).body).toMatch(/class="lane[\s"]/);
    h.input.stepOn = false;
    h.input.melodyMode = false;
    project.load({
      ...project.toData(),
      items: [{ id: "a", chord: makeChord("C", "maj"), beats: 4, melody: [{ at: 0, beats: 1, pitch: 72, velocity: 100 }] }],
    });
    const html = render(Timeline).body;
    expect(html).toMatch(/class="lane\b[^"]*"[^>]*height: 64px/);
    expect(html).not.toMatch(/class="lane-empty\b/);
  });

  it("Leiste der Schritt-Eingabe direkt über der Melodiespur", () => {
    load([{ id: "a", chord: makeChord("C", "maj"), beats: 4 }]);
    const html = render(Timeline).body;
    const bar = html.indexOf('class="step-bar');
    expect(bar).toBeGreaterThan(html.indexOf('class="ruler'));
    expect(bar).toBeLessThan(html.indexOf('class="lane-empty'));
  });
});

describe("Zoom", () => {
  const zoomButtons = (html: string) =>
    [...html.matchAll(/<button[^>]*aria-label="(Verkleinern|Vergrößern|Einpassen)"[^>]*>/g)].map((m) => m[0]);
  const blockWidth = (html: string) => blocks(html)[0].match(/width: ([\d.]+)px/)?.[1];

  beforeEach(() => {
    uiSettings.view.zoom = 36;
    uiSettings.view.zoomFit = false;
    load([{ id: "a", chord: makeChord("C", "maj"), beats: 4 }]);
  });

  it("Knöpfe − / + / Einpassen im Kopf, Hinweis aufs Mausrad im title", () => {
    const { body } = render(Timeline);
    expect(body).toContain('role="group" aria-label="Zoom"');
    const [out, inn, fit] = zoomButtons(body);
    // je Plattform ⌘ bzw. Strg (die Testumgebung kann beides sein)
    expect(out).toMatch(/title="Verkleinern \((⌘|Strg) \+ Mausrad\)"/);
    expect(inn).toMatch(/title="Vergrößern \((⌘|Strg) \+ Mausrad\)"/);
    expect(fit).toContain('aria-pressed="false"');
    expect(blockWidth(body)).toBe(String(4 * 36 - 3));
  });

  it("die gemerkte Stufe bestimmt die Breite; am Ende der Stufen ist der Knopf gesperrt (aria-disabled, behält den Fokus)", () => {
    uiSettings.view.zoom = 64;
    let html = render(Timeline).body;
    expect(blockWidth(html)).toBe(String(4 * 64 - 3));
    expect(zoomButtons(html)[1]).toContain('aria-disabled="true"');
    expect(zoomButtons(html)[0]).toContain('aria-disabled="false"');
    expect(zoomButtons(html)[1]).not.toMatch(/ disabled/);
    uiSettings.view.zoom = 24;
    html = render(Timeline).body;
    expect(blockWidth(html)).toBe(String(4 * 24 - 3));
    expect(zoomButtons(html)[0]).toContain('aria-disabled="true"');
  });

  it("Einpassen als Schalter (ohne gemessene Breite gilt die gemerkte Stufe)", () => {
    uiSettings.view.zoomFit = true;
    const html = render(Timeline).body;
    expect(zoomButtons(html)[2]).toContain('aria-pressed="true"');
    expect(blockWidth(html)).toBe(String(4 * 36 - 3));
  });
});
