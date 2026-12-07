import { describe, expect, it } from "vitest";
import { commentTexts, findNotes, type SourceLang } from "./testing/commentScan";

/**
 * Kommentare und Testnamen begründen in der Sache: ohne Verweise auf Durchsichten, Entwurfsdokumente, Fragerunden
 * oder Ausbaustufen, ohne private Begriffe und lokale Pfade (Muster in `testing/commentScan.ts`). Die Herkunft einer
 * Entscheidung steht im Commit-Text.
 */

/**
 * Bereiche, deren Kommentare noch umformuliert werden (Präfix des Pfads; das längste passende Präfix gewinnt, „src/“
 * steht also nur für die Dateien direkt unter `src/` und in Ordnern ohne eigenen Eintrag). Wird Bereich für Bereich
 * leer; ein Eintrag ohne Treffer ist veraltet und muss entfernt werden.
 */
const PENDING: string[] = [];

/**
 * Begründete Ausnahmen: Datei und ein Ausschnitt des Kommentars bzw. Testnamens, der den Treffer enthält.
 * - `notation/melodySpelling.ts`: die Ausschnitte nennen Nummern der Schreibregeln dieses Moduls (Regel 1, 2 und eine
 *   Unterregel der dritten), keine Ausbaustufe.
 */
const ALLOWED: { file: string; line: string }[] = [
  { file: "src/notation/melodySpelling.ts", line: "Regeln 1, 2, 3b" },
  { file: "src/notation/melodySpelling.ts", line: "(Regel 3b)" },
];

const glob = (files: Record<string, string>) =>
  Object.entries(files).map(([path, code]) => [path.slice(1), code] as const);

/** Quelltexte, Schlüssel ohne führenden Schrägstrich („src/…“); Vite liest sie roh ein (keine Node-Typen). */
const SOURCES: (readonly [string, string])[] = [
  ...glob(import.meta.glob<string>("/src/**/*.{ts,svelte,css}", { query: "?raw", import: "default", eager: true })),
  ...glob(import.meta.glob<string>("/src-tauri/src/**/*.rs", { query: "?raw", import: "default", eager: true })),
  ...glob(import.meta.glob<string>("/scripts/app.mjs", { query: "?raw", import: "default", eager: true })),
];

function langOf(path: string): SourceLang {
  if (path.endsWith(".rs")) return "rust";
  if (path.endsWith(".svelte")) return "svelte";
  if (path.endsWith(".css")) return "css";
  return "ts";
}

function areaOf(path: string): string | undefined {
  return PENDING.filter((prefix) => path.startsWith(prefix)).sort((a, b) => b.length - a.length)[0];
}

interface Finding {
  file: string;
  line: number;
  text: string;
  hits: string[];
}

const FINDINGS: Finding[] = SOURCES.flatMap(([file, code]) =>
  commentTexts(code, langOf(file))
    .map((c) => ({ file, line: c.line, text: c.text.trim(), hits: findNotes(c.text) }))
    .filter((f) => f.hits.length > 0)
    .filter((f) => !ALLOWED.some((a) => a.file === f.file && f.text.includes(a.line))),
);

describe("Kommentare und Testnamen ohne Arbeitsnotizen", () => {
  it("liest die Quelltexte", () => {
    const files = new Map(SOURCES);
    const probes = ["src/testing/commentScan.test.ts", "src/App.svelte", "src/app.css", "src-tauri/src/main.rs", "scripts/app.mjs"];
    for (const file of probes) {
      expect(files.get(file), file).toMatch(/\S/);
    }
  });

  it("keine Arbeitsnotizen außerhalb noch offener Bereiche", () => {
    const open = FINDINGS.filter((f) => areaOf(f.file) === undefined).map(
      (f) => `${f.file}:${f.line} [${f.hits.join(", ")}] ${f.text}`,
    );
    expect(open).toEqual([]);
  });

  it("jeder offene Bereich hat noch Treffer", () => {
    const stale = PENDING.filter((prefix) => !FINDINGS.some((f) => areaOf(f.file) === prefix));
    expect(stale).toEqual([]);
  });

  it("jede Ausnahme trifft noch eine Stelle mit Treffer", () => {
    const unused = ALLOWED.filter(
      (a) =>
        !SOURCES.some(
          ([file, code]) =>
            file === a.file &&
            commentTexts(code, langOf(file)).some((c) => c.text.includes(a.line) && findNotes(c.text).length > 0),
        ),
    );
    expect(unused).toEqual([]);
  });
});
