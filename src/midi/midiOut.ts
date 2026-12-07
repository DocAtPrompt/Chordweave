import * as Tone from "tone";
import type { NoteSink } from "../transport/sink";
import { requestMidiAccess, type MidiStatus } from "./access";
import { AudioClockMap } from "./audioClock";
import { EchoGuard } from "./echo";
import { allNotesOff, noteOff, noteOn } from "./messages";
import { ThruNotes } from "./thru";

export type { MidiStatus } from "./access";

export interface PortInfo {
  id: string;
  name: string;
}

const PREVIEW_VELOCITY = 0.8;

/** Teil der Wiedergabe: Akkorde bzw. Melodie (Buchführung je Teil, auch auf gleichem Kanal). */
export type MidiPart = "chords" | "melody";
const PART_INDEX: Record<MidiPart, number> = { chords: 0, melody: 1 };

/** Schlüssel einer Note je Teil und Kanal (Buchführung der Wiedergabe über mehrere Kanäle). */
const noteKey = (part: MidiPart, channel: number, midi: number) => (PART_INDEX[part] * 16 + (channel - 1)) * 128 + midi;
const keyPart = (k: number): MidiPart => (Math.floor(k / 2048) === 1 ? "melody" : "chords");
const keyChannel = (k: number) => (Math.floor(k / 128) % 16) + 1;
const keyMidi = (k: number) => k % 128;
/** Kanal × Tonhöhe ohne Teil (für Nachrichten, die unabhängig vom Teil auf dem Kabel ankommen). */
const pitchKey = (channel: number, midi: number) => (channel - 1) * 128 + midi;
/** Abstand des verzögerten Vorhör-Anschlags hinter der letzten ausstehenden Nachricht derselben Tonhöhe (ms). */
const LATE_GAP_MS = 1;

/** Teil-Ausgang auf einem eigenen Kanal (Melodie): Wiedergabe-Töne mit gemeinsamer Buchführung. */
export interface ChannelSink extends NoteSink {
  /** Nur die Wiedergabe-Töne dieses Kanals beenden (Stumm-Schalter während der Wiedergabe). */
  silence(): void;
}

export class MidiOutSink implements NoteSink {
  /** Kanal der Akkorde (1–16; auch Live-Spiel, Vorhören). */
  channel = 1;
  /** Kanal der Melodie (1–16; gleicher Kanal wie die Akkorde erlaubt). */
  melodyChannel = 2;
  muted = false;
  private access: MIDIAccess | null = null;
  private output: MIDIOutput | null = null;
  /** Noten (Kanal × Tonhöhe, `noteKey`), deren Note-On gesendet und deren Note-Off noch nicht gesendet wurde. */
  private readonly sounding = new Set<number>();
  /** Note (`noteKey`) → Zeitstempel der zuletzt vorausgeplanten Nachricht. */
  private readonly pending = new Map<number, number>();
  /** Kanäle außer dem Akkord-Kanal, auf denen seit dem letzten allOff gespielt wurde („All Notes Off“ auch dort). */
  private readonly touched = new Set<number>();
  /**
   * Laufendes Vorhören: abbrechbare Echtzeit-Timer (Strum-Anschläge und Ende) und die Noten (`noteKey`), deren Note-On
   * schon gesendet wurde. Strum-Töne gehen erst zu ihrer Zeit raus (nie mit Zukunftszeitstempel – der wäre nicht
   * rückholbar und schnitte nach einem Abbruch neue Töne gleicher Tonhöhe ab).
   */
  private previewState: { timers: ReturnType<typeof setTimeout>[]; sent: number[] } | null = null;
  /**
   * Ohne `clear()` (Chrome) treffen nach einem allOff bzw. partOff noch vorausgeplante Wiedergabe-Nachrichten samt
   * ihrer Note-Offs ein (höchstens Lookahead): Kanal × Tonhöhe (`pitchKey`) → spätester solcher Zeitstempel. Vorhören
   * schlägt diese Tonhöhen erst danach an, sonst beendeten sie den Vorhör-Ton nach < 100 ms.
   */
  private readonly lateUntil = new Map<number, number>();
  /** Wiedergabe der Melodie auf `melodyChannel` (eigener Teil-Ausgang für den Player). */
  readonly melody: ChannelSink = {
    noteOn: (midi, velocity, time) => this.noteOnAt("melody", this.melodyChannel, midi, velocity, time),
    noteOff: (midi, time) => this.sendOff("melody", this.melodyChannel, midi, this.timestamp(time)),
    // Das allOff des Hauptausgangs beendet alle Kanäle (mit clear()); dieser Teil allein nur seine Töne.
    allOff: () => this.partOff("melody"),
    silence: () => this.partOff("melody"),
  };
  /** Per Thru gesendete, noch klingende Töne (nicht Teil der Wiedergabe). */
  private readonly thru = new ThruNotes();
  /** Gehaltene Live-Töne (Tastatur, Zone, Pads): nicht Teil der Wiedergabe, der Stopp beendet sie nicht. */
  private readonly live = new Set<number>();
  /** Alle gesendeten Nachrichten mit Auslieferungszeit – der MIDI-Eingang verwirft ihr Echo (IAC-Rückkopplung). */
  readonly echo = new EchoGuard();
  /** Audiozeit → performance.now (stabiler Anker). */
  private readonly clock = new AudioClockMap();
  /** Kontext, an dessen Takt („tick“) die Uhr regelmäßig misst. */
  private clockContext: unknown = null;

  async init(onPortsChanged: () => void): Promise<MidiStatus> {
    const { status, access } = await requestMidiAccess();
    if (access) this.attach(access, onPortsChanged);
    return status;
  }

  /** Nutzt eine bereits erteilte Freigabe (gemeinsam mit dem Eingang). */
  attach(access: MIDIAccess, onPortsChanged: () => void): void {
    this.access = access;
    access.addEventListener("statechange", (e) => {
      const port = (e as MIDIConnectionEvent).port;
      if (this.output && port && port.id === this.output.id && port.state === "disconnected") {
        this.resetState();
        this.thru.releaseAll();
        this.live.clear();
        this.output = null;
      }
      onPortsChanged();
    });
  }

  /** ID des gewählten Ausgangs oder null, wenn keiner (mehr) gewählt ist. */
  get selectedId(): string | null {
    return this.output?.id ?? null;
  }

  outputs(): PortInfo[] {
    if (!this.access) return [];
    return [...this.access.outputs.values()].map((o) => ({ id: o.id, name: o.name ?? o.id }));
  }

  select(id: string | null): void {
    this.releaseLive();
    this.allOff();
    this.releaseRaw();
    this.output = id && this.access ? (this.access.outputs.get(id) ?? null) : null;
    // Ausstehendes des bisherigen Ausgangs betrifft den neuen nicht.
    this.lateUntil.clear();
  }

  /**
   * Zeitstempel für eine Audiozeit: gleiche Audiozeit → gleicher Zeitstempel, Abstände exakt (AudioClockMap statt
   * je Aufruf neu gemessen). Vergangenes gilt als jetzt.
   */
  private timestamp(audioTime: number): number {
    const ctx = Tone.getContext();
    const now = performance.now();
    if (this.clockContext !== ctx) {
      this.clockContext = ctx;
      // Regelmäßig messen (≈ alle 50 ms), damit die Abbildung auch bei wenigen Tönen genau bleibt.
      ctx.on("tick", () => {
        if (Tone.getContext() === ctx) this.clock.observe({ audio: ctx.currentTime, perf: performance.now() });
      });
    }
    return Math.max(now, this.clock.toPerf(audioTime, { audio: ctx.currentTime, perf: now }));
  }

  private send(data: number[] | null, timestamp?: number): boolean {
    if (!this.output || !data) return false;
    try {
      const now = performance.now();
      // Vor dem Senden verbuchen: ein Loopback kann sofort zurückkommen.
      this.echo.record(data, timestamp ?? now, now);
      this.output.send(data, timestamp);
      return true;
    } catch (err) {
      console.error("MIDI-Senden fehlgeschlagen", err);
      return false;
    }
  }

  private sendOn(part: MidiPart, channel: number, midi: number, velocity: number, ts: number): void {
    if (this.send(noteOn(channel, midi, velocity), ts)) {
      const k = noteKey(part, channel, midi);
      this.sounding.add(k);
      this.pending.set(k, ts);
      if (channel !== this.channel) this.touched.add(channel);
    }
  }

  private sendOff(part: MidiPart, channel: number, midi: number, ts: number): void {
    if (this.send(noteOff(channel, midi), ts)) {
      const k = noteKey(part, channel, midi);
      this.sounding.delete(k);
      this.pending.set(k, ts);
    }
  }

  /**
   * Sendet eine Nachricht sofort (MIDI-Thru), ohne sie in die Buchführung der Wiedergabe aufzunehmen: „All Notes
   * Off“ beim Stoppen betrifft sie nicht. false ohne Ausgang oder bei Fehlern.
   */
  sendRaw(data: number[]): boolean {
    if (!this.send(data)) return false;
    this.thru.track(data);
    return true;
  }

  /** Löst alle per sendRaw gehaltenen Töne und das Haltepedal (Eingang abgezogen, Thru aus, Kanal-/Portwechsel). */
  releaseRaw(): void {
    for (const data of this.thru.releaseAll()) this.send(data);
  }

  noteOn(midi: number, velocity: number, time: number): void {
    this.noteOnAt("chords", this.channel, midi, velocity, time);
  }

  private noteOnAt(part: MidiPart, channel: number, midi: number, velocity: number, time: number): void {
    if (this.muted) return;
    this.sendOn(part, channel, midi, velocity, this.timestamp(time));
  }

  /** Live-Ton sofort an (gehaltener Akkord); allOff lässt ihn klingen, bis liveOff kommt. */
  liveOn(midi: number, velocity: number): void {
    if (this.muted || !this.send(noteOn(this.channel, midi, velocity))) return;
    this.live.add(midi);
  }

  liveOff(midi: number): void {
    if (!this.live.delete(midi)) return;
    this.send(noteOff(this.channel, midi));
  }

  noteOff(midi: number, time: number): void {
    this.sendOff("chords", this.channel, midi, this.timestamp(time));
  }

  /** Nur die Wiedergabe-Töne der Akkorde beenden (Stumm-Schalter „Akkorde“ während der Wiedergabe). */
  silence(): void {
    this.partOff("chords");
  }

  /**
   * Kanal eines Teils wechseln: nur dessen Wiedergabe-Töne (Akkorde: auch Live-Töne) enden auf dem alten Kanal; „All
   * Notes Off“ dort nur, wenn der andere Teil ihn nicht nutzt und kein Thru-Ton darauf liegt.
   */
  changeChannel(part: MidiPart, ch: number): void {
    const old = part === "chords" ? this.channel : this.melodyChannel;
    const other = part === "chords" ? this.melodyChannel : this.channel;
    if (part === "chords") this.releaseLive();
    this.partOff(part);
    if (this.previewState?.sent.some((k) => keyPart(k) === part)) this.stopPreview();
    if (old !== ch && old !== other && !this.thru.busy(old)) this.send(allNotesOff(old));
    if (part === "chords") this.channel = ch;
    else this.melodyChannel = ch;
    this.touched.delete(ch);
  }

  /** Live-Töne lösen (Ausgangs-/Kanalwechsel). */
  releaseLive(): void {
    for (const m of [...this.live]) this.liveOff(m);
  }

  private resetState(): void {
    for (const t of this.previewState?.timers ?? []) clearTimeout(t);
    this.previewState = null;
    this.sounding.clear();
    this.pending.clear();
  }

  /** Noch ausstehende Nachricht dieser Tonhöhe bis `ts` (ohne `clear()` nicht rückholbar, `lateUntil`). */
  private markLate(k: number, ts: number): void {
    const pk = pitchKey(keyChannel(k), keyMidi(k));
    this.lateUntil.set(pk, Math.max(ts, this.lateUntil.get(pk) ?? 0));
  }

  /** Wartezeit (ms) bis zum Anschlag einer Vorhör-Tonhöhe; 0 = sofort. Abgelaufene Einträge entfallen. */
  private lateDelay(channel: number, midi: number, now: number): number {
    const pk = pitchKey(channel, midi);
    const until = this.lateUntil.get(pk);
    if (until === undefined) return 0;
    if (until < now) {
      this.lateUntil.delete(pk);
      return 0;
    }
    return until - now + LATE_GAP_MS;
  }

  /** Per Thru bzw. live gehaltene Töne klingen weiter, bis sie losgelassen werden. */
  private held(channel: number, midi: number): boolean {
    return this.thru.has(channel, midi) || (channel === this.channel && this.live.has(midi));
  }

  /** Klingt dieselbe Tonhöhe auf demselben Kanal noch im anderen Teil? (Ein Note-Off schnitte sie ab.) */
  private otherSounds(k: number): boolean {
    const other: MidiPart = keyPart(k) === "chords" ? "melody" : "chords";
    return this.sounding.has(noteKey(other, keyChannel(k), keyMidi(k)));
  }

  /**
   * Beendet die Wiedergabe-Töne eines Teils (ohne `clear()`, das alle Kanäle träfe): klingende sofort, noch ausstehende
   * Note-Ons (höchstens Lookahead) direkt nach ihrem Zeitstempel. Vorhören, Thru, Live und gleiche Töne des anderen
   * Teils auf demselben Kanal bleiben.
   */
  partOff(part: MidiPart): void {
    const now = performance.now();
    for (const k of [...this.sounding]) {
      if (keyPart(k) !== part) continue;
      this.sounding.delete(k);
      if (!this.held(keyChannel(k), keyMidi(k)) && !this.otherSounds(k)) this.send(noteOff(keyChannel(k), keyMidi(k)));
    }
    for (const [k, ts] of [...this.pending]) {
      if (keyPart(k) !== part) continue;
      this.pending.delete(k);
      if (ts <= now) continue;
      this.markLate(k, ts);
      if (!this.held(keyChannel(k), keyMidi(k)) && !this.otherSounds(k)) this.send(noteOff(keyChannel(k), keyMidi(k)), ts);
    }
  }

  /** Beendet alle Töne der Wiedergabe und des Vorhörens (alle Kanäle); Thru- und Live-Töne klingen weiter. */
  allOff(): void {
    const now = performance.now();
    const pitches = new Set(this.sounding);
    const future: [number, number][] = [];
    for (const [m, ts] of this.pending) {
      if (ts > now) {
        pitches.add(m);
        future.push([m, ts]);
      }
    }
    const channels = [this.channel, ...[...this.touched].filter((c) => c !== this.channel)];
    this.touched.clear();
    this.resetState();
    if (!this.output) return;
    // Noch nicht ausgelieferte Nachrichten verwerfen, wo der Browser das kann.
    const out = this.output as MIDIOutput & { clear?: () => void };
    let cleared = false;
    try {
      if (typeof out.clear === "function") {
        out.clear();
        cleared = true;
      }
    } catch {
      cleared = false;
    }
    const held = (k: number) => this.held(keyChannel(k), keyMidi(k));
    for (const k of pitches) if (!held(k)) this.send(noteOff(keyChannel(k), keyMidi(k)));
    // Ohne clear() treffen vorausgeplante Note-Ons (höchstens Lookahead) noch ein: direkt danach abschalten – und
    // Vorhören dieser Tonhöhen erst danach anschlagen (markLate). Mit clear() ist nichts mehr unterwegs.
    if (cleared) this.lateUntil.clear();
    else {
      for (const [k, ts] of future) {
        this.markLate(k, ts);
        if (!held(k)) this.send(noteOff(keyChannel(k), keyMidi(k)), ts);
      }
    }
    for (const ch of channels) {
      if (!this.thru.busy(ch) && !(ch === this.channel && this.live.size)) this.send(allNotesOff(ch));
    }
  }

  /**
   * Laufende Vorhör-Töne sofort per Note-Off beenden (den Ausklang bestimmt der Klangerzeuger); noch nicht
   * angeschlagene Strum-Töne entfallen.
   */
  stopPreview(): void {
    const state = this.previewState;
    if (!state) return;
    this.previewState = null;
    for (const t of state.timers) clearTimeout(t);
    const now = performance.now();
    for (const k of state.sent) this.sendOff(keyPart(k), keyChannel(k), keyMidi(k), now);
  }

  /**
   * Vorhören; `strum` = Abstand aufeinanderfolgender Töne in Sekunden (0 = Blockakkord); `part` = Teil (Akkorde auf dem
   * Akkord-Kanal; Melodienoten auf `melodyChannel`). Tonhöhen, für die nach einem Stopp ohne `clear()` noch
   * Wiedergabe-Nachrichten unterwegs sind (`lateUntil`), schlagen erst danach an – per abbrechbarem Echtzeit-Timer wie
   * der Strum, nie mit Zukunftszeitstempel.
   */
  preview(midis: number[], seconds = 1.2, strum = 0, part: MidiPart = "chords"): void {
    const channel = part === "melody" ? this.melodyChannel : this.channel;
    if (this.muted || !this.output) return;
    // Frühere Vorhör-Töne jetzt beenden, damit ihr späteres Note-Off die neuen nicht abschneidet.
    this.stopPreview();
    const state: { timers: ReturnType<typeof setTimeout>[]; sent: number[] } = { timers: [], sent: [] };
    this.previewState = state;
    const strike = (midi: number) => {
      // „MIDI stumm“ mitten im Strum: keine weiteren Saiten (die angeschlagenen enden regulär per Note-Off).
      if (this.muted) return;
      this.sendOn(part, channel, midi, PREVIEW_VELOCITY, performance.now());
      state.sent.push(noteKey(part, channel, midi));
    };
    const now = performance.now();
    midis.forEach((midi, i) => {
      const delay = Math.max(strum > 0 ? i * strum * 1000 : 0, this.lateDelay(channel, midi, now));
      if (delay <= 0) strike(midi);
      else state.timers.push(setTimeout(() => strike(midi), delay));
    });
    state.timers.push(
      setTimeout(() => {
        if (this.previewState === state) this.stopPreview();
      }, seconds * 1000),
    );
  }
}
