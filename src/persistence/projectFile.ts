import {
  EXTENSION_ORDER, MAX_OCTAVE, MAX_UPPER_OFFSET, MAX_UPPER_VOICES, MIN_OCTAVE, QUALITIES, SCALES, VOICINGS, canonicalTonic,
  chroma, normalizeLeadFields, type Chord, type Extension, type Key, type Quality, type VoicingId,
} from "../theory";
import {
  MAX_HUMANIZE_MS, MAX_HUMANIZE_PCT, MAX_SWING, MAX_VOICES, PLAY_MODES, stepsPerBar,
  type Pattern, type PlayMode, type Step, type VoiceGrid,
  MAX_PATTERN_NAME,
} from "../pattern/model";
import { MAX_BEATS, MIN_BEATS, normalizeChanges, type TimelineItem } from "../store/progression";
import {
  MAX_BASS_KEY, MAX_REJECTED_BASS, VOICE_LEADINGS, voiceLeadingFromLegacy, type VoiceLeading,
} from "../store/leading";
import {
  DEFAULT_MELODY_SOUND, DEFAULT_MELODY_VOLUME, MAX_NOTES, cleanItemMelody, type MelodyNote,
} from "../store/melody";
import { DEFAULT_METER, METER_NUMS, normalizeMeter, type Meter, type MeterDen } from "../meter";
import { INSTRUMENTS, gripId, parseGripId, type InstrumentId } from "../fretboard";
import { Invalid, fail, type ValidationError } from "../validation";

/**
 * Version 5: N.C. als Element mit `chord: null`, Melodie `items[i].melody` (Noten `at, beats, pitch, velocity`),
 * Melodieklang, Melodie-Lautstärke, Stumm-Schalter und „Melodie als Spitzenton“ (fehlen sie, gelten die Vorgaben;
 * geschrieben werden sie nur, wenn sie abweichen – Projekte ohne Melodie bleiben bis auf die Version gleich).
 * Version 4: Stimmführung `voiceLeading` (statt `autoVoiceLead`), `autoRevoice`, Kennzeichen der alten Darstellung
 * `legacyVoicing`, abgelehnte Bass-Vorschläge `rejectedBass`, an den Akkorden Anordnung, Satz, Bass-Oktave, Spitzenton
 * und Festnageln. Version 3: Anfangstaktart `meter` statt `beatsPerBar`, optionale Taktartwechsel `items[i].meter`,
 * Längen und Loop in ½-Schritten. Version 2: optionale Tonartwechsel `items[i].key`. Versionen 1–3 bleiben lesbar
 * (`beatsPerBar` muss 4 sein → 4/4; alte Darstellung `legacyVoicing`, `autoVoiceLead` → Stil); geschrieben wird
 * immer 5.
 */
export const PROJECT_VERSION = 5;
/** Endung neuer Projektdateien (eigene Endung: macOS erkennt Typen nur an der letzten Endung → Doppelklick). */
export const FILE_EXTENSION = ".chordweave";
/** Ältere Endung (frühere Versionen der App), weiterhin lesbar; Inhalt gleich. */
export const LEGACY_FILE_EXTENSION = ".chords.json";
export const MAX_ITEMS = 512;
export const MAX_PATTERNS = 64;
export const MAX_PROJECT_NAME = 200;
/** Gemerkte Griffe: höchstens so viele Einträge je Instrument. */
export const MAX_GRIPS_PER_INSTRUMENT = 512;
export const MAX_GRIP_TEXT = 16;
/** Länge eines Akkordschlüssels (`chordKey`) – großzügig über dem längsten möglichen Schlüssel. */
export const MAX_CHORD_KEY = 64;

/** Gemerkte Griffwahl je Instrument: Akkordschlüssel (`chordKey`) → Griff-Text (`gripId`, z. B. "x32000"). */
export type ProjectGrips = Partial<Record<InstrumentId, Record<string, string>>>;

export interface ProjectData {
  version: typeof PROJECT_VERSION;
  name: string;
  key: Key;
  sevenths: boolean;
  bpm: number;
  /** Anfangstaktart (Normalform, `normalizeMeter`). */
  meter: Meter;
  loop: { enabled: boolean; start: number; end: number };
  /** Stil der Stimmführung; neue Projekte Jazz/Pop. */
  voiceLeading: VoiceLeading;
  /** „automatisch nachführen“ (Standard aus). */
  autoRevoice: boolean;
  /**
   * Alte Darstellung (Umkehrung = tiefster Ton, alte Automatik): nur bei nicht umgestellten Projekten aus v1–v3. Ohne
   * Kennzeichen sind alle Akkorde in der neuen Darstellung (`split`; in der Datei nicht gespeichert, beim Lesen gesetzt
   * – keine Mischzustände).
   */
  legacyVoicing?: true;
  items: TimelineItem[];
  patterns: Pattern[];
  defaultPatternId: string;
  soundId: string;
  /** Melodieklang (Instrumenten-ID wie `soundId`). */
  melodySoundId: string;
  /** Melodie-Lautstärke (Regler 0–1). */
  melodyVolume: number;
  /** Stumm-Schalter Melodie bzw. Akkorde (Wiedergabe und WAV). */
  melodyMuted: boolean;
  chordsMuted: boolean;
  /** „Melodie als Spitzenton“ (aus = Akkorde unter der Melodie). */
  melodyAsTop: boolean;
  seed: number;
  /** Optional (ohne eigene Formatversion, schon in v1 erlaubt): fehlt bzw. entfällt, wenn nichts gemerkt ist. */
  grips?: ProjectGrips;
  /** Abgelehnte Bass-Vorschläge als Kontext-Schlüssel (`bassContextKey`); fehlt ohne Ablehnungen. */
  rejectedBass?: string[];
}

/** Warum eine Datei nicht geladen wird: ungültig (mit Prüffehler, null = kein JSON) oder aus einer neueren Version. */
export type ProjectError = { code: "invalid"; detail: ValidationError | null } | { code: "newerVersion" };

export type ParseResult = { ok: true; data: ProjectData } | { ok: false; error: ProjectError };

type Obj = Record<string, unknown>;
function obj(v: unknown, path: string): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) fail(path, { code: "notObject" });
  return v as Obj;
}
function arr(v: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(v)) fail(path, { code: "notList" });
  if (v.length > max) fail(path, { code: "tooLong" });
  return v;
}
function str(v: unknown, path: string, max = 200): string {
  if (typeof v !== "string" || v.length > max) fail(path, { code: "notText" });
  return v;
}
/** Text, der bei Überlänge gekürzt statt abgelehnt wird (Namen). */
function name(v: unknown, path: string, max: number): string {
  if (typeof v !== "string") fail(path, { code: "notText" });
  return v.slice(0, max);
}
function bool(v: unknown, path: string): boolean {
  if (typeof v !== "boolean") fail(path, { code: "notBoolean" });
  return v;
}
function num(v: unknown, path: string, min: number, max: number, int = false): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max || (int && !Number.isInteger(v))) {
    fail(path, { code: "notNumberBetween", min, max });
  }
  return v;
}
/** Zahl zwischen min und max in Schritten von ½ (Längen, Loop). */
function half(v: unknown, path: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max || !Number.isInteger(v * 2)) {
    fail(path, { code: "notHalfBetween", min, max });
  }
  return v;
}
/** Einer der erlaubten Zahlenwerte. */
function onlyNum<T extends number>(v: unknown, path: string, values: readonly T[]): T {
  if (typeof v !== "number" || !values.includes(v as T)) fail(path, { code: "onlyValues", values: [...values] });
  return v as T;
}
function oneOf<T extends string>(v: unknown, path: string, allowed: readonly T[]): T {
  if (typeof v !== "string" || !allowed.includes(v as T)) fail(path, { code: "unknownValue" });
  return v as T;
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

/**
 * Felder der neuen Darstellung – Feinheiten der Automatik: falscher Typ bzw. außerhalb des Bereichs entfällt still; was
 * nicht zum Akkord passt, wird wie in `voiceChord` behandelt (`normalizeLeadFields`: Anordnung auf die letzte begrenzt,
 * ungültiger Satz und Spitzenton entfallen) – so klingt ein Akkord nach dem Laden wie davor. Nur `pinned` muss, wenn
 * vorhanden, ein Wahrheitswert sein (Nutzerwahl). `split` steht nicht in der Datei: es folgt aus dem Projekt (ohne
 * `legacyVoicing` immer gesetzt).
 */
function parseLeadFields(o: Obj, chord: Chord, path: string): Chord {
  chord.split = true;
  const int = (x: unknown, lo: number, hi: number) => typeof x === "number" && Number.isInteger(x) && x >= lo && x <= hi;
  if (int(o.rotation, 1, 64)) chord.rotation = o.rotation as number;
  if (Array.isArray(o.upper) && o.upper.length <= MAX_UPPER_VOICES && o.upper.every((x) => int(x, 0, MAX_UPPER_OFFSET))) {
    chord.upper = [...(o.upper as number[])];
  }
  if (int(o.bassOctave, 0, 8)) chord.bassOctave = o.bassOctave as number;
  if (int(o.top, 0, 11)) chord.top = o.top as number;
  if (o.pinned !== undefined && bool(o.pinned, `${path}.pinned`)) chord.pinned = true;
  return normalizeLeadFields(chord);
}

function parseChord(v: unknown, path: string, lead: boolean): Chord {
  const o = obj(v, path);
  const extensions = arr(o.extensions, `${path}.extensions`, EXTENSION_ORDER.length).map((e, i) =>
    oneOf<Extension>(e, `${path}.extensions[${i}]`, EXTENSION_ORDER),
  );
  if (new Set(extensions).size !== extensions.length) fail(`${path}.extensions`, { code: "duplicateEntries" });
  const chord: Chord = {
    root: note(o.root, `${path}.root`),
    quality: oneOf<Quality>(o.quality, `${path}.quality`, Object.keys(QUALITIES) as Quality[]),
    extensions,
    inversion: num(o.inversion, `${path}.inversion`, 0, 3, true),
    voicing: oneOf<VoicingId>(o.voicing, `${path}.voicing`, VOICINGS),
    octave: num(o.octave, `${path}.octave`, MIN_OCTAVE, MAX_OCTAVE, true),
  };
  if (o.bass !== undefined) chord.bass = note(o.bass, `${path}.bass`);
  if (o.customNotes !== undefined) {
    chord.customNotes = arr(o.customNotes, `${path}.customNotes`, 16).map((n, i) =>
      num(n, `${path}.customNotes[${i}]`, 0, 127, true),
    );
  }
  return lead ? parseLeadFields(o, chord, path) : chord;
}

function boolRow(v: unknown, path: string, n: number): boolean[] {
  const row = arr(v, path, n).map((x, i) => bool(x, `${path}[${i}]`));
  if (row.length !== n) fail(path, { code: "expectedSteps", n });
  return row;
}

function parsePattern(v: unknown, path: string): Pattern {
  const o = obj(v, path);
  const bars = num(o.bars, `${path}.bars`, 1, 4, true);
  if (bars !== 1 && bars !== 2 && bars !== 4) fail(`${path}.bars`, { code: "bars124" });
  // Taktart des Patterns: fehlt in alten Daten → 4/4; bestimmt die Schritte je Takt.
  const meter = o.meter === undefined ? { ...DEFAULT_METER } : parseMeter(o.meter, `${path}.meter`);
  const n = bars * stepsPerBar(meter);
  const steps: Step[] = arr(o.steps, `${path}.steps`, n).map((s, i) => {
    const so = obj(s, `${path}.steps[${i}]`);
    return { on: bool(so.on, `${path}.steps[${i}].on`), velocity: num(so.velocity, `${path}.steps[${i}].velocity`, 0, 1) };
  });
  if (steps.length !== n) fail(`${path}.steps`, { code: "expectedSteps", n });
  let voiceGrid: VoiceGrid | null = null;
  if (o.voiceGrid !== null) {
    const g = obj(o.voiceGrid, `${path}.voiceGrid`);
    const voices = arr(g.voices, `${path}.voiceGrid.voices`, MAX_VOICES).map((r, i) => boolRow(r, `${path}.voiceGrid.voices[${i}]`, n));
    if (voices.length !== MAX_VOICES) fail(`${path}.voiceGrid.voices`, { code: "expectedVoices", n: MAX_VOICES });
    voiceGrid = { bass: boolRow(g.bass, `${path}.voiceGrid.bass`, n), voices };
  }
  const h = obj(o.humanize, `${path}.humanize`);
  return {
    id: str(o.id, `${path}.id`, 64),
    name: name(o.name, `${path}.name`, MAX_PATTERN_NAME),
    bars,
    meter,
    steps,
    mode: oneOf<PlayMode>(o.mode, `${path}.mode`, PLAY_MODES),
    voiceGrid,
    anchor: bool(o.anchor, `${path}.anchor`),
    swing: num(o.swing, `${path}.swing`, 0, MAX_SWING),
    humanize: {
      timingMs: num(h.timingMs, `${path}.humanize.timingMs`, 0, MAX_HUMANIZE_MS),
      velocityPct: num(h.velocityPct, `${path}.humanize.velocityPct`, 0, MAX_HUMANIZE_PCT),
    },
  };
}

/** Form eines Akkordschlüssels (`chordKey`): Grundton | Qualität | Optionen | Bass. */
const CHORD_KEY = /^[^|]+\|[^|]+\|[^|]*\|[^|]*$/;

/**
 * Gemerkte Griffe: Prüffehler nur bei kaputter Grundstruktur (`grips` bzw. ein Instrument kein Objekt). Einzelne
 * ungültige Einträge (kein Akkordschlüssel, Schlüssel zu lang, kein bzw. zu langer Text, ungültiger oder unspielbarer
 * Griff, mehr als 512 je Instrument) werden still verworfen – ein kaputter Griff soll nicht das ganze Projekt bzw. den
 * Autosave blockieren. Griff-Texte kommen in die Normalform von `gripId` (`"x-3-2-0-1-0"` → `"x32010"`). Ob ein Griff
 * zum Akkord passt, entscheidet erst die Anzeige (`gripMatches`). Leere Instrumente entfallen; ein Schlüssel
 * `__proto__` bleibt dank fromEntries ein gewöhnlicher Eintrag.
 */
function parseGrips(v: unknown): ProjectGrips | undefined {
  const o = obj(v, "grips");
  const out: ProjectGrips = {};
  for (const id of Object.keys(INSTRUMENTS) as InstrumentId[]) {
    if (o[id] === undefined) continue;
    const parsed: [string, string][] = [];
    for (const [k, g] of Object.entries(obj(o[id], `grips.${id}`))) {
      if (parsed.length >= MAX_GRIPS_PER_INSTRUMENT) break;
      if (k.length > MAX_CHORD_KEY || !CHORD_KEY.test(k)) continue;
      if (typeof g !== "string" || g.length > MAX_GRIP_TEXT) continue;
      const grip = parseGripId(g, INSTRUMENTS[id]);
      if (grip) parsed.push([k, gripId(grip)]);
    }
    if (parsed.length) out[id] = Object.fromEntries(parsed);
  }
  return Object.keys(out).length ? out : undefined;
}

/** Tonart: Tonika kanonisch (`canonicalTonic`: „c“ → C, F𝄫 → E♭), sonst Prüffehler `notNote`. */
function parseKey(v: unknown, path: string): Key {
  const k = obj(v, path);
  const tonic = canonicalTonic(str(k.tonic, `${path}.tonic`, 8));
  if (!tonic) fail(`${path}.tonic`, { code: "notNote" });
  return {
    tonic,
    scale: oneOf(k.scale, `${path}.scale`, SCALES.map((s) => s.id)),
  };
}

/**
 * Taktart: Nenner 4 oder 8, Zähler je Nenner erlaubt (sonst Prüffehler mit Pfad). Eine ungültige Gruppierung – der Form
 * (keine Liste, keine Zahlen) wie dem Inhalt nach – wird still auf die Vorgabe normalisiert (kein Prüffehler). Ergebnis
 * in Normalform.
 */
export function parseMeter(v: unknown, path: string): Meter {
  const o = obj(v, path);
  const den = onlyNum<MeterDen>(o.den, `${path}.den`, [4, 8]);
  const n = onlyNum(o.num, `${path}.num`, METER_NUMS[den]);
  const groups = Array.isArray(o.groups) && o.groups.every((g) => typeof g === "number") ? (o.groups as number[]) : undefined;
  return normalizeMeter(groups ? { num: n, den, groups } : { num: n, den });
}

/**
 * Abgelehnte Bass-Vorschläge: Prüffehler nur, wenn keine Liste; einzelne ungültige Einträge (kein bzw. zu langer Text,
 * doppelt) entfallen still, bei mehr als MAX_REJECTED_BASS gelten die letzten.
 */
function parseRejected(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) fail("rejectedBass", { code: "notList" });
  const keys = [...new Set(v.filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= MAX_BASS_KEY))];
  const out = keys.slice(Math.max(0, keys.length - MAX_REJECTED_BASS));
  return out.length ? out : undefined;
}

/**
 * Melodie eines Elements: Prüffehler nur, wenn keine Liste bzw. länger als MAX_NOTES; einzelne ungültige Noten (kein
 * Objekt, keine Zahlen, Tonhöhe außerhalb 0–127) entfallen still, die übrigen werden aufs Raster gelegt und einstimmig
 * gemacht, Noten, die nicht im Element beginnen, entfallen (`cleanItemMelody`).
 */
function parseMelody(v: unknown, path: string, beats: number): MelodyNote[] {
  const notes = arr(v, path, MAX_NOTES).flatMap((n): MelodyNote[] => {
    if (typeof n !== "object" || n === null || Array.isArray(n)) return [];
    const x = n as Obj;
    const fields = [x.at, x.beats, x.pitch, x.velocity];
    if (!fields.every((f) => typeof f === "number" && Number.isFinite(f))) return [];
    return [{ at: x.at as number, beats: x.beats as number, pitch: x.pitch as number, velocity: x.velocity as number }];
  });
  return cleanItemMelody(notes, beats);
}

function parseData(o: Obj, version: number): ProjectData {
  // Alte Darstellung: Dateien vor v4 immer, ab v4 nur mit Kennzeichen.
  const legacy = version < 4 || (o.legacyVoicing !== undefined && bool(o.legacyVoicing, "legacyVoicing"));
  const patterns = arr(o.patterns, "patterns", MAX_PATTERNS).map((p, i) => parsePattern(p, `patterns[${i}]`));
  if (!patterns.length) fail("patterns", { code: "empty" });
  const patternIds = new Set(patterns.map((p) => p.id));
  if (patternIds.size !== patterns.length) fail("patterns", { code: "duplicateIds" });
  const defaultPatternId = str(o.defaultPatternId, "defaultPatternId", 64);
  if (!patternIds.has(defaultPatternId)) fail("defaultPatternId", { code: "patternMissing" });

  const items = arr(o.items, "items", MAX_ITEMS).map((v, i): TimelineItem => {
    const it = obj(v, `items[${i}]`);
    // N.C.: ab v5 `chord: null`
    const nc = version >= 5 && it.chord === null;
    const item: TimelineItem = {
      id: str(it.id, `items[${i}].id`, 64),
      chord: nc ? null : parseChord(it.chord, `items[${i}].chord`, !legacy),
      beats: half(it.beats, `items[${i}].beats`, MIN_BEATS, MAX_BEATS),
    };
    if (it.patternId !== undefined) {
      const pid = str(it.patternId, `items[${i}].patternId`, 64);
      if (!patternIds.has(pid)) fail(`items[${i}].patternId`, { code: "patternMissing" });
      item.patternId = pid;
    }
    if (version >= 2 && it.key !== undefined) item.key = parseKey(it.key, `items[${i}].key`);
    if (version >= 3 && it.meter !== undefined) item.meter = parseMeter(it.meter, `items[${i}].meter`);
    if (version >= 5 && it.melody !== undefined) {
      const melody = parseMelody(it.melody, `items[${i}].melody`, item.beats);
      if (melody.length) item.melody = melody;
    }
    return item;
  });
  if (new Set(items.map((i) => i.id)).size !== items.length) fail("items", { code: "duplicateIds" });
  if (items.reduce((s, i) => s + (i.melody?.length ?? 0), 0) > MAX_NOTES) fail("items", { code: "tooLong" });

  const startKey = parseKey(o.key, "key");
  // v1/v2 kannten nur 4/4 (`beatsPerBar` = 4); ab v3 die Anfangstaktart `meter`.
  if (version < 3) num(o.beatsPerBar, "beatsPerBar", 4, 4, true);
  const startMeter = version < 3 ? { ...DEFAULT_METER } : parseMeter(o.meter, "meter");
  // Aufräumregeln: redundante Wechsel entfallen, ein Wechsel am ersten Akkord wird zum Anfangswert.
  const changed = normalizeChanges(items, startKey, startMeter);
  const loop = obj(o.loop, "loop");
  const grips = o.grips === undefined ? undefined : parseGrips(o.grips);
  const rejectedBass = version < 4 || o.rejectedBass === undefined ? undefined : parseRejected(o.rejectedBass);
  return {
    version: PROJECT_VERSION,
    name: name(o.name, "name", MAX_PROJECT_NAME),
    key: changed.startKey,
    sevenths: bool(o.sevenths, "sevenths"),
    bpm: num(o.bpm, "bpm", 40, 240),
    meter: changed.startMeter,
    loop: {
      enabled: bool(loop.enabled, "loop.enabled"),
      start: half(loop.start, "loop.start", 0, MAX_ITEMS * MAX_BEATS),
      end: half(loop.end, "loop.end", 0, MAX_ITEMS * MAX_BEATS),
    },
    voiceLeading:
      version < 4 ? voiceLeadingFromLegacy(bool(o.autoVoiceLead, "autoVoiceLead")) : oneOf(o.voiceLeading, "voiceLeading", VOICE_LEADINGS),
    autoRevoice: version < 4 ? false : bool(o.autoRevoice, "autoRevoice"),
    ...(legacy ? { legacyVoicing: true as const } : {}),
    items: changed.items,
    patterns,
    defaultPatternId,
    soundId: str(o.soundId, "soundId", 64),
    melodySoundId: version < 5 || o.melodySoundId === undefined ? DEFAULT_MELODY_SOUND : str(o.melodySoundId, "melodySoundId", 64),
    melodyVolume: version < 5 || o.melodyVolume === undefined ? DEFAULT_MELODY_VOLUME : num(o.melodyVolume, "melodyVolume", 0, 1),
    melodyMuted: version >= 5 && o.melodyMuted !== undefined && bool(o.melodyMuted, "melodyMuted"),
    chordsMuted: version >= 5 && o.chordsMuted !== undefined && bool(o.chordsMuted, "chordsMuted"),
    melodyAsTop: version >= 5 && o.melodyAsTop !== undefined && bool(o.melodyAsTop, "melodyAsTop"),
    seed: num(o.seed, "seed", 0, 0xffffffff, true),
    ...(grips ? { grips } : {}),
    ...(rejectedBass ? { rejectedBass } : {}),
  };
}

/**
 * Projekt als Text. Die Felder eines Eintrags stehen in fester Reihenfolge (`id, chord, beats, patternId?, key?, meter?,
 * melody?`), ebenso die eines Akkords (`orderedChord`), einer Taktart (`num, den, groups?`) und einer Melodienote
 * (`at, beats, pitch, velocity`, nach Beginn sortiert): der Merker „ungesichert“ vergleicht den Text, und Store- bzw.
 * Engine-Funktionen hängen geänderte Felder unterschiedlich an. N.C. = `chord: null`. Die Melodie-Einstellungen des
 * Projekts stehen nur da, wenn sie von der Vorgabe abweichen.
 */
export function serializeProject(data: ProjectData): string {
  const items = data.items.map(({ id, chord, beats, patternId, key, meter, melody }): TimelineItem => ({
    id,
    chord: chord ? orderedChord(chord) : null,
    beats,
    ...(patternId !== undefined ? { patternId } : {}),
    ...(key ? { key: { tonic: key.tonic, scale: key.scale } } : {}),
    ...(meter ? { meter: orderedMeter(meter) } : {}),
    ...(melody?.length ? { melody: orderedMelody(melody) } : {}),
  }));
  const {
    beatsPerBar: _legacy, melodySoundId, melodyVolume, melodyMuted, chordsMuted, melodyAsTop, seed, grips, rejectedBass, ...rest
  } = data as ProjectData & { beatsPerBar?: number };
  return JSON.stringify({
    ...rest,
    meter: orderedMeter(data.meter),
    items,
    ...(melodySoundId !== DEFAULT_MELODY_SOUND ? { melodySoundId } : {}),
    ...(melodyVolume !== DEFAULT_MELODY_VOLUME ? { melodyVolume } : {}),
    ...(melodyMuted ? { melodyMuted } : {}),
    ...(chordsMuted ? { chordsMuted } : {}),
    ...(melodyAsTop ? { melodyAsTop } : {}),
    seed,
    ...(grips ? { grips } : {}),
    ...(rejectedBass ? { rejectedBass } : {}),
  }, null, 2);
}

/** Melodie in fester Feldreihenfolge, nach Beginn sortiert. */
function orderedMelody(notes: readonly MelodyNote[]): MelodyNote[] {
  return [...notes].sort((a, b) => a.at - b.at).map(({ at, beats, pitch, velocity }) => ({ at, beats, pitch, velocity }));
}

/**
 * Akkord in fester Feldreihenfolge: `root, quality, extensions, inversion, voicing, octave, bass?, customNotes?`, dann
 * die Felder der Stimmführung `rotation?, upper?, bassOctave?, top?, pinned?`. `split` wird nicht geschrieben (folgt
 * aus dem Projekt, s. `legacyVoicing`).
 */
function orderedChord(c: Chord): Chord {
  const out: Chord = {
    root: c.root, quality: c.quality, extensions: [...c.extensions], inversion: c.inversion, voicing: c.voicing, octave: c.octave,
  };
  if (c.bass !== undefined) out.bass = c.bass;
  if (c.customNotes !== undefined) out.customNotes = [...c.customNotes];
  if (c.rotation) out.rotation = c.rotation;
  if (c.upper !== undefined) out.upper = [...c.upper];
  if (c.bassOctave !== undefined) out.bassOctave = c.bassOctave;
  if (c.top !== undefined) out.top = c.top;
  if (c.pinned) out.pinned = true;
  return out;
}

function orderedMeter({ num, den, groups }: Meter): Meter {
  return groups ? { num, den, groups: [...groups] } : { num, den };
}

export function parseProject(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: { code: "invalid", detail: null } };
  }
  try {
    const o = obj(raw, "");
    const version = o.version;
    if (typeof version === "number" && version > PROJECT_VERSION) return { ok: false, error: { code: "newerVersion" } };
    if (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== PROJECT_VERSION) fail("version", { code: "unknownVersion" });
    return { ok: true, data: parseData(o, version) };
  } catch (err) {
    if (err instanceof Invalid) return { ok: false, error: { code: "invalid", detail: err.error } };
    throw err;
  }
}
