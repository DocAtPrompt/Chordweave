/**
 * Hält die zeitkritische Aktivität (macOS: kein App Nap) an, solange ein Anlass besteht; ausgeschaltet wird erst nach
 * einem Nachlauf, damit kurze Pausen (Stopp/Start, Loop-Neustart) nicht ständig umschalten.
 */
export class ActivityGate {
  private on = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly apply: (on: boolean) => void,
    private readonly tailMs = 30_000,
    private readonly timers: { set: typeof setTimeout; clear: typeof clearTimeout } = { set: setTimeout, clear: clearTimeout },
  ) {}

  /** Aktueller Bedarf (z. B. aus einem `$effect` über Wiedergabe, Aufnahme, Clock-Folge, Live-Spiel). */
  update(needed: boolean): void {
    if (needed) {
      if (this.timer) {
        this.timers.clear(this.timer);
        this.timer = null;
      }
      if (!this.on) {
        this.on = true;
        this.apply(true);
      }
      return;
    }
    if (!this.on || this.timer) return;
    this.timer = this.timers.set(() => {
      this.timer = null;
      this.on = false;
      this.apply(false);
    }, this.tailMs);
  }
}

/**
 * Hält eine eingehende MIDI-Nachricht die Aktivität an (Live-Spiel, Thru)? Echtzeit-Bytes (Clock, Start/Stopp, Active
 * Sensing ab 0xF8) nicht – sonst hielte ein Gerät mit Active Sensing bzw. eine stehende DAW mit Clock App Nap dauerhaft
 * fern; die laufende DAW zählt über den Clock-Zustand.
 */
export function isActivityMessage(data: ArrayLike<number> | null | undefined): boolean {
  return !!data && data.length > 0 && data[0] < 0xf8;
}

/** Anlässe für die zeitkritische Aktivität. */
export interface ActivityCauses {
  playing: boolean;
  recording: boolean;
  /** Laufende DAW (Clock-Ticks; eine stehende DAW hält App Nap nicht fern). */
  clockRunning: boolean;
  /** Gehaltener Live-Akkord (Zone, Pad, Computer-Tastatur), auch per Pattern-Schalter (plant in JavaScript voraus). */
  holding: boolean;
}

export function activityNeeded(c: ActivityCauses): boolean {
  return c.playing || c.recording || c.clockRunning || c.holding;
}
