import { describe, expect, it } from "vitest";
import { parseLearned } from "./learn";

describe("parseLearned", () => {
  it("prüft gespeicherte Werte", () => {
    const ok = { port: "a", channel: 2, type: "cc", number: 64 };
    expect(parseLearned(JSON.parse(JSON.stringify(ok)))).toEqual(ok);
    expect(parseLearned(null)).toBeNull();
    expect(parseLearned({ ...ok, channel: 17 })).toBeNull();
    expect(parseLearned({ ...ok, number: 128 })).toBeNull();
    expect(parseLearned({ ...ok, type: "pitchBend" })).toBeNull();
    expect(parseLearned({ ...ok, port: 3 })).toBeNull();
    expect(parseLearned("kaputt")).toBeNull();
  });
});
