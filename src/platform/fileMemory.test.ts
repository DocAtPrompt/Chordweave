import { describe, expect, it } from "vitest";
import { parseFileMemory, restoreDecision, serializeFileMemory } from "./fileMemory";

describe("gemerkte Projektdatei", () => {
  it("speichert Pfad und Hash als JSON", () => {
    const raw = serializeFileMemory({ path: "/Users/a/Büro/Lied.chordweave", hash: "0a1b2c3d" });
    expect(parseFileMemory(raw)).toEqual({ path: "/Users/a/Büro/Lied.chordweave", hash: "0a1b2c3d" });
  });
  it("liest das alte Format (nur der Pfad) ohne Hash", () => {
    expect(parseFileMemory("/Users/a/Lied.chordweave")).toEqual({ path: "/Users/a/Lied.chordweave", hash: null });
    expect(parseFileMemory("C:\\Musik\\Lied.chordweave")).toEqual({ path: "C:\\Musik\\Lied.chordweave", hash: null });
  });
  it("Unlesbares bzw. Leeres ergibt nichts", () => {
    expect(parseFileMemory(null)).toBeNull();
    expect(parseFileMemory("")).toBeNull();
    expect(parseFileMemory("{kaputt")).toBeNull();
    expect(parseFileMemory(JSON.stringify({ path: 3 }))).toBeNull();
    expect(parseFileMemory(JSON.stringify({ path: "" , hash: "x" }))).toBeNull();
    expect(parseFileMemory(JSON.stringify({ path: "/a", hash: 5 }))).toEqual({ path: "/a", hash: null });
  });
  it("Entscheidung beim Start: verknüpfen, fehlt, außerhalb geändert", () => {
    expect(restoreDecision({ path: "/a", hash: "h1" }, false, null)).toBe("missing");
    expect(restoreDecision({ path: "/a", hash: "h1" }, true, "h1")).toBe("link");
    expect(restoreDecision({ path: "/a", hash: "h1" }, true, "h2")).toBe("changed");
    // Altformat ohne Hash: ohne Vergleich verknüpfen.
    expect(restoreDecision({ path: "/a", hash: null }, true, "h2")).toBe("link");
  });
});
