import { describe, expect, it } from "vitest";
import { Throttle } from "./throttle";

describe("Anzeige der Melodie-Aufnahme gedrosselt", () => {
  it("höchstens alle 50 ms; dazwischen Wartezeit bis zum nächsten erlaubten Zeitpunkt", () => {
    const t = new Throttle(50);
    expect(t.delay(1000)).toBe(0);
    t.mark(1000);
    expect(t.delay(1010)).toBe(40);
    expect(t.delay(1050)).toBe(0);
    t.mark(1060);
    expect(t.delay(1100)).toBe(10);
    t.reset();
    expect(t.delay(1100)).toBe(0);
  });
});
