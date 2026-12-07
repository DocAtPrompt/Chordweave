import { describe, expect, it } from "vitest";

// Pattern-Schalter: nach dem allOff der Wiedergabe werden klingende Pattern-Töne bei Tone.now() + 0,01 neu
// angeschlagen; ihr vorausgeplantes Note-Off aus der Warteschlange kann davor liegen (dasselbe Zeitfenster wie Mithören
// und Live-Akkorde) – an Browser-Klang und MIDI-Out hinge der Ton. Quelltext, der Dienst braucht Tone und den Player.
const src = Object.values(
  import.meta.glob<string>("/src/padService.svelte.ts", { query: "?raw", import: "default", eager: true }),
)[0];
const body = (from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from) + from.length));

describe("Pattern-Schalter: Note-Off nach einem Neu-Anschlag", () => {
  it("restrike merkt die Zeit je Ton", () => {
    const r = body("function restrike", "onAfterAllOff(restrike);");
    expect(r).toContain("restruck.clear();");
    expect(r).toContain("restruck.struck(n.midi, t);");
    expect(r).toContain("Tone.now() + RESTRIKE_DELAY");
    // nur Töne, die über den Neu-Anschlag hinaus klingen (Zeitleiste in padService.timeline.test.ts)
    expect(r).toContain("pad.soundingAt(dispatchedUntil, c.beatAt(t))");
    // nie vor dem Ende des ausgegebenen Fensters (verborgenes Dokument, padService.timeline/hidden.test.ts)
    expect(r).toContain("c.timeAt(dispatchedUntil)");
  });

  it("pump legt das nächste Note-Off eines neu angeschlagenen Tons dahinter, ein On desselben Tons nicht davor", () => {
    expect(body("function pump", "\n}\n")).toContain(
      'ev.type === "off" ? restruck.offTime(ev.midi, time) : restruck.onTime(ev.midi, time)',
    );
  });

  it("reset vergisst die Neu-Anschläge", () => {
    expect(body("export function reset", "\n}\n")).toContain("restruck.clear();");
  });
});
