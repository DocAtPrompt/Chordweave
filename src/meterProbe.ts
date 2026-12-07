/**
 * Mess-Helfer für die Browser-Prüfung der Taktarten (nur Dev-Modus; `main.ts` lädt das Modul nach):
 * - `window.patternTimes(from?, to?)`: Anschläge der Timeline-Wiedergabe (gerenderte Note-Ons, gruppiert je Zeitpunkt)
 *   mit Takt · Zählzeit, Velocity und Tonzahl – dieselben Ereignisse wie Wiedergabe und Export (`projectEvents`).
 * - `window.metronomeClicks(meter?, bars?)`: Klicks von Vorzähler/Metronom (Beat, „bar“/„pulse“/„sub“), ohne Angabe in
 *   der Taktart der Eingabe (`workMeter`).
 * - `window.padTimes(beats?, position?)`: Anschläge des Pattern-Schalters (Standard-Pattern) über `beats` Beats ab dem
 *   Start; mit `position` an der Wiedergabe ausgerichtet (Zeiten dann als Timeline-Position).
 * - `window.barMapNow()`: Takt-Abbildung der Folge.
 * - `window.melodyTimes(from?, to?)`: Anschläge der Melodie mit Takt · Zählzeit, Tonhöhe, Länge, Velocity und
 *   MIDI-Kanal – dieselben Ereignisse wie Wiedergabe und Export (`projectMelodyEvents`).
 * - `window.melodyClicks(entry?, count?)`: Vorzähler und Metronom der Melodie-Aufnahme bei Einsatz `entry` (Beat der
 *   Folge, Standard 0) am echten Takt – je Klick der absolute Beat der Folge und „bar“/„pulse“/„sub“.
 */
import { BarClock, metronomeClicks } from "./input/recClock";
import { PadPattern, alignPadStart } from "./input/padPattern";
import type { Meter } from "./meter";
import type { Pattern } from "./pattern/model";
import { hitTimes, melodyHits } from "./pattern/probe";
import { midiState, projectEvents, projectMelodyEvents } from "./services.svelte";
import { DEFAULT_BPM, clampBpm, project } from "./store/project.svelte";
import { makeChord, type Chord } from "./theory";

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export function registerMeterProbe(): void {
  Object.assign(window, {
    patternTimes: (from = 0, to = Infinity) => hitTimes(projectEvents(), project.barMap, from, to),
    metronomeClicks: (meter?: Meter, bars = 2) => metronomeClicks(meter ?? clone(project.workMeter), bars),
    padTimes: (beats = 8, position: number | null = null) => {
      const pattern = clone(project.defaultPattern) as Pattern;
      const pad = new PadPattern(pattern, { bpm: clampBpm(project.bpm, DEFAULT_BPM), seed: project.seed });
      const chord: Chord = clone(project.reference.ref ?? makeChord("C", "maj"));
      const aligned = alignPadStart(0, position, project.barMap);
      pad.start(chord, 1, aligned.at, aligned.origin, aligned.meter);
      const ons = pad.advance(beats).filter((n) => n.type === "on");
      const times = new Map<number, number>();
      for (const n of ons) {
        const t = Math.round(((position ?? 0) + n.time) * 1000) / 1000;
        times.set(t, Math.max(times.get(t) ?? 0, Math.round(n.velocity * 1000) / 1000));
      }
      return { meter: aligned.meter ?? pattern.meter, hits: [...times].map(([beat, velocity]) => ({ beat, velocity })) };
    },
    barMapNow: () => clone(project.barMap),
    melodyClicks: (entry = 0, count = 16) => {
      const c = new BarClock(0, 120, clone(project.barMap), entry);
      return Array.from({ length: count }, (_, k) => c.click(k)).map((x) => ({ beat: x.beat + entry - c.countInBeats, kind: x.kind }));
    },
    melodyTimes: (from = 0, to = Infinity) => melodyHits(projectMelodyEvents(), project.barMap, midiState.melodyChannel, from, to),
  });
}
