import { describe, expect, it } from "vitest";
import { VoiceCounter } from "./voices";

describe("VoiceCounter", () => {
  it("zählt angeschlagene, noch nicht losgelassene Tonhöhen", () => {
    const v = new VoiceCounter();
    v.attack(60);
    v.attack(60);
    v.attack(64);
    expect(v.release(60)).toBe(true);
    expect(v.drain()).toEqual([[60, 1], [64, 1]]);
  });
  it("meldet Loslassen ohne offenen Anschlag", () => {
    const v = new VoiceCounter();
    expect(v.release(60)).toBe(false);
    v.attack(60);
    expect(v.release(60)).toBe(true);
    expect(v.release(60)).toBe(false);
  });
  it("ist nach drain() leer", () => {
    const v = new VoiceCounter();
    v.attack(60);
    v.drain();
    expect(v.drain()).toEqual([]);
    expect(v.release(60)).toBe(false);
  });
});
