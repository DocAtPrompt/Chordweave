import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SinkRouter } from "./router";
import type { InstrumentSink } from "./sink";

function fakeSink(): InstrumentSink & { log: string[] } {
  const log: string[] = [];
  return {
    log,
    noteOn: () => log.push("on"),
    noteOff: () => log.push("off"),
    allOff: () => log.push("allOff"),
    preview: () => log.push("preview"),
    stopPreview: () => log.push("stopPreview"),
    dispose: () => log.push("dispose"),
  };
}

describe("SinkRouter", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("entsorgt das ersetzte Instrument nach dem Nachklingen", () => {
    const a = fakeSink();
    const r = new SinkRouter(a);
    r.set(fakeSink());
    expect(a.log).toEqual(["allOff"]);
    vi.runAllTimers();
    expect(a.log).toEqual(["allOff", "dispose"]);
  });

  it("behält zwischengespeicherte Instrumente und schaltet sie nur stumm", () => {
    const a = fakeSink();
    const r = new SinkRouter(a, (s) => s === a);
    const b = fakeSink();
    r.set(b);
    vi.runAllTimers();
    expect(a.log).toEqual(["allOff"]);
    r.set(a);
    vi.runAllTimers();
    expect(b.log).toEqual(["allOff", "dispose"]);
  });

  it("ignoriert das erneute Setzen desselben Instruments", () => {
    const a = fakeSink();
    const r = new SinkRouter(a);
    r.set(a);
    vi.runAllTimers();
    expect(a.log).toEqual([]);
  });

  it("beendet das Vorhören auch bei stummem Browser-Klang", () => {
    const a = fakeSink();
    const r = new SinkRouter(a);
    r.muted = true;
    r.preview([60]);
    r.stopPreview();
    expect(a.log).toEqual(["stopPreview"]);
  });
});
