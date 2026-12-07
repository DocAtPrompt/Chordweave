import { describe, expect, it } from "vitest";
import { de } from "./de";
import { en } from "./en";
import { placeholders, translate } from "./translate";
import type { Messages } from "./types";

describe("translate", () => {
  it("liefert einfache Texte je Sprache", () => {
    expect(translate(de, "de", "common.close")).toBe("Schließen");
    expect(translate(en, "en", "common.close")).toBe("Close");
  });
  it("wählt die Pluralform über count", () => {
    expect(translate(de, "de", "generator.bars", { count: 1 })).toBe("1 Takt");
    expect(translate(de, "de", "generator.bars", { count: 3 })).toBe("3 Takte");
    expect(translate(en, "en", "generator.bars", { count: 0 })).toBe("0 bars");
    expect(translate(en, "en", "generator.bars", { count: 1 })).toBe("1 bar");
  });
  it("Einzeltexte: Plural, Modi, Einheiten, Skala im Fließtext", () => {
    expect(translate(de, "de", "timeline.title", { count: 1 })).toBe("Timeline · 1 Beat");
    expect(translate(de, "de", "timeline.title", { count: 4 })).toBe("Timeline · 4 Beats");
    expect(translate(de, "de", "modulate.modes.major")).toBe("Dur");
    expect(translate(en, "en", "modulate.modes.minor")).toBe("Minor");
    expect(translate(de, "de", "units.secondsUnit")).toBe("s");
    expect(translate(en, "en", "units.secondsUnit")).toBe("s");
    expect(translate(en, "en", "circle.switchesScale", { scale: translate(en, "en", "scalesInline.minor") })).toBe(
      "(switches from minor (Aeolian) to major/minor)",
    );
  });
  it("lässt unbekannte Platzhalter stehen", () => {
    const m = { common: { close: "{x} und {y}" } } as unknown as Messages;
    expect(translate(m, "de", "common.close", { x: 1 })).toBe("1 und {y}");
  });
  it("gibt bei unbekanntem Schlüssel den Schlüssel zurück", () => {
    expect(translate(de, "de", "gibt.es.nicht" as never)).toBe("gibt.es.nicht");
  });
  it("findet Platzhalter sortiert", () => {
    expect(placeholders("{b} vor {a}, {b}")).toEqual(["a", "b", "b"]);
  });
});
