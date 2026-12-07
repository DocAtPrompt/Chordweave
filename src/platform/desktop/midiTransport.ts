import { Channel, invoke } from "@tauri-apps/api/core";
import type { MidiTransport, TransportEvent, TransportOp } from "./midiShim";

/** Verbindung der MIDI-Nachbildung zu den Rust-Befehlen (`src-tauri/src/midi/commands.rs`). */
export const tauriMidiTransport: MidiTransport = {
  async start(onEvent) {
    const events = new Channel<TransportEvent>();
    events.onmessage = onEvent;
    return invoke("midi_start", { events });
  },
  now: () => invoke<number>("midi_now"),
  run: (ops: TransportOp[]) => invoke("midi_run", { ops }),
};
