/**
 * Pattern-Schalter: Ein gehaltener Akkord-Trigger spielt das Standard-Pattern im Tempo von Wiedergabe, Clock bzw.
 * Projekt. Planung fensterweise per Timer: PadPattern liefert die Noten ≈ 200 ms im Voraus in eine Warteschlange; an
 * Browser-Sound und MIDI-Out gehen nur Ereignisse der nächsten 40 ms (mit ihrer Audiozeit). Wechsel und Loslassen
 * wirken ab dem Ende des schon ausgegebenen Fensters – was PadPattern zurücknimmt, liegt dadurch immer noch in der
 * Warteschlange.
 *
 * Zwei Taktgeber treiben `pump` (idempotent): window.setInterval (15 ms, geringe Latenz) und die Uhr des
 * Tone-Kontexts (Timeout-Kette auf Context.setTimeout, getrieben vom Worker-Ticker alle ≈ 50 ms). Hintergrund: Liegt das Fenster
 * verdeckt hinter der DAW (typisch: Logic vorn, Ton nur über MIDI), drosselt Chrome window-Timer bis auf einmal pro
 * Sekunde – der Worker-Ticker läuft weiter (wie der Transport der Wiedergabe). Solange das Dokument verborgen ist,
 * wird deshalb 120 ms statt 40 ms im Voraus ausgegeben (größer als das Ticker-Intervall); Wechsel wirken dann
 * entsprechend später, ebenso der Neu-Anschlag nach einem allOff (frühestens am Ende des ausgegebenen Fensters).
 */
import * as Tone from "tone";
import type { Chord } from "./theory";
import { clockBpm, clockPositionAtAudio } from "./clockService.svelte";
import { PadPattern, alignPadStart, type PadChange } from "./input/padPattern";
import { NoteQueue } from "./input/padQueue";
import { RESTRIKE_DELAY, RestrikeTimes } from "./audio/restrike";
import type { Pattern } from "./pattern/model";
import { exportState, onAfterAllOff, player, scheduleNote, strumBlocks, templatePreview } from "./services.svelte";
import { DEFAULT_BPM, clampBpm, project } from "./store/project.svelte";
import { RepeatTimer } from "./transport/repeatTimer";
import { TempoClock } from "./transport/tempoClock";

/** Planungsvorlauf (s): so weit im Voraus erzeugt PadPattern die Noten. */
const PLAN_S = 0.2;
/** Ausgabevorlauf (s): so weit im Voraus gehen Ereignisse an die Klangerzeuger (größer als das Timer-Intervall). */
const DISPATCH_S = 0.04;
/** Ausgabevorlauf bei verborgenem Dokument (nur der Worker-Ticker des Tone-Kontexts läuft zuverlässig, ≈ 50 ms). */
const DISPATCH_HIDDEN_S = 0.12;
const TICK_MS = 15;
/** Intervall der Kontext-Uhr (s); wirksam ist höchstens die Ticker-Auflösung des Kontexts. */
const CONTEXT_TICK_S = 0.02;

let pad: PadPattern | null = null;
const queue = new NoteQueue();
/** Nach dem allOff neu angeschlagene Pattern-Töne: ihr Off aus der Warteschlange folgt erst dahinter. */
const restruck = new RestrikeTimes();
let clock: TempoClock | null = null;
/** Bis hierhin (Beats der Pad-Uhr) ist alles ausgegeben. */
let dispatchedUntil = -Infinity;
let timer: ReturnType<typeof setInterval> | null = null;
/**
 * Timer auf der Kontext-Uhr (gebunden an den Kontext, auf dem er läuft – während des Exports ist ein anderer global).
 * Eigene Timeout-Kette statt Context.setInterval: Tone plant ein Intervall nach dem Callback neu, ein clearInterval
 * aus pump heraus (stopTimer) bliebe wirkungslos (siehe RepeatTimer).
 */
let contextTimer: RepeatTimer | null = null;
/** Zuletzt an PadPattern gemeldetes Tempo (setBpm nur bei echter Änderung). */
let padBpm: number | null = null;

function dispatchLead(): number {
  return typeof document !== "undefined" && document.hidden ? DISPATCH_HIDDEN_S : DISPATCH_S;
}

/** Tempo: laufende Wiedergabe (inkl. Nachregelung), sonst Clock, sonst Projekt. */
function currentBpm(): number {
  return player.bpm ?? clockBpm() ?? clampBpm(project.bpm, DEFAULT_BPM);
}

/**
 * Pad-Uhr mit dem aktuellen Tempo. Ein Tempowechsel gilt erst ab dem Ende des schon Ausgegebenen: Bis dorthin ist mit
 * dem alten Tempo auf Audiozeit abgebildet (mit Anker „jetzt“ lag bei verborgenem Dokument ein späteres Off vor seinem
 * schon ausgegebenen On, und der Neu-Anschlag vor schon ausgegebenen Ons).
 */
function clockAt(now: number): TempoClock {
  if (!clock) clock = new TempoClock(currentBpm(), now);
  else clock.setBpm(currentBpm(), Math.max(now, clock.timeAt(dispatchedUntil)));
  return clock;
}

/** Timeline- bzw. DAW-Position zur Audiozeit (Takt-Ausrichtung beim Start); null ohne Wiedergabe und Clock. */
function positionAt(time: number): number | null {
  if (player.playing && !templatePreview.id) return player.positionAt(time);
  return clockPositionAtAudio(time);
}

function apply(change: PadChange): void {
  queue.cancel(change.cancel);
  queue.add(change.notes);
}

function pump(): void {
  if (exportState.rendering) {
    reset();
    return;
  }
  const now = Tone.immediate();
  const c = clockAt(now);
  if (pad?.active) {
    if (c.bpm !== padBpm) {
      padBpm = c.bpm;
      pad.setBpm(c.bpm); // gilt ab dem nächsten Anschlag/Wechsel (PadPattern friert das Tempo je Segment ein)
    }
    queue.add(pad.advance(c.beatAt(now + PLAN_S)));
  }
  const until = c.beatAt(now + dispatchLead());
  for (const ev of queue.take(until)) {
    const time = Math.max(now, c.timeAt(ev.time));
    // das Off eines neu angeschlagenen Tons nie vor dem Neu-Anschlag (der Ton hinge), ein On desselben Tons
    // (Legato-Wechsel im Fenster davor) erst hinter diesem Off
    scheduleNote(ev, ev.type === "off" ? restruck.offTime(ev.midi, time) : restruck.onTime(ev.midi, time));
  }
  dispatchedUntil = Math.max(dispatchedUntil, until);
  if (!pad?.active && !queue.size) stopTimer();
}

function startTimer(): void {
  timer ??= setInterval(pump, TICK_MS);
  if (!contextTimer) {
    const ctx = Tone.getContext();
    contextTimer = new RepeatTimer(ctx, pump, CONTEXT_TICK_S);
    contextTimer.start();
  }
}

function stopTimer(): void {
  if (timer) clearInterval(timer);
  timer = null;
  contextTimer?.stop();
  contextTimer = null;
}

/**
 * Nach dem allOff der Wiedergabe (Stopp, Neustart, Clock-Start/-Sprung, Nachbearbeitung, Pattern-Regler): Es hat auch
 * die schon ausgegebenen Pattern-Töne beendet (an Browser-Klang und MIDI-Out, inkl. vorausgeplanter Ons und Offs).
 * Offene Töne kurz danach neu anschlagen – wie die Live-Töne (restrikeLive); ihr Off folgt aus der Warteschlange. Nur
 * Töne, die über den Neu-Anschlag hinaus klingen: Endet ein Ton im Fenster davor, folgt dort oft schon der nächste
 * Schritt derselben Tonhöhe – das Off des Neu-Anschlags schnitte ihn ab.
 */
function restrike(): void {
  restruck.clear();
  if (exportState.rendering || !pad?.active) return;
  const c = clockAt(Tone.immediate());
  // Nie vor dem Ende des ausgegebenen Fensters (verborgenes Dokument: 120 ms Vorlauf, mehr als Tone.now() + 10 ms) –
  // MIDI-Out ohne clear() (bzw. partOff beim Stumm-Schalter) liefert dort noch ausgegebene Note-Ons samt einem Off
  // direkt dahinter, das einen früheren Neu-Anschlag sofort beendete. So liegt alles schon Ausgegebene wie bei
  // sichtbarem Dokument vor dem Neu-Anschlag (auch nach einem Tempowechsel, siehe clockAt).
  const t = Math.max(Tone.now() + RESTRIKE_DELAY, c.timeAt(dispatchedUntil));
  for (const n of pad.soundingAt(dispatchedUntil, c.beatAt(t))) {
    scheduleNote({ midi: n.midi, velocity: n.velocity, type: "on" }, t);
    restruck.struck(n.midi, t);
  }
}
onAfterAllOff(restrike);

/** Frühester Zeitpunkt (Beats) für Wechsel: jetzt, aber nicht vor dem schon ausgegebenen Fenster. */
function changeAt(c: TempoClock, now: number): number {
  return Math.max(c.beatAt(now), dispatchedUntil);
}

/**
 * Akkord anschlagen (Velocity 0–1): läuft schon ein Pattern-Akkord, Legato-Wechsel an der laufenden Position;
 * sonst Start – bei Wiedergabe/Clock auf dem nächsten 16tel passend zur Taktposition, sonst sofort ab Schritt 1.
 */
export function padOn(chord: Chord, velocity: number): void {
  if (exportState.rendering) return;
  const now = Tone.immediate();
  const c = clockAt(now);
  const at = changeAt(c, now);
  if (pad?.active) {
    if (c.bpm !== padBpm) pad.setBpm((padBpm = c.bpm));
    apply(pad.change(chord, velocity, at));
  } else {
    padBpm = c.bpm;
    pad = new PadPattern($state.snapshot(project.defaultPattern) as Pattern, {
      bpm: c.bpm,
      seed: project.seed,
      strumBlocks: strumBlocks(),
    });
    // Ausgerichtet an Wiedergabe bzw. Clock: Takte der Timeline-Taktart an der Startstelle; frei: die Taktart des
    // Patterns.
    const aligned = alignPadStart(at, positionAt(c.timeAt(at)), project.barMap);
    apply(pad.start(chord, velocity, aligned.at, aligned.origin, aligned.meter));
  }
  startTimer();
  pump();
}

/** Loslassen: Note-Off für alle offenen Pattern-Töne. */
export function padOff(): void {
  if (!pad?.active || !clock) return;
  const now = Tone.immediate();
  apply(pad.release(changeAt(clockAt(now), now)));
  pump();
}

/** Läuft gerade ein Pattern-Akkord? */
export function padActive(): boolean {
  return !!pad?.active;
}

/**
 * Alles verwerfen ohne weitere Ausgabe (Export: der Player-Stopp löst klingende Töne per allOff). Für normales
 * Beenden padOff verwenden.
 */
export function reset(): void {
  pad = null;
  queue.clear();
  restruck.clear();
  stopTimer();
}
