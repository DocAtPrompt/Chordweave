import { describe, expect, it } from "vitest";
import source from "./Suggestions.svelte?raw";

const style = source.slice(source.indexOf("<style>"));
const rule = (selector: string): string => {
  const start = style.indexOf(`  ${selector} {`);
  expect(start, `Regel ${selector}`).toBeGreaterThanOrEqual(0);
  return style.slice(start, style.indexOf("}", start));
};

// Die Spalte bzw. der Reiterbereich scrollt als Ganzes; eigene Scrollflächen je Gruppe schnitten Einträge ab, obwohl
// darunter Platz frei war.
describe("Vorschläge ohne eigene Scrollflächen je Gruppe", () => {
  it("die Listen sind nicht in der Höhe begrenzt und scrollen nicht in sich", () => {
    expect(rule(".list")).not.toMatch(/max-height|overflow/);
  });
  it("„alle zeigen“ steht in der Kopfzeile ohne float (sonst wird die Liste darunter schmaler)", () => {
    expect(style).not.toMatch(/float\s*:/);
    expect(rule("h3")).toMatch(/display:\s*flex/);
    expect(rule(".all")).toMatch(/margin-left:\s*auto/);
  });
});
