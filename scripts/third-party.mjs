// Sammeldateien der Fremd-Lizenzen für „Über Chordweave“ (`npm run licenses`):
// - public/licenses/npm-packages.txt: alle Laufzeit-Pakete (von `dependencies` in package.json aus erreichbar laut
//   package-lock.json) mit Version, Lizenz, Repo und vollem Lizenztext aus node_modules;
// - public/licenses/rust-crates.txt: alle Crates der Desktop-App (`cargo metadata --offline`, Abhängigkeitsgraph
//   `resolve` ohne chordweave selbst) mit Version, Lizenz, Repo und den Lizenzdateien aus dem Quellordner des Crates;
//   gleiche Texte stehen nur einmal da, mit der Liste der Crates, die sie nutzen.
// Pakete bzw. Crates ohne eigene Lizenzdatei verweisen auf den Standardtext ihrer SPDX-Kennung. Die Standardtexte
// liegen unter scripts/license-texts/<Kennung>.txt (unverändert aus SPDX license-list-data v3.29.0, Ordner text/);
// fehlt einer, bricht das Skript ab. Standardtexte mit Platzhaltern (<year>, <owner> …) sind als Vorlage
// gekennzeichnet. In rust-crates.txt steht der Standardtext jeder vorkommenden Kennung, damit zu jeder genannten
// Lizenz ein Volltext da ist; in npm-packages.txt nur die, auf die ein Paket verweist.
// Braucht installierte node_modules und cargo mit befülltem Crate-Cache. Nach jeder Änderung der Abhängigkeiten neu
// erzeugen und die Dateien mit committen.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const LIMIT_MS = 120_000;
// Notbremse für das Lesen und Schreiben. Während `cargo metadata` läuft, ist die Ereignisschleife blockiert und dieser
// Timer kann nicht feuern – dort wirkt das `timeout` von execFileSync.
setTimeout(() => {
  console.error(`third-party: abgebrochen nach ${LIMIT_MS / 1000} s`);
  process.exit(1);
}, LIMIT_MS).unref();

const OUT = join("public", "licenses");
const STANDARD_DIR = join("scripts", "license-texts");
const RULE = "=".repeat(78);

/** Pakete ohne Lizenzangabe in package.json; Angabe laut Repo (LICENSE.spdx bzw. Cargo.toml dort). */
const LICENSE_OVERRIDES = {
  "@crabnebula/tauri-plugin-drag": {
    license: "Apache-2.0 OR MIT",
    repository: "https://github.com/crabnebula-dev/drag-rs",
  },
};

/** Dateinamen eigener Lizenztexte (nicht rekursiv; SPDX-Metadaten zählen nicht). */
const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense)/i;

/** Platzhalter eines Standardtexts (dann ist er nur eine Vorlage ohne konkreten Rechteinhaber). */
const PLACEHOLDER = /<(?:year|owner|copyright holders?)>|\bYEAR by AUTHOR\b/i;

/** Einzelne Kennungen eines SPDX-Ausdrucks, auch in alter Schreibweise „MIT/Apache-2.0“. */
function spdxIds(expression) {
  return [
    ...new Set(
      expression
        .split(/\s+(?:OR|AND|WITH)\s+|\/|[()]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

const standardCache = new Map();
function standardText(id) {
  if (!standardCache.has(id)) {
    const path = join(STANDARD_DIR, `${id}.txt`);
    if (!existsSync(path)) throw new Error(`Kein Standardtext für ${id} (${path} anlegen)`);
    standardCache.set(id, readFileSync(path, "utf8").replace(/\r\n/g, "\n").trimEnd());
  }
  return standardCache.get(id);
}

/** Abschnitte der Standardtexte; Überschrift „### Standard text [<Kennung>]“, Vorlagen mit „(template …)“. */
function standardSections(ids) {
  const lines = [RULE, "Standard license texts (SPDX)", RULE, ""];
  for (const id of [...ids].sort()) {
    const text = standardText(id);
    const template = PLACEHOLDER.test(text) ? " (template – placeholders stand for the copyright holders)" : "";
    lines.push(`### Standard text [${id}]${template}`, "", text, "");
  }
  return lines;
}

/** Repo-URL aus dem Feld `repository` (String oder Objekt), als https-Link. */
function repoUrl(repository) {
  const raw = typeof repository === "string" ? repository : repository?.url;
  if (!raw) return "";
  return raw
    .replace(/^git\+/, "")
    .replace(/^git:\/\//, "https://")
    .replace(/^git@github\.com:/, "https://github.com/")
    .replace(/^github:/, "https://github.com/")
    .replace(/\.git$/, "");
}

/** Schlüssel eines Pakets in `packages` des Lockfiles, aufgelöst wie Node (nächstes node_modules nach oben). */
function resolveKey(packages, from, name) {
  let base = from;
  for (;;) {
    const key = `${base ? `${base}/` : ""}node_modules/${name}`;
    if (packages[key]) return key;
    if (!base) return null;
    const i = base.lastIndexOf("/node_modules/");
    base = i < 0 ? "" : base.slice(0, i);
  }
}

function runtimePackages() {
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const packages = lock.packages;
  const seen = new Set();
  const queue = Object.keys(packages[""].dependencies ?? {}).map((n) => {
    const key = resolveKey(packages, "", n);
    if (!key) throw new Error(`${n} fehlt in package-lock.json`);
    return key;
  });
  while (queue.length) {
    const key = queue.pop();
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = packages[key];
    const deps = { ...entry.dependencies, ...entry.optionalDependencies, ...entry.peerDependencies };
    for (const name of Object.keys(deps)) {
      const dep = resolveKey(packages, key, name);
      // Nicht installierte optionale bzw. Peer-Abhängigkeiten gehören nicht zur Laufzeit.
      if (dep) queue.push(dep);
    }
  }
  return [...seen].map((key) => ({ key, entry: packages[key] }));
}

/** Eigene Lizenztexte eines Pakets bzw. Crates (LICENSE*, LICENCE*, COPYING*, NOTICE*, UNLICENSE*; ohne `.spdx`). */
function licenseTexts(dir) {
  return readdirSync(dir)
    .filter((f) => LICENSE_FILE.test(f) && !/\.spdx$/i.test(f) && statSync(join(dir, f)).isFile())
    .sort()
    .map((f) => ({ file: f, text: readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n").trimEnd() }));
}

function npmFile() {
  const list = runtimePackages()
    .map(({ key, entry }) => {
      const meta = JSON.parse(readFileSync(join(key, "package.json"), "utf8"));
      const name = meta.name;
      const override = LICENSE_OVERRIDES[name] ?? {};
      const license = override.license ?? entry.license ?? meta.license;
      if (!license) throw new Error(`${name}: keine Lizenzangabe (LICENSE_OVERRIDES ergänzen)`);
      return {
        name,
        version: entry.version ?? meta.version,
        license,
        repository: override.repository ?? repoUrl(meta.repository),
        texts: licenseTexts(key),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"));

  const lines = [
    "Chordweave – third-party npm packages (runtime dependencies)",
    "",
    "Generated by scripts/third-party.mjs from package-lock.json and node_modules.",
    `${list.length} packages. Packages without a license file of their own refer to the standard texts at the end.`,
    "",
  ];
  const standard = new Set();
  for (const p of list) {
    lines.push(RULE, `${p.name} ${p.version}`, `License: ${p.license}`);
    if (p.repository) lines.push(`Repository: ${p.repository}`);
    lines.push(RULE, "");
    if (p.texts.length === 0) {
      const ids = spdxIds(p.license);
      for (const id of ids) standard.add(id);
      lines.push(`(No license file in the package; see the standard text of ${ids.join(", ")} at the end of this file.)`, "");
    }
    for (const t of p.texts) lines.push(...(p.texts.length > 1 ? [`--- ${t.file} ---`, ""] : []), t.text, "");
  }
  if (standard.size) lines.push(...standardSections(standard));
  return { text: `${lines.join("\n").trimEnd()}\n`, count: list.length };
}

function rustFile() {
  const json = execFileSync(
    "cargo",
    ["metadata", "--format-version", "1", "--manifest-path", join("src-tauri", "Cargo.toml"), "--offline"],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: LIMIT_MS - 10_000, stdio: ["ignore", "pipe", "inherit"] },
  );
  const meta = JSON.parse(json);
  const ids = new Set(meta.resolve.nodes.map((n) => n.id));
  ids.delete(meta.resolve.root);

  /** Eigene Texte, gleiche (bis auf Leerraum) zusammengefasst: normalisierter Text → Eintrag. */
  const texts = new Map();
  const crates = meta.packages
    .filter((p) => ids.has(p.id) && p.name !== "chordweave")
    .sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"))
    .map((p) => {
      const license = p.license ?? "";
      if (!license) throw new Error(`${p.name} ${p.version}: keine Lizenzangabe in Cargo.toml`);
      const dir = dirname(p.manifest_path);
      if (!existsSync(dir)) throw new Error(`${p.name} ${p.version}: Quellordner fehlt (cargo fetch)`);
      const label = `${p.name} ${p.version}`;
      const own = licenseTexts(dir).map((t) => {
        const keyText = t.text.replace(/\s+/g, " ").trim();
        let entry = texts.get(keyText);
        if (!entry) {
          entry = { text: t.text, files: new Set(), users: [] };
          texts.set(keyText, entry);
        }
        entry.files.add(t.file);
        if (!entry.users.includes(label)) entry.users.push(label);
        return entry;
      });
      return { name: p.name, version: p.version, license, repository: p.repository ?? "", own };
    });

  // Nummern der Texte in der Reihenfolge des ersten Vorkommens (Crates alphabetisch).
  let next = 1;
  for (const c of crates) for (const e of c.own) e.number ??= next++;

  const allIds = new Set(crates.flatMap((c) => spdxIds(c.license)));
  const lines = [
    "Chordweave – Rust crates of the desktop app (Tauri)",
    "",
    "Generated by scripts/third-party.mjs from `cargo metadata` (all crates in the dependency graph, every platform)",
    "and the license files in the source package of each crate. Identical texts appear once, with the crates using",
    "them. Crates without a license file of their own refer to the standard texts at the end.",
    `${crates.length} crates, ${texts.size} distinct license texts.`,
    "",
    RULE,
    "Crates",
    RULE,
    "",
  ];
  for (const c of crates) {
    lines.push(`${c.name} ${c.version}`, `  License: ${c.license}`);
    if (c.repository) lines.push(`  Repository: ${c.repository}`);
    lines.push(
      c.own.length
        ? `  License texts: ${[...new Set(c.own.map((e) => `#${e.number}`))].join(", ")}`
        : `  License texts: standard text of ${spdxIds(c.license).join(", ")} (no license file in the crate)`,
      "",
    );
  }
  lines.push(RULE, "License texts of the crates", RULE, "");
  for (const e of [...texts.values()].sort((a, b) => a.number - b.number)) {
    lines.push(`### License text #${e.number} (${[...e.files].sort().join(", ")})`, `Used by: ${e.users.join(", ")}`, "", e.text, "");
  }
  lines.push(...standardSections(allIds));
  return { text: `${lines.join("\n").trimEnd()}\n`, count: crates.length, texts: texts.size };
}

if (!existsSync("package-lock.json") || !existsSync("node_modules")) {
  console.error("third-party: im Projektordner mit installierten node_modules aufrufen");
  process.exit(1);
}
const npm = npmFile();
const rust = rustFile();
writeFileSync(join(OUT, "npm-packages.txt"), npm.text);
writeFileSync(join(OUT, "rust-crates.txt"), rust.text);
console.log(`third-party: ${npm.count} npm-Pakete, ${rust.count} Rust-Crates (${rust.texts} Texte) nach ${OUT}/`);
