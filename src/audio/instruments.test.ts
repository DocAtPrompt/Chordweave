import { describe, expect, it, vi } from "vitest";

// Tone und smplr brauchen Web Audio; für die Registry genügen Attrappen.
vi.mock("tone", () => ({}));
vi.mock("smplr", () => ({}));

const { INSTRUMENTS, INSTRUMENT_GROUPS, instrumentInfo } = await import("./instruments");

describe("Instrument-Registry", () => {
  it("hat eindeutige IDs", () => {
    const ids = INSTRUMENTS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("ordnet jedes Instrument einer Gruppe zu", () => {
    expect(INSTRUMENTS.every((i) => INSTRUMENT_GROUPS.includes(i.group))).toBe(true);
  });
  it("findet Synths und Samples", () => {
    expect(instrumentInfo("keys")?.kind).toBe("synth");
    expect(instrumentInfo("drawbar")?.kind).toBe("sample");
    expect(instrumentInfo("acoustic")?.strum).toBe(true);
    expect(instrumentInfo("gibtsnicht")).toBeUndefined();
  });
});
