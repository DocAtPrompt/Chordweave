import { describe, expect, it, vi } from "vitest";

// Zeitstempel der Wiedergabe aus der Audiozeit (Tone-Kontext als Attrappe; Audiozeit −1 = schon fällig).
vi.mock("tone", () => ({ getContext: () => ({ currentTime: 0, on: () => {} }) }));
const { MidiOutSink } = await import("./midiOut");

/** Fake-Freigabe mit einem Ausgang, der gesendete Nachrichten mitschreibt (ohne clear()). */
function setup() {
  const sent: number[][] = [];
  const output = { id: "out", name: "Synth", send: (data: number[]) => sent.push([...data]) };
  const access = { outputs: new Map([["out", output]]), addEventListener: () => {} } as unknown as MIDIAccess;
  const m = new MidiOutSink();
  m.attach(access, () => {});
  m.select("out");
  sent.length = 0;
  return { m, sent };
}

describe("MidiOutSink – Melodie auf eigenem Kanal", () => {
  it("Akkorde auf Kanal 1, Melodie auf Kanal 2; allOff beendet beide und sendet „All Notes Off“ auf beiden", () => {
    const { m, sent } = setup();
    m.noteOn(60, 0.8, -1);
    m.melody.noteOn(72, 1, -1);
    expect(sent).toEqual([[0x90, 60, 102], [0x91, 72, 127]]);
    sent.length = 0;
    m.allOff();
    expect(sent).toEqual([[0x80, 60, 0], [0x81, 72, 0], [0xb0, 123, 0], [0xb1, 123, 0]]);
    sent.length = 0;
    // danach nur noch der Akkord-Kanal (Kanal 2 wurde nicht mehr benutzt)
    m.allOff();
    expect(sent).toEqual([[0xb0, 123, 0]]);
  });

  it("gleiche Tonhöhe auf beiden Kanälen getrennt verbucht: Note-Off der Melodie lässt den Akkordton klingen", () => {
    const { m, sent } = setup();
    m.noteOn(64, 0.8, -1);
    m.melody.noteOn(64, 0.8, -1);
    m.melody.noteOff(64, -1);
    sent.length = 0;
    m.allOff();
    expect(sent.filter((d) => (d[0] & 0xf0) === 0x80)).toEqual([[0x80, 64, 0]]);
  });

  it("silence: nur der jeweilige Kanal (Stumm-Schalter während der Wiedergabe), kein „All Notes Off“", () => {
    const { m, sent } = setup();
    m.noteOn(60, 0.8, -1);
    m.melody.noteOn(72, 0.8, -1);
    sent.length = 0;
    m.melody.silence();
    expect(sent).toEqual([[0x81, 72, 0]]);
    sent.length = 0;
    m.silence();
    expect(sent).toEqual([[0x80, 60, 0]]);
    sent.length = 0;
    m.allOff();
    expect(sent).toEqual([[0xb0, 123, 0], [0xb1, 123, 0]]);
  });

  it("gleicher Kanal für Melodie und Akkorde erlaubt: eine Buchführung, ein „All Notes Off“", () => {
    const { m, sent } = setup();
    m.melodyChannel = 1;
    m.noteOn(60, 0.8, -1);
    m.melody.noteOn(72, 0.8, -1);
    expect(sent).toEqual([[0x90, 60, 102], [0x90, 72, 102]]);
    sent.length = 0;
    m.allOff();
    expect(sent).toEqual([[0x80, 60, 0], [0x80, 72, 0], [0xb0, 123, 0]]);
  });

  it("Thru-Töne auf dem Melodie-Kanal klingen beim Stopp weiter; Live-Töne bleiben auf dem Akkord-Kanal", () => {
    const { m, sent } = setup();
    m.sendRaw([0x91, 72, 100]);
    m.melody.noteOn(72, 0.8, -1);
    m.liveOn(60, 0.8);
    sent.length = 0;
    m.allOff();
    // 72 auf Kanal 2 per Thru gehalten → kein Note-Off, kein All Notes Off auf Kanal 2; Kanal 1 hat einen Live-Ton
    expect(sent).toEqual([]);
  });

  it("Vorhören einer Melodienote auf dem Melodie-Kanal; stopPreview beendet sie dort", () => {
    vi.useFakeTimers();
    try {
      const { m, sent } = setup();
      m.preview([74], 0.6, 0, "melody");
      expect(sent).toEqual([[0x91, 74, 102]]);
      sent.length = 0;
      m.stopPreview();
      expect(sent).toEqual([[0x81, 74, 0]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("vorausgeplante Melodie-Töne: allOff ohne clear() schaltet sie direkt nach ihrem Zeitstempel ab", () => {
    const { m } = setup();
    const out = { sends: [] as [number[], number | undefined][] };
    // eigener Ausgang mit Zeitstempeln
    const output = { id: "o2", name: "x", send: (d: number[], ts?: number) => out.sends.push([[...d], ts]) };
    m.attach({ outputs: new Map([["o2", output]]), addEventListener: () => {} } as unknown as MIDIAccess, () => {});
    m.select("o2");
    out.sends.length = 0;
    m.melody.noteOn(72, 0.8, 10); // 10 s in der Zukunft
    out.sends.length = 0;
    m.melody.allOff();
    // sofort (falls schon angekommen) und direkt nach dem Zeitstempel des Note-Ons; kein clear(), kein All Notes Off
    expect(out.sends.map((x) => x[0])).toEqual([[0x81, 72, 0], [0x81, 72, 0]]);
    expect(out.sends[1][1]).toBeGreaterThan(performance.now());
  });

  it("gleicher Kanal: Buchführung je Teil – Stumm bzw. silence eines Teils beendet nur dessen Töne", () => {
    const { m, sent } = setup();
    m.melodyChannel = 1;
    m.noteOn(60, 0.8, -1);
    m.melody.noteOn(72, 0.8, -1);
    sent.length = 0;
    m.melody.silence();
    expect(sent).toEqual([[0x80, 72, 0]]);
    sent.length = 0;
    m.melody.noteOn(74, 0.8, -1);
    sent.length = 0;
    m.silence();
    expect(sent).toEqual([[0x80, 60, 0]]);
    sent.length = 0;
    m.melody.allOff();
    expect(sent).toEqual([[0x80, 74, 0]]);
  });

  it("gleicher Kanal und gleiche Tonhöhe: der andere Teil hält den Ton – kein Note-Off, das ihn abschnitte", () => {
    const { m, sent } = setup();
    m.melodyChannel = 1;
    m.noteOn(64, 0.8, -1);
    m.melody.noteOn(64, 0.8, -1);
    sent.length = 0;
    m.melody.silence();
    expect(sent).toEqual([]);
    m.silence();
    expect(sent).toEqual([[0x80, 64, 0]]);
  });

  it("Kanalwechsel eines Teils beendet nur dessen Töne (gleicher Kanal wie der andere Teil: kein „All Notes Off“)", () => {
    const { m, sent } = setup();
    m.melodyChannel = 1;
    m.noteOn(60, 0.8, -1);
    m.melody.noteOn(72, 0.8, -1);
    sent.length = 0;
    m.changeChannel("melody", 3);
    expect(sent).toEqual([[0x80, 72, 0]]);
    expect(m.melodyChannel).toBe(3);
    sent.length = 0;
    m.melody.noteOn(72, 0.8, -1);
    sent.length = 0;
    m.changeChannel("chords", 5);
    // Akkord-Kanal 1 wird frei: Note-Off und „All Notes Off“ dort; die Melodie auf 3 klingt weiter
    expect(sent).toEqual([[0x80, 60, 0], [0xb0, 123, 0]]);
    expect(m.channel).toBe(5);
  });
});

/** Ausgang mit Zeitstempeln: jede Nachricht mit Auslieferungszeit (Zeitstempel bzw. Sendezeit), optional mit clear(). */
function stampedSetup(withClear: boolean) {
  const sends: { data: number[]; at: number }[] = [];
  const output: Record<string, unknown> = {
    id: "out",
    name: "Synth",
    send: (data: number[], ts?: number) => sends.push({ data: [...data], at: ts ?? performance.now() }),
  };
  if (withClear) output.clear = () => {};
  const access = { outputs: new Map([["out", output]]), addEventListener: () => {} } as unknown as MIDIAccess;
  const m = new MidiOutSink();
  m.attach(access, () => {});
  m.select("out");
  sends.length = 0;
  return { m, sends };
}

const isOn = (d: number[], midi: number, vel?: number) => (d[0] & 0xf0) === 0x90 && d[1] === midi && d[2] > 0 && (vel === undefined || d[2] === vel);
const isOff = (d: number[], midi: number) => ((d[0] & 0xf0) === 0x80 || ((d[0] & 0xf0) === 0x90 && d[2] === 0)) && d[1] === midi;

/** Note-Offs einer Tonhöhe, die nach dem Vorhör-Anschlag ankommen (gleiche Zeit: später gesendet) und vor `end`. */
function offsAfterOn(sends: { data: number[]; at: number }[], midi: number, end: number) {
  const i = sends.findIndex((s) => isOn(s.data, midi, 102));
  const on = sends[i];
  return sends.filter((s, j) => isOff(s.data, midi) && (s.at > on.at || (s.at === on.at && j > i)) && s.at < end);
}

describe("MidiOutSink – Vorhören direkt nach dem Stopp der Wiedergabe", () => {
  /** Wiedergabe mit ausstehenden Nachrichten im Lookahead (Audiozeit in Sekunden ab jetzt), dann allOff. */
  function playThenStop(m: InstanceType<typeof MidiOutSink>, part: "chords" | "melody" = "chords") {
    const sink = part === "melody" ? m.melody : m;
    sink.noteOn(60, 0.5, -1);
    sink.noteOff(60, 0.05);
    sink.noteOn(60, 0.5, 0.05);
    sink.noteOn(64, 0.5, 0.08);
    sink.noteOff(67, 0.02);
    m.allOff();
    m.melody.allOff();
  }

  for (const part of ["chords", "melody"] as const) {
    it(`ohne clear(): kein Note-Off einer Vorhör-Tonhöhe hinter ihrem Anschlag (${part})`, () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      try {
        const { m, sends } = stampedSetup(false);
        playThenStop(m, part);
        const start = performance.now();
        m.preview([60, 64, 67], 1.2, 0, part);
        vi.advanceTimersByTime(2000);
        const end = start + 1200;
        for (const midi of [60, 64, 67]) {
          const on = sends.find((s) => isOn(s.data, midi, 102));
          expect(on, `Anschlag ${midi}`).toBeDefined();
          expect(on!.at).toBeLessThan(start + 150);
          expect(offsAfterOn(sends, midi, end - 1), `Note-Off ${midi}`).toEqual([]);
          // ein Note-Off am Ende des Vorhörens beendet den Ton (kein hängender Ton)
          expect(sends.some((s) => isOff(s.data, midi) && s.at >= end - 1)).toBe(true);
        }
        // eine nicht betroffene Tonhöhe klingt sofort an
        sends.length = 0;
        m.preview([72], 0.5, 0, part);
        expect(sends.filter((s) => isOn(s.data, 72, 102))).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    });
  }

  it("ohne clear(): Abbrechen vor dem verzögerten Anschlag – kein späterer Anschlag, kein hängender Ton", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const { m, sends } = stampedSetup(false);
      playThenStop(m);
      m.preview([60, 64, 72], 1.2);
      // 72 ist nicht betroffen und klingt sofort; 60 und 64 warten
      expect(sends.filter((s) => isOn(s.data, 72, 102))).toHaveLength(1);
      expect(sends.filter((s) => isOn(s.data, 60, 102) || isOn(s.data, 64, 102))).toEqual([]);
      m.stopPreview();
      vi.advanceTimersByTime(2000);
      expect(sends.filter((s) => isOn(s.data, 60, 102) || isOn(s.data, 64, 102))).toEqual([]);
      // 72 wurde beendet
      expect(sends.some((s) => isOff(s.data, 72))).toBe(true);
      // ein neues Vorhören bricht ebenso ab
      sends.length = 0;
      playThenStop(m);
      m.preview([60], 1.2);
      m.preview([72], 1.2);
      vi.advanceTimersByTime(2000);
      expect(sends.filter((s) => isOn(s.data, 60, 102))).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ohne clear(): auch ein Vorhör-Strum schlägt betroffene Töne erst nach den ausstehenden Nachrichten an", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const { m, sends } = stampedSetup(false);
      playThenStop(m);
      const start = performance.now();
      m.preview([60, 64, 67], 1.2, 0.01);
      vi.advanceTimersByTime(2000);
      for (const midi of [60, 64, 67]) {
        const on = sends.find((s) => isOn(s.data, midi, 102));
        expect(on).toBeDefined();
        expect(offsAfterOn(sends, midi, start + 1199)).toEqual([]);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("mit clear() (Desktop-App): Vorhören sofort", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const { m, sends } = stampedSetup(true);
      playThenStop(m);
      sends.length = 0;
      m.preview([60, 64, 67], 1.2);
      expect(sends.map((s) => s.data)).toEqual([[0x90, 60, 102], [0x90, 64, 102], [0x90, 67, 102]]);
    } finally {
      vi.useRealTimers();
    }
  });
});
