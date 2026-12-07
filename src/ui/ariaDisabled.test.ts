import { describe, expect, it } from "vitest";

const raw = import.meta.glob<string>(["/src/ui/Timeline.svelte", "/src/ui/Inspector.svelte", "/src/ui/TransposeDialog.svelte", "/src/app.css"], {
  query: "?raw", import: "default", eager: true,
});

// Knopfpaare an einer Grenze (Zoom − / +, Lage − / +): `aria-disabled` statt `disabled` – ein gesperrter Knopf verliert
// sonst den Fokus an BODY, sobald die Grenze erreicht ist. Der Klick bleibt an der Grenze wirkungslos.
describe("Knopfpaare an der Grenze behalten den Fokus", () => {
  it("Zoom − / + der Timeline", () => {
    const src = raw["/src/ui/Timeline.svelte"];
    expect(src).not.toMatch(/ disabled=\{!canZoom/);
    expect(src.match(/aria-disabled=\{!canZoom\(ppb, -?1\)\}/g)?.length).toBe(2);
  });
  it("Lage − / + im Inspektor", () => {
    const src = raw["/src/ui/Inspector.svelte"];
    expect(src).not.toMatch(/ disabled=\{chord\.octave/);
    expect(src).toMatch(/aria-disabled=\{chord\.octave <= OCTAVE_MIN\}/);
    expect(src).toMatch(/aria-disabled=\{chord\.octave >= OCTAVE_MAX\}/);
  });
  it("Halbtöne − / + im Transponieren-Fenster", () => {
    const src = raw["/src/ui/TransposeDialog.svelte"];
    expect(src).not.toMatch(/ disabled=\{dlg\.semis/);
    expect(src).toMatch(/aria-disabled=\{dlg\.semis <= MIN_SEMIS\}/);
    expect(src).toMatch(/aria-disabled=\{dlg\.semis >= MAX_SEMIS\}/);
  });
  it("Aussehen wie gesperrt (app.css)", () => {
    expect(raw["/src/app.css"]).toMatch(/button\[aria-disabled="true"\][^{]*\{[^}]*opacity: 0\.45/);
  });
});
