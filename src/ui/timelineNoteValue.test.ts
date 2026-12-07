import { describe, expect, it } from "vitest";
import source from "./Timeline.svelte?raw";

// Notenwert für den Doppelklick in die Melodiespur auch ohne Eingabe-Leiste: Wahlschalter im Kopf der Timeline,
// gemeinsam mit der Schritt-Eingabe; punktierte 16tel gibt es nicht (nicht im 16tel-Raster).
describe("Timeline: Notenwert der Melodiespur", () => {
  it("Wahlschalter setzt Länge und Punktierung der Schritt-Eingabe, ohne punktierte 16tel", () => {
    expect(source).toMatch(/<select value=\{noteValue\}/);
    expect(source).toContain("setStepLength(v.length as StepLength);");
    expect(source).toContain("setStepDotted(v.dotted);");
    expect(source).toContain('(length === "sixteenth" ? [false] : [false, true])');
  });
});
