// Folge der MIDI-Clock einer DAW. Reine Zustandsmaschine: Zeitstempel (ms, z. B. Web-MIDI-`timeStamp` bzw.
// performance.now()) kommen als Parameter; Ergebnisse sind Befehle, die der Aufrufer am Player umsetzt. Positionen in
// Beats (Viertel); 24 Ticks pro Beat.

export const TICKS_PER_BEAT = 24;
/** Ohne Tick so lange während der Wiedergabe → „Clock verloren“. */
export const CLOCK_LOST_MS = 500;
/** Tempoänderungen darunter werden nicht gemeldet (Nachregelung gleicht aus). */
export const TEMPO_THRESHOLD = 0.5;
/** Höchste Tempo-Korrektur der Nachregelung (±2 %). */
export const MAX_NUDGE = 0.02;
/** Höchste Korrektur, wenn die Abweichung über zwei Syncs dieselbe Richtung hat (Tempo-Rampe der DAW): ±5 %. */
export const MAX_TREND_NUDGE = 0.05;
/** Start beachtet eine Song Position nur, wenn sie so kurz davor kam (sonst Start = Anfang, MIDI 1.0). */
const SPP_START_MS = 100;
/** Ab dieser Abweichung (1 16tel) harter Sprung statt Tempo-Korrektur. */
export const SEEK_THRESHOLD = 0.25;
/** Abweichungen bis hierhin werden nicht korrigiert. */
const DEADBAND = 0.005;
/** Mindestanzahl Tick-Abstände für eine erste (grobe) Schätzung. */
const MIN_INTERVALS = 6;
/** Spannenlänge (Ticks) der vollen Schätzung: vier Beats. */
const LONG_SPAN = 4 * TICKS_PER_BEAT;
/** Volles Fenster: 192 Abstände (8 Beats) → 97 Spannen. */
const MAX_TIMES = 2 * LONG_SPAN + 1;
/** Sprungerkennung: Median der letzten 12 Ein-Beat-Spannen weicht um mehr als 3 % ab. */
const FAST_SPANS = 12;
const JUMP = 0.03;
/** Nach einem Sprung behaltene Zeitstempel (8 Abstände, die schon im neuen Tempo liegen). */
const JUMP_KEEP = 9;
/** Ein Sprung gilt erst, wenn er über so viele Ticks (zwei aufeinanderfolgende Beat-Prüfungen) bestehen bleibt. */
const JUMP_CONFIRM = TICKS_PER_BEAT;
/** Abstände unter 25 % des erwarteten: gebündelt ausgelieferte Ticks (Burst), kein Tempowechsel. */
const BURST = 0.25;
/** Ein-Beat-Spannen für das Tempo der Nachregelung (syncBpm). */
const SYNC_SPANS = 5;
/** Gemeldete Tempi liegen in diesem Bereich. */
export const MIN_BPM = 20;
export const MAX_BPM = 400;

export type ClockCommand =
  /**
   * Wiedergabe ab DAW-Position starten: beim ersten Tick nach Start/Continue, bei noch unbekanntem Tempo erst mit
   * der ersten Schätzung (position = DAW-Position des ersten Ticks; der Aufrufer rechnet auf jetzt fort).
   */
  | { type: "start"; position: number; bpm: number }
  /** Wiedergabe stoppen; position = gemerkte Position für Continue. */
  | { type: "stop"; position: number }
  /** Geschätztes Tempo hat sich um mehr als 0,5 BPM geändert (per setTempo mit kurzer Rampe übernehmen). */
  | { type: "tempo"; bpm: number }
  /** Song Position während der Wiedergabe: auf DAW-Position springen. */
  | { type: "seek"; position: number }
  /** Alle 24 Ticks: Player-Position mit `regulate` gegen die Clock-Position prüfen. */
  | { type: "sync"; position: number }
  /** 500 ms ohne Tick während der Wiedergabe (bzw. nach Start): stoppen, Hinweis „Clock verloren“. */
  | { type: "lost" };

/** Clock-Nachricht, strukturell gleich den Echtzeit-Nachrichten aus midi/messages.ts. */
export type ClockMessage = { type: "clock" | "start" | "continue" | "stop" } | { type: "songPosition"; sixteenths: number };

const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export class ClockFollower {
  /** Zeitstempel der letzten Ticks (für das Tempo). */
  private times: number[] = [];
  /** Zuletzt gemeldetes Tempo. */
  private reported: number | null = null;
  /** Verfeinerung mit vollem Fenster schon geprüft. */
  private refined = false;
  /** Fortlaufende Tick-Nummer (für die Bestätigung von Sprüngen). */
  private seen = 0;
  /** Tick-Nummer und Richtung, seit der ein Sprung erkannt wird; null = keiner. */
  private jump: { since: number; up: boolean } | null = null;
  private state: "stopped" | "armed" | "running" = "stopped";
  private armedAt = 0;
  /** DAW-Position des ersten Ticks nach Start/Continue bzw. Song Position. */
  private origin = 0;
  /** Ticks seit dem ersten Tick nach Start (dieser = 0); Song Position setzt ihn zurück. */
  private count = 0;
  /** Ticks seit dem ersten Tick nach Start/Continue, monoton (Song Position ändert ihn nicht). */
  private ticksRun = 0;
  /** Laufzeit (Beats) beim letzten Stop bzw. Ausfall; gilt bis zum nächsten Start/Continue. */
  private frozen = 0;
  /** Position für Continue bzw. Anzeige im Stillstand. */
  private resume = 0;
  /** Song Position für den nächsten Start/Continue und ihr Zeitpunkt (null = unbekannt, gilt als unmittelbar). */
  private pendingSpp: number | null = null;
  private sppAt: number | null = null;
  /** Gestartet, aber noch ohne Tempo: „start“ folgt mit der ersten Schätzung. */
  private startDue = false;

  /** Gemeldetes Tempo (BPM, eine Nachkommastelle) oder null. */
  get bpm(): number | null {
    return this.reported;
  }
  /**
   * Tempo für die Nachregelung: Median der letzten Ein-Beat-Spannen (folgt Tempo-Rampen der DAW mit höchstens
   * einem halben Beat Verzug, während die gemeldete Schätzung über vier Beats mittelt); liegen gebündelte Ticks im
   * Fenster oder fehlen Ticks, das gemeldete Tempo.
   */
  get syncBpm(): number | null {
    if (this.reported === null) return null;
    if (this.burst(this.reported)) return this.reported;
    const beat = this.spanMedian(TICKS_PER_BEAT, SYNC_SPANS);
    return beat === null ? this.reported : round(Math.min(MAX_BPM, Math.max(MIN_BPM, beat)), 3);
  }
  get running(): boolean {
    return this.state === "running";
  }
  /** Start/Continue empfangen, erster Tick steht aus. */
  get waiting(): boolean {
    return this.state === "armed";
  }
  /**
   * Beats seit dem ersten Tick nach Start/Continue bis zum letzten Tick, monoton (Aufnahme mit Clock). Nach Stop bzw.
   * Ausfall eingefroren (bis zum nächsten Start/Continue): Die Aufnahme endet erst nach dem Befehl und braucht die
   * Laufzeit bis dahin – wie die Position zählt der Stopp bis zum nächsten erwarteten Tick.
   */
  get elapsed(): number {
    if (this.state === "running") return this.ticksRun / TICKS_PER_BEAT;
    return this.state === "stopped" ? this.frozen : 0;
  }
  /** DAW-Position (Beats) des letzten Ticks; im Stillstand die gemerkte Position. */
  get position(): number {
    return this.state === "running" ? this.origin + this.count / TICKS_PER_BEAT : this.resume;
  }
  private get lastTick(): number | null {
    return this.times.length ? this.times[this.times.length - 1] : null;
  }

  /** Position zum Zeitpunkt now, zwischen Ticks interpoliert (höchstens bis zum nächsten Tick). */
  positionAt(now: number): number {
    const pos = this.position;
    const last = this.lastTick;
    if (this.state !== "running" || last === null || !this.reported) return pos;
    const beats = (now - last) / (60000 / this.reported);
    return pos + Math.min(1 / TICKS_PER_BEAT, Math.max(0, beats));
  }

  /**
   * Laufzeit (Beats seit dem ersten Tick nach Start/Continue, wie `elapsed`) zum Zeitpunkt `ms`, auch für Zeitstempel
   * vor dem letzten Tick: zwischen den gemerkten Ticks interpoliert, hinter dem letzten höchstens bis zum nächsten
   * fortgeschrieben, vor dem ersten Tick des Laufs negativ (im gemeldeten Tempo zurückgerechnet). null ohne laufende
   * Clock. Für Töne, die kamen, bevor „start“ gemeldet wurde (ohne Tempo erst nach mehreren Ticks; der erste Ton ging
   * sonst verloren) – ein vor dem ersten Tick angeschlagener, noch gehaltener Ton zählt dann ab dem Einsatz wie im
   * Vorzähler.
   */
  elapsedAt(ms: number): number | null {
    if (this.state !== "running" || !this.times.length) return null;
    const last = this.times.length - 1;
    if (ms >= this.times[last]) {
      const ahead = this.reported ? ((ms - this.times[last]) * this.reported) / 60000 : 0;
      return this.elapsed + Math.min(1 / TICKS_PER_BEAT, ahead);
    }
    // Index des ersten Ticks im Fenster (nach Ausfall oder Sprung ggf. nicht mehr enthalten)
    const first = Math.max(0, last - this.ticksRun);
    if (ms < this.times[first]) {
      // vom ersten (bzw. ältesten gemerkten) Tick des Laufs zurückgerechnet
      if (!this.reported) return null;
      return (this.ticksRun - (last - first)) / TICKS_PER_BEAT - ((this.times[first] - ms) * this.reported) / 60000;
    }
    let i = first;
    while (i + 1 < last && this.times[i + 1] <= ms) i++;
    const span = this.times[i + 1] - this.times[i];
    const frac = span > 0 ? (ms - this.times[i]) / span : 0;
    return (this.ticksRun - (last - i) + frac) / TICKS_PER_BEAT;
  }

  /** Verteilt eine Clock-Nachricht; andere Nachrichten → keine Befehle. */
  receive(msg: ClockMessage, now: number): ClockCommand[] {
    switch (msg.type) {
      case "clock":
        return this.tick(now);
      case "start":
        return this.start(now);
      case "continue":
        return this.continue(now);
      case "stop":
        return this.stop();
      case "songPosition":
        return this.songPosition(msg.sixteenths, now);
      default:
        return [];
    }
  }

  tick(now: number): ClockCommand[] {
    const out: ClockCommand[] = [];
    const last = this.lastTick;
    if (last !== null && (now - last > CLOCK_LOST_MS || now < last)) {
      this.times = [];
      this.refined = false;
      this.jump = null;
    }
    this.seen++;
    this.times.push(now);
    if (this.times.length > MAX_TIMES) this.times.shift();
    const tempo = this.updateTempo();
    if (tempo) out.push(tempo);
    if (this.state === "armed") {
      this.state = "running";
      this.count = 0;
      this.ticksRun = 0;
      // Ohne Tempo liefe der Player im Projekt-Tempo los und müsste danach springen: Start bis zur ersten Schätzung.
      if (this.reported !== null) out.push({ type: "start", position: this.origin, bpm: this.reported });
      else this.startDue = true;
    } else if (this.state === "running") {
      this.count++;
      this.ticksRun++;
      if (this.startDue && this.reported !== null) {
        this.startDue = false;
        out.push({ type: "start", position: this.origin, bpm: this.reported });
      } else if (!this.startDue && this.count % TICKS_PER_BEAT === 0) out.push({ type: "sync", position: this.position });
    }
    return out;
  }

  /**
   * Start: ab Song Position, wenn sie unmittelbar davor kam (≤ 100 ms), sonst ab Takt 1 (MIDI 1.0: Start = Anfang);
   * beginnt mit dem nächsten Tick.
   */
  start(now: number): ClockCommand[] {
    const recent = this.pendingSpp !== null && (this.sppAt === null || now - this.sppAt <= SPP_START_MS);
    return this.arm(recent ? this.pendingSpp! : 0, now);
  }

  /** Continue: ab neuer Song Position bzw. gemerkter Position. */
  continue(now: number): ClockCommand[] {
    return this.arm(this.pendingSpp ?? this.resume, now);
  }

  private arm(position: number, now: number): ClockCommand[] {
    this.pendingSpp = null;
    this.sppAt = null;
    this.startDue = false;
    this.origin = position;
    this.resume = position;
    this.state = "armed";
    this.armedAt = now;
    this.frozen = 0;
    return [];
  }

  stop(): ClockCommand[] {
    if (this.state === "stopped") return [];
    // Der nächste Tick nach Continue gehört zur Position nach dem letzten gezählten Tick.
    this.freeze();
    this.state = "stopped";
    this.startDue = false;
    return [{ type: "stop", position: this.resume }];
  }

  /**
   * Song Position Pointer (16tel): im Stillstand für den nächsten Continue bzw. einen unmittelbar folgenden Start,
   * nach Start/Continue (vor dem ersten Tick) für diesen Start, während der Wiedergabe Sprung.
   */
  songPosition(sixteenths: number, now?: number): ClockCommand[] {
    const beats = Math.max(0, sixteenths) / 4;
    if (this.state === "running") {
      this.origin = beats;
      this.count = -1; // der nächste Tick liegt auf der neuen Position
      return [{ type: "seek", position: beats }];
    }
    this.resume = beats;
    if (this.state === "armed") {
      this.origin = beats;
      return [];
    }
    this.pendingSpp = beats;
    this.sppAt = now ?? null;
    return [];
  }

  /** Ausfall prüfen (z. B. per Timer): einmalig „lost“, wenn während der Wiedergabe 500 ms kein Tick kam. */
  lost(now: number): ClockCommand[] {
    if (this.state === "stopped") return [];
    const ref = this.state === "armed" ? Math.max(this.armedAt, this.lastTick ?? -Infinity) : this.lastTick ?? this.armedAt;
    if (now - ref <= CLOCK_LOST_MS) return [];
    this.freeze();
    this.state = "stopped";
    this.startDue = false;
    this.times = [];
    this.reported = null;
    this.refined = false;
    this.jump = null;
    return [{ type: "lost" }];
  }

  /** Beim Stop/Ausfall: Position für Continue und Laufzeit merken (der nächste Tick gehörte zur Position danach). */
  private freeze(): void {
    if (this.state !== "running") {
      this.frozen = 0;
      return;
    }
    this.resume = this.origin + (this.count + 1) / TICKS_PER_BEAT;
    this.frozen = (this.ticksRun + 1) / TICKS_PER_BEAT;
  }

  /** Alles zurücksetzen (z. B. beim Abschalten des Clock-Modus). */
  reset(): void {
    this.times = [];
    this.reported = null;
    this.refined = false;
    this.jump = null;
    this.state = "stopped";
    this.frozen = 0;
    this.origin = 0;
    this.count = 0;
    this.resume = 0;
    this.pendingSpp = null;
    this.sppAt = null;
    this.startDue = false;
  }

  /**
   * Tempo-Schätzung (robuste Steigung, Theil-Sen-artig): Median der Zeitspannen über je L Ticks (L = 96, also vier
   * Beats) aus den letzten 192 Abständen – unempfindlich gegen einzelne Ausreißer und genau genug, dass ±2 ms Zittern
   * das Tempo nicht über die 0,5-BPM-Schwelle bewegt. Mit weniger Ticks kürzere Spannen (ab 6 Abständen grob).
   * Sprunghafte Tempowechsel (Median der letzten 12 Ein-Beat-Spannen weicht > 3 % ab) verwerfen die alte Historie –
   * aber erst, wenn der Sprung über zwei aufeinanderfolgende Beats in derselben Richtung besteht, und nie, solange
   * gebündelte Ticks (Abstände < 25 % des erwarteten, z. B. vom Treiber verzögert ausgeliefert) im Fenster liegen:
   * Bündel verzerren die kurzen Spannen, die lange Median-Schätzung bleibt dabei stabil.
   * Meldet Änderungen > 0,5 BPM (begrenzt auf 20–400 BPM) und einmal die Verfeinerung, sobald das volle Fenster vorliegt.
   */
  private updateTempo(): ClockCommand | null {
    let bpm = this.estimate();
    if (bpm === null) return null;
    const fast = this.spanMedian(TICKS_PER_BEAT, FAST_SPANS);
    const jumping = fast !== null && Math.abs(fast - bpm) / bpm > JUMP && !this.burst(this.reported ?? bpm);
    if (!jumping) this.jump = null;
    else {
      const up = fast! > bpm;
      if (!this.jump || this.jump.up !== up) this.jump = { since: this.seen, up };
      else if (this.seen - this.jump.since >= JUMP_CONFIRM) {
        this.jump = null;
        this.times = this.times.slice(-JUMP_KEEP);
        this.refined = false;
        bpm = this.estimate() ?? fast!;
      }
    }
    bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, bpm));
    const full = this.times.length >= MAX_TIMES;
    const refine = full && !this.refined && this.reported !== null && Math.abs(bpm - this.reported) > 0.05;
    if (full) this.refined = true;
    if (this.reported !== null && Math.abs(bpm - this.reported) <= TEMPO_THRESHOLD && !refine) return null;
    this.reported = round(bpm, 1);
    return { type: "tempo", bpm: this.reported };
  }

  /** Gebündelte Ticks im Fenster der Sprungerkennung (Abstand < 25 % des erwarteten bei `bpm`)? */
  private burst(bpm: number): boolean {
    const t = this.times;
    const min = (BURST * 60000) / bpm / TICKS_PER_BEAT;
    for (let j = Math.max(1, t.length - (TICKS_PER_BEAT + FAST_SPANS)); j < t.length; j++) {
      if (t[j] - t[j - 1] < min) return true;
    }
    return false;
  }

  private estimate(): number | null {
    const k = this.times.length - 1;
    if (k < MIN_INTERVALS) return null;
    const span = Math.min(LONG_SPAN, Math.floor(k / 2));
    return this.spanMedian(span, k - span + 1);
  }

  /** BPM aus dem Median der letzten `count` Spannen über je `span` Ticks; zu wenige Ticks → null. */
  private spanMedian(span: number, count: number): number | null {
    const t = this.times;
    if (t.length < span + count) return null;
    const spans: number[] = [];
    for (let j = t.length - count; j < t.length; j++) spans.push(t[j] - t[j - span]);
    const beatMs = (median(spans) / span) * TICKS_PER_BEAT;
    if (!(beatMs > 0)) return null;
    const bpm = 60000 / beatMs;
    return bpm >= 10 && bpm <= 1000 ? bpm : null;
  }
}

export interface TimelineRange {
  /** Länge der Folge in Beats. */
  length: number;
  /** Aktiver Loop-Bereich (Beats) oder null. */
  loop: { start: number; end: number } | null;
}

/**
 * DAW-Position → Timeline-Position: ohne Loop gleich (ab dem Ende `ended`, danach Stille); mit Loop bis zum
 * Loop-Start gleich, ab dort wiederholt sich der Loop-Bereich fortlaufend: loop.start + ((daw − loop.start) mod Länge).
 */
export function mapToTimeline(daw: number, range: TimelineRange): { position: number; ended: boolean } {
  const loop = range.loop;
  if (loop && loop.end > loop.start) {
    if (daw < loop.start) return { position: daw, ended: false };
    const len = loop.end - loop.start;
    const pos = loop.start + ((((daw - loop.start) % len) + len) % len);
    return { position: round(pos, 9), ended: false };
  }
  return { position: daw, ended: daw >= range.length };
}

export type Regulation = { type: "tempo"; bpm: number } | { type: "seek"; position: number };

/**
 * Nachregelung (alle 24 Ticks): Abweichung Clock-Position − Player-Position (Timeline-Beats; im Loop über die
 * Grenze gerechnet). Bis 1 16tel per Tempo ausgleichen (Ziel: Abweichung innerhalb eines Beats aufholen, höchstens
 * ±2 %, kleine Abweichungen bis 0,005 Beat nicht), darüber harter Sprung. `bpm` = Clock-Tempo; das Ergebnis ist das
 * für den nächsten Beat zu setzende Tempo (nicht kumulativ).
 */
export function regulate(player: number, target: number, bpm: number, loopLength?: number, maxNudge = MAX_NUDGE): Regulation {
  const diff = deviation(player, target, loopLength);
  if (Math.abs(diff) > SEEK_THRESHOLD) return { type: "seek", position: target };
  if (Math.abs(diff) <= DEADBAND) return { type: "tempo", bpm };
  const factor = 1 + Math.min(maxNudge, Math.max(-maxNudge, diff));
  return { type: "tempo", bpm: round(bpm * factor, 3) };
}

/** Abweichung Clock − Player in Beats (im Loop über die Grenze gerechnet). */
function deviation(player: number, target: number, loopLength?: number): number {
  let diff = target - player;
  if (loopLength && loopLength > 0) diff = ((((diff + loopLength / 2) % loopLength) + loopLength) % loopLength) - loopLength / 2;
  return round(diff, 9);
}

/**
 * Nachregelung mit Gedächtnis für die Clock-Folge (Tempo-Rampen der DAW): Hat die Abweichung beim vorigen Sync
 * schon dieselbe Richtung, darf die Korrektur bis ±5 % statt ±2 % betragen. `bpm` sollte `ClockFollower.syncBpm`
 * sein. reset() nach Start und hartem Sprung.
 */
export class SyncRegulator {
  private prev = 0;
  /** Korrekturfaktor des letzten Syncs (gilt bis zum nächsten). */
  private factor = 1;

  reset(): void {
    this.prev = 0;
    this.factor = 1;
  }

  regulate(player: number, target: number, bpm: number, loopLength?: number): Regulation {
    const diff = deviation(player, target, loopLength);
    const trend = Math.abs(this.prev) > DEADBAND && Math.sign(diff) === Math.sign(this.prev);
    const r = regulate(player, target, bpm, loopLength, trend ? MAX_TREND_NUDGE : MAX_NUDGE);
    this.prev = r.type === "seek" ? 0 : diff;
    this.factor = r.type === "seek" ? 1 : r.bpm / bpm;
    return r;
  }

  /**
   * Tempo für eine zwischen zwei Syncs gemeldete Tempoänderung: das neue Tempo mit der laufenden Korrektur (sonst
   * ginge sie bis zum nächsten Sync verloren).
   */
  tempo(bpm: number): number {
    return round(bpm * this.factor, 3);
  }
}
