export type MidiStatus = "unsupported" | "denied" | "ready";

/** Eine Freigabe für Ein- und Ausgang. */
export async function requestMidiAccess(): Promise<{ status: MidiStatus; access: MIDIAccess | null }> {
  if (typeof navigator === "undefined" || !("requestMIDIAccess" in navigator)) return { status: "unsupported", access: null };
  try {
    return { status: "ready", access: await navigator.requestMIDIAccess() };
  } catch (err) {
    // Desktop-App ohne CoreMIDI (bzw. Browser ohne MIDI-Dienst): nicht verfügbar statt verweigert.
    if ((err as { name?: unknown } | null)?.name === "NotSupportedError") return { status: "unsupported", access: null };
    return { status: "denied", access: null };
  }
}
