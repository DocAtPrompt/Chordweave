import { describe, expect, it } from "vitest";
import { TempoClock } from "./tempoClock";

describe("TempoClock", () => {
  it("rechnet Sekunden in Beats und zurück", () => {
    const c = new TempoClock(120, 10);
    expect(c.beatAt(11)).toBe(2);
    expect(c.timeAt(3)).toBe(11.5);
  });
  it("läuft bei Tempowechsel stetig weiter", () => {
    const c = new TempoClock(120, 0);
    c.setBpm(60, 2); // 4 Beats bei 2 s
    expect(c.beatAt(2)).toBe(4);
    expect(c.beatAt(3)).toBe(5);
    expect(c.timeAt(6)).toBe(4);
    c.setBpm(0, 5);
    expect(c.bpm).toBe(60);
  });
});
