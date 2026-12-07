import { describe, expect, it } from "vitest";
import { smuflChordText } from "./symbol";

describe("smuflChordText", () => {
  it("ersetzt Vorzeichen und °/ø durch SMuFL-Akkordzeichen", () => {
    expect(smuflChordText("B♭maj7")).toBe("Bmaj7");
    expect(smuflChordText("F♯°7")).toBe("F7");
    expect(smuflChordText("C𝄪")).toBe("C");
    expect(smuflChordText("Bø7")).toBe("B7");
  });
  it("lässt Buchstaben, Ziffern, Klammern und Schrägstrich unverändert", () => {
    expect(smuflChordText("C7(add13)/E")).toBe("C7(add13)/E");
  });
});
