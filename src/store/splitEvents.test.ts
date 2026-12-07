import { describe, expect, it } from "vitest";
import fixture from "./splitEvents.fixture.json";
import { splitScenario } from "./splitScenario";

// Projekte ohne Melodie und ohne N.C. klingen und verhalten sich wie vor der Melodiespur: 80 Zufallsprojekte im Format
// v4 (neue Darstellung, Stile, Nachführen, Tonart- und Taktartwechsel) werden geladen und mit je 30 zufälligen
// Store-Aktionen bearbeitet; nach jedem Schritt werden die Noten-Ereignisse (`renderEvents`) und der Dateitext ohne
// Versionsnummer (IDs durch Positionen ersetzt) als Prüfsumme verglichen. Die Prüfsummen stammen vom Stand vor der
// Melodiespur: `splitScenario.ts` unverändert auf jenen Stand kopiert, dort `splitScenario(2000 + i)` für i < 80
// ausgegeben.
describe("ohne Melodie und N.C.: byte-gleiche Noten-Ereignisse und Dateitexte wie vor der Melodiespur", () => {
  it("80 Projekte × 30 Aktionen", () => {
    const fails: string[] = [];
    (fixture as string[][]).forEach((expected, i) => {
      const got = splitScenario(2000 + i);
      const k = got.findIndex((g, j) => g !== expected[j]);
      if (k >= 0 || got.length !== expected.length) fails.push(`${2000 + i} ab Schritt ${k}: ${got[k]} statt ${expected[k]}`);
    });
    expect(fails.slice(0, 10)).toEqual([]);
  }, 120_000);
});
