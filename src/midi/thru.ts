import type { MidiMessage } from "./messages";

const ch0 = (channel: number) => Math.min(Math.max(Math.round(channel), 1), 16) - 1;

/**
 * Bytes für MIDI-Thru auf dem Kanal des Ausgangs: Note an/aus, Controller (u. a. Sustain 64, Modulation 1) und
 * Pitchbend; Program Change und Unbekanntes → null.
 */
export function thruBytes(msg: MidiMessage, channel: number): number[] | null {
  const c = ch0(channel);
  switch (msg.type) {
    case "noteOn":
      return [0x90 | c, msg.note, msg.velocity];
    case "noteOff":
      return [0x80 | c, msg.note, msg.velocity];
    case "cc":
      return [0xb0 | c, msg.controller, msg.value];
    case "pitchBend": {
      const v = Math.min(16383, Math.max(0, msg.value + 8192));
      return [0xe0 | c, v & 0x7f, v >> 7];
    }
    default:
      return null;
  }
}

const SUSTAIN = 64;

/**
 * Buchführung der per Thru gesendeten Töne (getrennt von der Wiedergabe): welche Noten auf welchem Kanal klingen
 * und wo das Haltepedal gedrückt ist – zum Lösen beim Abziehen des Eingangs, Ausgangs- oder Kanalwechsel.
 */
export class ThruNotes {
  /** "Kanal(0–15):Note" */
  private readonly held = new Set<string>();
  private readonly sustained = new Set<number>();

  /** Verbucht gesendete Bytes. */
  track(data: ArrayLike<number>): void {
    const st = data[0];
    if (typeof st !== "number" || st < 0x80 || st > 0xef) return;
    const kind = st & 0xf0;
    const c = st & 0x0f;
    if (kind === 0x90 && data[2] > 0) this.held.add(`${c}:${data[1]}`);
    else if (kind === 0x80 || kind === 0x90) this.held.delete(`${c}:${data[1]}`);
    else if (kind === 0xb0 && data[1] === SUSTAIN) {
      if (data[2] >= 64) this.sustained.add(c);
      else this.sustained.delete(c);
    } else if (kind === 0xb0 && (data[1] === 123 || data[1] === 120)) {
      for (const k of [...this.held]) if (k.startsWith(`${c}:`)) this.held.delete(k);
    }
  }

  /** Klingt auf diesem Kanal (1–16) eine Thru-Note mit dieser Tonhöhe? */
  has(channel: number, note: number): boolean {
    return this.held.has(`${ch0(channel)}:${note}`);
  }

  /** Klingt überhaupt etwas per Thru (Note oder Haltepedal) auf diesem Kanal (1–16)? */
  busy(channel: number): boolean {
    const c = ch0(channel);
    return this.sustained.has(c) || [...this.held].some((k) => k.startsWith(`${c}:`));
  }

  /** Note-Off für alle gehaltenen Töne und Pedal los; leert die Buchführung. */
  releaseAll(): number[][] {
    const out: number[][] = [];
    for (const k of this.held) {
      const [c, n] = k.split(":").map(Number);
      out.push([0x80 | c, n, 0]);
    }
    for (const c of this.sustained) out.push([0xb0 | c, SUSTAIN, 0]);
    this.held.clear();
    this.sustained.clear();
    return out;
  }
}
