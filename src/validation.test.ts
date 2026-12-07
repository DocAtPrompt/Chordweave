import { describe, expect, it } from "vitest";
import { Invalid, fail } from "./validation";

describe("Prüffehler", () => {
  it("fail wirft Invalid mit Pfad und Code", () => {
    let caught: unknown;
    try {
      fail("patterns[0].steps", { code: "expectedSteps", n: 16 });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Invalid);
    expect((caught as Invalid).error).toEqual({ path: "patterns[0].steps", issue: { code: "expectedSteps", n: 16 } });
    expect((caught as Invalid).message).toBe("patterns[0].steps: expectedSteps");
  });
});
