import { describe, expect, it } from "vitest";
import { contentHash } from "./contentHash";

describe("contentHash (FNV-1a über den Dateitext)", () => {
  it("bekannte Werte (32 Bit, hexadezimal)", () => {
    expect(contentHash("")).toBe("811c9dc5");
    expect(contentHash("a")).toBe("e40c292c");
    expect(contentHash("foobar")).toBe("bf9cf968");
  });
  it("unterscheidet kleine Änderungen und Zeichen außerhalb von ASCII", () => {
    expect(contentHash("{\"bpm\":96}")).not.toBe(contentHash("{\"bpm\":97}"));
    expect(contentHash("Büro")).not.toBe(contentHash("Buro"));
    expect(contentHash("Büro")).toBe(contentHash("Büro"));
    expect(contentHash("x".repeat(100_000))).toMatch(/^[0-9a-f]{8}$/);
  });
});
