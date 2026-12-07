/**
 * Fremd-Lizenzen und Klangquellen für „Über Chordweave“. Reine Daten: Namen sind Eigennamen, Lizenzen SPDX-Kürzel;
 * die Texte des Dialogs kommen aus i18n. Lizenztexte liegen unter `public/licenses/` (Vite kopiert sie in den Build,
 * damit liegen sie der Web-App, der Mac-App und dem Windows-Installer bei). Die Sammeldateien `npm-packages.txt` und
 * `rust-crates.txt` erzeugt `npm run licenses` (`scripts/third-party.mjs`) – nach jeder Änderung der Abhängigkeiten
 * neu erzeugen.
 */

export interface ThirdParty {
  name: string;
  kind: "font" | "icons" | "npm" | "rust" | "samples";
  /** SPDX-Ausdruck bzw. Kurzform. */
  license: string;
  url: string;
  /** Lizenztext als Datei unter `public/licenses/`. */
  file?: string;
}

/** Herkunft eines Sample-Klangs; `instrument` = ID der Instrumenten-Registry (Name über i18n `instruments.<id>`). */
export interface SampleSource {
  instrument: string;
  source: string;
  url: string;
  /** Lizenz der Quelle; nicht feststellbar = „laut Quelle“. */
  license: string;
}

const NPM = "npm-packages.txt";

export const THIRD_PARTY: ThirdParty[] = [
  // Eingebettete Schriften (src/assets/fonts/README.md); „Chordweave Serif“ ist Source Serif 4 unter eigenem Namen.
  { name: "Inter", kind: "font", license: "OFL-1.1", url: "https://github.com/rsms/inter", file: "LICENSE-Inter.txt" },
  {
    name: "Source Serif 4",
    kind: "font",
    license: "OFL-1.1",
    url: "https://github.com/adobe-fonts/source-serif",
    file: "LICENSE-SourceSerif4.txt",
  },
  {
    name: "JetBrains Mono",
    kind: "font",
    license: "OFL-1.1",
    url: "https://github.com/JetBrains/JetBrainsMono",
    file: "LICENSE-JetBrainsMono.txt",
  },
  {
    name: "Noto Music",
    kind: "font",
    license: "OFL-1.1",
    url: "https://github.com/notofonts/music",
    file: "LICENSE-NotoMusic.txt",
  },
  // Schriften des Notensatzes, in VexFlow eingebettet (gleiche Dateien wie im Repo vexflow-fonts).
  {
    name: "Bravura",
    kind: "font",
    license: "OFL-1.1",
    url: "https://github.com/steinbergmedia/bravura",
    file: "LICENSE-Bravura.txt",
  },
  {
    name: "Academico",
    kind: "font",
    license: "OFL-1.1",
    url: "https://github.com/vexflow/vexflow-fonts",
    file: "LICENSE-Academico.txt",
  },
  { name: "Lucide", kind: "icons", license: "ISC", url: "https://lucide.dev", file: "LICENSE-Lucide.txt" },
  // Laufzeit-Abhängigkeiten aus package.json; ihre Lizenztexte und die indirekten Pakete stehen in der Sammeldatei.
  {
    name: "@crabnebula/tauri-plugin-drag",
    kind: "npm",
    license: "Apache-2.0 OR MIT",
    url: "https://github.com/crabnebula-dev/drag-rs",
    file: NPM,
  },
  { name: "@tauri-apps/api", kind: "npm", license: "Apache-2.0 OR MIT", url: "https://github.com/tauri-apps/tauri", file: NPM },
  {
    name: "@tauri-apps/plugin-dialog",
    kind: "npm",
    license: "MIT OR Apache-2.0",
    url: "https://github.com/tauri-apps/plugins-workspace",
    file: NPM,
  },
  {
    name: "@tauri-apps/plugin-opener",
    kind: "npm",
    license: "MIT OR Apache-2.0",
    url: "https://github.com/tauri-apps/plugins-workspace",
    file: NPM,
  },
  { name: "@tonejs/midi", kind: "npm", license: "MIT", url: "https://github.com/Tonejs/Midi", file: NPM },
  { name: "smplr", kind: "npm", license: "MIT", url: "https://github.com/danigb/smplr", file: NPM },
  { name: "tonal", kind: "npm", license: "MIT", url: "https://github.com/tonaljs/tonal", file: NPM },
  { name: "tone", kind: "npm", license: "MIT", url: "https://github.com/Tonejs/Tone.js", file: NPM },
  { name: "vexflow", kind: "npm", license: "MIT", url: "https://github.com/vexflow/vexflow", file: NPM },
  // Desktop-App: Tauri und alle Rust-Crates (je Crate mit Lizenz in der Sammeldatei).
  {
    name: "Tauri · Rust crates",
    kind: "rust",
    license: "MIT / Apache-2.0 / BSD-3-Clause / ISC / MPL-2.0 / Unicode-3.0 / Zlib",
    url: "https://tauri.app",
    file: "rust-crates.txt",
  },
];

const MUSYNG_KITE = {
  source: "Musyng Kite soundfont (midi-js-soundfonts, Benjamin Gleitzman)",
  url: "https://github.com/gleitz/midi-js-soundfonts",
  license: "CC BY-SA 3.0",
};

/** Quellen der Sample-Klänge (geladen über smplr beim ersten Gebrauch, nicht mit Chordweave verteilt). */
export const SAMPLE_SOURCES: SampleSource[] = [
  {
    instrument: "piano",
    source: "Splendid Grand Piano (Akai Steinway samples, sfzinstruments / smpldsnds)",
    url: "https://github.com/smpldsnds/sfzinstruments-splendid-grand-piano",
    license: "Public Domain",
  },
  { instrument: "rhodes", ...MUSYNG_KITE },
  {
    instrument: "wurli",
    source: "Wurlitzer EP200 by Greg Sullivan (sfzinstruments / smpldsnds)",
    url: "https://github.com/smpldsnds/sfzinstruments-greg-sullivan-e-pianos",
    license: "CC BY 3.0",
  },
  { instrument: "acoustic", ...MUSYNG_KITE },
  { instrument: "eguitar", ...MUSYNG_KITE },
  { instrument: "strings", ...MUSYNG_KITE },
  { instrument: "drawbar", ...MUSYNG_KITE },
];
