import { describe, expect, it } from "vitest";

// VexFlow setzt am <svg> font-family="Bravura,Academico" – eigene Texte im SVG (Stufe, Kurzform, Hinweis „→ G Dur“)
// brauchen eine ausdrückliche Textschrift, sonst übernehmen sie die Notenschrift (winzige Leerzeichen, Rückfall-Schrift).
const page = Object.values(
  import.meta.glob<string>("/src/ui/LeadsheetPage.svelte", { query: "?raw", import: "default", eager: true }),
)[0];
const rule = (cls: string) => page.match(new RegExp(`:global\\(\\.${cls}\\)\\s*\\{([^}]*)\\}`))?.[1] ?? "";

describe("Leadsheet: Textschrift der SVG-Texte", () => {
  it("keine .ls-*-Regel erbt die Schrift", () => {
    expect(page).not.toMatch(/\.ls-[\w-]+\)\s*\{[^}]*font-family:\s*inherit/);
  });
  it("Stufe, Kurzform und Hinweis in der Textschrift des Leadsheets", () => {
    expect(page).toMatch(/\.leadsheet\s*\{[^}]*--ls-text-font:\s*system-ui/);
    for (const cls of ["ls-roman", "ls-tag", "ls-key"]) expect(rule(cls)).toMatch(/font-family:\s*var\(--ls-text-font\)/);
  });
  it("Hinweis „→ G Dur“ gut lesbar (12–13 px)", () => {
    const size = Number(rule("ls-key").match(/font-size:\s*([\d.]+)px/)?.[1]);
    expect(size).toBeGreaterThanOrEqual(12);
    expect(size).toBeLessThanOrEqual(13);
  });
});
