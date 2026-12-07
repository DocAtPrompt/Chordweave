import { describe, expect, it } from "vitest";
import { exportFileName } from "./fileName";

describe("exportFileName", () => {
  it("baut einen sicheren Dateinamen", () => {
    expect(exportFileName("Neo Soul Idee", { tonic: "C", scale: "major" }, 96, "mid", { fallback: "Akkordfolge", scale: "Dur (Ionisch)" })).toBe("Neo-Soul-Idee_C-Dur-Ionisch_96bpm.mid");
    expect(exportFileName("Übung #1", { tonic: "F#", scale: "minor" }, 120.4, "wav", { fallback: "Akkordfolge", scale: "Moll (Äolisch)" })).toBe("Uebung-1_Fis-Moll-Aeolisch_120bpm.wav");
    expect(exportFileName("", { tonic: "C", scale: "major" }, 120, "mid", { fallback: "Progression", scale: "Major (Ionian)" }))
      .toBe("Progression_C-Major-Ionian_120bpm.mid");
    expect(exportFileName("", { tonic: "Bb", scale: "dorian" }, 90, "mid", { fallback: "Akkordfolge", scale: "Dorisch" })).toBe("Akkordfolge_Bb-Dorisch_90bpm.mid");
  });
});
