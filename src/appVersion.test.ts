import { describe, expect, it } from "vitest";
import pkg from "../package.json";
import tauriConf from "../src-tauri/tauri.conf.json?raw";
import cargoToml from "../src-tauri/Cargo.toml?raw";
import license from "../LICENSE?raw";
import { APP_VERSION } from "./appVersion";

/** Der `[package]`-Block der Cargo.toml (bis zum nächsten Abschnitt). */
function cargoPackage(): string {
  const start = cargoToml.indexOf("[package]");
  const rest = cargoToml.slice(start + "[package]".length);
  const next = rest.search(/^\[/m);
  return next < 0 ? rest : rest.slice(0, next);
}

describe("Version und Lizenz", () => {
  it("Version der App = package.json", () => {
    expect(APP_VERSION).toBe("0.9.1");
    expect(APP_VERSION).toBe(pkg.version);
  });

  it("tauri.conf.json und Cargo.toml tragen dieselbe Version", () => {
    expect(JSON.parse(tauriConf).version).toBe(pkg.version);
    expect(cargoPackage().match(/^version = "(.+)"/m)?.[1]).toBe(pkg.version);
  });

  it("Lizenzangaben GPL-3.0-or-later", () => {
    expect(pkg.license).toBe("GPL-3.0-or-later");
    expect(cargoPackage()).toMatch(/^license = "GPL-3\.0-or-later"$/m);
    // Der offizielle Text beginnt mit eingerückter Überschrift; davor steht nichts anderes.
    expect(license.trimStart().startsWith("GNU GENERAL PUBLIC LICENSE")).toBe(true);
    expect(license).toContain("Version 3, 29 June 2007");
  });
});
