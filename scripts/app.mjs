// Desktop-App bauen bzw. starten (Tauri). Der Rust-Build-Ordner (mehrere GB) liegt außerhalb des Projekts im
// Cache-Ordner des Systems – das Projekt kann so in einem synchronisierten Ordner (z. B. Dropbox, iCloud) liegen.
// Eigener Ort: Umgebungsvariable CARGO_TARGET_DIR setzen. Nach `build` liegen App, Disk-Image bzw. Installer in `release/`.
// Weitere Argumente gehen an die Tauri-CLI, z. B. `--target universal-apple-darwin` (Mac-App für Apple Silicon und Intel)
// oder `--bundles app,dmg` (zusätzlich ein Disk-Image; lokal braucht es die Freigabe der Finder-Steuerung).
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join, resolve } from "node:path";

const mode = process.argv[2];
if (mode !== "dev" && mode !== "build") {
  console.error("Aufruf: node scripts/app.mjs dev|build");
  process.exit(1);
}

function defaultTargetDir() {
  if (platform() === "darwin") return join(homedir(), "Library", "Caches", "chordweave-build", "target");
  if (platform() === "win32") return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "chordweave-build", "target");
  return join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "chordweave-build", "target");
}

// Absolut: die Tauri-CLI ruft cargo aus src-tauri auf – ein relativer Ordner läge dann unter src-tauri/src-tauri.
const targetDir = resolve(process.env.CARGO_TARGET_DIR || defaultTargetDir());
console.log(`Rust-Build-Ordner: ${targetDir}`);
const started = Date.now();
const r = spawnSync("npx", ["tauri", mode, ...process.argv.slice(3)], {
  stdio: "inherit",
  shell: platform() === "win32",
  env: { ...process.env, CARGO_TARGET_DIR: targetDir },
});
if (r.status !== 0) process.exit(r.status ?? 1);

/** Wert von `--target <t>` bzw. `--target=<t>` unter den durchgereichten Argumenten. */
function rustTarget(args) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--target" || args[i] === "-t") return args[i + 1];
    if (args[i].startsWith("--target=")) return args[i].slice("--target=".length);
  }
  return undefined;
}

if (mode === "build") {
  // Mit Ziel-Plattform legt cargo den Build unter `<Build-Ordner>/<Ziel>/release` ab.
  const target = rustTarget(process.argv.slice(3));
  const bundle = target ? join(targetDir, target, "release", "bundle") : join(targetDir, "release", "bundle");
  const out = "release";
  mkdirSync(out, { recursive: true });
  const copied = [];
  const mac = join(bundle, "macos", "Chordweave.app");
  if (existsSync(mac)) {
    rmSync(join(out, "Chordweave.app"), { recursive: true, force: true });
    cpSync(mac, join(out, "Chordweave.app"), { recursive: true, verbatimSymlinks: true });
    copied.push("Chordweave.app");
  }
  // Disk-Image (nur mit `--bundles app,dmg`): ältere Images in `release/` entfernen, nur das in diesem Lauf gebaute der
  // aktuellen Version kopieren – der Bundle-Ordner behält Images früherer Läufe und Versionen.
  for (const f of readdirSync(out).filter((f) => f.endsWith(".dmg"))) rmSync(join(out, f), { force: true });
  const version = JSON.parse(readFileSync("package.json", "utf8")).version;
  const dmg = join(bundle, "dmg");
  if (existsSync(dmg)) {
    const fresh = (f) => statSync(join(dmg, f)).mtimeMs >= started - 2000;
    for (const f of readdirSync(dmg).filter((f) => f.startsWith(`Chordweave_${version}_`) && f.endsWith(".dmg") && fresh(f))) {
      cpSync(join(dmg, f), join(out, f));
      copied.push(f);
    }
  }
  const nsis = join(bundle, "nsis");
  if (existsSync(nsis)) {
    for (const f of readdirSync(nsis).filter((f) => f.endsWith(".exe"))) {
      cpSync(join(nsis, f), join(out, f));
      copied.push(f);
    }
  }
  console.log(copied.length ? `Fertig: ${copied.map((f) => join(out, f)).join(", ")}` : `Kein Paket gefunden unter ${bundle}`);
}
