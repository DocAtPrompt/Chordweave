import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";

// Bauteile der Werkbank serverseitig gerendert (kein DOM): Trenner, Reiterbereich, Popover, Ansicht.
vi.mock("./Palette.svelte", async () => ({ default: (await import("../testing/Stub.svelte")).default }));
vi.mock("./Inspector.svelte", async () => ({ default: (await import("../testing/Stub.svelte")).default }));
vi.mock("./melodyActions", () => ({ addNoteAt: () => {}, clickLane: () => {}, selectNote: () => {}, setNoteLength: () => {} }));
vi.mock("./SideContent.svelte", async () => ({ default: (await import("../testing/Stub.svelte")).default }));

const { default: Splitter } = await import("./Splitter.svelte");
const { default: TabArea } = await import("./TabArea.svelte");
const { default: ViewMenu } = await import("./ViewMenu.svelte");
const { default: MelodyLane } = await import("./MelodyLane.svelte");

const noop = () => {};

describe("Trenner", () => {
  it("role=separator mit Ausrichtung, Wert, Grenzen und Beschriftung, per Tab erreichbar", () => {
    const { body } = render(Splitter, {
      props: { orientation: "vertical", value: 360.4, min: 280, max: 560, label: "Breite der Palette", onchange: noop, oncommit: noop, onreset: noop },
    });
    expect(body).toContain('role="separator"');
    expect(body).toContain('aria-orientation="vertical"');
    expect(body).toContain('aria-valuenow="360"');
    expect(body).toContain('aria-valuemin="280"');
    expect(body).toContain('aria-valuemax="560"');
    expect(body).toContain('aria-label="Breite der Palette"');
    expect(body).toContain('tabindex="0"');
  });
});

describe("Reiterbereich", () => {
  it("Reiterleiste mit roving tabindex und Reiterfeld", () => {
    const { body } = render(TabArea, { props: { tabs: ["inspector", "suggest", "melody"], selected: "suggest", onselect: noop } });
    expect(body).toContain('role="tablist"');
    const tabs = [...body.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map((m) => m[0]);
    expect(tabs).toHaveLength(3);
    expect(tabs.map((t) => /aria-selected="true"/.test(t))).toEqual([false, true, false]);
    expect(tabs.map((t) => /tabindex="0"/.test(t))).toEqual([false, true, false]);
    expect(tabs[1]).toContain('id="area-tab-suggest"');
    expect(body).toContain('role="tabpanel"');
    expect(body).toContain('aria-labelledby="area-tab-suggest"');
  });
  it("Kurzbeschriftungen mit vollem Namen als Tooltip, Reiterfeld per Tab erreichbar", () => {
    const { body } = render(TabArea, { props: { tabs: ["palette", "inspector", "reharm", "modulate"], selected: "reharm", onselect: noop } });
    const tabs = [...body.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map((m) => m[0]);
    expect(tabs.map((t) => /title="([^"]*)"/.exec(t)?.[1])).toEqual(["Palette", "Inspektor", "Reharmonisieren", "Modulieren"]);
    // Bildschirmleser lesen den vollen Namen, nicht die Kurzform.
    expect(tabs.map((t) => /aria-label="([^"]*)"/.exec(t)?.[1])).toEqual(["Palette", "Inspektor", "Reharmonisieren", "Modulieren"]);
    expect(body).toMatch(/<div[^>]*role="tabpanel"[^>]*tabindex="0"/);
  });
  it("mit nur einem Reiter keine Reiterleiste", () => {
    const { body } = render(TabArea, { props: { tabs: ["inspector"], selected: "inspector", onselect: noop } });
    expect(body).not.toContain('role="tablist"');
    expect(body).toContain("stub");
  });
});

describe("Ansicht in der Kopfleiste", () => {
  it("Symbol-Knopf mit Beschriftung, Popover geschlossen", () => {
    const { body } = render(ViewMenu);
    expect(body).toMatch(/<button[^>]*class="icon-btn"[^>]*aria-label="[^"]+"[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"/);
    expect(body).toContain("<svg");
    expect(body).not.toContain('class="popover');
  });
});

describe("Melodiespur in der Werkbank", () => {
  it("Höhe als Eigenschaft (wächst mit der Timeline)", () => {
    const { body } = render(MelodyLane, {
      props: { ppb: 36, width: 288, bars: [], selected: null, cursor: null, end: 8, notes: [], height: 90 },
    });
    expect(body).toContain("height: 90px");
  });
});
