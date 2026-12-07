import { describe, expect, it } from "vitest";

/** Dateien, die noch deutsche Texte enthalten dürfen (wird Aufgabe für Aufgabe leer). */
const PENDING: string[] = [];

/** Umlaute/ß oder typische deutsche Wörter. Nur Strings und Markup werden geprüft, nicht Bezeichner. */
const GERMAN = new RegExp(
  "[äöüÄÖÜß]|\\b(?:" +
    [
      // Funktionswörter
      "und", "oder", "nicht", "kein", "keine", "keinen", "der", "die", "das", "dem", "den", "des", "ein", "eine", "einen",
      "mit", "für", "auf", "von", "vom", "zum", "zur", "ist", "sind", "bei", "nach", "ohne", "statt", "aus", "wird",
      "werden", "alle", "zeigen", "dieser", "diese", "noch", "nur", "bis", "zuerst", "danach", "wie", "gilt",
      // Fachwörter und Oberfläche
      "Akkord\\w*", "Takt\\w*", "Tonart", "Tonika", "Dominante", "Subdominante", "Stufe\\w*", "Stimme\\w*",
      "Schritt\\w*", "Vorlage\\w*", "Vorschl\\w*", "Liegend", "Ganze", "Halbe", "Viertel", "Achtel", "Sechzehntel",
      "Orgel", "Gitarre", "Streicher", "Klaviatur", "Taste\\w*", "Leertaste", "Umschalt\\w*", "Regler", "Kanal",
      "Lautstärke", "Raster", "Ansicht", "Datei", "Projekt\\w*", "Neue?", "Speichern", "Laden", "Aufnahme", "Eingang",
      "Ausgang", "verbunden", "wartet", "wählen", "gewählt", "erzeugt", "Nichts", "exportieren", "begrenzt", "Minuten",
      "folgen", "steuert", "legen", "setzen", "ziehen", "Doppelklick", "ganzer", "eigene\\w*", "Einstellung\\w*", "Stopp", "Reharmonisieren", "Modulieren", "Spalte", "Belegung", "Fehler", "Hall",
    ].join("|") +
    ")\\b",
  "i",
);

/** Zeilen mit Entwickler-Ausgaben sind erlaubt (sieht kein Nutzer). */
const DEV_ONLY = /throw new Error\(|console\.(?:error|warn|log)\(/;

/**
 * Quelltexte aller geprüften Dateien, Schlüssel „src/…“. Vite liest sie roh ein – das Projekt hat keine
 * Node-Typen, `node:fs` würde `npm run check` brechen.
 */
const SOURCES: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(["/src/**/*.{ts,svelte}", "!/src/i18n/**", "!/src/**/*.test.ts"], {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  ).map(([path, code]) => [path.slice(1), code]),
);

function stripComments(code: string): string {
  return code
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

const STRING = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;

/**
 * Technischer JSON-Pfad als Template-Literal, z. B. `${path}.den` oder `${path}.groups[${i}]` (Prüffehler-Pfade,
 * unübersetzt): ein Platzhalter, danach nur `.feld` bzw. `[${i}]`.
 */
const TECH_PATH = /^`\$\{\w+\}(?:\.\w+|\[\$\{\w+\}\])+`$/;

/** Platzhalter in Template-Literalen (ohne verschachtelte Klammern). */
const PLACEHOLDER = /\$\{[^{}`]*\}/g;

/** Lizenzkürzel „MIT“ (SPDX, nur in Großbuchstaben) – sonst träfe es das deutsche „mit“. */
const SPDX_MIT = /\bMIT\b/g;

/** Fundstellen „Zeile: Ausschnitt“ mit deutschem Text. */
export function germanHits(path: string, source: string): string[] {
  let code = stripComments(source);
  if (path.endsWith(".svelte")) code = code.replace(/<style[\s\S]*?<\/style>/g, "");
  const lines = code.split("\n");
  const hits = new Set<number>();
  if (path.endsWith(".ts")) {
    // .ts: nur String-Literale, auf dem ganzen Text gesucht (Template-Literale können mehrzeilig sein); gemeldet wird
    // die Zeile, in der das Literal beginnt.
    for (const m of code.matchAll(STRING)) {
      // Platzhalter `${…}` sind Code (z. B. `${m.den}`), nur der Text daneben zählt.
      if (!GERMAN.test(m[0].replace(PLACEHOLDER, "").replace(SPDX_MIT, "")) || TECH_PATH.test(m[0])) continue;
      const line = code.slice(0, m.index).split("\n").length - 1;
      if (!DEV_ONLY.test(lines[line])) hits.add(line);
    }
  } else {
    lines.forEach((line, i) => {
      if (DEV_ONLY.test(line)) return;
      // .svelte: Markup-Text und Attribute zählen ganz; Skriptzeilen mit Deklarationen nur ihre String-Literale.
      const parts = !/^\s*(import|const|let|function|export|if|return)\b/.test(line) ? [line] : (line.match(STRING) ?? []);
      if (parts.some((s) => GERMAN.test(s.replace(SPDX_MIT, "")))) hits.add(i);
    });
  }
  return [...hits].sort((a, b) => a - b).map((i) => `${i + 1}: ${lines[i].trim().slice(0, 100)}`);
}

describe("Wächter: keine deutschen Texte außerhalb von src/i18n", () => {
  const all = Object.keys(SOURCES).sort();
  const report = all.map((p) => ({ p, hits: germanHits(p, SOURCES[p]) }));

  it("nur Dateien aus PENDING enthalten deutsche Texte", () => {
    const offenders = report.filter((r) => r.hits.length && !PENDING.includes(r.p));
    expect(offenders.map((r) => `${r.p}\n  ${r.hits.slice(0, 5).join("\n  ")}`)).toEqual([]);
  });

  it("PENDING enthält keine schon sauberen oder fehlenden Dateien", () => {
    const stale = PENDING.filter((p) => !all.includes(p) || !report.find((r) => r.p === p)?.hits.length);
    expect(stale).toEqual([]);
  });

  it("die Abbauliste ist leer", () => {
    expect(PENDING).toEqual([]);
  });
});

describe("Wächter: Erkennung", () => {
  it("findet deutsche Texte in mehrzeiligen Template-Literalen (.ts) mit der richtigen Zeile", () => {
    const code = ["const a = 1;", "const msg = `Zeile eins", "  Tonart ${a} fehlt`;", 'const b = "ok";'].join("\n");
    expect(germanHits("src/x.ts", code)).toEqual(["2: const msg = `Zeile eins"]);
  });

  it("ignoriert Entwickler-Ausgaben, auch mehrzeilig, und Kommentare", () => {
    const code = [
      "throw new Error(`Tonart", "  fehlt`);", 'console.warn("Akkord fehlt");', "// Tonart im Kommentar", 'const x = "C";',
    ].join("\n");
    expect(germanHits("src/x.ts", code)).toEqual([]);
  });

  it("ignoriert technische JSON-Pfade (`${path}.den`), nicht aber Sätze in Template-Literalen", () => {
    expect(germanHits("src/x.ts", "const a = `${path}.den`;\nconst b = `${i}. Takt`;")).toEqual(["2: const b = `${i}. Takt`;"]);
  });

  it("lässt nur die Pfad-Form durch (`${path}.feld`, `${path}[${i}]`), keine Texte direkt hinter einem Platzhalter", () => {
    const ok = ["`${path}.den`", "`${path}.groups[${i}].den`", "`${p}[${i}].die`", "`${m.num}/${m.den}`"];
    for (const lit of ok) expect(germanHits("src/x.ts", `const a = ${lit};`), lit).toEqual([]);
    const bad = ["`${n}Übernehmen`", "`${n}Takt`", "`${a}${b}Takt`", "`${path}.den/Takt`", "`${a}-Takt`"];
    for (const lit of bad) expect(germanHits("src/x.ts", `const a = ${lit};`), lit).toHaveLength(1);
  });

  it("Lizenzkürzel MIT (groß) ist kein deutsches „mit“", () => {
    expect(germanHits("src/x.ts", 'const a = "MIT";\nconst b = "Apache-2.0 OR MIT";')).toEqual([]);
    expect(germanHits("src/x.ts", 'const a = "Mit Melodie";\nconst b = "MIT und mehr";')).toHaveLength(2);
  });

  it("meldet einzeilige Strings weiterhin je Zeile", () => {
    expect(germanHits("src/x.ts", 'const a = "C";\nconst b = "Neue Akkordfolge";')).toEqual(['2: const b = "Neue Akkordfolge";']);
  });
});
