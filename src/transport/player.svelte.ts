import * as Tone from "tone";
import type { NoteEvent, ScheduledNote } from "./events";
import { PartRouter, type PartSink, type PlayPart } from "./parts";
import { planRun, runPosition, startOffset, type RunRange } from "./run";

export interface PlayOptions {
  bpm: number;
  start: number;
  end: number;
  loop: boolean;
  /**
   * Beginn im Bereich (Beats ab `start`; Standard 0), z. B. ab Song Position der Clock. Als Funktion aus der
   * Audio-Startzeit des Laufs berechnet (Clock: Position zu diesem Zeitpunkt); null = nicht starten.
   */
  offset?: number | ((startAt: number) => number | null);
  /** Wird aufgerufen, wenn ein Lauf ohne Loop von selbst am Ende stoppt (nicht bei stop() oder Neustart). */
  onEnd?: () => void;
  /**
   * Audiozeit, zu der der Lauf beginnt (frühestens nach dem Lookahead), z. B. nach dem Vorzähler der Melodie-Aufnahme;
   * ohne Angabe sofort.
   */
  at?: number;
}

/** Abstand des Laufbeginns nach Tone.now(), damit verschickte MIDI-Nachrichten des vorigen Laufs vorher eintreffen. */
const START_LEAD = 0.05;

export interface PlayerHooks {
  /**
   * Nach dem allOff der Sinks beim Stopp bzw. Neustart (z. B. gehaltene Live-Töne neu anschlagen); auch nach dem
   * Stummschalten der Akkorde während der Wiedergabe (`silence("chords")` beendet die Töne des Akkordklangs).
   */
  afterAllOff?: () => void;
}


export class Player {
  playing = $state(false);
  position = $state(0);
  /** Wahr, solange play() noch auf Tone.start() wartet. */
  starting = false;
  private parts: Tone.Part<ScheduledNote>[] = [];
  /** ID des geplanten Stopps am Ende (ohne Loop). */
  private endId: number | null = null;
  private opts: PlayOptions | null = null;
  private events: NoteEvent[] = [];
  private range: RunRange = { start: 0, end: 0, loop: false };
  private offset = 0;
  private raf = 0;
  /** Audiozeit, zu der der aktuelle Lauf startet. */
  private startAt = 0;
  /** Jeder play()/stop()-Aufruf erhöht den Zähler; veraltete Callbacks prüfen ihn. */
  private run = 0;

  private readonly router: PartRouter;

  constructor(
    /** Ausgänge der Akkorde (dasselbe Array nutzt die Verteilung – Mess-Hilfen der Browser-Prüfung ersetzen Einträge). */
    readonly sinks: PartSink[],
    private readonly hooks: PlayerHooks = {},
    /** Ausgänge der Melodie (dasselbe Array wie `sinks`, wenn keine eigenen). */
    readonly melodySinks: PartSink[] = [],
    muted: (part: PlayPart) => boolean = () => false,
  ) {
    this.router = new PartRouter(sinks, melodySinks, muted);
  }

  /** Ausgänge eines Teils (Messung, Vorschauen). */
  sinksOf(part: PlayPart): readonly PartSink[] {
    return this.router.sinksOf(part);
  }

  /**
   * Ein Teil wurde stumm geschaltet: seine klingenden Wiedergabe-Töne sofort beenden (weitere Anschläge entfallen über
   * `muted`). Beim Akkordklang danach `afterAllOff` (gehaltene Live-Töne neu anschlagen).
   */
  silence(part: PlayPart): void {
    this.router.silence(part);
    if (part === "chords") {
      try {
        this.hooks.afterAllOff?.();
      } catch (err) {
        console.error("afterAllOff fehlgeschlagen", err);
      }
    }
  }

  async play(events: NoteEvent[], opts: PlayOptions): Promise<void> {
    const run = ++this.run;
    this.starting = true;
    try {
      await Tone.start();
    } finally {
      if (run === this.run) this.starting = false;
    }
    if (run !== this.run) return;
    this.halt();
    const range: RunRange = { start: opts.start, end: opts.end, loop: opts.loop };
    if (opts.end - opts.start <= 0) return;
    // Start nach dem Lookahead, damit bereits verschickte MIDI-Nachrichten des vorigen Laufs vorher eintreffen.
    const startAt = Math.max(Tone.now() + START_LEAD, opts.at ?? 0);
    const wanted = typeof opts.offset === "function" ? opts.offset(startAt) : (opts.offset ?? 0);
    const offset = wanted === null ? null : startOffset(wanted, range);
    if (offset === null) return;
    const transport = Tone.getTransport();
    // Tempo-Rampen eines früheren Laufs verwerfen.
    transport.bpm.cancelScheduledValues(0);
    transport.bpm.value = opts.bpm;
    this.startAt = startAt;
    // Restliche Takt-Ticks des alten Laufs dürfen die neuen Ereignisse nicht auslösen.
    const current = (time: number) => run === this.run && time >= startAt - 1e-6;
    const ticks = (b: number) => `${Math.round(b * transport.PPQ)}i`;
    const plan = planRun(events, range, offset, opts.bpm);
    // Note-On und Note-Off sind eigene Ereignisse: Es wird immer nur das Lookahead-Fenster an die Sinks übergeben,
    // alles Spätere verwirft Part.dispose(). Zeiten in Sekunden werden beim Anlegen zum aktuellen Tempo in Ticks
    // umgerechnet – Tempoänderungen (setTempo) wirken danach auf alle Ereignisse.
    const callback = (time: number, ev: ScheduledNote) => {
      if (!current(time)) return;
      this.router.dispatch(ev, time);
    };
    if (plan.first.length) {
      const first = new Tone.Part<ScheduledNote>(callback, plan.first);
      first.start(0);
      this.parts.push(first);
    }
    if (plan.loop) {
      const loop = new Tone.Part<ScheduledNote>(callback, plan.loop);
      loop.loop = true;
      loop.loopEnd = ticks(opts.end - opts.start);
      loop.start(ticks(plan.loopAt));
      this.parts.push(loop);
    } else {
      this.endId = transport.scheduleOnce(
        (time) => {
          if (!current(time)) return;
          Tone.getDraw().schedule(() => {
            if (run !== this.run) return;
            this.stop();
            opts.onEnd?.();
          }, time);
        },
        ticks(plan.remaining),
      );
    }
    this.opts = opts;
    this.events = events;
    this.range = range;
    this.offset = offset;
    transport.start(startAt, 0);
    this.playing = true;
    this.position = range.start + offset;
    this.tick();
  }

  /** Vergangene Beats des Laufs zur Audiozeit `time` (aus dem Transport, folgt Tempoänderungen). */
  private elapsedAt(time: number): number {
    if (time <= this.startAt) return 0;
    const transport = Tone.getTransport();
    return transport.getTicksAtTime(time) / transport.PPQ;
  }

  /** Timeline-Position zur Audiozeit `time` (z. B. für die Clock-Nachregelung); null ohne Wiedergabe. */
  positionAt(time: number): number | null {
    if (!this.playing) return null;
    // Vor dem Laufbeginn rückwärts fortgeschrieben (sonst sähe die Nachregelung kurz nach einem Start eine Abweichung).
    if (time < this.startAt) return this.range.start + this.offset - ((this.startAt - time) * (this.bpm ?? 120)) / 60;
    return runPosition(this.elapsedAt(time), this.range, this.offset);
  }

  /** Aktuelles Tempo des Transports während der Wiedergabe, sonst null. */
  get bpm(): number | null {
    return this.playing ? Tone.getTransport().bpm.value : null;
  }

  /**
   * Tempo während der Wiedergabe ändern (Clock-Folge), optional mit linearer Rampe; Position und Ereignisse folgen
   * dem Transport. Ohne Wiedergabe wirkungslos (der nächste Lauf nimmt sein Tempo aus den Optionen).
   */
  setTempo(bpm: number, rampSeconds = 0): void {
    if (!this.playing || !(bpm > 0)) return;
    const param = Tone.getTransport().bpm;
    // Ab Tone.now() (Lookahead): dort liegt auch das beim Start gesetzte Tempo, früher geplante Ereignisse bleiben.
    const t = Tone.now();
    const now = param.getValueAtTime(t);
    param.cancelScheduledValues(t);
    param.setValueAtTime(now, t);
    if (rampSeconds > 0) param.linearRampToValueAtTime(bpm, t + rampSeconds);
    else param.setValueAtTime(bpm, t);
  }

  private tick = (): void => {
    if (!this.playing || !this.opts) return;
    // Position aus dem Transport (folgt Tempoänderungen); springt nach einem Neustart nicht zurück.
    this.position = runPosition(this.elapsedAt(Tone.immediate()), this.range, this.offset);
    this.raf = requestAnimationFrame(this.tick);
  };

  stop(): void {
    this.run++;
    this.starting = false;
    this.halt();
  }

  private halt(): void {
    this.playing = false;
    this.opts = null;
    cancelAnimationFrame(this.raf);
    const transport = Tone.getTransport();
    // now() läge um den Lookahead in der Zukunft; sofort stoppen.
    transport.stop(Tone.immediate());
    // Nur eigene Ereignisse entfernen, nicht den ganzen Transport leeren.
    if (this.endId !== null) transport.clear(this.endId);
    this.endId = null;
    // Kein globales Draw.cancel(): Veraltete Draw-Callbacks prüfen selbst den Lauf-Zähler.
    for (const p of this.parts) p.dispose();
    this.parts = [];
    for (const s of this.router.all()) {
      try {
        s.allOff();
      } catch (err) {
        console.error("allOff fehlgeschlagen", err);
      }
    }
    try {
      this.hooks.afterAllOff?.();
    } catch (err) {
      console.error("afterAllOff fehlgeschlagen", err);
    }
  }
}
