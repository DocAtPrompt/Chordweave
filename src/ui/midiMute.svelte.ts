import { midiOut } from "../services.svelte";

/**
 * „MIDI stumm“ (nicht gespeichert): Zustand für das MIDI-Popover und die Anzeige am MIDI-Knopf; wirkt über
 * `midiOut.muted`.
 */
export const midiMute = $state({ on: false });

export function setMidiMuted(on: boolean): void {
  midiMute.on = on;
  midiOut.muted = on;
}
