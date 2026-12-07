import {
  EXTENSION_ORDER, MAX_UPPER_OFFSET, MAX_UPPER_VOICES, QUALITIES, VOICINGS, chroma, diatonicChords, formatRoman,
  isMajorLike, makeChord, normalizeKey, normalizeLeadFields, parseRoman, scaleNotes, spellPc,
  type Chord, type Extension, type Key, type Quality, type VoicingId,
} from "../theory";
import { Invalid, fail, type ValidationError } from "../validation";
import type { LearnedControl } from "./learn";

// Belegung eines MIDI-Controllers: Akkord-Zone, gelernte Felder (Pads) und Regler. Reine Logik: Der Aufrufer hält die
// Belegung (ControllerMap) und setzt die gemeldeten Ereignisse um.

/** Aktionen und Regler-Ziele; Namen über i18n (`controller.actions.<id>`, `controller.knobs.<id>`). */
export type ControllerAction = "take" | "playStop" | "loop" | "record" | "undo" | "suggest" | "keyUp" | "keyDown";
export const CONTROLLER_ACTIONS: readonly ControllerAction[] = ["take", "playStop", "loop", "record", "undo", "suggest", "keyUp", "keyDown"];

export type KnobTarget = "bpm" | "volume" | "pattern";
export const KNOB_TARGETS: readonly KnobTarget[] = ["bpm", "volume", "pattern"];

export type FieldTarget =
  /** Stufen-Notation (parseRoman), folgt der Tonart. */
  | { kind: "degree"; roman: string }
  /** Fester Akkord mit Lage. */
  | { kind: "chord"; chord: Chord }
  | { kind: "action"; action: ControllerAction };

/**
 * Gelernte Quelle (wie beim früheren Übernehmen-Schalter): Portname des Eingangs ("" = beliebiger Eingang), Kanal 1–16,
 * Note/Controller/Programm 0–127. Name statt Web-MIDI-Port-ID: IDs sind je Rechner, Profil und Browser verschieden,
 * exportierte Belegungen sollen anderswo greifen (Vergleich normalisiert, siehe normalizePortName).
 */
export type LearnedSource = LearnedControl;

export type Bank = "A" | "B";
export interface ControllerField {
  bank: Bank;
  /** 0–7 */
  index: number;
  source: LearnedSource | null;
  target: FieldTarget | null;
}
export interface ControllerKnob {
  /** 0–7 */
  index: number;
  source: LearnedSource | null;
  target: KnobTarget | null;
}
export interface ChordZone {
  enabled: boolean;
  /** Tiefste Taste der Zone (12 Tasten ab hier), 0–116. */
  start: number;
  /** Portname; "" = alle Eingänge. */
  port: string;
}
export interface ControllerMap {
  version: 2;
  /** Immer 16 Einträge: A0–A7, B0–B7. */
  fields: ControllerField[];
  /** Immer 8 Einträge. */
  knobs: ControllerKnob[];
  zone: ChordZone;
}

export type SlotRef = { kind: "field"; bank: Bank; index: number } | { kind: "knob"; index: number };

export const CONTROLLER_VERSION = 2;
export const FIELDS_PER_BANK = 8;
export const KNOB_COUNT = 8;
export const ZONE_SIZE = 12;
export const ZONE_DEFAULT_START = 48;
export const ZONE_MAX_START = 127 - (ZONE_SIZE - 1);
export const CONTROLLER_FILE_EXTENSION = ".controller.json";
export const CONTROLLER_STORAGE_KEY = "chord-progressions:controller";
const BANKS: Bank[] = ["A", "B"];

export function emptyControllerMap(): ControllerMap {
  return {
    version: CONTROLLER_VERSION,
    fields: BANKS.flatMap((bank) => Array.from({ length: FIELDS_PER_BANK }, (_, index) => ({ bank, index, source: null, target: null }))),
    knobs: Array.from({ length: KNOB_COUNT }, (_, index) => ({ index, source: null, target: null })),
    zone: { enabled: true, start: ZONE_DEFAULT_START, port: "" },
  };
}

// Beschriftung -------------------------------------------------------------------

/** Pad-Nummer 1–16 (Bank B = 9–16). */
export function padNumber(bank: Bank, index: number): number {
  return (bank === "B" ? FIELDS_PER_BANK : 0) + index + 1;
}

// Portnamen ------------------------------------------------------------------------

/**
 * Portname zum Vergleichen: ohne Windows-Präfix („2- MPK mini“), ohne ALSA-Suffix („MPK mini 20:0“), Leerraum
 * zusammengefasst, Groß-/Kleinschreibung egal.
 */
export function normalizePortName(name: string): string {
  return name.trim().replace(/^\d+\s*-\s*/, "").replace(/\s+\d+:\d+$/, "").replace(/\s+/g, " ").toLowerCase();
}

/** Gespeicherter Portname passt zum Eingang `actual` ("" = beliebiger Eingang). */
export function portMatches(stored: string, actual: string): boolean {
  return stored === "" || normalizePortName(stored) === normalizePortName(actual);
}

/** Ist der Port gerade verbunden („“ immer)? `names` = Namen der verbundenen Eingänge. */
export function portConnected(port: string, names: readonly string[]): boolean {
  return port === "" || names.some((n) => portMatches(port, n));
}

/** Portnamen einer Belegung (Quellen und Zone), die zu keinem der Eingänge passen (Hinweis beim Import). */
export function unknownPorts(map: ControllerMap, names: readonly string[]): string[] {
  const ports = [...map.fields.map((f) => f.source?.port), ...map.knobs.map((k) => k.source?.port), map.zone.port];
  const out: string[] = [];
  for (const p of ports) {
    if (!p || portConnected(p, names) || out.some((o) => portMatches(o, p))) continue;
    out.push(p);
  }
  return out;
}

// Belegung bearbeiten (unveränderlich: jede Funktion liefert eine neue Belegung) ----------------

const sameMessage = (a: LearnedSource, b: LearnedSource) => a.channel === b.channel && a.type === b.type && a.number === b.number;

/** Gleiche Quelle: gleiche Nachricht und gleicher (normalisierter) Portname. */
export function sameSource(a: LearnedSource, b: LearnedSource): boolean {
  return sameMessage(a, b) && normalizePortName(a.port) === normalizePortName(b.port);
}

/** Doppelbelegung: gleiche Nachricht, und ein Port ist "" (beliebig) oder beide Namen gleich. */
export function overlaps(a: LearnedSource, b: LearnedSource): boolean {
  return sameMessage(a, b) && (a.port === "" || b.port === "" || normalizePortName(a.port) === normalizePortName(b.port));
}

const sameSlot = (a: SlotRef, b: SlotRef) =>
  a.kind === b.kind && a.index === b.index && (a.kind === "knob" || a.bank === (b as typeof a).bank);

/**
 * Feld bzw. Regler für eine eingehende Nachricht (`source.port` = Name des Eingangs): zuerst eine Quelle mit
 * passendem Namen, dann eine ohne Namen ("" = beliebiger Eingang).
 */
export function findSlot(map: ControllerMap, source: LearnedSource): SlotRef | null {
  const pick = (test: (s: LearnedSource) => boolean): SlotRef | null => {
    const f = map.fields.find((x) => x.source && test(x.source));
    if (f) return { kind: "field", bank: f.bank, index: f.index };
    const k = map.knobs.find((x) => x.source && test(x.source));
    return k ? { kind: "knob", index: k.index } : null;
  };
  return (
    pick((s) => s.port !== "" && sameMessage(s, source) && portMatches(s.port, source.port)) ??
    pick((s) => s.port === "" && sameMessage(s, source))
  );
}

/** Alle Felder/Regler, deren Quelle sich mit `source` überschneidet (Doppelbelegung). */
function overlappingSlots(map: ControllerMap, source: LearnedSource): SlotRef[] {
  return [
    ...map.fields.filter((f) => f.source && overlaps(f.source, source)).map((f): SlotRef => ({ kind: "field", bank: f.bank, index: f.index })),
    ...map.knobs.filter((k) => k.source && overlaps(k.source, source)).map((k): SlotRef => ({ kind: "knob", index: k.index })),
  ];
}

function updateField(map: ControllerMap, bank: Bank, index: number, patch: Partial<ControllerField>): ControllerMap {
  return { ...map, fields: map.fields.map((f) => (f.bank === bank && f.index === index ? { ...f, ...patch } : f)) };
}
function updateKnob(map: ControllerMap, index: number, patch: Partial<ControllerKnob>): ControllerMap {
  return { ...map, knobs: map.knobs.map((k) => (k.index === index ? { ...k, ...patch } : k)) };
}

/** Leert Quelle und Ziel eines Feldes bzw. Reglers. */
export function clearSlot(map: ControllerMap, ref: SlotRef): ControllerMap {
  return ref.kind === "field"
    ? updateField(map, ref.bank, ref.index, { source: null, target: null })
    : updateKnob(map, ref.index, { source: null, target: null });
}

/**
 * Setzt die Quelle eines Feldes bzw. Reglers. Doppelbelegung (siehe overlaps): andere Felder/Regler mit derselben
 * Quelle werden geleert (Quelle und Ziel); das erste wird als `replaced` gemeldet.
 */
export function setSource(map: ControllerMap, ref: SlotRef, source: LearnedSource | null): { map: ControllerMap; replaced: SlotRef | null } {
  let replaced: SlotRef | null = null;
  let out = map;
  if (source) {
    for (const other of overlappingSlots(map, source)) {
      if (sameSlot(other, ref)) continue;
      replaced ??= other;
      out = clearSlot(out, other);
    }
  }
  const s = source && { ...source };
  out = ref.kind === "field" ? updateField(out, ref.bank, ref.index, { source: s }) : updateKnob(out, ref.index, { source: s });
  return { map: out, replaced };
}

export function setFieldTarget(map: ControllerMap, ref: { kind?: "field"; bank: Bank; index: number }, target: FieldTarget | null): ControllerMap {
  return updateField(map, ref.bank, ref.index, { target: target && cloneTarget(target) });
}

export function setKnobTarget(map: ControllerMap, index: number, target: KnobTarget | null): ControllerMap {
  return updateKnob(map, index, { target });
}

/** Zone ändern; die Start-Note wird auf 0–116 begrenzt. */
export function setZone(map: ControllerMap, patch: Partial<ChordZone>): ControllerMap {
  const zone = { ...map.zone, ...patch };
  zone.start = Math.min(ZONE_MAX_START, Math.max(0, Math.round(zone.start) || 0));
  return { ...map, zone };
}

function cloneTarget(t: FieldTarget): FieldTarget {
  return t.kind === "chord" ? { kind: "chord", chord: structuredClone(t.chord) } : { ...t };
}

// Akkorde: Stufe ↔ fest ---------------------------------------------------------------

/** Akkord in Grundstellung (Oktave 4) mit Grundton in der Schreibweise des Tastatur-Spiels (spellPc). */
function spelled(c: Chord, key: Key): Chord {
  return makeChord(spellPc(chroma(c.root), key, c.quality), c.quality, { extensions: [...c.extensions] });
}

const sameExtensions = (a: Extension[], b: Extension[]) => a.length === b.length && a.every((e) => b.includes(e));

/**
 * Ziel für einen Akkord: Standard „Stufe“ (formatRoman in der Tonart), wenn die Stufe wieder genau diesen Akkord
 * ergibt (Grundton, Qualität, Optionen; Lage geht verloren); Slash-Akkorde, eigene Töne und nicht als Stufe
 * darstellbare Akkorde → „fest“ (mit Lage).
 */
export function chordTarget(chord: Chord, key: Key, prefer: "degree" | "chord" = "degree"): FieldTarget {
  const fixed: FieldTarget = { kind: "chord", chord: structuredClone(chord) };
  if (prefer === "chord" || chord.bass || chord.customNotes?.length) return fixed;
  let roman: string;
  try {
    roman = formatRoman(chord, key);
  } catch {
    return fixed;
  }
  const back = parseRoman(roman, key);
  const same = back && chroma(back.root) === chroma(chord.root) && back.quality === chord.quality && sameExtensions(back.extensions, chord.extensions);
  return same ? { kind: "degree", roman } : fixed;
}

/** Akkord eines Ziels in der Tonart (Stufe: Grundstellung, Oktave 4); Aktionen und Unlesbares → null. */
export function resolveTarget(target: FieldTarget, key: Key): Chord | null {
  if (target.kind === "chord") return structuredClone(target.chord);
  if (target.kind !== "degree") return null;
  try {
    const c = parseRoman(target.roman, key);
    return c && spelled(c, key);
  } catch {
    return null;
  }
}

/** Stufe ↔ fest; nicht Umwandelbares bleibt unverändert. */
export function toggleTargetKind(target: FieldTarget, key: Key): FieldTarget {
  if (target.kind === "degree") {
    const c = resolveTarget(target, key);
    return c ? { kind: "chord", chord: c } : target;
  }
  if (target.kind === "chord") return chordTarget(target.chord, key);
  return target;
}

/** Pad-Nummern (1 … 16) der Felder, deren Akkord in der Tonart diesem Akkord entspricht (Grundton, Qualität, Optionen). */
export function padsForChord(map: ControllerMap, chord: Chord, key: Key): number[] {
  const pc = chroma(chord.root);
  const out: number[] = [];
  for (const f of map.fields) {
    if (!f.target) continue;
    const c = resolveTarget(f.target, key);
    if (c && chroma(c.root) === pc && c.quality === chord.quality && sameExtensions(c.extensions, chord.extensions)) {
      out.push(padNumber(f.bank, f.index));
    }
  }
  return out;
}

// Akkord-Zone ------------------------------------------------------------------------

const WHITE = [0, 2, 4, 5, 7, 9, 11];
// Schwarze Tasten (relativ 1, 3, 6, 8, 10) als Stufen; Stufen beziehen sich auf die Dur-Tonleiter der Tonika.
const BLACK_MAJOR: Record<number, [string, string]> = { 1: ["V7/ii", "V7/ii"], 3: ["V7/iii", "V7/iii"], 6: ["V7/V", "V7/V"], 8: ["V7/vi", "V7/vi"], 10: ["♭VII", "♭VII7"] };
const BLACK_MINOR: Record<number, [string, string]> = { 1: ["V7/iv", "V7/iv"], 3: ["V7/V", "V7/V"], 6: ["V7/♭VI", "V7/♭VI"], 8: ["V7", "V7"], 10: ["ii°", "iiø7"] };

/**
 * Akkord der Zonen-Taste `rel` (0–11, relativ zur Start-Note): weiße Tasten = Stufen 1–7 des Modus (Dreiklang bzw.
 * Septakkord nach `sevenths`), schwarze = Zwischendominanten (immer V7) und ♭VII bzw. ii° nach Tongeschlecht
 * (isMajorLike). Grundstellung, Oktave 4; Schreibweise wie das Tastatur-Spiel. Keine Stufe → null.
 */
export function zoneChord(rel: number, key: Key, sevenths: boolean): Chord | null {
  if (!Number.isInteger(rel) || rel < 0 || rel >= ZONE_SIZE) return null;
  try {
    const w = WHITE.indexOf(rel);
    if (w >= 0) {
      const root = scaleNotes(key)[w];
      const c = root === undefined ? undefined : diatonicChords(key, sevenths).find((x) => x.root === root);
      return c ? spelled(c, key) : null;
    }
    const roman = (isMajorLike(key) ? BLACK_MAJOR : BLACK_MINOR)[rel][sevenths ? 1 : 0];
    return resolveTarget({ kind: "degree", roman }, key);
  } catch {
    return null;
  }
}

// Regler und Tonart --------------------------------------------------------------------

export const KNOB_BPM_MIN = 40;
export const KNOB_BPM_MAX = 240;

/** Reglerwert 0–127 → BPM 40–240 (ganzzahlig, linear), Lautstärke 0–1, Pattern-Index in gleich großen Bereichen. */
export function scaleKnob(target: KnobTarget, value: number, patternCount: number): number {
  const v = Math.min(127, Math.max(0, value));
  if (target === "bpm") return Math.round(KNOB_BPM_MIN + ((KNOB_BPM_MAX - KNOB_BPM_MIN) * v) / 127);
  if (target === "volume") return v / 127;
  const n = Math.max(1, Math.floor(patternCount));
  return Math.min(n - 1, Math.floor((v * n) / 128));
}

const MAJOR_TONICS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const MINOR_TONICS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];

/** Tonart eine Quinte auf (+1) bzw. ab (−1), Skala bleibt; Tonika-Schreibweise wie im Quintenzirkel. */
export function fifthKey(key: Key, dir: 1 | -1): Key {
  const pc = (chroma(key.tonic) + (dir === 1 ? 7 : 5)) % 12;
  const tonic = (isMajorLike(key) ? MAJOR_TONICS : MINOR_TONICS)[pc];
  return normalizeKey({ tonic, scale: key.scale });
}

// Auflösung eingehender Nachrichten -------------------------------------------------------

/** Eingehende Nachricht, strukturell gleich `MidiMessage` aus midi/messages.ts (input/ importiert nur reine Module, nicht midi/). */
export type ControllerMessage =
  | { type: "noteOn" | "noteOff"; channel: number; note: number; velocity: number }
  | { type: "cc"; channel: number; controller: number; value: number }
  | { type: "programChange"; channel: number; program: number }
  | { type: "pitchBend"; channel: number; value: number }
  | { type: "clock" | "start" | "continue" | "stop" }
  | { type: "songPosition"; sixteenths: number };

export interface ResolveContext {
  key: Key;
  sevenths: boolean;
  /** Anzahl der Patterns für den Pattern-Regler. */
  patternCount: number;
}

/** Was die nächste lernbare Nachricht belegen soll. */
export type LearnRequest =
  | { kind: "field"; bank: Bank; index: number }
  | { kind: "knob"; index: number }
  /** Start-Note der Zone per Anschlag. */
  | { kind: "zoneStart" }
  /** Ziel (z. B. Akkord aus der Palette) auf das angeschlagene Pad legen; ungelerntes Pad → erstes freies Feld. */
  | { kind: "assign"; target: FieldTarget };

export type ControllerEvent =
  /** Nicht belegt: normal weiter (Tracker, Thru). */
  | { kind: "pass" }
  /** Belegt, aber nichts auszulösen (Note-Off eines Aktions-Pads, CC ohne Flanke, Feld ohne Ziel …): nicht weitergeben. */
  | { kind: "consumed"; slot: SlotRef }
  /**
   * Akkord-Trigger: klingt bis zum chordOff mit derselben id (bei `oneShot` – Program Change – kommt keins).
   * Akkord in Grundstellung bzw. fest mit Lage; velocity 0–1.
   */
  | { kind: "chordOn"; id: string; chord: Chord; velocity: number; slot: SlotRef | "zone"; oneShot: boolean }
  /** Ende eines Akkord-Triggers; unbekannte ids (z. B. nach `unresolved`) ignorieren. */
  | { kind: "chordOff"; id: string; slot: SlotRef | "zone" }
  /** Akkord-Trigger ohne Akkord in der Tonart: stumm, Hinweis zeigen. */
  | { kind: "unresolved"; id: string; slot: SlotRef | "zone"; reason: "noChordForDegree" }
  | { kind: "action"; action: ControllerAction; slot: SlotRef }
  /** value skaliert (scaleKnob), raw 0–127. */
  | { kind: "knob"; target: KnobTarget; value: number; raw: number; slot: SlotRef }
  /**
   * Lernen abgeschlossen: neue Belegung übernehmen; replaced = durch Doppelbelegung geleertes Feld; source = gelernte
   * Quelle (bei der Zone null – die Start-Note steht in `map.zone.start`).
   */
  | { kind: "learned"; map: ControllerMap; slot: SlotRef | "zone"; replaced: SlotRef | null; source: LearnedSource | null }
  | { kind: "learnFailed"; reason: "noFreePad" };

const sourceId = (port: string, channel: number, type: LearnedSource["type"], number: number) =>
  `${normalizePortName(port)}|${channel}|${type}|${number}`;

/** Quelle einer Nachricht (für Lernen und Zuordnung); Note-Off zählt zur Note. */
function messageSource(msg: ControllerMessage, port: string): LearnedSource | null {
  switch (msg.type) {
    case "noteOn":
    case "noteOff":
      return { port, channel: msg.channel, type: "note", number: msg.note };
    case "cc":
      return { port, channel: msg.channel, type: "cc", number: msg.controller };
    case "programChange":
      return { port, channel: msg.channel, type: "program", number: msg.program };
    default:
      return null;
  }
}

const CC_THRESHOLD = 64;

/**
 * Auflösung eingehender Nachrichten mit dem flüchtigen Zustand: Lernen, CC-Flanken je Quelle (Start unter 64: der erste
 * Druck löst aus) und gehaltene Akkord-Trigger (Note-Off findet seinen Akkord auch nach Änderungen an Belegung, Zone
 * oder Tonart). Vorrang: Lernen → gelernte Felder/Regler → Zone → pass.
 */
export class ControllerResolver {
  private request: LearnRequest | null = null;
  private readonly ccHigh = new Map<string, boolean>();
  private readonly held = new Map<string, SlotRef | "zone">();
  /**
   * Normal durchgereichte, noch gehaltene Noten: ihr Note-Off geht immer weiter (Thru, Tracker), auch wenn die Note
   * inzwischen belegt ist (Lernen, Import, Zone verschoben) – sonst hinge der Ton.
   */
  private readonly passed = new Set<string>();
  private oneShots = 0;

  get learning(): LearnRequest | null {
    return this.request;
  }

  /** Lernen starten bzw. abbrechen (null). */
  learn(request: LearnRequest | null): void {
    this.request = request && (request.kind === "assign" ? { kind: "assign", target: cloneTarget(request.target) } : { ...request });
  }

  /** Alle gehaltenen Akkord-Trigger vergessen (z. B. beim Abziehen des Eingangs); liefert ihre ids. */
  releaseAll(): string[] {
    const ids = [...this.held.keys()];
    this.held.clear();
    this.ccHigh.clear();
    // `passed` bleibt: Auch nach Import/Löschen der Belegung muss das Note-Off gehaltener Noten durchgehen.
    return ids;
  }

  /** `port` = Name des Eingangs (gelernt wird der Name, siehe LearnedSource). */
  handle(msg: ControllerMessage, port: string, map: ControllerMap, ctx: ResolveContext): ControllerEvent {
    const source = messageSource(msg, port);
    if (!source) return { kind: "pass" };
    if (this.request) {
      const learned = this.learnFrom(msg, source, map);
      if (learned) return learned;
    }
    const id = sourceId(port, source.channel, source.type, source.number);
    // Ein neues Note-On ersetzt einen veralteten Durchreich-Eintrag (dessen Note-Off verloren ging): sonst schluckte er
    // das Note-Off eines Akkord-Triggers derselben Note und der Trigger hinge. Reicht die Note wieder durch, kommt er neu.
    if (msg.type === "noteOn") this.passed.delete(id);
    if (msg.type === "noteOff" && this.passed.delete(id)) return { kind: "pass" };
    const slot = findSlot(map, source);
    if (slot) return this.slotEvent(msg, slot, id, map, ctx);
    if (msg.type === "noteOff") {
      const was = this.held.get(id);
      if (was === undefined) return { kind: "pass" };
      this.held.delete(id);
      return { kind: "chordOff", id, slot: was };
    }
    if (msg.type === "noteOn" && this.inZone(map.zone, msg.note, port)) {
      return this.chordOn(id, zoneChord(msg.note - map.zone.start, ctx.key, ctx.sevenths), msg.velocity / 127, "zone", false);
    }
    if (msg.type === "noteOn") this.passed.add(id);
    return { kind: "pass" };
  }

  private inZone(zone: ChordZone, note: number, port: string): boolean {
    return zone.enabled && portMatches(zone.port, port) && note >= zone.start && note < zone.start + ZONE_SIZE;
  }

  private chordOn(id: string, chord: Chord | null, velocity: number, slot: SlotRef | "zone", oneShot: boolean): ControllerEvent {
    if (oneShot) id = `${id}#${++this.oneShots}`;
    else this.held.set(id, slot);
    if (!chord) return { kind: "unresolved", id, slot, reason: "noChordForDegree" };
    return { kind: "chordOn", id, chord, velocity: Math.min(1, Math.max(0, velocity)), slot, oneShot };
  }

  private release(id: string, slot: SlotRef): ControllerEvent {
    const was = this.held.get(id);
    if (was === undefined) return { kind: "consumed", slot };
    this.held.delete(id);
    return { kind: "chordOff", id, slot: was };
  }

  private slotEvent(msg: ControllerMessage, slot: SlotRef, id: string, map: ControllerMap, ctx: ResolveContext): ControllerEvent {
    // CC: Flanke je Quelle verfolgen (auch für Regler, damit ein späteres Umlernen sauber beginnt).
    let rising = false;
    let falling = false;
    if (msg.type === "cc") {
      const high = msg.value >= CC_THRESHOLD;
      const was = this.ccHigh.get(id) ?? false;
      rising = high && !was;
      falling = !high && was;
      this.ccHigh.set(id, high);
    }
    // Loslassen eines gehaltenen Akkords – auch wenn Feld oder Zone inzwischen anders belegt sind.
    if ((msg.type === "noteOff" || falling) && this.held.has(id)) return this.release(id, slot);
    if (slot.kind === "knob") {
      const knob = map.knobs.find((k) => k.index === slot.index);
      if (msg.type !== "cc" || !knob?.target) return { kind: "consumed", slot };
      return { kind: "knob", target: knob.target, value: scaleKnob(knob.target, msg.value, ctx.patternCount), raw: msg.value, slot };
    }
    const field = map.fields.find((f) => f.bank === slot.bank && f.index === slot.index);
    const target = field?.target;
    if (!target) return { kind: "consumed", slot };
    if (target.kind === "action") {
      const fire = msg.type === "noteOn" || msg.type === "programChange" || rising;
      return fire ? { kind: "action", action: target.action, slot } : { kind: "consumed", slot };
    }
    switch (msg.type) {
      case "noteOn":
        return this.chordOn(id, resolveTarget(target, ctx.key), msg.velocity / 127, slot, false);
      case "noteOff":
        return this.release(id, slot);
      case "cc":
        if (rising) return this.chordOn(id, resolveTarget(target, ctx.key), msg.value / 127, slot, false);
        return falling ? this.release(id, slot) : { kind: "consumed", slot };
      case "programChange":
        return this.chordOn(id, resolveTarget(target, ctx.key), 0.8, slot, true);
      default:
        return { kind: "consumed", slot };
    }
  }

  /** Lernschritt; null = Nachricht lernt nichts (wird normal behandelt). */
  private learnFrom(msg: ControllerMessage, source: LearnedSource, map: ControllerMap): ControllerEvent | null {
    const req = this.request!;
    const learnable = msg.type === "noteOn" || msg.type === "cc" || msg.type === "programChange";
    if (!learnable) return null;
    if (req.kind === "zoneStart") {
      if (msg.type !== "noteOn") return null;
      this.request = null;
      const next = setZone(map, { start: msg.note });
      return { kind: "learned", map: next, slot: "zone", replaced: null, source: null };
    }
    if (req.kind === "knob" && msg.type !== "cc") return null;
    let ref: SlotRef;
    let next = map;
    let replaced: SlotRef | null = null;
    if (req.kind === "assign") {
      const existing = findSlot(map, source);
      if (existing?.kind === "field") ref = existing;
      else {
        const free = map.fields.find((f) => !f.source && !f.target) ?? map.fields.find((f) => !f.source);
        if (!free) {
          this.request = null;
          return { kind: "learnFailed", reason: "noFreePad" };
        }
        ref = { kind: "field", bank: free.bank, index: free.index };
        ({ map: next, replaced } = setSource(map, ref, source));
      }
      next = setFieldTarget(next, ref as { bank: Bank; index: number }, req.target);
    } else {
      ref = req.kind === "knob" ? { kind: "knob", index: req.index } : { kind: "field", bank: req.bank, index: req.index };
      ({ map: next, replaced } = setSource(map, ref, source));
    }
    this.request = null;
    // Die Flanke beginnt im aktuellen Zustand: Loslassen nach dem Lernen löst nichts aus.
    if (msg.type === "cc") this.ccHigh.set(sourceId(source.port, source.channel, "cc", source.number), msg.value >= CC_THRESHOLD);
    return { kind: "learned", map: next, slot: ref, replaced, source };
  }
}

// Export/Import ----------------------------------------------------------------------

/**
 * Belegung als Datei-Inhalt (`.controller.json`). Standard: ohne Portnamen ("" = beliebiger Eingang), damit das
 * Profil auf jedem Rechner greift – außer wo das Weglassen eine Doppelbelegung ergäbe (mehrere Geräte senden
 * dieselbe Nachricht); `keepPorts` behält alle Namen.
 */
export function exportControllerMap(map: ControllerMap, opts: { keepPorts?: boolean } = {}): string {
  let out: ControllerMap = structuredClone(map);
  if (!opts.keepPorts) {
    const all = [...map.fields.map((f) => f.source), ...map.knobs.map((k) => k.source)].filter((s): s is LearnedSource => !!s);
    const strip = (s: LearnedSource | null): LearnedSource | null => {
      if (!s || s.port === "") return s;
      const clash = all.some((t) => t !== s && sameMessage(t, s) && !sameSource(t, s));
      return clash ? s : { ...s, port: "" };
    };
    out = {
      ...out,
      fields: out.fields.map((f, i) => ({ ...f, source: strip(map.fields[i].source) })),
      knobs: out.knobs.map((k, i) => ({ ...k, source: strip(map.knobs[i].source) })),
      zone: { ...out.zone, port: "" },
    };
  }
  return JSON.stringify(out, null, 2);
}

type Obj = Record<string, unknown>;

function obj(v: unknown, path: string): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) fail(path, { code: "notObject" });
  return v as Obj;
}
function int(v: unknown, path: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) fail(path, { code: "notIntegerBetween", min, max });
  return v;
}
function oneOf<T extends string>(v: unknown, path: string, allowed: readonly T[]): T {
  if (typeof v !== "string" || !allowed.includes(v as T)) fail(path, { code: "unknownValue" });
  return v as T;
}
function str(v: unknown, path: string, max = 200): string {
  if (typeof v !== "string" || v.length > max) fail(path, { code: "notText" });
  return v;
}
function list(v: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(v)) fail(path, { code: "notList" });
  if (v.length > max) fail(path, { code: "tooLong" });
  return v;
}
function note(v: unknown, path: string): string {
  const s = str(v, path, 8);
  try {
    chroma(s);
  } catch {
    fail(path, { code: "notNote" });
  }
  return s;
}

// Wie parseChord in persistence/projectFile.ts (input/ darf persistence/ nicht importieren).
function parseChord(v: unknown, path: string): Chord {
  const o = obj(v, path);
  const extensions = list(o.extensions, `${path}.extensions`, EXTENSION_ORDER.length).map((e, i) =>
    oneOf<Extension>(e, `${path}.extensions[${i}]`, EXTENSION_ORDER),
  );
  if (new Set(extensions).size !== extensions.length) fail(`${path}.extensions`, { code: "duplicateEntries" });
  const chord: Chord = {
    root: note(o.root, `${path}.root`),
    quality: oneOf<Quality>(o.quality, `${path}.quality`, Object.keys(QUALITIES) as Quality[]),
    extensions,
    inversion: int(o.inversion, `${path}.inversion`, 0, 3),
    voicing: oneOf<VoicingId>(o.voicing, `${path}.voicing`, VOICINGS),
    octave: int(o.octave, `${path}.octave`, 1, 7),
  };
  if (o.bass !== undefined) chord.bass = note(o.bass, `${path}.bass`);
  if (o.customNotes !== undefined) {
    chord.customNotes = list(o.customNotes, `${path}.customNotes`, 16).map((n, i) => int(n, `${path}.customNotes[${i}]`, 0, 127));
  }
  return parseLeadFields(o, chord);
}

/**
 * Felder der neuen Darstellung (getrennter Bass) eines festen Pad-Akkords, z. B. von einem Timeline-Akkord auf das Pad
 * gelegt: gespeicherte Oberstimmen (`upper`, eingespielt exakt), Anordnung, Bass-Oktave, Spitzenton – nur mit `split`,
 * sonst klingt der Akkord wie in der alten Darstellung. Wie in der Projektdatei entfällt Unpassendes still
 * (`normalizeLeadFields`), damit der Pad-Akkord nach dem Laden klingt wie davor. `pinned` gilt nur in der Folge.
 */
function parseLeadFields(o: Obj, chord: Chord): Chord {
  if (o.split !== true) return chord;
  const ok = (x: unknown, lo: number, hi: number) => typeof x === "number" && Number.isInteger(x) && x >= lo && x <= hi;
  chord.split = true;
  if (ok(o.rotation, 1, 64)) chord.rotation = o.rotation as number;
  if (Array.isArray(o.upper) && o.upper.length <= MAX_UPPER_VOICES && o.upper.every((x) => ok(x, 0, MAX_UPPER_OFFSET))) {
    chord.upper = [...(o.upper as number[])];
  }
  if (ok(o.bassOctave, 0, 8)) chord.bassOctave = o.bassOctave as number;
  if (ok(o.top, 0, 11)) chord.top = o.top as number;
  return normalizeLeadFields(chord);
}

function parseSource(v: unknown, path: string, types: readonly LearnedSource["type"][]): LearnedSource | null {
  if (v === null) return null;
  const o = obj(v, path);
  return {
    port: str(o.port, `${path}.port`, 500),
    channel: int(o.channel, `${path}.channel`, 1, 16),
    type: oneOf(o.type, `${path}.type`, types),
    number: int(o.number, `${path}.number`, 0, 127),
  };
}

const PROBE_KEY: Key = { tonic: "C", scale: "major" };

function parseTarget(v: unknown, path: string): FieldTarget | null {
  if (v === null) return null;
  const o = obj(v, path);
  const kind = oneOf(o.kind, `${path}.kind`, ["degree", "chord", "action"] as const);
  if (kind === "degree") {
    const roman = str(o.roman, `${path}.roman`, 40);
    let ok = false;
    try {
      ok = parseRoman(roman, PROBE_KEY) !== null;
    } catch {
      ok = false;
    }
    if (!ok) fail(`${path}.roman`, { code: "notRoman" });
    return { kind, roman };
  }
  if (kind === "chord") return { kind, chord: parseChord(o.chord, `${path}.chord`) };
  return { kind, action: oneOf(o.action, `${path}.action`, CONTROLLER_ACTIONS) };
}

export interface ParseOptions {
  /**
   * Version 1 speicherte Web-MIDI-Port-IDs: Name zu einer ID (bekannte Eingänge); unbekannt → "" (beliebiger
   * Eingang). Ohne Funktion werden alle IDs zu "".
   */
  portName?: (id: string) => string | undefined;
}

function parseMap(v: unknown, opts: ParseOptions): ControllerMap {
  const o = obj(v, "");
  if (o.version !== CONTROLLER_VERSION && o.version !== 1) {
    fail("version", { code: typeof o.version === "number" && o.version > CONTROLLER_VERSION ? "newerVersion" : "unknownVersion" });
  }
  const v1 = o.version === 1;
  // v1: Port-ID → Name; zwei IDs können zum selben Namen (bzw. zu "") werden – die spätere Quelle entfällt dann.
  const port = (p: string) => (v1 ? (p && opts.portName?.(p)) || "" : p);
  const map = emptyControllerMap();
  const seen = new Set<string>();
  const sources: LearnedSource[] = [];
  const migrateSource = (s: LearnedSource | null) => s && { ...s, port: port(s.port) };
  list(o.fields, "fields", 2 * FIELDS_PER_BANK).forEach((x, i) => {
    const p = `fields[${i}]`;
    const f = obj(x, p);
    const bank = oneOf(f.bank, `${p}.bank`, BANKS);
    const index = int(f.index, `${p}.index`, 0, FIELDS_PER_BANK - 1);
    if (seen.has(`${bank}${index}`)) fail(p, { code: "fieldDuplicate" });
    seen.add(`${bank}${index}`);
    let source = migrateSource(parseSource(f.source, `${p}.source`, ["note", "cc", "program"]));
    const target = parseTarget(f.target, `${p}.target`);
    if (source && v1 && sources.some((s) => overlaps(s, source!))) source = null;
    if (source) sources.push(source);
    map.fields[(bank === "B" ? FIELDS_PER_BANK : 0) + index] = { bank, index, source, target };
  });
  seen.clear();
  list(o.knobs, "knobs", KNOB_COUNT).forEach((x, i) => {
    const p = `knobs[${i}]`;
    const k = obj(x, p);
    const index = int(k.index, `${p}.index`, 0, KNOB_COUNT - 1);
    if (seen.has(`${index}`)) fail(p, { code: "knobDuplicate" });
    seen.add(`${index}`);
    let source = migrateSource(parseSource(k.source, `${p}.source`, ["cc"]));
    const target = k.target === null ? null : oneOf(k.target, `${p}.target`, KNOB_TARGETS);
    if (source && v1 && sources.some((s) => overlaps(s, source!))) source = null;
    if (source) sources.push(source);
    map.knobs[index] = { index, source, target };
  });
  sources.forEach((s, i) => {
    if (sources.findIndex((t) => overlaps(s, t)) !== i) {
      fail("fields", { code: "sourceDuplicate", source: { type: s.type, number: s.number, channel: s.channel } });
    }
  });
  const z = obj(o.zone, "zone");
  if (typeof z.enabled !== "boolean") fail("zone.enabled", { code: "notBoolean" });
  map.zone = { enabled: z.enabled, start: int(z.start, "zone.start", 0, ZONE_MAX_START), port: port(str(z.port, "zone.port", 500)) };
  return map;
}

/**
 * Liest eine Belegung (Datei-Text oder bereits geparstes JSON) mit Validierung (Version, Typen, Grenzen,
 * Doppelbelegung); fehlende Felder/Regler werden leer ergänzt, Version 1 (Port-IDs) wird migriert (ParseOptions).
 * Wirft nie: ungültig → map null + Prüffehler (Pfad + Code).
 */
export function parseControllerMap(input: unknown, opts: ParseOptions = {}): { map: ControllerMap | null; error: ValidationError | null } {
  try {
    const v = typeof input === "string" ? (JSON.parse(input) as unknown) : input;
    return { map: parseMap(v, opts), error: null };
  } catch (err) {
    return { map: null, error: err instanceof Invalid ? err.error : { path: "", issue: { code: "invalidJson" } } };
  }
}

/**
 * Übernimmt den gelernten Übernehmen-Schalter früherer Versionen (`chord-progressions:input` → `learned`) als Aktion
 * „take“ auf das erste freie Feld. Ohne Schalter, bei schon belegter Quelle oder vollem Raster unverändert. Der
 * Schalter speicherte eine Port-ID: `learned.port` muss schon in einen Namen (bzw. "") übersetzt sein.
 */
export function migrateLearned(map: ControllerMap, learned: LearnedControl | null): ControllerMap {
  if (!learned || overlappingSlots(map, learned).length) return map;
  const free = map.fields.find((f) => !f.source && !f.target) ?? map.fields.find((f) => !f.source);
  if (!free) return map;
  const ref = { kind: "field" as const, bank: free.bank, index: free.index };
  return setFieldTarget(setSource(map, ref, learned).map, ref, { kind: "action", action: "take" });
}
