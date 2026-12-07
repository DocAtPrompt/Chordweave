function status(base: number, channel: number): number {
  const ch = Math.min(Math.max(Math.round(channel), 1), 16) - 1;
  return base | ch;
}

function validNote(note: number): boolean {
  return Number.isInteger(note) && note >= 0 && note <= 127;
}

/** Note-On; null, wenn die Note außerhalb des MIDI-Bereichs liegt. */
export function noteOn(channel: number, note: number, velocity: number): number[] | null {
  if (!validNote(note)) return null;
  const v = Math.min(127, Math.max(1, Math.round(velocity * 127)));
  return [status(0x90, channel), note, v];
}

/** Note-Off; null, wenn die Note außerhalb des MIDI-Bereichs liegt. */
export function noteOff(channel: number, note: number): number[] | null {
  if (!validNote(note)) return null;
  return [status(0x80, channel), note, 0];
}

export function allNotesOff(channel: number): number[] {
  return [status(0xb0, channel), 123, 0];
}

/** Eingehende Kanalnachricht; Kanal 1–16. */
export type ChannelMessage =
  | { type: "noteOn"; channel: number; note: number; velocity: number }
  | { type: "noteOff"; channel: number; note: number; velocity: number }
  | { type: "cc"; channel: number; controller: number; value: number }
  | { type: "programChange"; channel: number; program: number }
  /** value −8192…8191, 0 = Mitte */
  | { type: "pitchBend"; channel: number; value: number };

/** Clock-Nachrichten: Echtzeit (Tick, Start, Continue, Stop) und Song Position Pointer (in 16teln). */
export type RealtimeMessage =
  | { type: "clock" | "start" | "continue" | "stop" }
  | { type: "songPosition"; sixteenths: number };

/** Eingehende Nachricht. */
export type MidiMessage = ChannelMessage | RealtimeMessage;

const REALTIME: Record<number, "clock" | "start" | "continue" | "stop"> = { 0xf8: "clock", 0xfa: "start", 0xfb: "continue", 0xfc: "stop" };

/** Clock-Nachricht (Echtzeit oder Song Position)? */
export function isRealtime(msg: MidiMessage): msg is RealtimeMessage {
  return msg.type === "clock" || msg.type === "start" || msg.type === "continue" || msg.type === "stop" || msg.type === "songPosition";
}

const isData = (b: unknown): b is number => typeof b === "number" && Number.isInteger(b) && b >= 0 && b <= 127;

/** Liest eine eingehende MIDI-Nachricht; Unbekanntes oder Fehlerhaftes → null (wirft nie). */
export function parseMessage(bytes: ArrayLike<number> | null | undefined): MidiMessage | null {
  if (!bytes || typeof bytes.length !== "number" || bytes.length < 1) return null;
  const st = bytes[0];
  if (typeof st !== "number" || !Number.isInteger(st)) return null;
  if (st in REALTIME) return { type: REALTIME[st] };
  if (st === 0xf2) return isData(bytes[1]) && isData(bytes[2]) ? { type: "songPosition", sixteenths: (bytes[2] << 7) | bytes[1] } : null;
  if (st < 0x80 || st > 0xef) return null;
  const kind = st & 0xf0;
  const channel = (st & 0x0f) + 1;
  const d1 = bytes[1];
  const d2 = bytes[2];
  if (kind === 0xc0) return isData(d1) ? { type: "programChange", channel, program: d1 } : null;
  if (!isData(d1) || !isData(d2)) return null;
  switch (kind) {
    case 0x90:
      return d2 === 0
        ? { type: "noteOff", channel, note: d1, velocity: 0 }
        : { type: "noteOn", channel, note: d1, velocity: d2 };
    case 0x80:
      return { type: "noteOff", channel, note: d1, velocity: d2 };
    case 0xb0:
      return { type: "cc", channel, controller: d1, value: d2 };
    case 0xe0:
      return { type: "pitchBend", channel, value: ((d2 << 7) | d1) - 8192 };
    default:
      return null;
  }
}
