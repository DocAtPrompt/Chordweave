import { describe, expect, it } from "vitest";
import { MAX_WAV_SECONDS, WavExportError, wavDuration } from "./wavDuration";

describe("wavDuration", () => {
  it("addiert das Ausklingen zur Musikdauer", () => {
    expect(wavDuration(10, 2)).toBe(12);
  });

  it("ignoriert negatives oder ungültiges Ausklingen", () => {
    expect(wavDuration(10, -3)).toBe(10);
    expect(wavDuration(10, Number.NaN)).toBe(10);
  });

  it("wirft bei leerem Bereich, auch wenn Ausklingen gesetzt ist", () => {
    expect(() => wavDuration(0, 2)).toThrow(expect.objectContaining({ code: "nothing" }));
    expect(() => wavDuration(-1, 0)).toThrow(WavExportError);
    expect(() => wavDuration(Number.NaN, 0)).toThrow(expect.objectContaining({ code: "nothing" }));
  });

  it("begrenzt die Gesamtdauer auf 15 Minuten", () => {
    expect(MAX_WAV_SECONDS).toBe(15 * 60);
    expect(wavDuration(MAX_WAV_SECONDS - 2, 2)).toBe(MAX_WAV_SECONDS);
    expect(() => wavDuration(MAX_WAV_SECONDS - 1, 2)).toThrow(expect.objectContaining({ code: "tooLong" }));
  });
});
