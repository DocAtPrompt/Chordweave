import { describe, expect, it } from "vitest";
import { withCurrent } from "./options";

const LIST = ["C", "C#", "Db"];

describe("withCurrent", () => {
  it("lässt die Liste unverändert, wenn der Wert enthalten ist", () => {
    expect(withCurrent(LIST, "Db")).toBe(LIST);
  });
  it("stellt fehlende Schreibweisen voran", () => {
    expect(withCurrent(LIST, "G#")).toEqual(["G#", "C", "C#", "Db"]);
    expect(withCurrent(LIST, "Fbb")).toEqual(["Fbb", "C", "C#", "Db"]);
  });
  it("ignoriert leere Werte", () => {
    expect(withCurrent(LIST, undefined)).toBe(LIST);
    expect(withCurrent(LIST, "")).toBe(LIST);
  });
});
