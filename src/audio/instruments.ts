import type * as Tone from "tone";
import { SAMPLE_INSTRUMENTS, loadSampleInstrument, type SampleId } from "./samples";
import type { InstrumentSink } from "./sink";
import { SYNTH_PRESETS, SynthSink, type SynthPresetId } from "./synth";

/** Gruppe in der Sound-Auswahl (Name: i18n `instrumentGroups.<id>`). */
export type InstrumentGroup = "synth" | "keys" | "strings";

/** Instrument; Name über i18n (`instruments.<id>`). */
export interface InstrumentInfo {
  id: string;
  group: InstrumentGroup;
  kind: "synth" | "sample";
  /** Blockakkorde standardmäßig als Strum anschlagen (Gitarren). */
  strum: boolean;
}

export const INSTRUMENT_GROUPS: InstrumentGroup[] = ["synth", "keys", "strings"];

export const INSTRUMENTS: InstrumentInfo[] = [
  ...(Object.keys(SYNTH_PRESETS) as SynthPresetId[]).map((id) => ({
    id,
    group: "synth" as const,
    kind: "synth" as const,
    strum: false,
  })),
  ...(Object.keys(SAMPLE_INSTRUMENTS) as SampleId[]).map((id) => ({
    id,
    group: SAMPLE_INSTRUMENTS[id].group,
    kind: "sample" as const,
    strum: SAMPLE_INSTRUMENTS[id].strum,
  })),
];

export const FALLBACK_INSTRUMENT: SynthPresetId = "keys";

export function instrumentInfo(id: string): InstrumentInfo | undefined {
  return INSTRUMENTS.find((i) => i.id === id);
}

/** Ziel eines Instruments: Ausgangskette (`OutputChain`) bzw. Teil-Bus (`PartBus`, Melodie). */
export interface InstrumentOutput {
  readonly input: Tone.InputNode;
  readonly nativeInput: AudioNode;
}

/** Erzeugt ein Instrument im aktuell aktiven Tone-Kontext (live oder in Tone.Offline). */
export async function createInstrument(
  id: string,
  output: InstrumentOutput,
  onProgress?: (fraction: number) => void,
): Promise<InstrumentSink> {
  const info = instrumentInfo(id);
  if (!info) throw new Error(`Unbekannter Sound: ${id}`);
  if (info.kind === "synth") return new SynthSink(id as SynthPresetId, output.input);
  return loadSampleInstrument(id as SampleId, output.nativeInput, onProgress);
}
