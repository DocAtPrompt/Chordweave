import { describe, expect, it } from "vitest";
import fixture from "./legacyEvents.fixture.json";
import { legacyScenario } from "./legacyScenario";

// Alte Projekte (alte Darstellung, `legacyVoicing`) klingen nach dem Update exakt wie vorher: 120 Zufallsprojekte im
// Format v3 werden geladen und mit je 24 zufälligen Store-Aktionen bearbeitet (Einfügen mit/ohne Stimmführung,
// Vorlagen, Ersetzen, Modulation, Verschieben, Löschen, Inspektor, Neu führen, Transponieren, Rückgängig …); nach jedem
// Schritt werden die Noten-Ereignisse (`renderEvents`, Grundlage von Wiedergabe und Export) und die Akkorde als
// Prüfsumme verglichen. Die Prüfsummen stammen vom Stand vor der getrennten Bass-Stimme: `legacyScenario.ts`
// unverändert auf jenen Stand kopiert, dort `legacyScenario(1000 + i)` für i < 120 ausgegeben.
describe("alte Darstellung: byte-gleiche Noten-Ereignisse wie vor der getrennten Bass-Stimme", () => {
  it("120 Projekte × 24 Aktionen", () => {
    const fails: string[] = [];
    (fixture as string[][]).forEach((expected, i) => {
      const got = legacyScenario(1000 + i);
      const k = got.findIndex((g, j) => g !== expected[j]);
      if (k >= 0 || got.length !== expected.length) fails.push(`${1000 + i} ab Schritt ${k}: ${got[k]} statt ${expected[k]}`);
    });
    expect(fails.slice(0, 10)).toEqual([]);
  }, 60_000);
});
