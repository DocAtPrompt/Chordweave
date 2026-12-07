import { describe, expect, it } from "vitest";
import pkg from "../../package.json";
import { INSTRUMENTS } from "../audio/instruments";
import { SAMPLE_SOURCES, THIRD_PARTY } from "./thirdParty";
import npmPackages from "../../public/licenses/npm-packages.txt?raw";
import rustCrates from "../../public/licenses/rust-crates.txt?raw";

/** Mitgelieferte Lizenztexte, Schlüssel = Dateiname unter `public/licenses/`. */
const LICENSE_FILES = Object.keys(import.meta.glob("/public/licenses/*", { query: "?raw" })).map((path) =>
  path.slice("/public/licenses/".length),
);

/** Einzelne Kennungen eines SPDX-Ausdrucks (auch „MIT/Apache-2.0“), Ausnahmen nach WITH eingeschlossen. */
function spdxIds(expression: string): string[] {
  return expression
    .split(/\s+(?:OR|AND|WITH)\s+|\/|[()]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Kennungen der Standardtext-Abschnitte („### Standard text [MIT]“). */
function headings(text: string): string[] {
  return [...text.matchAll(/^### Standard text \[([^\]]+)\]/gm)].map((m) => m[1]);
}

describe("Fremd-Lizenzen", () => {
  it("jede Laufzeit-Abhängigkeit steht in der Liste", () => {
    for (const name of Object.keys(pkg.dependencies)) {
      expect(THIRD_PARTY.some((t) => t.kind === "npm" && t.name === name), name).toBe(true);
    }
  });

  it("Schriften, Symbole, VexFlow-Schriften, Sammeldateien", () => {
    const names = THIRD_PARTY.map((t) => t.name);
    for (const name of ["Inter", "Source Serif 4", "JetBrains Mono", "Noto Music", "Lucide", "Bravura", "Academico"]) {
      expect(names).toContain(name);
    }
    const files = THIRD_PARTY.map((t) => t.file);
    expect(files).toContain("npm-packages.txt");
    expect(files).toContain("rust-crates.txt");
  });

  it("jede Datei existiert", () => {
    for (const t of THIRD_PARTY) {
      if (t.file !== undefined) expect(LICENSE_FILES, t.name).toContain(t.file);
    }
  });

  it("jeder Eintrag hat Lizenz und Link", () => {
    for (const t of THIRD_PARTY) {
      expect(t.license.trim(), t.name).not.toBe("");
      expect(t.url, t.name).toMatch(/^https:\/\//);
    }
  });

  it("rust-crates.txt: zu jeder genannten Lizenz-Kennung ein Volltext, jeder Verweis auf einen Text existiert", () => {
    const named = new Set([...rustCrates.matchAll(/^ {2}License: (.+)$/gm)].flatMap((m) => spdxIds(m[1])));
    expect(named.size).toBeGreaterThan(1);
    const standard = headings(rustCrates);
    for (const id of named) expect(standard, id).toContain(id);
    const own = new Set([...rustCrates.matchAll(/^### License text #(\d+) /gm)].map((m) => m[1]));
    const refs = [...rustCrates.matchAll(/^ {2}License texts: (#.+)$/gm)].flatMap((m) => m[1].match(/\d+/g) ?? []);
    expect(refs.length).toBeGreaterThan(0);
    for (const n of refs) expect(own, `#${n}`).toContain(n);
  });

  it("npm-packages.txt: jeder Verweis auf einen Standardtext hat seinen Volltext", () => {
    const refs = [...npmPackages.matchAll(/see the standard text of (.+) at the end/g)].flatMap((m) => m[1].split(", "));
    const standard = headings(npmPackages);
    for (const id of refs) expect(standard, id).toContain(id);
  });

  it("jeder Sample-Klang hat eine Quelle", () => {
    const sampleIds = INSTRUMENTS.filter((i) => i.kind === "sample").map((i) => i.id);
    expect(sampleIds.length).toBeGreaterThan(0);
    for (const id of sampleIds) {
      expect(SAMPLE_SOURCES.some((s) => s.instrument === id), id).toBe(true);
    }
    for (const s of SAMPLE_SOURCES) {
      expect(s.license.trim(), s.instrument).not.toBe("");
      expect(s.source.trim(), s.instrument).not.toBe("");
      expect(s.url, s.instrument).toMatch(/^https:\/\//);
    }
  });
});
