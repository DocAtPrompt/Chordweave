import { describe, expect, it } from "vitest";
import { PreviewChannel } from "./previewChannel";

function setup() {
  const log: string[] = [];
  const ch = new PreviewChannel({
    sound: (notes, seconds) => log.push(`an ${notes.join(",")} ${seconds}`),
    cut: () => log.push("aus"),
    releaseTriggers: () => log.push("Trigger los"),
  });
  return { ch, log };
}

describe("PreviewChannel", () => {
  it("Vorhören: Trigger lösen, Vorheriges beenden, dann anschlagen", () => {
    const { ch, log } = setup();
    ch.play([60, 64, 67], 1.2);
    expect(log).toEqual(["Trigger los", "aus", "an 60,64,67 1.2"]);
  });

  it("neues Vorhören beendet das laufende zuerst", () => {
    const { ch, log } = setup();
    ch.play([60, 64, 67], 1.2);
    log.length = 0;
    ch.play([62, 65, 69], 1.2);
    expect(log).toEqual(["Trigger los", "aus", "an 62,65,69 1.2"]);
  });

  it("auch nach dem natürlichen Ende wird beendet (Ausklang, verspäteter MIDI-Timer)", () => {
    // Der Kanal führt keine eigene Uhr: Ausklang und ein knapp verspätetes Note-Off des MIDI-Timers dürfen weder
    // den nächsten Akkord noch einen Trigger mit gleicher Tonhöhe treffen – die Ausgänge beenden idempotent.
    const { ch, log } = setup();
    ch.play([60], 1.2);
    log.length = 0;
    ch.stop();
    expect(log).toEqual(["aus"]);
  });

  it("ein Trigger beendet ein laufendes Vorhören", () => {
    const { ch, log } = setup();
    ch.play([60], 1.2);
    log.length = 0;
    ch.stop();
    expect(log).toEqual(["aus"]);
  });
});

describe("PreviewChannel – Strum", () => {
  it("reicht den Strum-Abstand an die Ausgabe weiter (Standard 0 = Block)", () => {
    const got: number[] = [];
    const ch = new PreviewChannel({ sound: (_n, _s, strum) => got.push(strum), cut: () => {}, releaseTriggers: () => {} });
    ch.play([40, 47, 52], 1.2, 0.015);
    ch.play([60], 1.2);
    expect(got).toEqual([0.015, 0]);
  });
});
