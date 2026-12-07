import { describe, expect, it } from "vitest";
import { dottedTempoText } from "./meterSound";
import { makeFmt } from "../fmt";

describe("dottedTempoText", () => {
  it("ganzzahlig ohne, sonst mit einer Nachkommastelle", () => {
    expect(dottedTempoText(makeFmt("de"), 80)).toBe("♩. = 80");
    expect(dottedTempoText(makeFmt("de"), 200 / 3)).toBe("♩. = 66,7");
    expect(dottedTempoText(makeFmt("en"), 200 / 3)).toBe("♩. = 66.7");
  });
});
