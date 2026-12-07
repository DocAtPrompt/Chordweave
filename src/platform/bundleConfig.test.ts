import { describe, expect, it } from "vitest";

/**
 * Dateizuordnungen der Pakete: Tauri legt die Plattform-Datei per JSON Merge Patch (RFC 7396) über die Basis – Listen
 * werden ersetzt, nicht ergänzt. Windows (NSIS) darf „.json“ nicht übernehmen (APP_ASSOCIATE machte Chordweave zum
 * Standardprogramm aller JSON-Dateien und löschte die Zuordnung bei der Deinstallation).
 */
const CONFIGS = import.meta.glob<string>("/src-tauri/tauri*.conf.json", { query: "?raw", import: "default", eager: true });
const read = (name: string) => JSON.parse(CONFIGS[`/src-tauri/${name}`]) as Record<string, unknown>;

function mergePatch(target: unknown, patch: unknown): unknown {
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) return patch;
  const out: Record<string, unknown> = typeof target === "object" && target && !Array.isArray(target) ? { ...(target as object) } : {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k];
    else out[k] = mergePatch(out[k], v);
  }
  return out;
}

const extensions = (config: unknown) =>
  ((config as { bundle: { fileAssociations: { ext: string[] }[] } }).bundle.fileAssociations).flatMap((a) => a.ext);

describe("Dateizuordnungen je Plattform", () => {
  const base = read("tauri.conf.json");
  it("Basis und Windows: nur .chordweave", () => {
    expect(extensions(base)).toEqual(["chordweave"]);
    expect(extensions(mergePatch(base, read("tauri.windows.conf.json")))).toEqual(["chordweave"]);
  });
  it("macOS: .chordweave und (als Alternative) .json", () => {
    expect(extensions(mergePatch(base, read("tauri.macos.conf.json")))).toEqual(["chordweave", "json"]);
  });
});

/**
 * Angaben zum Paket: Herausgeber (Windows-Installer „Manufacturer“, Debian „Maintainer“), Copyright (macOS
 * `NSHumanReadableCopyright`) und Kurzbeschreibung – englisch wie die Basis der Dateiart; Urheber ist das Pseudonym.
 */
const CARGO = import.meta.glob<string>("/src-tauri/Cargo.toml", { query: "?raw", import: "default", eager: true })["/src-tauri/Cargo.toml"];
const cargoField = (key: string) => new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, "m").exec(CARGO)?.[1];

describe("Herausgeber und Projektangaben", () => {
  const bundle = (read("tauri.conf.json") as { bundle: Record<string, unknown> }).bundle;
  it("Herausgeber und Copyright im Bundle", () => {
    expect(bundle.publisher).toBe("DocAtPrompt");
    expect(bundle.copyright).toBe("Copyright © 2026 DocAtPrompt");
  });
  it("Kurzbeschreibung englisch und kurz", () => {
    expect(bundle.shortDescription).toMatch(/^[\x20-\x7e]+$/);
    expect(String(bundle.shortDescription).length).toBeLessThanOrEqual(80);
  });
  it("Cargo.toml: Repository, englische Beschreibung, Lizenz, Urheber", () => {
    expect(cargoField("repository")).toBe("https://github.com/DocAtPrompt/Chordweave");
    expect(cargoField("description")).toMatch(/^[A-Z][\x20-\x7e]{20,100}$/);
    expect(cargoField("license")).toBe("GPL-3.0-or-later");
    expect(CARGO).toMatch(/^authors = \["DocAtPrompt"\]$/m);
  });
});

describe("Mac-Pakete", () => {
  // Ohne Apple-Entwicklerkonto ad hoc signiert („-“): ohne gültige Signatur meldet macOS eine heruntergeladene App als
  // „beschädigt“ statt nur als „nicht verifiziert“. Lokal nur die App: das Disk-Image richtet sein Fenster per
  // AppleScript im Finder ein (braucht die Freigabe der Finder-Steuerung); der Release-Workflow fordert es mit
  // `--bundles app,dmg` an.
  const mac = mergePatch(read("tauri.conf.json"), read("tauri.macos.conf.json")) as {
    bundle: { targets: string[]; macOS: { signingIdentity?: string } };
  };
  it("lokal nur die App, ad hoc signiert", () => {
    expect(mac.bundle.targets).toEqual(["app"]);
    expect(mac.bundle.macOS.signingIdentity).toBe("-");
  });
});

/**
 * Finder-Art der Projektdateien: Der Finder zeigt `CFBundleTypeName` bzw. `UTTypeDescription` – Basis englisch
 * (Entwicklungssprache des Pakets), Übersetzungen über `InfoPlist.strings` in `de.lproj`/`en.lproj` (Schlüssel ist der
 * Text der Basis). Die Dateien kommen über `bundle.macOS.files` ins Paket (Contents/Resources).
 */
const STRINGS = import.meta.glob<string>("/src-tauri/macos/*.lproj/InfoPlist.strings", { query: "?raw", import: "default", eager: true });

/** "Schlüssel" = "Wert"; – einfache Form ohne Escapes. */
function parseStrings(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of text.matchAll(/^\s*"([^"]+)"\s*=\s*"([^"]*)"\s*;\s*$/gm)) out.set(m[1], m[2]);
  return out;
}

describe("Lokalisierte Dateiart (macOS)", () => {
  const mac = mergePatch(read("tauri.conf.json"), read("tauri.macos.conf.json")) as {
    bundle: { fileAssociations: { name: string; description?: string; exportedType?: unknown }[]; macOS: { files: Record<string, string>; minimumSystemVersion: string } };
  };
  const own = mac.bundle.fileAssociations.filter((a) => a.exportedType);

  it("Basis englisch, Paket enthält de.lproj und en.lproj", () => {
    expect(own.map((a) => [a.name, a.description])).toEqual([["Chordweave Project", "Chordweave Project"]]);
    expect(mac.bundle.macOS.files).toEqual({
      "Resources/de.lproj/InfoPlist.strings": "macos/de.lproj/InfoPlist.strings",
      "Resources/en.lproj/InfoPlist.strings": "macos/en.lproj/InfoPlist.strings",
    });
    expect(mac.bundle.macOS.minimumSystemVersion).toBe("11.0");
  });

  it("jede Sprache übersetzt Name und Beschreibung der Dateiart", () => {
    const de = parseStrings(STRINGS["/src-tauri/macos/de.lproj/InfoPlist.strings"] ?? "");
    const en = parseStrings(STRINGS["/src-tauri/macos/en.lproj/InfoPlist.strings"] ?? "");
    for (const a of own) {
      for (const key of [a.name, a.description!]) {
        expect(de.get(key)).toBe("Chordweave-Projekt");
        expect(en.get(key)).toBe("Chordweave Project");
      }
    }
  });
});
