import { describe, expect, it } from "vitest";

/**
 * Die Web-Fassung liegt unter einem Unterpfad (`/Chordweave/`, Vite-Option `base`). Absolute Pfade ab der Wurzel
 * zeigten dort ins Leere – Dateien werden deshalb über `import.meta.env.BASE_URL` bzw. relativ angesprochen.
 */

const glob = (files: Record<string, string>) =>
  Object.entries(files).map(([path, code]) => [path.slice(1), code] as const);

/** Quelltexte ohne diese Datei (sie nennt die Muster selbst). */
const SOURCES = [
  ...glob(import.meta.glob<string>("/src/**/*.{ts,js,svelte,css,html}", { query: "?raw", import: "default", eager: true })),
  ...glob(import.meta.glob<string>("/index.html", { query: "?raw", import: "default", eager: true })),
].filter(([path]) => path !== "src/baseUrl.test.ts");

/** Dateien, die Vite unverändert in den Build kopiert. */
const PUBLIC = import.meta.glob("/public/*", { query: "?url" });

/** Absolute Pfade ab der Wurzel des Servers. */
const ROOT_PATHS = ['"/licenses/', "url(/", 'url("/', "url('/", 'href="/', 'src="/'];

/** Lizenztexte und Build-Dateien ab der Wurzel, in jeder Art von Anführungszeichen. */
const ROOT_DIRS = /["'`]\/(licenses|assets)\//;

function rootPathHits(path: string, code: string): string[] {
  return code.split("\n").flatMap((line, i) => [
    ...ROOT_PATHS.filter((p) => line.includes(p)).map((p) => `${path}:${i + 1}: ${p} – ${line.trim()}`),
    ...(ROOT_DIRS.test(line) ? [`${path}:${i + 1}: ${line.trim()}`] : []),
  ]);
}

describe("Pfade unabhängig vom Basispfad der Web-Fassung", () => {
  it("liest Quelltexte und index.html", () => {
    expect(SOURCES.some(([path]) => path === "index.html")).toBe(true);
    expect(SOURCES.length).toBeGreaterThan(100);
  });

  it("erkennt Pfade ab der Wurzel in allen Anführungszeichen", () => {
    for (const line of ["fetch('/licenses/x.txt')", "fetch(`/assets/x.js`)", 'fetch("/assets/x.js")', 'href="/x.css"', "url(/x.woff2)"]) {
      expect(rootPathHits("x.ts", line), line).toHaveLength(1);
    }
    expect(rootPathHits("x.ts", 'fetch(import.meta.env.BASE_URL + "licenses/x.txt")')).toEqual([]);
  });

  it("kein Pfad ab der Wurzel in src/ und index.html", () => {
    expect(SOURCES.flatMap(([path, code]) => rootPathHits(path, code))).toEqual([]);
  });

  it("Favicon relativ aus public/ (der Browser fragt sonst die Wurzel des Servers)", () => {
    const html = SOURCES.find(([path]) => path === "index.html")![1];
    const href = html.match(/<link rel="icon"[^>]* href="([^"]+)"/)?.[1];
    expect(href).toMatch(/^\.\/[\w.-]+$/);
    expect(Object.keys(PUBLIC)).toContain(`/public/${href!.slice(2)}`);
  });
});
