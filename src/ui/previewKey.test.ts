import { describe, expect, it } from "vitest";
import library from "./LibraryDialog.svelte?raw";
import generator from "./GeneratorPanel.svelte?raw";
import modulate from "./ModulatePanel.svelte?raw";

// Vorschau = Ergebnis auch, wenn das Übernehmen einen Tonartwechsel setzt – die Vorschau bekommt dieselbe Tonart wie
// `insertMany(…, key)` bzw. `insertRoute(…, key)` (Einfügestelle `PreviewPlace.key`).
describe("Vorschauen rechnen in der Tonart des Übernehmens", () => {
  it("Vorlagen und Generator: Tonart an der Bezugsstelle, Vorschau je Einfügeart wie das Einfügen", () => {
    for (const src of [library, generator]) {
      expect(src).toMatch(/insertMany\([^\n]*, mode, undefined, key, meter\)/);
      expect(src).toMatch(/insertPreview\([^\n]*, mode, key, meter\)/);
      expect(src).not.toMatch(/togglePreview\(/);
    }
  });
  it("Modulation: Zieltonart nur mit „Tonartwechsel setzen“", () => {
    expect(modulate).toMatch(/insertRoute\(r\.chords, r\.beats, switchKey \? target : null\)/);
    // Einfügestelle wie beim Übernehmen (Bezug auf einem N.C.: Ersetzen der N.C.-Plätze)
    expect(modulate).toMatch(/insertPlace\("route", r\.beats, switchKey \? target : null\)/);
    expect(modulate).toMatch(/togglePreview\([^\n]*, place\)/);
  });
});
