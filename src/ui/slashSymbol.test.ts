import { describe, expect, it } from "vitest";
import suggestions from "./Suggestions.svelte?raw";
import modulate from "./ModulatePanel.svelte?raw";
import reharm from "./ReharmPanel.svelte?raw";
import controller from "./ControllerDialog.svelte?raw";
import input from "../inputService.svelte.ts?raw";
import { makeChord, shownSymbol, slotSymbol } from "../theory";

// Texte über Timeline-Akkorde zeigen das Symbol wie Timeline und Inspektor – über die gemeinsame Anzeige-Funktion
// `shownSymbol` (neue Darstellung: Umkehrung = Bass als Slash, „G/B“).
describe("Slash-Symbol auch in Vorschlägen, Modulation, Reharmonisierung, Pad-Hinweisen und Controller-Dialog", () => {
  it("shownSymbol: neue Darstellung mit Slash, alte ohne", () => {
    expect(shownSymbol({ ...makeChord("G", "maj", { inversion: 1 }), split: true })).toBe("G/B");
    expect(shownSymbol(makeChord("G", "maj", { inversion: 1 }))).toBe("G");
  });
  it("slotSymbol: Akkord wie shownSymbol, N.C. als „N.C.“", () => {
    const c = { ...makeChord("G", "maj", { inversion: 1 }), split: true as const };
    expect(slotSymbol(c)).toBe(shownSymbol(c));
    expect(slotSymbol(null)).toBe("N.C.");
  });
  it("die Anzeigestellen verwenden shownSymbol (Timeline-Plätze mit N.C.: slotSymbol)", () => {
    expect(suggestions).toContain('t("suggestions.after", { chord: shownSymbol(reference.ref)');
    expect(modulate).toContain('t("modulate.fromReference", { chord: shownSymbol(reference.ref)');
    expect(modulate).toContain("r.chords.map(shownSymbol)");
    expect(reharm).toContain("selection.map((i) => slotSymbol(i.chord))");
    expect(reharm).toContain("{slotSymbol(c)}");
    expect(controller).not.toContain("chordSymbol(");
    expect(input).toContain('t("toasts.padAssigned", { pad: padNumber(pick.bank, pick.index), chord: shownSymbol(snap) })');
    expect(input).toContain('t("toasts.hitPadFor", { chord: shownSymbol(snap)');
  });
});
