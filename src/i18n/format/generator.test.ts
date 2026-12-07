import { describe, expect, it } from "vitest";
import { generationKey } from "../../generator/generate";
import type { Key } from "../../theory/scales";
import { makeFmt } from "../fmt";
import { generatorHintText } from "./generator";

const de = makeFmt("de");
const en = makeFmt("en");
const C: Key = { tonic: "C", scale: "major" };
const hint = (style: Parameters<typeof generationKey>[0], key: Key) => generationKey(style, key).hint!;

describe("generatorHintText", () => {
  it("nennt die Tonart der Erzeugung", () => {
    expect(generatorHintText(de, hint("jazz", { tonic: "D", scale: "dorian" }))).toBe("in D Moll erzeugt");
    expect(generatorHintText(de, hint("pop", { tonic: "F", scale: "lydian" }))).toBe("in F Dur erzeugt");
    expect(generatorHintText(de, hint("modal", C))).toBe("in C Mixolydisch erzeugt");
  });
  it("Englisch", () => {
    expect(generatorHintText(en, { tonic: "C", scale: "major" })).toBe("generated in C major");
    expect(generatorHintText(en, hint("modal", C))).toBe("generated in C Mixolydian");
  });
});
