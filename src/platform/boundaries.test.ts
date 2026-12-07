import { describe, expect, it } from "vitest";

/**
 * Wächter für die Grenzen der Plattform-Teile:
 * (a) `src/platform/**` importiert keine App-Logik – nur `platform/*`, Typen aus `persistence/`; Tauri-Pakete nur in
 *     `src/platform/desktop/`.
 * (b) Tauri-Pakete, `platform/desktop/*` und `desktop.svelte` kommen nie statisch ins Haupt-Bundle: außerhalb der
 *     erlaubten Stellen nur per `import()`.
 * Quellen roh über Vite gelesen (das Projekt hat keine Node-Typen).
 */
const SOURCES: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(["/src/**/*.{ts,svelte}", "!/src/**/*.test.ts"], { query: "?raw", import: "default", eager: true }),
  ).map(([path, code]) => [path.slice(1), code]),
);

const DESKTOP_ONLY = /^@tauri-apps\/|^@crabnebula\//;

interface Import {
  spec: string;
  typeOnly: boolean;
}

function stripComments(code: string): string {
  return code.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

/** Statische Importe bzw. Re-Exporte (ohne `import()`). */
function staticImports(code: string): Import[] {
  const src = stripComments(code);
  const out: Import[] = [];
  for (const m of src.matchAll(/^\s*(?:import|export)\s+(type\s+)?([^;'"]*?)\s*from\s*["']([^"']+)["']/gm)) {
    out.push({ spec: m[3], typeOnly: !!m[1] });
  }
  for (const m of src.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) out.push({ spec: m[1], typeOnly: false });
  return out;
}

/** Relativen Pfad gegen die Datei auflösen („src/…“, ohne Endung). */
function resolve(from: string, spec: string): string {
  if (!spec.startsWith(".")) return spec;
  const parts = from.split("/").slice(0, -1);
  for (const p of spec.split("/")) {
    if (p === "..") parts.pop();
    else if (p !== ".") parts.push(p);
  }
  return parts.join("/");
}

describe("Wächter: Grenzen der Plattform-Teile", () => {
  it("findet Importe auch über mehrere Zeilen, Typ-Importe und Seiteneffekt-Importe", () => {
    const code = `import { a,\n  b } from "./x";\nimport type { T } from "../persistence/y";\nimport "./z";\n// import { c } from "./kommentar";\nconst d = await import("./dyn");`;
    expect(staticImports(code)).toEqual([
      { spec: "./x", typeOnly: false },
      { spec: "../persistence/y", typeOnly: true },
      { spec: "./z", typeOnly: false },
    ]);
  });

  it("src/platform importiert keine App-Logik (nur platform/*, Typen aus persistence/; Tauri nur in desktop/)", () => {
    const files = Object.keys(SOURCES).filter((p) => p.startsWith("src/platform/"));
    expect(files.length).toBeGreaterThan(5);
    const bad: string[] = [];
    for (const file of files) {
      for (const imp of staticImports(SOURCES[file])) {
        const target = resolve(file, imp.spec);
        const ok =
          target.startsWith("src/platform/") ||
          (imp.typeOnly && target.startsWith("src/persistence/")) ||
          (DESKTOP_ONLY.test(imp.spec) && file.startsWith("src/platform/desktop/"));
        if (!ok) bad.push(`${file}: ${imp.spec}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("Tauri, platform/desktop und desktop.svelte nie statisch im Haupt-Bundle (sonst nur per import())", () => {
    const allowed = (file: string) =>
      file.startsWith("src/platform/desktop/") || file === "src/desktop.svelte.ts";
    const bad: string[] = [];
    for (const [file, code] of Object.entries(SOURCES)) {
      if (allowed(file)) continue;
      for (const imp of staticImports(code)) {
        const target = resolve(file, imp.spec);
        if (DESKTOP_ONLY.test(imp.spec) || target.startsWith("src/platform/desktop/") || target === "src/desktop.svelte") {
          bad.push(`${file}: ${imp.spec}`);
        }
      }
    }
    expect(bad).toEqual([]);
    // Die erlaubten dynamischen Wege gibt es wirklich (sonst prüfte der Test nichts).
    expect(SOURCES["src/main.ts"]).toContain('import("./desktop.svelte")');
  });
});
