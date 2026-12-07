import { describe, expect, it } from "vitest";
import { INSTRUMENTS, parseGripId } from "../fretboard";
import { strumOrder } from "./strumOrder";

describe("strumOrder", () => {
  it("Ukulele: Saitenreihenfolge G C E A (hohes G zuerst), nicht nach Tonhöhe", () => {
    expect(strumOrder(parseGripId("0003", INSTRUMENTS.ukulele)!, INSTRUMENTS.ukulele)).toEqual([67, 60, 64, 72]);
  });

  it("Gitarre: tief → hoch, stumme Saiten fehlen", () => {
    expect(strumOrder(parseGripId("x32010", INSTRUMENTS.guitar)!, INSTRUMENTS.guitar)).toEqual([48, 52, 55, 60, 64]);
  });
});
