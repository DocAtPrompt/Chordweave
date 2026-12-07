import * as Tone from "tone";
import { createInstrument } from "../audio/instruments";
import { OutputChain, PartBus } from "../audio/output";
import { waveCacheOwner, withOwnWaveCache } from "../audio/waveCache";
import type { NoteEvent } from "../transport/events";
import { planDuration, planNotes } from "../transport/schedule";
import { wavDuration } from "./wavDuration";
import { encodeWav, type BitDepth } from "./wavEncode";

export const WAV_SAMPLE_RATE = 44100;

export interface WavOptions {
  events: NoteEvent[];
  start: number;
  end: number;
  bpm: number;
  repeats: number;
  tailSeconds: number;
  soundId: string;
  bitDepth: BitDepth;
  /** Melodie: eigene Ereignisse, eigenes Instrument, eigener Pegel (0–1 wie die Wiedergabe). */
  melody?: { events: NoteEvent[]; soundId: string; level: number };
}

type Plan = ReturnType<typeof planNotes>;

/** Geplante Noten an ein Instrument (offline sofort terminiert). */
function schedule(sink: { noteOn(m: number, v: number, t: number): void; noteOff(m: number, t: number): void }, plan: Plan): void {
  for (const n of plan) {
    if (n.type === "on") sink.noteOn(n.midi, n.velocity, n.time);
    else sink.noteOff(n.midi, n.time);
  }
}

/** Rendert offline (schneller als Echtzeit) mit denselben geplanten Noten wie die Wiedergabe. */
export async function renderWav(o: WavOptions): Promise<Blob> {
  const range = { start: o.start, end: o.end, bpm: o.bpm, repeats: o.repeats };
  const plan = planNotes(o.events, range);
  const melodyPlan = o.melody?.events.length ? planNotes(o.melody.events, range) : [];
  const duration = wavDuration(planDuration(range), o.tailSeconds);
  // Tone.Offline stellt den globalen Kontext nur bei Erfolg zurück; bei Fehlern im Callback selbst.
  const original = Tone.getContext();
  let buffer: Tone.ToneAudioBuffer;
  try {
    // eigener Wellenform-Zwischenspeicher: sonst klingen Presets mit eigenen Obertönen verstimmt (audio/waveCache.ts)
    buffer = await withOwnWaveCache(waveCacheOwner(), () => Tone.Offline(async () => {
      const output = new OutputChain();
      await output.ready;
      const sink = await createInstrument(o.soundId, output);
      schedule(sink, plan);
      if (o.melody && melodyPlan.length) {
        const bus = new PartBus(output.input, o.melody.level);
        schedule(await createInstrument(o.melody.soundId, bus), melodyPlan);
      }
    }, duration, 2, WAV_SAMPLE_RATE));
  } finally {
    if (Tone.getContext() !== original) Tone.setContext(original);
  }
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  return new Blob([encodeWav([left, right], buffer.sampleRate, o.bitDepth)], { type: "audio/wav" });
}
