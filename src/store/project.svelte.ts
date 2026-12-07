import { MAX_PATTERN_NAME, clonePattern, copyName, type Pattern } from "../pattern/model";
import { DEFAULT_PRESET_ID, presetCopy, presetIdOf } from "../pattern/presets";
import {
  MAX_GRIPS_PER_INSTRUMENT, MAX_ITEMS, MAX_PATTERNS, MAX_PROJECT_NAME, PROJECT_VERSION, type ProjectData, type ProjectGrips,
} from "../persistence/projectFile";
import {
  QUALITIES, chordKey, displayChord, keyHintOf, keyHintOthers, makeChord, normalizeKey, voiceChord, voiceLead as voiceLeadTo, type BassSuggestion,
  HARMONY_VARIANTS, type Chord, type HarmonizedChord, type HarmonyAlternative, type HarmonyVariant, type Key, type LeadStyle,
} from "../theory";
import { INSTRUMENTS, findGrips, gripId, parseGripId, type InstrumentId } from "../fretboard";
import { DEFAULT_METER, barBeats, metersEqual, normalizeMeter, type Meter } from "../meter";
import { dynKey } from "../i18n/fmt";
import { fmt, t } from "../i18n/locale.svelte";
import { displayPatternName } from "../i18n/format/patternName";
import { History } from "./history";
import {
  assignPattern, barMap, carryMelody, previewMelodyWindow, chordIndexAtOrAfter, clampBeats, chordIndexAtOrBefore, editMelodyNote, insertItem, insertItems, itemKeys, keyAt, keySections,
  markInsertedChange, markInsertedKey, meterAt, meterSections, moveItemChanged, ncItem, ncRunEnd,
  normalizeChanges, rangeBetween, referenceOf, removeItem, replaceItems, replaceMelodyRange, resizeItem, revoiceAll, sameItems, sameSoundBars,
  setItemKey, setItemMeter, setKeyAt, setMeterAt, startBeats, totalBeats, transposeItems, transposeSection, unassignPattern, updateChord,
  voiceSequence, type Reference, type Bar, type TimelineItem, sameChord, sameChordAll,
} from "./progression";
import {
  DEFAULT_VOICE_LEADING, addRejected, applyBassSuggestionSlots, arrangeTop, bassSuggestionsOfSlots, compareRevoiceSlots, fitLeadFields,
  keepBassRegister, leadInserted, leadStyleOf, migrateSlots, modelOnEdit, pinOnEdit, playedToSplit, rebassPinned, revoiceSlotAt, revoiceSlots,
  toSplit, unpinChord, withoutLeadFields, type ChordKeys, type ChordSlot, type RevoiceComparison, type VoiceLeading,
} from "./leading";
import { DEFAULT_MELODY_SOUND, DEFAULT_MELODY_VOLUME, absoluteNotes, noteCount, sameMelody, soundingMelody, type AbsNote, type NoteChange } from "./melody";
import {
  HarmonizeMemo, alternativesAt, detectRangeKey, harmonizeWithin, keyHintItems, keyHintRange, melodyLimits, melodySpan, leadInBefore, previewWindow, replaceOneItem,
  type HarmonizeOptions, type HarmonizeResult, type HarmonyRhythm, type KeyHintScope,
} from "./harmonize";
import { clampMelodyTake, type ClampedTake } from "./melodyLimits";
import { melodyFrictions as computeFrictions, type MelodyFrictions } from "./melodyFit";
export { DEFAULT_MELODY_SOUND, DEFAULT_MELODY_VOLUME } from "./melody";

/** „Tonart ab hier“: nur neu deuten oder den Abschnitt in die neue Tonart transponieren. */
export type KeyChangeMode = "reinterpret" | "transpose";

export type InsertMode = "append" | "afterSelection" | "replace";

/**
 * Berechnung „Neu führen“ (erste Stufe): neue Folge und Kennzahlen bisher/neu für den Bereich [from, to] (Auswahl ab
 * zwei Akkorden, sonst die ganze Folge); übernommen wird sie mit `applyRevoice` (ein Verlaufsschritt).
 */
export interface RevoicePlan {
  style: LeadStyle;
  from: number;
  to: number;
  includePinned: boolean;
  /** Akkorde im Bereich und davon festgenagelte. */
  total: number;
  pinned: number;
  /** Akkorde der ganzen Folge bisher bzw. neu (außerhalb des Bereichs gleich; N.C. = null). */
  before: ChordSlot[];
  after: ChordSlot[];
  /** Mindestens ein Akkord klingt neu anders. */
  changed: boolean;
  metrics: RevoiceComparison;
}

/**
 * Einfügestelle einer Vorschau (Vorschau = Ergebnis mit „automatisch nachführen“): die neuen Akkorde kommen an Position
 * `at` der Folge und ersetzen dort `remove` Akkorde (Reharmonisierung). Ohne Angabe: anhängen.
 */
export interface PreviewPlace {
  at: number;
  remove?: number;
  /**
   * Tonart, in der die neuen Akkorde geschrieben sind (`insertMany(…, key)`, `insertRoute(…, key)`): das Übernehmen
   * setzt sie dort als Wechsel, die Führung rechnet in ihr (sonst klänge die Vorschau anders als das Ergebnis). Ohne:
   * Tonart an der Einfügestelle.
   */
  key?: Key | null;
  /**
   * Die neuen Akkorde füllen zusammenhängende N.C.-Plätze (`insertPlace`): wie `insertMany`/`insertRoute` bleibt der
   * Rest bis zum alten Ende N.C. (`replaceItems(…, { fill: true })`), statt dass die folgenden Elemente nachrücken.
   */
  fill?: boolean;
}

/** Tonart-Hinweis des Reiters „Melodie“. */
export interface KeyHint {
  /** Erkannte Tonart. */
  key: Key;
  /** Bereich des Hinweises (Indizes, `keyHintRange`); partial: deckt nur einen Teil des Tonart-Abschnitts ab. */
  from: number;
  to: number;
  partial: boolean;
  /** Dort geltende Tonart („eingestellt: …“). */
  current: Key;
  /** Die nächstbesten erkannten Tonarten für „andere ▾“ (höchstens zwei; leer = „andere ▾“ entfällt). */
  others: Key[];
}

/** Plan einer Harmonisierung (Vorschau = Ergebnis) mit dem Stand, auf dem gerechnet wurde (veraltet = abgelehnt). */
export type HarmonizePlan = HarmonizeResult & { base: TimelineItem[] };

/**
 * Die Varianten des Reiters „Melodie“ schrittweise: jeder `step()` rechnet höchstens eine Stufe (eine Suche), sodass
 * der Reiter zwischen den Stufen den Hauptthread freigeben kann (am Stück blockierte „frei“ über lange Folgen ihn
 * sekundenlang). Nach dem letzten Schritt ist `plans` genau das Ergebnis von `harmonizeVariants` (gleiche Reihenfolge,
 * gleiche Pläne).
 */
export interface HarmonizeSteps {
  /**
   * Rechnet die nächste Stufe, falls eine aussteht und die Folge unverändert ist. Rückgabe: es stehen weitere Schritte
   * aus.
   */
  step(): boolean;
  /** Alle Stufen gerechnet. */
  readonly done: boolean;
  /** Die Folge hat sich seit dem Anfang geändert: die Schritte brechen ab (`step()` rechnet nichts mehr). */
  readonly stale: boolean;
  /** Die fertigen Stufen in der Reihenfolge des Reiters (eine gewürfelte Stufe erst nach ihrem Wurf). */
  readonly plans: { variant: HarmonyVariant; plan: HarmonizePlan | null }[];
}

/**
 * Folge für eine Vorschau (Anhören bisher/neu, Bass-Vorschlag): Einträge und Taktart am ersten; start = Beginn der
 * Wiedergabe in Beats (Standard 0; davor ein stummer Vorlauf für die Taktlage, `previewWindow`).
 */
export interface PreviewItems {
  items: TimelineItem[];
  meter: Meter;
  start?: number;
}

export const MIN_BPM = 40;
export const MAX_BPM = 240;
export const DEFAULT_BPM = 96;
export const DEFAULT_SOUND = "keys";

/** Name eines neuen Projekts in der Sprache der Oberfläche (vorhandene Namen bleiben beim Umschalten unverändert). */
export function defaultProjectName(): string {
  return t("project.defaultName");
}

/** Name einer Pattern-Vorlage in der Sprache der Oberfläche (für neu angelegte Kopien). */
function presetName(presetId: string): string {
  return t(dynKey(`presets.${presetId}`));
}

/**
 * Name, den eine Kopie bzw. Übernahme von p erhält: bei Vorlagen und bei Projekt-Patterns mit dem Namen einer Vorlage
 * (in irgendeiner Sprache, z. B. „Liegend“ aus einem deutsch angelegten Projekt) der Vorlagenname der aktuellen Sprache.
 */
function sourceName(p: Pattern): string {
  const id = presetIdOf(p);
  return id ? presetName(id) : displayPatternName(fmt(), p.name);
}

/** Rundet und begrenzt das Tempo; ungültige Werte ergeben fallback. */
export function clampBpm(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(value)));
}

function newSeed(): number {
  return Math.floor(Math.random() * 0xffffffff);
}

export function defaultProjectData(): ProjectData {
  const hold = presetCopy(DEFAULT_PRESET_ID, presetName(DEFAULT_PRESET_ID));
  return {
    version: PROJECT_VERSION,
    name: defaultProjectName(),
    key: { tonic: "C", scale: "major" },
    sevenths: true,
    bpm: DEFAULT_BPM,
    meter: { ...DEFAULT_METER },
    loop: { enabled: true, start: 0, end: 0 },
    voiceLeading: DEFAULT_VOICE_LEADING,
    autoRevoice: false,
    items: [],
    patterns: [hold],
    defaultPatternId: hold.id,
    soundId: DEFAULT_SOUND,
    melodySoundId: DEFAULT_MELODY_SOUND,
    melodyVolume: DEFAULT_MELODY_VOLUME,
    melodyMuted: false,
    chordsMuted: false,
    melodyAsTop: false,
    seed: newSeed(),
  };
}

/** Verlaufsfähiger Teil des Projekts. */
interface Snapshot {
  items: TimelineItem[];
  patterns: Pattern[];
  defaultPatternId: string;
  key: Key;
  meter: Meter;
  grips: ProjectGrips;
  voiceLeading: VoiceLeading;
  autoRevoice: boolean;
  legacyVoicing: boolean;
  rejectedBass: string[];
  melodyAsTop: boolean;
}

const sameKey = (a: Key, b: Key) => a.tonic === b.tonic && a.scale === b.scale;
const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Gleiche Akkorde (samt Vorgaben) an denselben Stellen. */
const sameChords = (a: readonly TimelineItem[], b: readonly TimelineItem[]) =>
  a.length === b.length && a.every((x, i) => sameChordAll(x.chord, b[i].chord));
/**
 * Gleiche Melodie über denselben Elementen (Noten und Längen; Melodie-Änderungen lösen das Nachführen aus). Ohne
 * Melodie immer gleich – dann löst nur eine Akkordänderung das Nachführen aus.
 */
const sameMelodies = (a: readonly TimelineItem[], b: readonly TimelineItem[]) =>
  a.length === b.length &&
  (!a.some((x) => x.melody?.length) && !b.some((x) => x.melody?.length) ||
    a.every((x, i) => x.beats === b[i].beats && sameMelody(x.melody, b[i].melody)));

export class ProjectStore {
  name = $state(defaultProjectName());
  key = $state<Key>({ tonic: "C", scale: "major" });
  sevenths = $state(true);
  bpm = $state(DEFAULT_BPM);
  /** Anfangstaktart; Taktartwechsel stehen an den Akkorden (`meter`). */
  meter = $state<Meter>({ ...DEFAULT_METER });
  items = $state<TimelineItem[]>([]);
  loop = $state({ enabled: true, start: 0, end: 0 });
  /** Stil der Stimmführung; ändern über `setVoiceLeading` (Verlaufsschritt). */
  voiceLeading = $state<VoiceLeading>(DEFAULT_VOICE_LEADING);
  /** „automatisch nachführen“; ändern über `setAutoRevoice`. */
  autoRevoice = $state(false);
  /**
   * Alte Darstellung und altes Verhalten: nicht umgestelltes Projekt aus v1–v3. Einfügen, Vorlagen, „Neu führen“ und
   * Inspektor wie vor der getrennten Bass-Stimme; Stil-Auswahl, Nachführen, Spitzenton und Bass-Vorschläge erst nach
   * der Umstellung (`migrateVoicing`). Im Verlauf (Rückgängig der Umstellung stellt es wieder her).
   */
  legacyVoicing = $state(false);
  /** Abgelehnte Bass-Vorschläge (Kontext-Schlüssel); im Verlauf, gespeichert. */
  rejectedBass = $state<string[]>([]);
  /**
   * Rückfrage zur Umstellung fällig: nach dem Laden eines alten Projekts bzw. Autosaves; „Nein“ (`declineMigration`)
   * bis zum nächsten Laden still. Nicht gespeichert, kein Verlauf.
   */
  migrationPending = $state(false);
  /** Zähler der Ladevorgänge (Datei, Autosave, Neu; reaktiv): die Live-Führung beginnt danach neu. */
  loadCount = $state(0);
  patterns = $state<Pattern[]>([]);
  defaultPatternId = $state("");
  soundId = $state(DEFAULT_SOUND);
  /** Melodieklang (wie `soundId` gespeichert, ohne Verlauf). */
  melodySoundId = $state(DEFAULT_MELODY_SOUND);
  /** Melodie-Lautstärke (Regler 0–1; ohne Verlauf). */
  melodyVolume = $state(DEFAULT_MELODY_VOLUME);
  /** Stumm-Schalter Melodie bzw. Akkorde (Wiedergabe und WAV; ohne Verlauf). */
  melodyMuted = $state(false);
  chordsMuted = $state(false);
  /**
   * „Melodie als Spitzenton“ (Vorgabe aus = Akkorde unter der Melodie); ändern über `setMelodyAsTop` (Verlaufsschritt).
   */
  melodyAsTop = $state(false);
  seed = $state(0);
  /** Gemerkte Griffwahl je Instrument (Akkordschlüssel → Griff-Text); im Verlauf, gespeichert. */
  grips = $state<ProjectGrips>({});
  selectedId = $state<string | null>(null);
  draft = $state<Chord>(makeChord("C", "maj7"));
  /** Anderes Ende eines Auswahlbereichs (Umschalt+Klick); ohne Bereich gleich selectedId (nicht gespeichert). */
  selectionAnchor = $state<string | null>(null);
  /** Bezug der Vorschläge, solange nichts gewählt ist (nach Klick auf einen Vorschlag; nicht gespeichert, kein Verlauf). */
  suggestAnchor = $state<string | null>(null);
  /** Im Editor angezeigtes Pattern, solange kein Akkord ausgewählt ist (nicht gespeichert, kein Verlauf). */
  viewPatternId = $state<string | null>(null);
  #keyLocked = $state(false);
  /** Arbeitstonart während der Sperre (beim Sperren festgehalten), sonst null. */
  #lockedKey = $state<Key | null>(null);
  /** Taktart am Anfügeort während der Sperre (beim Sperren festgehalten), sonst null. */
  #lockedMeter = $state<Meter | null>(null);

  /**
   * Tonart-, Taktart- und Wechsel-Aktionen (Tonart-/Taktartwahl, Wechsel setzen/entfernen, Transponieren, Modulation
   * mit Wechsel) sowie Rückgängig/Wiederholen gesperrt (während der Aufnahme; nicht gespeichert). Beim Sperren werden
   * Arbeitstonart und Taktart am Anfügeort festgehalten (`workKey`, `workMeter`).
   */
  get keyLocked(): boolean {
    return this.#keyLocked;
  }

  set keyLocked(locked: boolean) {
    if (locked === this.#keyLocked) return;
    this.#lockedKey = locked ? { ...this.keyAtIndex(this.items.length - 1) } : null;
    this.#lockedMeter = locked ? normalizeMeter(this.meterAtIndex(this.items.length - 1)) : null;
    this.#keyLocked = locked;
  }
  /** Geltende Tonart je Akkord (Index wie items; Timeline, Reharmonisierung – ein Durchlauf statt keyAtIndex je Akkord). */
  readonly chordKeys = $derived(itemKeys(this.items, this.key));
  /** Takt-Abbildung der Folge (Lineal, Transport, Patterns, Ausgaben): lückenlos, Wechsel beginnen Takte. */
  readonly barMap = $derived(barMap(this.items, this.meter));
  /**
   * Bass-Vorschläge: nur in der neuen Darstellung mit Stil, nie für festgenagelte Akkorde; abgelehnte entfallen, bis
   * sich Vorgänger, Akkord oder Nachfolger ändern.
   */
  readonly bassSuggestions: BassSuggestion[] = $derived.by(() => this.suggestionsFor(this.items, this.leadStyle, this.chordKeys));
  /**
   * Zuletzt berechnete Vorschläge mit ihren Eingaben: Längenänderungen (Ziehen am Akkordende, jede Zeigerbewegung) und
   * Tonartwechsel ohne Klangänderung lassen Akkorde und IDs gleich – dann ohne neue Berechnung.
   */
  private lastSuggest: {
    chords: ChordSlot[]; ids: string[]; style: LeadStyle | null; rejected: string[]; keys: string[]; melody: string;
    out: BassSuggestion[];
  } | null = null;

  private suggestionsFor(items: readonly TimelineItem[], style: LeadStyle | null, keys: readonly Key[]): BassSuggestion[] {
    const chords = items.map((i) => i.chord);
    const ids = items.map((i) => i.id);
    const rejected = this.rejectedBass;
    const keyIds = keys.map((k) => `${k.tonic}|${k.scale}`);
    // unter der Melodie wie das Übernehmen (`acceptedBass`): ein Vorschlag, der einen Akkord über die Melodie brächte,
    // erscheint nicht
    const limits = style ? this.melodyLimitsOf(items) : undefined;
    const melody = limits ? limits.map((l) => (l ? `${l.ceiling ?? ""}/${l.top ?? ""}` : "")).join(",") : "";
    const last = this.lastSuggest;
    const same = <T,>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => x === b[i]);
    if (
      last && last.style === style && last.melody === melody && same(last.chords, chords) && same(last.ids, ids) &&
      same(last.rejected, rejected) && same(last.keys, keyIds)
    ) {
      return last.out;
    }
    const out = bassSuggestionsOfSlots(
      chords.map((c) => $state.snapshot(c) as ChordSlot), style, $state.snapshot(rejected) as string[], ids, keys, limits,
    );
    this.lastSuggest = { chords, ids, style, rejected: [...rejected], keys: keyIds, melody, out };
    return out;
  }
  private lastSound: TimelineItem[] = [];
  private lastBars: Bar[] = [];
  /**
   * Klangsicht der Folge: items, aber dasselbe Array wie zuvor, solange sich nur Tonartwechsel ändern oder
   * Taktartwechsel, die das Taktraster nicht verschieben (`sameSoundBars`, z. B. ein beim Aufräumen entfallener,
   * überflüssiger „Taktanfang hier“). Wer auf den Klang reagiert (Neustart der Wiedergabe), beobachtet diese statt
   * items – neu deuten startet nicht neu.
   */
  readonly soundItems = $derived.by(() => {
    const items = this.items;
    const bars = this.barMap;
    if (!sameSoundBars(this.lastSound, this.lastBars, items, bars)) {
      this.lastSound = items;
      this.lastBars = bars;
    }
    return this.lastSound;
  });

  private history = new History<Snapshot>();
  /**
   * Verlaufsstand (nicht reaktiv): ändert sich mit jedem Verlaufsschritt, Rückgängig, Wiederholen und Laden – der
   * Pattern-Regler erkennt daran fremde Schritte mitten in einer Drehbewegung (KnobGesture).
   */
  historyRevision = 0;

  constructor(data: ProjectData = defaultProjectData()) {
    this.load(data);
  }

  get selected(): TimelineItem | null {
    return this.items.find((i) => i.id === this.selectedId) ?? null;
  }

  /** Akkord im Inspektor: der gewählte Akkord, sonst (auch bei einem gewählten N.C.) der Entwurf. */
  get current(): Chord {
    return this.selected?.chord ?? this.draft;
  }

  /** Letzter Akkord der Folge (N.C. übersprungen); null ohne Akkorde. */
  get lastChord(): Chord | null {
    const i = chordIndexAtOrBefore(this.items, this.items.length - 1);
    return i >= 0 ? this.items[i].chord : null;
  }

  /** Gewähltes Element ist ein N.C. (Inspektor zeigt „N.C.“, Palette/Vorschläge ersetzen es). */
  get selectedIsNc(): boolean {
    return this.selected?.chord === null;
  }

  /** Gewählter Bereich (Indizes, inklusive); null ohne Auswahl. */
  get selectionRange(): { from: number; to: number } | null {
    if (!this.selectedId) return null;
    return rangeBetween(this.items, this.selectionAnchor ?? this.selectedId, this.selectedId);
  }

  /** Anzahl gewählter Akkorde. */
  get selectionCount(): number {
    const r = this.selectionRange;
    return r ? r.to - r.from + 1 : 0;
  }

  /** Bezugsakkord der Vorschläge (bei einem Bereich dessen letzter Akkord) und sein Vorgänger. */
  get reference(): Reference {
    const r = this.selectionRange;
    const id = r ? this.items[r.to].id : this.selectedId;
    return referenceOf(this.items, id, this.suggestAnchor);
  }

  /**
   * Tonart an der Bezugsstelle: geltende Tonart am Bezugsakkord (`reference`); ohne Akkorde die Anfangstonart. Palette,
   * Vorschläge, Eingabe usw. arbeiten darin.
   */
  get keyAtReference(): Key {
    return this.keyAtIndex(this.reference.index);
  }

  /**
   * Arbeitstonart der Eingabe (MIDI-Erkennung, Tastatur-Spiel, Akkord-Zone, Pads): die Tonart an der Bezugsstelle;
   * während der Sperre (Aufnahme) fest die Tonart am Anfügeort – die Aufnahme hängt am Ende an, die Auswahl eines
   * Akkords in einem anderen Abschnitt ändert die Deutung dann nicht.
   */
  get workKey(): Key {
    return this.#lockedKey ?? this.keyAtReference;
  }

  /** Geltende Tonart des Akkords am Index (davor bzw. ohne Akkorde: Anfangstonart). */
  keyAtIndex(index: number): Key {
    return index < 0 ? this.key : keyAt(this.items, this.key, index);
  }

  /** Taktart an der Bezugsstelle (wie `keyAtReference`); ohne Akkorde die Anfangstaktart. */
  get meterAtReference(): Meter {
    return this.meterAtIndex(this.reference.index);
  }

  /**
   * Taktart der Eingabe (Aufnahme-Raster, Vorzähler, Länge übernommener Akkorde): die Taktart an der Bezugsstelle;
   * während der Sperre (Aufnahme) fest die Taktart am Anfügeort (Ende der Folge).
   */
  get workMeter(): Meter {
    return this.#lockedMeter ?? this.meterAtReference;
  }

  /** Geltende Taktart des Akkords am Index (davor bzw. ohne Akkorde: Anfangstaktart). */
  meterAtIndex(index: number): Meter {
    return index < 0 ? this.meter : meterAt(this.items, this.meter, index);
  }

  get length(): number {
    return totalBeats(this.items);
  }

  // Stimmführung ---------------------------------------------------

  /** Stil der Engine; null bei „Aus“ und in der alten Darstellung (dort gilt die alte Automatik). */
  get leadStyle(): LeadStyle | null {
    return this.legacyVoicing ? null : leadStyleOf(this.voiceLeading);
  }

  /** Automatik an (Stil ≠ „Aus“; alte Darstellung: Schalter „Auto-Stimmführung“). */
  get leadingOn(): boolean {
    return this.voiceLeading !== "off";
  }

  /**
   * Stil wählen (Verlaufsschritt). Mit „automatisch nachführen“ wird die Folge sofort im neuen Stil geführt. In der
   * alten Darstellung entspricht das dem alten Schalter (an = Jazz/Pop, aus = „Aus“).
   */
  setVoiceLeading(style: VoiceLeading): void {
    if (style === this.voiceLeading) return;
    this.commit({ voiceLeading: style }, true);
  }

  /** „automatisch nachführen“ (Verlaufsschritt); beim Einschalten wird die Folge sofort geführt. */
  setAutoRevoice(on: boolean): void {
    if (on === this.autoRevoice) return;
    this.commit({ autoRevoice: on }, on);
  }

  /** Index des Akkords id; -1 unbekannt. */
  private indexOf(id: string): number {
    return this.items.findIndex((i) => i.id === id);
  }

  /** Akkorde je Platz (N.C. = null). */
  private chordsSnapshot(): ChordSlot[] {
    return this.items.map((i) => $state.snapshot(i.chord) as ChordSlot);
  }

  /** Akkord am Index als Kopie; null bei N.C. bzw. unbekannt. */
  private chordAt(index: number): Chord | null {
    const c = this.items[index]?.chord;
    return c ? ($state.snapshot(c) as Chord) : null;
  }

  /** Ersetzt den Akkord am Index (ein Verlaufsschritt). */
  private commitChord(index: number, chord: Chord): void {
    this.commit({ items: updateChord(this.items, this.items[index].id, chord) });
  }

  /**
   * Umkehrung = Bass-Akkordton am Akkord id: nagelt fest, die Oberstimmen werden mit den Nachbarn als Fixpunkten neu
   * angeordnet (bei „Aus“ bleiben sie). Alte Darstellung: nur die Umkehrung. false bei unbekanntem Akkord.
   */
  setInversion(id: string, inversion: number): boolean {
    const i = this.indexOf(id);
    const c = this.chordAt(i);
    if (!c) return false;
    const inv = Math.max(0, Math.min(Math.trunc(inversion), QUALITIES[c.quality].intervals.length - 1));
    if (this.legacyVoicing) {
      this.commitChord(i, { ...c, inversion: inv });
      return true;
    }
    const style = this.leadStyle;
    const chords = this.chordsSnapshot();
    chords[i] = fitLeadFields({ ...c, inversion: inv }, style);
    // Festgenagelt bzw. „Aus“: Lage bleibt (die Bass-Wahl überschreibt keine von Hand gesetzte Lage); sonst mit den
    // Nachbarn als Fixpunkten neu angeordnet
    const next = c.customNotes?.length
      ? chords[i]!
      : style && !c.pinned
        ? revoiceSlotAt(chords, i, style, this.chordKeys)
        : rebassPinned(c, chords[i]!, style);
    this.commitChord(i, { ...next, pinned: true });
    return true;
  }

  /** Lage der Oberstimmen (Oktave) am Akkord id: nagelt fest (alte Darstellung: nur die Lage). */
  setOctave(id: string, octave: number): boolean {
    const i = this.indexOf(id);
    const c = this.chordAt(i);
    if (!c) return false;
    // Der Bass bleibt in seinem Register (nur der Mindestabstand verschiebt ihn, `keepBassRegister`).
    this.commitChord(i, this.legacyVoicing ? { ...c, octave } : { ...keepBassRegister(c, modelOnEdit(c, { ...c, octave }, this.leadStyle)), pinned: true });
    return true;
  }

  /**
   * Spitzenton (Halbtonabstand zum Grundton, 0–11; null = automatisch) am Akkord id: setzen nagelt fest und ordnet die
   * Oberstimmen so, dass der Ton oben liegt (mit Stil: beste Führung zu den Nachbarn; „Aus“: Lage möglichst wie
   * bisher). Automatisch entfernt nur die Vorgabe. false in der alten Darstellung bzw. unbekannt.
   */
  setTop(id: string, top: number | null): boolean {
    const i = this.indexOf(id);
    const c = this.legacyVoicing ? null : this.chordAt(i);
    if (!c) return false;
    if (top === null) {
      if (c.top === undefined) return true;
      const { top: _t, ...rest } = c;
      this.commitChord(i, rest);
      return true;
    }
    const chords = this.chordsSnapshot();
    const withTop: Chord = { ...c, top: ((Math.trunc(top) % 12) + 12) % 12 };
    chords[i] = withTop;
    const style = this.leadStyle;
    // Festgenagelt (z. B. Lage von Hand) bzw. „Aus“: Ton oben in der Lage nahe der bisherigen
    const arranged = style && !c.pinned ? revoiceSlotAt(chords, i, style, this.chordKeys) : arrangeTop(withTop, style);
    this.commitChord(i, { ...arranged, pinned: true });
    return true;
  }

  /** Festnageln lösen: Spitzenton automatisch, Lage frei, Umkehrung bleibt. false ohne Festnageln. */
  unpin(id: string): boolean {
    const i = this.indexOf(id);
    const c = this.chordAt(i);
    if (!c) return false;
    const next = unpinChord(c);
    if (next === c) return false;
    this.commitChord(i, next);
    return true;
  }

  /**
   * Folge nach dem Übernehmen des Bass-Vorschlags s: die freien Nachbarn gehen mit, damit die Basslinie stufenweise
   * klingt; mit „automatisch nachführen“ die ganze Folge unter denselben Vorgaben (sonst führte das Nachführen die
   * Nachbarn wieder frei). Vorschau und Übernehmen rechnen hiermit.
   */
  private acceptedBass(s: BassSuggestion, style: LeadStyle): ChordSlot[] | null {
    return applyBassSuggestionSlots(this.chordsSnapshot(), s, style, this.chordKeys, this.autoRevoice, this.melodyLimitsOf(this.items));
  }

  /** Übernimmt den Bass-Vorschlag am Akkord index (Umkehrung, festgenagelt, Nachbarn mitgeführt; ein Verlaufsschritt). */
  acceptBassSuggestion(index: number): boolean {
    const s = this.bassSuggestions.find((x) => x.index === index);
    const style = this.leadStyle;
    if (!s || !style) return false;
    const chords = this.acceptedBass(s, style);
    if (!chords) return false;
    // schon nachgeführt (unter den Vorgaben des Vorschlags) – das Nachführen des Verlaufsschritts entfällt
    this.commit({ items: this.items.map((it, i) => (sameChordAll(it.chord, chords[i]) ? it : { ...it, chord: chords[i] })) }, false, false);
    return true;
  }

  /** Lehnt den Bass-Vorschlag am Akkord index ab (gespeichert; ein Verlaufsschritt, Klang unverändert). */
  rejectBassSuggestion(index: number): boolean {
    const s = this.bassSuggestions.find((x) => x.index === index);
    if (!s) return false;
    this.commit({ rejectedBass: addRejected($state.snapshot(this.rejectedBass) as string[], s.key) });
    return true;
  }

  /**
   * Anhören eines Bass-Vorschlags: Vorgänger, Akkord, Nachfolger bisher bzw. mit dem Vorschlag, in der Taktlage der
   * Timeline (`previewWindow`: Vorlauf, Wiedergabe ab `start`); null ohne Vorschlag.
   */
  bassSuggestionPreview(index: number, which: "before" | "after"): PreviewItems | null {
    const s = this.bassSuggestions.find((x) => x.index === index);
    const style = this.leadStyle;
    if (!s || !style) return null;
    let items = $state.snapshot(this.items) as TimelineItem[];
    if (which === "after") {
      // wie beim Übernehmen (Vorschau = Ergebnis, auch mit „automatisch nachführen“)
      const led = this.acceptedBass(s, style);
      if (!led) return null;
      items = items.map((it, i) => (i >= index - 1 && i <= index + 1 ? { ...it, chord: led[i] } : it));
    }
    // in der Taktlage der Timeline (stummer Vorlauf)
    return previewWindow(items, this.meter, index - 1, Math.min(items.length - 1, index + 1));
  }

  /**
   * „Neu führen“, Berechnung: Bereich = Auswahl ab zwei Akkorden (N.C. zählen nicht), sonst die ganze Folge;
   * festgenagelte nur mit includePinned. null in der alten Darstellung (dort `revoice`), bei „Aus“ bzw. ohne Akkorde.
   */
  revoicePlan(includePinned = false): RevoicePlan | null {
    const style = this.leadStyle;
    if (!style || !this.items.length) return null;
    const before = this.chordsSnapshot();
    // Bereich = Auswahl ab zwei Akkorden (N.C. zählen nicht), sonst die ganze Folge
    const sel = this.selectionCount > 1 ? this.selectionRange : null;
    const r = sel && before.slice(sel.from, sel.to + 1).filter((c) => c).length > 1 ? sel : { from: 0, to: this.items.length - 1 };
    if (!before.some((c) => c)) return null;
    const after = revoiceSlots(before, style, includePinned, r.from, r.to + 1, this.chordKeys, this.melodyLimitsOf(this.items));
    const inRange = before.slice(r.from, r.to + 1).filter((c): c is Chord => !!c);
    return {
      style, from: r.from, to: r.to, includePinned,
      total: inRange.length,
      pinned: inRange.filter((c) => c.pinned).length,
      before, after,
      changed: after.some((c, i) => !sameChord(c, before[i])),
      metrics: compareRevoiceSlots(before, after, r.from, r.to, style, this.chordKeys),
    };
  }

  /** „Neu führen“, Übernehmen (ein Verlaufsschritt); false, wenn sich die Folge seit der Berechnung geändert hat. */
  applyRevoice(plan: RevoicePlan): boolean {
    if (this.legacyVoicing || plan.before.length !== this.items.length) return false;
    if (!this.items.every((it, i) => sameChordAll(it.chord, plan.before[i]))) return false;
    // Übernommen wird genau der Plan (Kennzahlen und „▶ Neu“), auch mit „automatisch nachführen“: ein zweites
    // Optimieren wäre wegen Gleichständen nicht stabil
    this.commit({ items: this.items.map((it, i) => (sameChordAll(it.chord, plan.after[i]) ? it : { ...it, chord: plan.after[i] })) }, false, false);
    return true;
  }

  /** Anhören bisher/neu: der Bereich des Plans mit den Akkorden bisher bzw. neu (Patterns wie in der Timeline). */
  revoicePreview(plan: RevoicePlan, which: "before" | "after"): PreviewItems {
    const chords = which === "after" ? plan.after : plan.before;
    const items = ($state.snapshot(this.items) as TimelineItem[]).map((it, i) => (
      i >= plan.from && i <= plan.to ? { ...it, chord: chords[i] } : it
    ));
    return previewWindow(items, this.meter, plan.from, plan.to);
  }

  /**
   * Umstellung eines alten Projekts: Umkehrungen auf Grund (Slash-Bässe bleiben), neue Darstellung, Stil aus dem alten
   * Schalter (schon beim Laden), neu führen – ein Verlaufsschritt; Rückgängig stellt den alten Stand mit Kennzeichen
   * her. false, wenn schon umgestellt bzw. während der Aufnahme.
   */
  migrateVoicing(): boolean {
    if (!this.legacyVoicing || this.keyLocked) return false;
    const chords = migrateSlots(this.chordsSnapshot(), leadStyleOf(this.voiceLeading), this.chordKeys, this.melodyLimitsOf(this.items));
    this.commit({ items: this.items.map((it, i) => ({ ...it, chord: chords[i] })), legacyVoicing: false });
    this.migrationPending = false;
    return true;
  }

  /** „Nein“ auf die Rückfrage: das Projekt bleibt in der alten Darstellung, bis zum nächsten Laden ohne Rückfrage. */
  declineMigration(): void {
    this.migrationPending = false;
  }

  /**
   * Neue Akkorde an Position index geführt (Vorgänger = letzter Akkord davor, N.C. übersprungen; next = Fixpunkt
   * danach, s. `leadInserted`).
   */
  private leadNew(chords: Chord[], index: number, next: Chord | null = null, key: Key | null = null): Chord[] {
    return leadInserted(this.chordBefore(index), chords, next, this.leadStyle, key ?? this.keyAtIndex(index - 1));
  }

  /** Letzter Akkord vor Position index (N.C. übersprungen) als Kopie; null ohne. */
  private chordBefore(index: number, items: readonly TimelineItem[] = this.items): Chord | null {
    const i = chordIndexAtOrBefore(items as TimelineItem[], index - 1);
    return i >= 0 ? ($state.snapshot(items[i].chord) as Chord) : null;
  }

  /**
   * Tonart der neuen Akkorde: die, in der sie geschrieben sind (wird beim Übernehmen als Wechsel gesetzt – nicht während
   * der Sperre), sonst null (Tonart an der Einfügestelle).
   */
  private insertedKey(key: Key | null | undefined): Key | null {
    return key && !this.keyLocked ? normalizeKey(key) : null;
  }

  /**
   * Tonarten einer gedachten Folge: die vorhandenen Akkorde wie in `chordKeys`, neue in key bzw. der Tonart an der
   * Einfügestelle.
   */
  private keysWith(at: number, added: number, removed = 0, key: Key | null = null): Key[] {
    const k = this.chordKeys;
    const here = key ?? this.keyAtIndex(at - 1);
    return [...k.slice(0, at), ...Array.from({ length: added }, () => here), ...k.slice(at + removed)];
  }

  /**
   * Akkorde einer Vorschau (Vorlagen, Generator, Reharmonisierung, Modulation) wie beim Übernehmen geführt (Vorschau =
   * Ergebnis). Die Stimmführung beginnt bei `from`; ohne Angabe wie beim „Anhängen“ am letzten Akkord der Timeline;
   * mit `null` bleibt der erste Akkord, wie er ist (Akkord aus der Timeline). Die letzten `fixedTail` Akkorde bleiben
   * unverändert (Folgeakkord aus der Timeline; neue Darstellung: Fixpunkt der Führung).
   */
  voicedPreview(chords: ChordSlot[], from?: Chord | null, fixedTail?: number): ChordSlot[];
  /**
   * Mit Einfügestelle sind die Längen Pflicht (je Akkord in chords): ohne sie rechnete die Vorschau mit Melodie und
   * „automatisch nachführen“ still ohne die Melodie.
   */
  voicedPreview(
    chords: ChordSlot[], from: Chord | null | undefined, fixedTail: number, place: PreviewPlace | undefined, beats: readonly number[],
  ): ChordSlot[];
  voicedPreview(
    chords: ChordSlot[], from?: Chord | null, fixedTail = 0, place?: PreviewPlace, beats?: readonly number[],
  ): ChordSlot[] {
    const snaps = chords.map((c) => $state.snapshot(c) as ChordSlot);
    // N.C. bleiben an ihrem Platz und werden übersprungen; steht vorn ein N.C. der Timeline (from = null), wird wie
    // beim Übernehmen vom letzten Akkord davor aus geführt.
    const ncLead = from === null && snaps[0] === null && place ? this.chordBefore(place.at) : null;
    // ohne from: geführt vom Akkord vor der Einfügestelle (ohne place: am Ende, wie beim Anhängen)
    const start = from === undefined ? this.chordBefore(place?.at ?? this.items.length) : from ? ($state.snapshot(from) as Chord) : ncLead;
    const split = Math.max(0, snaps.length - Math.max(0, fixedTail));
    const head = snaps.slice(0, split);
    const real = head.filter((c): c is Chord => !!c);
    const refill = (led: readonly Chord[]) => {
      let k = 0;
      return head.map((c) => (c ? led[k++] : null));
    };
    if (this.legacyVoicing) return this.leadingOn ? [...refill(voiceSequence(start, real)), ...snaps.slice(split)] : snaps;
    const style = this.leadStyle;
    // Mit „automatisch nachführen“ führt das Übernehmen die ganze Folge neu – die Vorschau rechnet ebenso.
    if (style && this.autoRevoice && (place || from === undefined)) {
      const at = Math.max(0, Math.min(place?.at ?? this.items.length, this.items.length));
      // mit from = null klingt vorn der Timeline-Akkord vor der Einfügestelle (Reharmonisierung, Modulation)
      const lead = from === null && at > 0 ? 1 : 0;
      const body = snaps.slice(lead, split).map((c) => c && toSplit(c));
      const all = this.chordsSnapshot();
      const removed = Math.max(0, place?.remove ?? 0);
      const whole = [...all.slice(0, at), ...body, ...all.slice(at + removed)];
      let ledWhole: ChordSlot[];
      const bodyBeats = beats?.slice(lead, split);
      if (this.melodyNoteCount && bodyBeats && bodyBeats.length === body.length) {
        // mit Melodie: die Folge samt Melodie wie nach dem Übernehmen (Noten nach Startzeit, Rest als N.C.-Plätze) und
        // unter ihr geführt wie das Nachführen
        const base = $state.snapshot(this.items) as TimelineItem[];
        let result = removed > 0
          ? replaceItems(base, at, at + removed - 1, body, [...bodyBeats], place?.fill ? { fill: true } : undefined)
          : insertItems(base, at, body, [...bodyBeats]);
        const key = this.insertedKey(place?.key);
        if (key) result = markInsertedKey(result, at, body.length, key, this.keyAtIndex(at - 1));
        const norm = normalizeChanges(result, this.key, this.meter);
        const ledResult = this.revoicedWhole(norm.items, itemKeys(norm.items, norm.startKey), style);
        // Füllung hinter den neuen Elementen (Noten hinter ihrem Ende) überspringen
        const fill = result.length - (base.length - removed) - body.length;
        ledWhole = whole.map((_, w) => ledResult[w < at + body.length ? w : w + fill]);
      } else {
        const keys = this.keysWith(at, body.length, removed, this.insertedKey(place?.key));
        ledWhole = revoiceSlots(whole, style, false, 0, whole.length, keys);
      }
      const led = ledWhole.slice(at - lead, at - lead + snaps.length);
      return led.map((c, k) => (snaps[k] ? (c ?? snaps[k]) : null));
    }
    const tail = snaps.slice(split).map((c) => c && toSplit(c));
    const at = place?.at ?? this.items.length;
    const key = this.insertedKey(place?.key) ?? this.keyAtIndex(at - 1);
    // Fixpunkt wie beim Übernehmen (`replaceRange`): der erste Akkord nach dem ersetzten Bereich – steht dort ein N.C.,
    // der Akkord danach.
    let next = tail.find((c) => c) ?? null;
    if (!next && tail.length && place) {
      const f = chordIndexAtOrAfter(this.items, place.at + (place.remove ?? 0));
      next = f >= 0 ? toSplit($state.snapshot(this.items[f].chord) as Chord) : null;
    }
    return [...refill(leadInserted(start, real, next, style, key)), ...tail];
  }

  /**
   * Melodie einer Vorschau (Vorschau = Ergebnis): die Melodie, die nach dem Übernehmen dort klänge, wo die Vorschau
   * spielt – Akkorde mit Längen beats wie bei `voicedPreview` (from = null: vorn der Timeline-Akkord vor der
   * Einfügestelle, die letzten fixedTail Akkorde aus der Timeline danach), relativ zum Anfang der Vorschau. Ohne
   * Einfügestelle bzw. ohne Melodie leer.
   */
  previewMelody(beats: readonly number[], from: Chord | null | undefined, fixedTail: number, place?: PreviewPlace): AbsNote[] {
    if (!place || !this.melodyNoteCount) return [];
    const lead = from === null && place.at > 0 ? 1 : 0;
    const added = beats.slice(lead, Math.max(lead, beats.length - Math.max(0, fixedTail))).map(clampBeats);
    const length = beats.reduce((s, b) => s + clampBeats(b), 0);
    return previewMelodyWindow($state.snapshot(this.items) as TimelineItem[], place.at, place.remove ?? 0, added, lead, length);
  }

  /**
   * Vorschau von `playChords` (Reharmonisierung, Modulations-Route) in der Taktlage der Timeline: items beginnen mit
   * dem ersten gespielten Element – dem Element vor der Einfügestelle (from === null, wie `previewMelody`) bzw. dem
   * ersten neuen –, meter ist dessen Taktart. Davor kommt der stumme Vorlauf aus der unveränderten Folge
   * (`leadInBefore`); ohne Einfügestelle unverändert.
   */
  previewAtPlace(items: TimelineItem[], meter: Meter, place: PreviewPlace | undefined, from: Chord | null | undefined): PreviewItems {
    if (!place) return { items, meter };
    const first = place.at - (from === null && place.at > 0 ? 1 : 0);
    const lead = leadInBefore($state.snapshot(this.items) as TimelineItem[], this.meter, first);
    if (!lead.items.length) return { items, meter };
    return { items: [...lead.items, ...items], meter: lead.meter, start: lead.start };
  }

  /**
   * Einfügestelle einer Vorschau für `insertMany` bzw. `insertRoute` (Vorschau = Ergebnis): beginnt die Auswahl (Route:
   * die Bezugsstelle) mit einem N.C., ersetzen die neuen Akkorde der Längen beats die zusammenhängenden N.C.-Plätze ab
   * dort (`at`, `remove`); sonst nach der Auswahl bzw. am Ende (Route: nach dem Bezug).
   */
  insertPlace(mode: InsertMode | "route", beats: readonly number[], key: Key | null = null): PreviewPlace {
    const range = this.selectionRange;
    const at = mode === "route" ? this.reference.index : mode === "afterSelection" ? (range?.from ?? -1) : -1;
    const run = at < 0 ? null : this.ncRun(at, beats.map(clampBeats));
    if (run) return { at: run.from, remove: run.to - run.from + 1, key, fill: true };
    if (mode === "route") return { at: this.reference.index + 1, key };
    if (mode === "afterSelection" && range) return { at: range.to + 1, key };
    return { at: mode === "replace" ? 0 : this.items.length, ...(mode === "replace" ? { remove: this.items.length } : {}), key };
  }

  /** Einfügestelle von „Hinzufügen“ (`addDraft`): nach dem Bezugsakkord, wenn ein Vorschlag gezeigt wird, sonst am Ende. */
  get draftIndex(): number {
    return this.suggestAnchor ? this.reference.index + 1 : this.items.length;
  }

  /**
   * Akkord, wie er an Position index eingefügt klänge (Vorschau = Ergebnis: Inspektor-Entwurf, Vorhören aus Palette,
   * Zirkel und Vorschlägen): vom Vorgänger geführt bzw. mit „automatisch nachführen“ in der ganzen Folge; „Aus“ nur die
   * neue Darstellung. Alte Darstellung: unverändert.
   */
  voicedAt(chord: Chord, index: number, fill = false): Chord {
    const snap = $state.snapshot(chord) as Chord;
    if (this.legacyVoicing) return snap;
    const at = Math.max(0, Math.min(index, this.items.length));
    const style = this.leadStyle;
    if (style && this.autoRevoice) {
      // die Folge wie nach dem Einfügen bzw. Füllen des N.C. (`fillNc`: Länge, Wechsel und Melodie bleiben), samt
      // Melodie geführt wie das Nachführen
      const base = $state.snapshot(this.items) as TimelineItem[];
      const fillNc = fill && base[at]?.chord === null;
      const items = fillNc ? updateChord(base, base[at].id, toSplit(snap)) : insertItem(base, at, toSplit(snap), this.defaultBeatsAt(at));
      return this.revoicedWhole(items, fillNc ? this.chordKeys : this.keysWith(at, 1), style)[at] ?? snap;
    }
    return this.leadNew([snap], at)[0];
  }

  /**
   * Inspektor-Entwurf, wie „Hinzufügen“ ihn einfügte (Anzeige, Klaviatur, Vorhören); steht am Bezug ein N.C., füllt
   * „Hinzufügen“ es (`insertAfterReference`).
   */
  readonly draftVoiced: Chord = $derived.by(() =>
    this.suggestAnchor && this.items[this.reference.index]?.chord === null
      ? this.voicedAt(this.draft, this.reference.index, true)
      : this.voicedAt(this.draft, this.draftIndex));

  get loopRange(): { start: number; end: number } {
    const len = this.length;
    const { start } = this.loop;
    const end = Math.min(this.loop.end, len);
    if (end > start) return { start, end };
    return { start: 0, end: len };
  }

  /** Abspielbereich: Loop-Bereich oder ohne Loop der ganze Song. */
  get playRange(): { start: number; end: number } {
    return this.loop.enabled ? this.loopRange : { start: 0, end: this.length };
  }

  pattern(id: string | undefined): Pattern | undefined {
    return id ? this.patterns.find((p) => p.id === id) : undefined;
  }

  get defaultPattern(): Pattern {
    return this.pattern(this.defaultPatternId) ?? this.patterns[0];
  }

  /**
   * Pattern, das der Editor bearbeitet: mit Auswahl das eigene des Akkords oder der Standard;
   * ohne Auswahl das zuletzt gewählte (viewPatternId) oder der Standard.
   */
  get editingPattern(): Pattern {
    const sel = this.patternItem;
    if (sel) return this.pattern(sel.patternId) ?? this.defaultPattern;
    return this.pattern(this.viewPatternId ?? undefined) ?? this.defaultPattern;
  }

  /** true, wenn das Pattern Standard ist oder von einem Akkord genutzt wird. */
  isPatternUsed(id: string): boolean {
    return id === this.defaultPatternId || this.items.some((i) => i.patternId === id);
  }

  get editingOverride(): boolean {
    return !!this.pattern(this.patternItem?.patternId);
  }

  /** Gewähltes Element, dessen Pattern der Editor bearbeitet; ein N.C. spielt keins (wie ohne Auswahl). */
  private get patternItem(): TimelineItem | null {
    const sel = this.selected;
    return sel?.chord ? sel : null;
  }

  /** Setzt den Projektnamen getrimmt und gekürzt; leere Eingaben behalten den alten Namen. */
  setName(value: string): void {
    const trimmed = value.trim().slice(0, MAX_PROJECT_NAME).trim();
    if (trimmed) this.name = trimmed;
  }

  setBpm(value: number): void {
    this.bpm = clampBpm(value, this.bpm);
  }

  /** Setzt den Loop-Bereich auf den ganzen Song zurück; Loopen bleibt aktiv. */
  clearLoop(): void {
    this.loop = { enabled: true, start: 0, end: 0 };
  }

  // Verlauf ----------------------------------------------------------------

  private snapshot(): Snapshot {
    return $state.snapshot({
      items: this.items, patterns: this.patterns, defaultPatternId: this.defaultPatternId, key: this.key, meter: this.meter,
      grips: this.grips, voiceLeading: this.voiceLeading, autoRevoice: this.autoRevoice, legacyVoicing: this.legacyVoicing,
      rejectedBass: this.rejectedBass, melodyAsTop: this.melodyAsTop,
    }) as Snapshot;
  }

  private apply(s: Snapshot): void {
    this.items = s.items;
    this.patterns = s.patterns;
    this.defaultPatternId = s.defaultPatternId;
    this.grips = s.grips;
    // Nur bei echter Änderung neu zuweisen: Abhängige (z. B. der Eingabe-Tracker) laufen sonst bei jedem Undo/Redo.
    if (!sameKey(s.key, this.key)) this.key = s.key;
    if (!metersEqual(s.meter, this.meter)) this.meter = s.meter;
    if (s.voiceLeading !== this.voiceLeading) this.voiceLeading = s.voiceLeading;
    if (s.autoRevoice !== this.autoRevoice) this.autoRevoice = s.autoRevoice;
    if (s.legacyVoicing !== this.legacyVoicing) this.legacyVoicing = s.legacyVoicing;
    if (!sameList(s.rejectedBass, this.rejectedBass)) this.rejectedBass = s.rejectedBass;
    if (s.melodyAsTop !== this.melodyAsTop) this.melodyAsTop = s.melodyAsTop;
    this.fixSelection();
  }

  private changes(next: Partial<Snapshot>): boolean {
    if (next.key && !sameKey(next.key, this.key)) return true;
    if (next.meter && !metersEqual(next.meter, this.meter)) return true;
    if (next.items && !sameItems(next.items, this.items)) return true;
    if (next.defaultPatternId !== undefined && next.defaultPatternId !== this.defaultPatternId) return true;
    if (next.grips && JSON.stringify(next.grips) !== JSON.stringify($state.snapshot(this.grips))) return true;
    if (next.voiceLeading !== undefined && next.voiceLeading !== this.voiceLeading) return true;
    if (next.autoRevoice !== undefined && next.autoRevoice !== this.autoRevoice) return true;
    if (next.legacyVoicing !== undefined && next.legacyVoicing !== this.legacyVoicing) return true;
    if (next.rejectedBass && !sameList(next.rejectedBass, this.rejectedBass)) return true;
    if (next.melodyAsTop !== undefined && next.melodyAsTop !== this.melodyAsTop) return true;
    return !!next.patterns && JSON.stringify(next.patterns) !== JSON.stringify($state.snapshot(this.patterns));
  }

  /**
   * Legt einen Verlaufsschritt an; Folge, Anfangstonart und Anfangstaktart werden dabei bereinigt (Aufräumregeln). Mit
   * „automatisch nachführen“ (neue Darstellung, Stil) werden die nicht festgenagelten Akkorde im selben Schritt neu
   * geführt, wenn sich die Akkorde geändert haben bzw. mit revoice (Stil, Schalter).
   */
  private commit(next: Partial<Snapshot>, revoice = false, auto = true): void {
    if (next.items || next.key || next.meter) {
      const changed = normalizeChanges(next.items ?? this.items, next.key ?? this.key, next.meter ?? this.meter);
      next = { ...next, items: changed.items, key: changed.startKey, meter: changed.startMeter };
    }
    if (auto) next = this.autoRevoiced(next, revoice);
    if (!this.changes(next)) return;
    this.history.push(this.snapshot());
    this.historyRevision++;
    if (next.items) this.items = next.items;
    if (next.patterns) this.patterns = next.patterns;
    if (next.defaultPatternId !== undefined) this.defaultPatternId = next.defaultPatternId;
    if (next.key) this.key = next.key;
    if (next.meter && !metersEqual(next.meter, this.meter)) this.meter = next.meter;
    if (next.grips) this.grips = next.grips;
    if (next.voiceLeading !== undefined) this.voiceLeading = next.voiceLeading;
    if (next.autoRevoice !== undefined) this.autoRevoice = next.autoRevoice;
    if (next.legacyVoicing !== undefined) this.legacyVoicing = next.legacyVoicing;
    if (next.rejectedBass) this.rejectedBass = next.rejectedBass;
    if (next.melodyAsTop !== undefined) this.melodyAsTop = next.melodyAsTop;
  }

  /** „automatisch nachführen“: die Folge des Schritts mit neu geführten, nicht festgenagelten Akkorden. */
  private autoRevoiced(next: Partial<Snapshot>, force: boolean): Partial<Snapshot> {
    const style = leadStyleOf(next.voiceLeading ?? this.voiceLeading);
    if ((next.legacyVoicing ?? this.legacyVoicing) || !style || !(next.autoRevoice ?? this.autoRevoice)) return next;
    const items = next.items ?? this.items;
    // Melodie-Änderungen lösen das Nachführen ebenfalls aus
    if (!force && (!next.items || (sameChords(items, this.items) && sameMelodies(items, this.items)))) return next;
    const chords = this.revoicedWhole(items, itemKeys(items, next.key ?? this.key), style, next.melodyAsTop ?? this.melodyAsTop);
    return { ...next, items: items.map((it, i) => (sameChordAll(it.chord, chords[i]) ? it : { ...it, chord: chords[i] })) };
  }

  /**
   * Die ganze Folge items geführt wie „automatisch nachführen“: nicht festgenagelte Akkorde neu, unter der Melodie der
   * Folge. Gemeinsam für das Nachführen und die Vorschauen (Vorschau = Ergebnis).
   */
  private revoicedWhole(items: readonly TimelineItem[], keys: ChordKeys, style: LeadStyle, asTop = this.melodyAsTop): ChordSlot[] {
    const slots = items.map((i) => $state.snapshot(i.chord) as ChordSlot);
    return revoiceSlots(slots, style, false, 0, slots.length, keys, this.melodyLimitsOf(items, asTop));
  }

  private fixSelection(): void {
    if (this.selectedId && !this.items.some((i) => i.id === this.selectedId)) this.selectedId = null;
    if (!this.selectedId || (this.selectionAnchor && !this.items.some((i) => i.id === this.selectionAnchor))) {
      this.selectionAnchor = this.selectedId;
    }
    if (this.suggestAnchor && !this.items.some((i) => i.id === this.suggestAnchor)) this.suggestAnchor = null;
  }

  checkpoint(): void {
    this.history.push(this.snapshot());
    this.historyRevision++;
  }

  /**
   * Nach Undo/Redo kann ein Bereich (zwischen zwei IDs) andere Akkorde umfassen als vorher; er wird daher auf den
   * aktiven Akkord zusammengefaltet. Gesperrt (false), solange `keyLocked` gilt (Aufnahme): ein Verlaufsschritt
   * kann die Tonart zurücksetzen. Rückgabe: true, wenn ein Schritt angewendet wurde.
   */
  undo(): boolean {
    if (this.keyLocked) return false;
    const prev = this.history.undo(this.snapshot());
    if (prev) this.apply(prev);
    if (prev) this.historyRevision++;
    this.fixSelection();
    this.selectionAnchor = this.selectedId;
    return !!prev;
  }

  redo(): boolean {
    if (this.keyLocked) return false;
    const next = this.history.redo(this.snapshot());
    if (next) this.apply(next);
    if (next) this.historyRevision++;
    this.fixSelection();
    this.selectionAnchor = this.selectedId;
    return !!next;
  }

  // Timeline ---------------------------------------------------------------

  /**
   * Fügt ein; false, wenn die Höchstzahl an Akkorden erreicht ist. Ohne Länge ein Takt der dort geltenden Taktart. Neue
   * Darstellung: vom Vorgänger aus geführt (Stil; bei „Aus“ bleibt die Lage). voiceLead=false = eingespielter Akkord
   * (MIDI-In): Lage wie gespielt, in der neuen Darstellung festgenagelt. Ohne Angabe gilt die Automatik des Projekts
   * (alte Darstellung: der alte Schalter, true erzwingt die alte Kette).
   */
  insertAt(index: number, chord: Chord, beats?: number, voiceLead?: boolean, played?: readonly number[]): boolean {
    if (this.items.length >= MAX_ITEMS) return false;
    const voiced = this.voicedOne(chord, index, voiceLead, played);
    const length = beats ?? this.defaultBeatsAt(index);
    const next = insertItem(this.items, index, voiced, length);
    this.commit({ items: next });
    this.selectedId = next[Math.max(0, Math.min(index, next.length - 1))].id;
    this.selectionAnchor = this.selectedId;
    this.suggestAnchor = null;
    return true;
  }

  /**
   * Ein neuer Akkord an Position index, wie `insertAt` ihn einfügt (Stimmführung vom letzten Akkord davor; N.C.
   * übersprungen). Alte Darstellung: exakt die alte Kette (`voiceLeadTo`).
   */
  private voicedOne(chord: Chord, index: number, voiceLead?: boolean, played?: readonly number[]): Chord {
    if (this.legacyVoicing) {
      const prev = this.chordBefore(index);
      return $state.snapshot((voiceLead ?? this.leadingOn) && prev ? voiceLeadTo(voiceChord(prev), chord) : chord) as Chord;
    }
    const snap = $state.snapshot(chord) as Chord;
    return voiceLead !== false ? this.leadNew([snap], index)[0] : playedToSplit(snap, played, this.leadStyle);
  }

  /**
   * Fügt ein N.C. ein („bewusst anlegen“): ohne Länge ein Takt der dort geltenden Taktart; wählt es. Ein
   * Verlaufsschritt; false bei der Höchstzahl an Elementen.
   */
  insertNc(index: number, beats?: number): boolean {
    if (this.items.length >= MAX_ITEMS) return false;
    const at = Math.max(0, Math.min(index, this.items.length));
    const next = insertItem(this.items, at, null, beats ?? this.defaultBeatsAt(at));
    this.commit({ items: next });
    this.select(next[at].id);
    return true;
  }

  /**
   * „Akkord entfernen, Melodie behalten“: der Akkord wird N.C. – Länge, Wechsel und Melodie bleiben, ein eigenes
   * Pattern entfällt. Ein Verlaufsschritt; false bei unbekanntem Element bzw. schon N.C.
   */
  clearChord(id: string): boolean {
    const item = this.items.find((i) => i.id === id);
    if (!item?.chord) return false;
    this.commit({ items: assignPattern(updateChord(this.items, id, null), id, undefined) });
    return true;
  }

  /**
   * Füllt das N.C. id mit einem Akkord (Palette, Vorschläge, MIDI-In „Übernehmen“): Länge, Wechsel und Melodie bleiben;
   * geführt vom letzten Akkord davor (voiceLead=false: eingespielt, klingt wie gespielt). Ein Verlaufsschritt, das
   * Element bleibt gewählt. false, wenn id kein N.C. ist.
   */
  fillNc(id: string, chord: Chord, voiceLead?: boolean, played?: readonly number[]): boolean {
    const i = this.indexOf(id);
    if (i < 0 || this.items[i].chord !== null) return false;
    this.commit({ items: updateChord(this.items, id, this.voicedOne(chord, i, voiceLead, played)) });
    this.select(id);
    return true;
  }

  /** Standardlänge eines an Position index eingefügten Akkords: ein Takt der dort (nach dem Vorgänger) geltenden Taktart. */
  defaultBeatsAt(index: number): number {
    const at = Math.max(0, Math.min(index, this.items.length));
    return barBeats(this.meterAtIndex(at - 1));
  }

  append(chord: Chord): boolean {
    return this.insertAt(this.items.length, chord);
  }

  /**
   * „Hinzufügen“ des Inspektor-Akkords (draft): wird gerade ein Vorschlag gezeigt (Anker gesetzt), nach dem
   * Bezugsakkord, sonst am Ende.
   */
  addDraft(): boolean {
    return this.suggestAnchor ? this.insertAfterReference(this.draft) : this.append(this.draft);
  }

  /**
   * Fügt nach dem Bezugsakkord ein (ohne Bezug am Ende) und wählt den neuen Akkord; ohne Länge ein Takt (s. insertAt).
   * Steht an der Bezugsstelle ein N.C., wird es ersetzt (`fillNc`).
   */
  insertAfterReference(chord: Chord, beats?: number, voiceLead?: boolean, played?: readonly number[]): boolean {
    const at = this.items[this.reference.index];
    if (at && at.chord === null) return this.fillNc(at.id, chord, voiceLead, played);
    return this.insertAt(this.reference.index + 1, chord, beats, voiceLead, played);
  }

  /**
   * Zusammenhängende N.C.-Plätze ab index, die neue Akkorde der Längen beats ersetzen: [index, last] mit dem letzten
   * Platz, der vor dem Ende der neuen Akkorde beginnt; null, wenn bei index kein N.C. steht.
   */
  private ncRun(index: number, beats: readonly number[]): { from: number; to: number } | null {
    if (this.items[index]?.chord !== null) return null;
    const end = ncRunEnd(this.items, index);
    const total = beats.reduce((s, b) => s + b, 0);
    const starts = startBeats(this.items.slice(index, end));
    let to = index;
    while (to + 1 < end && starts[to + 1 - index] < total) to++;
    return { from: index, to };
  }

  /**
   * Fügt mehrere Akkorde in einem Verlaufsschritt ein: am Ende, nach der Auswahl (ohne Auswahl am Ende) oder anstelle
   * der ganzen Timeline. false (ohne Änderung), wenn die Höchstzahl an Akkorden überschritten würde oder die Zahl der
   * Längen nicht passt. voiceLead=false übernimmt die Lagen unverändert (Aufnahme). key = Tonart, in der die Akkorde
   * geschrieben sind (Vorlagen, Generator: Tonart an der Bezugsstelle): gilt an der Einfügestelle eine andere, bekommt
   * der erste neue Akkord einen Wechsel (ggf. mit Rückkehr-Wechsel danach; „Timeline ersetzen“: Anfangstonart). Nicht
   * während der Sperre (`keyLocked`). meter = Taktart, in der die Längen gerechnet sind (Vorlagen, Generator: Taktart
   * an der Bezugsstelle; Aufnahme: Taktart am Anfügeort): ebenso ein Taktartwechsel am ersten neuen Akkord (er beginnt
   * einen Takt) und ein Rückkehr-Wechsel am Folgeakkord; „Timeline ersetzen“: Anfangstaktart. Überflüssige Wechsel
   * (gleiche Taktart auf einem Taktanfang) entfernen die Aufräumregeln.
   */
  insertMany(
    chords: Chord[], beats: number[], mode: InsertMode, voiceLead?: boolean, key: Key | null = null,
    meter: Meter | null = null, played?: readonly (readonly number[] | undefined)[],
  ): boolean {
    const r = this.insertedItems(chords, beats, mode, voiceLead, key, meter, played);
    if (!r) return false;
    this.commit({ items: r.items });
    this.selectedId = mode === "replace" ? null : r.items[r.index + chords.length - 1].id;
    this.selectionAnchor = this.selectedId;
    this.suggestAnchor = null;
    return true;
  }

  /**
   * Vorschau von Vorlagen und Generator je Einfügeart (Vorschau = Ergebnis): die Folge, wie `insertMany` sie übernähme
   * (dieselbe Rechnung, dazu Aufräumen und „automatisch nachführen“ wie im commit), als Ausschnitt mit dem Element
   * davor und danach (falls vorhanden; „Timeline ersetzen“: nur die neuen Akkorde) samt der Melodie, die dort klänge
   * (`previewSlice`). null, wenn das Einfügen nicht ginge.
   */
  insertPreview(chords: Chord[], beats: number[], mode: InsertMode, key: Key | null = null, meter: Meter | null = null): PreviewItems | null {
    const r = this.insertedItems(chords, beats, mode, undefined, key, meter);
    if (!r) return null;
    const norm = normalizeChanges(r.items, this.key, this.meter);
    const led = this.autoRevoiced({ items: norm.items, key: norm.startKey, meter: norm.startMeter }, false).items ?? norm.items;
    const last = r.index + chords.length - 1;
    const from = mode === "replace" ? 0 : Math.max(0, r.index - 1);
    const to = mode === "replace" ? last : Math.min(led.length - 1, last + 1);
    return previewWindow(led, norm.startMeter, from, to);
  }

  /**
   * Folge nach `insertMany`, noch ohne commit (gemeinsam mit `insertPreview`): Elemente und Einfügestelle der neuen
   * Akkorde; null, wo `insertMany` false gibt.
   */
  private insertedItems(
    chords: Chord[], beats: number[], mode: InsertMode, voiceLead?: boolean, key: Key | null = null,
    meter: Meter | null = null, played?: readonly (readonly number[] | undefined)[],
  ): { items: TimelineItem[]; index: number } | null {
    if (!chords.length || beats.length !== chords.length) return null;
    const base = mode === "replace" ? [] : this.items;
    const range = this.selectionRange;
    // Auswahl beginnt mit einem N.C.: die zusammenhängenden N.C.-Plätze ab dort werden ersetzt.
    const run = mode === "afterSelection" && range ? this.ncRun(range.from, beats.map(clampBeats)) : null;
    if (base.length + chords.length - (run ? run.to - run.from + 1 : 0) > MAX_ITEMS) return null;
    const selIndex = range?.to ?? -1;
    const index = run ? run.from : mode === "afterSelection" && selIndex >= 0 ? selIndex + 1 : base.length;
    const snaps = chords.map((c) => $state.snapshot(c) as Chord);
    const start = this.chordBefore(index, base);
    let voiced: Chord[];
    if (this.legacyVoicing) voiced = (voiceLead ?? this.leadingOn) ? voiceSequence(start, snaps) : snaps;
    else {
      const at = index > 0 ? keyAt(base, this.key, index - 1) : this.key;
      voiced = voiceLead !== false
        ? leadInserted(start, snaps, null, this.leadStyle, this.insertedKey(key) ?? at)
        : snaps.map((c, k) => playedToSplit(c, played?.[k], this.leadStyle));
    }
    let next = run ? replaceItems(base, run.from, run.to, voiced, beats, { fill: true }) : insertItems(base, index, voiced, beats);
    // „Timeline ersetzen“ behält die Melodie (Noten nach Startzeit, Rest als N.C.) – es geht keine Note verloren
    if (mode === "replace") next = carryMelody(next, absoluteNotes(this.items), this.length);
    if (next.length > MAX_ITEMS) return null;
    // In key geschriebene Akkorde (Vorlagen, Generator): Wechsel, wo die Einfügestelle anders gilt.
    if (key && !this.keyLocked) {
      const before = index > 0 ? keyAt(base, this.key, index - 1) : this.key;
      next = markInsertedKey(next, index, chords.length, normalizeKey(key), before);
    }
    // Längen in meter gerechnet: Taktartwechsel, damit die Takte der Vorlage Takte bleiben.
    if (meter && !this.keyLocked) {
      const before = index > 0 ? meterAt(base, this.meter, index - 1) : this.meter;
      next = markInsertedChange(next, "meter", index, chords.length, normalizeMeter(meter), before);
    }
    return { items: next, index };
  }

  /**
   * Stimmführung neuer Akkorde ab dem Akkord vor Position index; next = Fixpunkt danach (nur neue Darstellung, s.
   * `leadInserted`). Alte Darstellung: alte Kette (`voiceSequence`).
   */
  private voiced(chords: Chord[], index: number, next: Chord | null = null, key: Key | null = null): Chord[] {
    const snaps = chords.map((c) => $state.snapshot(c) as Chord);
    if (!this.legacyVoicing) return this.leadNew(snaps, index, next, this.insertedKey(key));
    const start = this.chordBefore(index);
    return this.leadingOn ? voiceSequence(start, snaps) : snaps;
  }

  /** Wie `voiced`, mit N.C. (null) in der Folge: sie bleiben, geführt werden nur die Akkorde. */
  private voicedSlots(chords: ChordSlot[], index: number, next: Chord | null = null): ChordSlot[] {
    const real = chords.filter((c): c is Chord => !!c);
    const led = real.length ? this.voiced(real, index, next) : [];
    let k = 0;
    return chords.map((c) => (c ? led[k++] : null));
  }

  /** Wählt den Bereich [from, to] (Indizes). */
  private selectIndices(from: number, to: number): void {
    this.selectionAnchor = this.items[from]?.id ?? null;
    this.selectedId = this.items[to]?.id ?? null;
    this.suggestAnchor = null;
  }

  /**
   * Ersetzt den Bereich [from, to] durch neue Akkorde (Reharmonisierung; null = N.C., bleibt N.C.) in einem
   * Verlaufsschritt und wählt danach den neuen Bereich. Die Melodie des Bereichs geht nach Startzeit auf die neuen
   * Elemente über, Noten hinter ihrem Ende bekommen N.C.-Plätze. Fixpunkt der Führung ist der nächste Akkord danach
   * (N.C. übersprungen). false (ohne Änderung) bei ungültigem Bereich, unpassenden Längen oder über 512 Elementen.
   */
  replaceRange(from: number, to: number, chords: ChordSlot[], beats: number[]): boolean {
    if (from < 0 || to < from || to >= this.items.length || !chords.length || beats.length !== chords.length) return false;
    const f = chordIndexAtOrAfter(this.items, to + 1);
    const follow = f >= 0 ? ($state.snapshot(this.items[f].chord) as Chord) : null;
    const next = replaceItems(this.items, from, to, this.voicedSlots(chords, from, follow), beats);
    if (next.length > MAX_ITEMS) return false;
    this.commit({ items: next });
    this.selectIndices(from, from + chords.length - 1);
    return true;
  }

  /** Löscht den gewählten Bereich samt Melodie in einem Verlaufsschritt. */
  removeRange(): void {
    const r = this.selectionRange;
    if (!r) return;
    this.commit({ items: replaceItems(this.items, r.from, r.to, [], [], { melody: "drop" }) });
    this.selectedId = null;
    this.selectionAnchor = null;
  }

  /**
   * Fügt Akkorde nach dem Bezugsakkord ein (Modulations-Route) – ein Verlaufsschritt. Mit key bekommt der erste
   * Routen-Akkord den Wechsel in diese Tonart; folgt danach ein Akkord ohne eigenen Wechsel, bekommt er einen
   * Wechsel zurück in die bisherige Tonart (die Deutung der vorhandenen Akkorde bleibt). Die Anfangstonart ändert
   * sich nur, wenn die Route am Anfang steht. Danach ist der letzte eingefügte Akkord (die neue Tonika) gewählt.
   * false (ohne Änderung) über 512 Akkorden bzw. mit key während der Sperre.
   */
  insertRoute(chords: Chord[], beats: number[], key: Key | null): boolean {
    if (key && this.keyLocked) return false;
    if (!chords.length || beats.length !== chords.length || this.items.length + chords.length > MAX_ITEMS) return false;
    // Bezugsstelle ist ein N.C.: die Route ersetzt die zusammenhängenden N.C.-Plätze ab dort.
    const run = this.ncRun(this.reference.index, beats.map(clampBeats));
    const index = run ? run.from : this.reference.index + 1;
    const before = this.keyAtIndex(index - 1);
    const voiced = this.voiced(chords, index, null, key);
    let next = run ? replaceItems(this.items, run.from, run.to, voiced, beats, { fill: true }) : insertItems(this.items, index, voiced, beats);
    if (next.length > MAX_ITEMS) return false;
    if (key) next = markInsertedKey(next, index, chords.length, normalizeKey(key), before);
    this.commit({ items: next });
    const last = index + chords.length - 1;
    this.selectIndices(last, last);
    return true;
  }

  /**
   * Verschiebt einen Einzelakkord, ohne die übrigen umzudeuten (Tonart- und Taktartwechsel: `moveItemChanged`). Ein gewählter Bereich wird auf den gezogenen Akkord zusammengefaltet, da er sonst
   * (zwischen den IDs seiner Enden) fremde Akkorde umfassen könnte.
   */
  move(id: string, toIndex: number): void {
    if (!this.items.some((i) => i.id === id)) return;
    const changed = moveItemChanged(this.items, this.key, this.meter, id, toIndex);
    this.commit({ items: changed.items, key: changed.startKey, meter: changed.startMeter });
    if (this.selectionCount > 1) this.select(id);
  }

  remove(id: string): void {
    this.commit({ items: removeItem(this.items, id) });
    if (this.selectedId === id) this.selectedId = null;
    this.fixSelection();
  }

  /** Ändert die Länge; mit checkpoint wird vor einer echten Änderung ein Verlaufsschritt angelegt. */
  resize(id: string, beats: number, checkpoint = false): boolean {
    const next = resizeItem(this.items, id, beats);
    if (next === this.items) return false;
    if (checkpoint) this.checkpoint();
    this.items = next;
    return true;
  }

  /**
   * Inspektor: ändert den gewählten Akkord (Verlaufsschritt) bzw. den Entwurf. Neue Darstellung: Umkehrung, Slash-Bass
   * oder Lage geändert → festgenagelt; bei geändertem Bass werden die Oberstimmen mit den Nachbarn als Fixpunkten neu
   * angeordnet (Stil). Voicing-, Qualitäts- und Optionswahl ändern das Festnageln nicht.
   */
  setCurrent(chord: Chord): void {
    const snap = $state.snapshot(chord) as Chord;
    const sel = this.selected;
    // Ein gewähltes N.C. hat keine Akkord-Bedienung (ersetzen über Palette/Vorschläge, `fillNc`).
    if (sel && !sel.chord) return;
    if (!sel || !sel.chord) {
      // Entwurf (neue Darstellung): verglichen mit dem, wie er klingt (`draftVoiced`) – Umkehrung oder Lage gewählt
      // nagelt ihn fest (beim Einfügen bleibt er dann so), der Bass bleibt beim Lagewechsel in seinem Register.
      if (this.legacyVoicing) this.draft = snap;
      else {
        const before = $state.snapshot(this.draftVoiced) as Chord;
        this.draft = keepBassRegister(before, fitLeadFields(modelOnEdit(before, pinOnEdit(before, snap), this.leadStyle), this.leadStyle));
      }
      return;
    }
    if (this.legacyVoicing) {
      this.commit({ items: updateChord(this.items, sel.id, snap) });
      return;
    }
    const before = $state.snapshot(sel.chord) as Chord;
    const style = this.leadStyle;
    // eingespielt: Akkordart, Voicing, Lage oder Spitzenton gewählt → ab hier das Modell
    let next = fitLeadFields(modelOnEdit(before, pinOnEdit(before, snap), style), style);
    const bassChanged = snap.inversion !== before.inversion || (snap.bass ?? "") !== (before.bass ?? "");
    if (bassChanged && !next.customNotes?.length && snap.octave === before.octave) {
      // nicht festgenagelt (mit Stil): mit den Nachbarn neu angeordnet; festgenagelt bzw. „Aus“: Lage bleibt
      if (style && !before.pinned) {
        const i = this.indexOf(sel.id);
        const chords = this.chordsSnapshot();
        chords[i] = next;
        next = revoiceSlotAt(chords, i, style, this.chordKeys);
      } else {
        next = rebassPinned(before, next, style);
      }
    } else {
      next = keepBassRegister(before, next);
    }
    this.commit({ items: updateChord(this.items, sel.id, next) });
  }

  /**
   * „Neu führen“ ohne Vergleich: alte Darstellung mit der alten Kette ab dem ersten Akkord; neue Darstellung: Auswahl
   * bzw. ganze Folge ohne festgenagelte Akkorde (`revoicePlan` + `applyRevoice`).
   */
  revoice(): void {
    if (this.legacyVoicing) {
      this.commit({ items: revoiceAll($state.snapshot(this.items) as TimelineItem[]) });
      return;
    }
    const plan = this.revoicePlan(false);
    if (plan) this.applyRevoice(plan);
  }

  select(id: string | null): void {
    this.selectedId = id;
    this.selectionAnchor = id;
    this.suggestAnchor = null;
  }

  /** Erweitert den Auswahlbereich vom Anker bis zum Akkord id (Umschalt+Klick). */
  extendSelection(id: string): void {
    if (!this.items.some((i) => i.id === id)) return;
    this.selectionAnchor = this.selectionAnchor ?? this.selectedId ?? id;
    this.selectedId = id;
    this.suggestAnchor = null;
  }

  /** Verschiebt das aktive Ende des Bereichs um delta Akkorde (Umschalt+Pfeil). */
  extendSelectionBy(delta: number): void {
    const i = this.items.findIndex((x) => x.id === this.selectedId);
    if (i < 0) return;
    const j = Math.max(0, Math.min(this.items.length - 1, i + delta));
    this.extendSelection(this.items[j].id);
  }

  /** Zeigt einen Vorschlag im Inspektor, ohne den Bezug der Vorschläge zu verlieren. */
  showSuggestion(chord: Chord): void {
    const ref = this.reference;
    this.selectedId = null;
    this.suggestAnchor = ref.index >= 0 ? this.items[ref.index].id : null;
    this.draft = $state.snapshot(chord) as Chord;
    this.selectionAnchor = null;
  }

  // Tonart und Tonartwechsel ----------------------------------------------

  /**
   * Tonartwahl (Kopfleiste, Quintenzirkel, Controller): ändert die Tonart des Abschnitts an der Bezugsstelle – im
   * ersten Abschnitt die Anfangstonart, sonst den Wechsel am Abschnittsanfang; nur neu deuten, Schreibweise ohne
   * Doppelvorzeichen (D♯-Dur → E♭-Dur). Ein Verlaufsschritt; gleicht der Abschnitt danach dem vorigen, entfällt der
   * Wechsel.
   */
  setSectionKey(key: Key): void {
    if (this.keyLocked) return;
    const index = this.reference.index;
    const section = keySections(this.items, this.key).find((s) => index >= s.start && index < s.end);
    const keyed = setKeyAt(this.items, this.key, section?.start ?? 0, normalizeKey(key));
    this.commit({ items: keyed.items, key: keyed.startKey });
  }

  /**
   * „Tonart ab hier …“ am Akkord (Index oder ID): neu deuten setzt nur den Wechsel (am ersten Akkord: Anfangstonart),
   * transponieren verschiebt zusätzlich den Abschnitt ab dem Akkord bis vor den nächsten Wechsel (Stufen bleiben).
   * Ein Verlaufsschritt. false bei unbekanntem Akkord bzw. während der Sperre.
   */
  setKeyChange(target: number | string, key: Key, mode: KeyChangeMode): boolean {
    if (this.keyLocked) return false;
    const index = typeof target === "number" ? target : this.items.findIndex((i) => i.id === target);
    if (index < 0 || index >= this.items.length) return false;
    const keyed =
      mode === "transpose"
        ? transposeSection($state.snapshot(this.items) as TimelineItem[], this.key, index, key)
        : setKeyAt(this.items, this.key, index, normalizeKey(key));
    this.commit({ items: keyed.items, key: keyed.startKey });
    return true;
  }

  /** Entfernt den Wechsel am Akkord (der Abschnitt gehört danach zum vorigen); false ohne Wechsel bzw. gesperrt. */
  removeKeyChange(id: string): boolean {
    if (this.keyLocked) return false;
    const item = this.items.find((i) => i.id === id);
    if (!item?.key) return false;
    this.commit({ items: setItemKey(this.items, id, undefined) });
    return true;
  }

  /**
   * Transponiert die Auswahl (bzw. den gewählten Bereich) um semis Halbtöne (kürzester Weg, ±6); Wechsel in der
   * Auswahl werden mittransponiert. Ein Verlaufsschritt; die Auswahl bleibt. false ohne Auswahl bzw. gesperrt.
   */
  transposeSelection(semis: number): boolean {
    if (this.keyLocked) return false;
    const r = this.selectionRange;
    if (!r) return false;
    const keyed = transposeItems($state.snapshot(this.items) as TimelineItem[], this.key, r.from, r.to, semis);
    this.commit({ items: keyed.items, key: keyed.startKey });
    return true;
  }

  // Taktart und Taktartwechsel ------------------------------------

  /**
   * Taktartwahl (Kopfleiste): ändert die Taktart des Abschnitts an der Bezugsstelle – im ersten Abschnitt die
   * Anfangstaktart, sonst den Wechsel am Abschnittsanfang. Ein Verlaufsschritt; gleicht der Abschnitt danach dem
   * vorigen, entfällt der Wechsel, sofern sein Akkord ohnehin auf einem Taktanfang liegt. false während der Sperre.
   */
  setSectionMeter(meter: Meter): boolean {
    if (this.keyLocked) return false;
    const index = this.reference.index;
    const section = meterSections(this.items, this.meter).find((s) => index >= s.start && index < s.end);
    const metered = setMeterAt(this.items, this.meter, section?.start ?? 0, meter);
    this.commit({ items: metered.items, meter: metered.startMeter });
    return true;
  }

  /**
   * „Taktart ab hier …“ am Akkord (Index oder ID): setzt den Wechsel (am ersten Akkord: Anfangstaktart); mit ihm
   * beginnt ein neuer Takt. Ein Verlaufsschritt. false bei unbekanntem Akkord bzw. während der Sperre.
   */
  setMeterChange(target: number | string, meter: Meter): boolean {
    if (this.keyLocked) return false;
    const index = typeof target === "number" ? target : this.items.findIndex((i) => i.id === target);
    if (index < 0 || index >= this.items.length) return false;
    const metered = setMeterAt(this.items, this.meter, index, meter);
    this.commit({ items: metered.items, meter: metered.startMeter });
    return true;
  }

  /**
   * Tonart- und Taktartwechsel am Akkord zusammen in einem Verlaufsschritt (Fähnchen-Fenster): erst die Tonart wie
   * `setKeyChange` (neu deuten bzw. transponieren), dann die Taktart wie `setMeterChange`. false ohne Angabe, ohne
   * Akkord bzw. gesperrt.
   */
  setChangesAt(target: number | string, changes: { key?: { key: Key; mode: KeyChangeMode }; meter?: Meter }): boolean {
    if (this.keyLocked || (!changes.key && !changes.meter)) return false;
    const index = typeof target === "number" ? target : this.items.findIndex((i) => i.id === target);
    if (index < 0 || index >= this.items.length) return false;
    let items = $state.snapshot(this.items) as TimelineItem[];
    let key = $state.snapshot(this.key) as Key;
    let meter = $state.snapshot(this.meter) as Meter;
    if (changes.key) {
      const keyed = changes.key.mode === "transpose"
        ? transposeSection(items, key, index, changes.key.key)
        : setKeyAt(items, key, index, normalizeKey(changes.key.key));
      items = keyed.items;
      key = keyed.startKey;
    }
    if (changes.meter) {
      const metered = setMeterAt(items, meter, index, changes.meter);
      items = metered.items;
      meter = metered.startMeter;
    }
    this.commit({ items, key, meter });
    return true;
  }

  /** Entfernt den Taktartwechsel am Akkord (der Abschnitt gehört danach zum vorigen); false ohne Wechsel bzw. gesperrt. */
  removeMeterChange(id: string): boolean {
    if (this.keyLocked) return false;
    const item = this.items.find((i) => i.id === id);
    if (!item?.meter) return false;
    this.commit({ items: setItemMeter(this.items, id, undefined) });
    return true;
  }

  // Melodie --------------------------------------------------

  /** Klingende Melodie der Folge (absolut, einstimmig; Anzeige, Wiedergabe, Export). */
  readonly melody: AbsNote[] = $derived(soundingMelody(this.items));

  /**
   * Reibungen der Melodie: je klingender Note (Index wie `melody`) und je Element die Noten, die sich mit dem
   * klingenden Akkord reiben – Markierung in der Melodiespur, Hinweis „≈“ am Akkord.
   */
  readonly melodyFrictions: MelodyFrictions = $derived(computeFrictions(this.items, this.meter, this.key));

  /** Anzahl der Melodienoten (Grenze MAX_NOTES). */
  get melodyNoteCount(): number {
    return noteCount(this.items);
  }

  /**
   * Melodie des Zeitraums [start, end) ersetzen (Aufnahme): was dort beginnt, entfällt, eine davor beginnende Note
   * endet am Zeitraumanfang, die neuen Noten (aufs Raster, einstimmig, im Zeitraum) kommen dazu; hinter dem Ende der
   * Folge entstehen N.C.-Plätze je Takt. Ein Verlaufsschritt (auch während der Sperre – die Aufnahme selbst). false
   * über MAX_NOTES Noten bzw. MAX_ITEMS Elementen.
   */
  replaceMelody(start: number, end: number, notes: readonly AbsNote[]): boolean {
    const next = replaceMelodyRange($state.snapshot(this.items) as TimelineItem[], this.meter, start, end, notes);
    if (!next || next.length > MAX_ITEMS) return false;
    this.commit({ items: next });
    return true;
  }

  /**
   * Schritt-Eingabe: setzt bei start eine Note der Länge beats (note = null: Pause) und überschreibt – was im Zeitraum
   * beginnt, entfällt, eine davor beginnende wird gekürzt; nichts verschiebt sich. Hinter dem Ende der Folge entstehen
   * N.C.-Plätze. Ein Verlaufsschritt je Note bzw. Pause. false über den Grenzen.
   */
  writeStep(start: number, beats: number, note: { pitch: number; velocity: number } | null): boolean {
    return this.replaceMelody(start, start + beats, note ? [{ start, beats, ...note }] : []);
  }

  /**
   * Note setzen (Doppelklick in der Spur): überschreibt wie die Schritt-Eingabe, reicht aber höchstens bis zum Ende der
   * Folge und legt keine N.C.-Plätze an. Ein Verlaufsschritt; false hinter dem Ende der Folge bzw. über den Grenzen.
   */
  addNote(note: AbsNote): boolean {
    const len = this.length;
    if (!(note.start >= 0 && note.start < len)) return false;
    const end = Math.min(note.start + note.beats, len);
    const next = replaceMelodyRange($state.snapshot(this.items) as TimelineItem[], this.meter, note.start, end, [{ ...note, beats: end - note.start }]);
    if (!next) return false;
    this.commit({ items: next });
    return true;
  }

  /**
   * Note bearbeiten: Tonhöhe, Länge, Lage der Note, die bei start beginnt – keine andere Note ändert sich
   * (`changedNote`: Länge und Lage stoppen an den Nachbarn und am Ende der Folge), keine N.C.-Plätze. Ein
   * Verlaufsschritt; record = false ohne eigenen Schritt (weitere Schritte einer Tastenfolge an derselben Note fallen
   * in den Schritt der ersten Änderung, wie bei den Pattern-Reglern). Ergebnis: die geänderte Note (klingend, wie in
   * `melody`) bzw. null ohne Note bei start bzw. ohne Änderung.
   */
  editNote(start: number, change: NoteChange, record = true): AbsNote | null {
    const r = editMelodyNote($state.snapshot(this.items) as TimelineItem[], start, change);
    if (!r?.note) return null;
    if (record) this.commit({ items: r.items });
    else {
      // Ohne eigenen Schritt: ein Wiederholen stellte einen überholten Stand her. Mit „automatisch nachführen“ wie ein
      // Schritt unter der neuen Melodie geführt (der Verlauf bleibt unverändert).
      this.history.clearFuture();
      this.items = this.autoRevoiced({ items: r.items }, false).items ?? r.items;
    }
    return this.melody.find((n) => Math.abs(n.start - r.note!.start) < 1e-9) ?? r.note;
  }

  /** Note löschen (die bei start beginnt); ein Verlaufsschritt. false ohne Note. */
  removeNote(start: number): boolean {
    const r = editMelodyNote($state.snapshot(this.items) as TimelineItem[], start, null);
    if (!r) return false;
    this.commit({ items: r.items });
    return true;
  }

  /** „Melodie als Spitzenton“ (Verlaufsschritt; mit „automatisch nachführen“ im selben Schritt geführt). */
  setMelodyAsTop(on: boolean): void {
    if (on === this.melodyAsTop) return;
    this.commit({ melodyAsTop: on }, true);
  }

  /** Melodie über den Akkorden für die Stimmführung; ohne Melodie keine Vorgaben. */
  private melodyLimitsOf(items: readonly TimelineItem[], asTop = this.melodyAsTop) {
    return items.some((i) => i.melody?.length) ? melodyLimits($state.snapshot(items) as TimelineItem[], asTop) : undefined;
  }

  // Harmonisieren -------------------------------------------------------------------------

  /** Abgelehnte Tonart-Hinweise (Bereich und Melodie; nicht gespeichert, nicht im Verlauf). */
  private keyHintsDismissed = $state<string[]>([]);

  /** Bereich: die Auswahl (Akkorde und/oder N.C.), sonst die Strecke, über der die Melodie klingt; null ohne beides. */
  get harmonizeRange(): { from: number; to: number } | null {
    return this.selectionRange ?? melodySpan(this.items);
  }

  /**
   * Eine Variante für den Bereich (Vorschau = Ergebnis): die ganze Folge nach dem Ersetzen samt Stimmführung unter der
   * Melodie. `base` merkt den Stand, auf dem gerechnet wurde (Übernehmen lehnt veraltete Pläne ab).
   */
  harmonizePlan(opts: Omit<HarmonizeOptions, "style" | "melodyAsTop" | "memo">): HarmonizePlan | null {
    return this.planOn($state.snapshot(this.items) as TimelineItem[], opts);
  }

  /** Zwischenspeicher der Suche (nicht reaktiv, nicht gespeichert). */
  readonly #harmonizeMemo = new HarmonizeMemo();

  /** Gerechnete Suchen der Harmonisierung (Tests: Zwischenspeicher, Reaktivität des Reiters). */
  get harmonizeSearches(): number {
    return this.#harmonizeMemo.searches;
  }

  private planOn(
    items: TimelineItem[], opts: Omit<HarmonizeOptions, "style" | "melodyAsTop" | "memo">, base = this.items,
    r = this.harmonizeRange,
  ): HarmonizePlan | null {
    if (!r || this.legacyVoicing) return null;
    const res = harmonizeWithin(items, this.meter, this.key, r.from, r.to, {
      ...opts, style: this.leadStyle, melodyAsTop: this.melodyAsTop, memo: this.#harmonizeMemo,
    }, MAX_ITEMS);
    return res && { ...res, items: this.ledLikeAuto(res.items), base };
  }

  /**
   * Die fünf Varianten des Reiters „Melodie“ in seiner Reihenfolge: ohne Würfe unterscheidet sich jede Stufe von den
   * vorigen (Abstand). Eine gewürfelte Stufe (seeds) meidet zusätzlich ihre erste Lösung und die angezeigten Ergebnisse
   * der anderen Stufen – die anderen bleiben, wie sie sind. Ein Durchlauf liest die Folge einmal; die Suche ist
   * zwischengespeichert (`HarmonizeMemo`). Dieselbe Rechnung wie `harmonizeSteps` am Stück.
   */
  harmonizeVariants(
    rhythm: HarmonyRhythm, keepPinned: boolean, seeds: Partial<Record<HarmonyVariant, number>> = {},
  ): { variant: HarmonyVariant; plan: HarmonizePlan | null }[] {
    const steps = this.harmonizeSteps(rhythm, keepPinned, seeds);
    while (steps.step());
    return steps.plans;
  }

  /**
   * `harmonizeVariants` schrittweise: zuerst je Stufe die Lösung mit Abstand zu den vorigen (fünf Schritte), danach je
   * gewürfelter Stufe ihr Wurf (ein Schritt je Wurf). Folge, Bereich und Stand (`base`) werden am Anfang festgehalten;
   * ändert sich die Folge zwischen zwei Schritten, brechen die Schritte ab (`stale`).
   */
  harmonizeSteps(rhythm: HarmonyRhythm, keepPinned: boolean, seeds: Partial<Record<HarmonyVariant, number>> = {}): HarmonizeSteps {
    const range = this.harmonizeRange;
    const queue: (() => void)[] = [];
    const final = new Map<HarmonyVariant, HarmonizePlan | null>();
    let stale = false;
    if (range && !this.legacyVoicing) {
      const items = $state.snapshot(this.items) as TimelineItem[];
      const base = this.items;
      const firsts = new Map<HarmonyVariant, HarmonizePlan | null>();
      const shown = new Map<HarmonyVariant, HarmonizePlan | null>();
      const done: HarmonizedChord[][] = [];
      const plan = (opts: Omit<HarmonizeOptions, "style" | "melodyAsTop" | "memo">) => this.planOn(items, opts, base, range);
      for (const variant of HARMONY_VARIANTS) {
        queue.push(() => {
          const p = plan({ variant, rhythm, keepPinned, avoid: [...done] });
          firsts.set(variant, p);
          shown.set(variant, p);
          if (p) done.push(p.chords);
          if (!seeds[variant]) final.set(variant, p);
        });
      }
      for (const variant of HARMONY_VARIANTS) {
        const seed = seeds[variant] ?? 0;
        if (!seed) continue;
        queue.push(() => {
          const avoid = HARMONY_VARIANTS.map((v) => (v === variant ? firsts.get(v) : shown.get(v))?.chords)
            .filter((c): c is HarmonizedChord[] => !!c);
          const p = plan({ variant, rhythm, keepPinned, avoid, seed });
          shown.set(variant, p);
          final.set(variant, p);
        });
      }
      queue.reverse();
      const project = this;
      return {
        step() {
          if (stale || !queue.length) return false;
          if (project.items !== base) {
            stale = true;
            queue.length = 0;
            return false;
          }
          queue.pop()!();
          return queue.length > 0;
        },
        get done() {
          return !stale && !queue.length;
        },
        get stale() {
          return stale;
        },
        get plans() {
          return HARMONY_VARIANTS.filter((v) => final.has(v)).map((variant) => ({ variant, plan: final.get(variant) ?? null }));
        },
      };
    }
    return { step: () => false, done: true, stale: false, plans: [] };
  }

  /**
   * Mit „automatisch nachführen“ eine ganze geplante Folge so geführt, wie das Nachführen sie führte: Pläne werden mit
   * `auto = false` übernommen (genau die Vorschau), und das nächste Nachführen ändert den Bereich dann nicht mehr.
   * Sonst unverändert.
   */
  private ledLikeAuto(items: TimelineItem[]): TimelineItem[] {
    const style = this.leadStyle;
    if (this.legacyVoicing || !style || !this.autoRevoice) return items;
    const norm = normalizeChanges(items, this.key, this.meter);
    const chords = this.revoicedWhole(norm.items, itemKeys(norm.items, norm.startKey), style);
    return items.map((it, i) => (sameChordAll(it.chord, chords[i]) ? it : { ...it, chord: chords[i] }));
  }

  /** Übernimmt einen Plan (ein Verlaufsschritt, genau die Vorschau) und wählt den neuen Bereich; false, wenn veraltet. */
  applyHarmonize(plan: HarmonizePlan): boolean {
    if (plan.base !== this.items || this.keyLocked || this.legacyVoicing) return false;
    this.commit({ items: plan.items }, false, false);
    // der ganze Bereich samt festgenagelter Akkorde am Rand
    if (plan.rangeTo >= plan.rangeFrom) this.selectIndices(plan.rangeFrom, plan.rangeTo);
    return true;
  }

  private keyHintId(r: { from: number; to: number }): string {
    const starts = startBeats(this.items);
    const s = starts[r.from];
    const e = starts[r.to] + this.items[r.to].beats;
    const notes = soundingMelody(this.items).filter((n) => n.start < e && n.start + n.beats > s);
    return `${s}-${e}:${notes.map((n) => `${n.start}/${n.beats}/${n.pitch}`).join(",")}`;
  }

  /**
   * Tonart-Hinweis: „Klingt nach … – übernehmen?“, wenn die Erkennung über der Melodie des Bereichs (im
   * Tonart-Abschnitt am Bereichsanfang, `keyHintRange`) sicher ist, deutlich von der dort geltenden Tonart abweicht
   * (`keyHintOf`) und für diesen Bereich und diese Melodie nicht abgelehnt wurde. `partial`: Übernehmen setzt einen
   * Tonartwechsel nur für den Bereich. `current` = dort geltende Tonart, `others` = die nächstbesten erkannten Tonarten
   * für „andere ▾“ (`keyHintOthers`).
   */
  get keyHint(): KeyHint | null {
    const r = this.keyHintSpan;
    if (!r) return null;
    const detection = detectRangeKey(this.items, this.meter, r.from, r.to);
    const current = this.keyAtIndex(r.from);
    const key = keyHintOf(detection, current);
    if (!key || this.keyHintsDismissed.includes(this.keyHintId(r))) return null;
    return { key, ...r, current, others: keyHintOthers(detection, current, key) };
  }

  private get keyHintSpan(): { from: number; to: number; partial: boolean } | null {
    const r = this.harmonizeRange;
    return !r || this.legacyVoicing ? null : keyHintRange(this.items, this.key, r.from, r.to);
  }

  /**
   * Übernimmt den Tonart-Hinweis: Abschnitt neu deuten bzw. Wechsel am Bereich mit Rückkehr (ein Verlaufsschritt);
   * scope = ausdrückliche Wahl „gilt für“, ohne sie nach dem Bereich.
   */
  acceptKeyHint(hint: { key: Key; from: number; to: number }, scope?: KeyHintScope): boolean {
    if (this.keyLocked || this.legacyVoicing) return false;
    const keyed = keyHintItems($state.snapshot(this.items) as TimelineItem[], this.key, hint.from, hint.to, hint.key, scope);
    this.commit({ items: keyed.items, key: keyed.startKey });
    return true;
  }

  /** Lehnt den Hinweis für diesen Bereich und diese Melodie ab (kommt wieder, wenn sich die Melodie ändert). */
  dismissKeyHint(): void {
    const r = this.keyHintSpan;
    if (r) this.keyHintsDismissed = [...this.keyHintsDismissed.slice(-63), this.keyHintId(r)];
  }

  /** Index des einzelnen gewählten Elements, über dem Melodie klingt (Alternativen an einer Stelle), sonst -1. */
  get alternativeIndex(): number {
    const r = this.selectionRange;
    if (this.legacyVoicing || this.selectionCount !== 1 || !r) return -1;
    const starts = startBeats(this.items);
    const s = starts[r.from];
    const e = s + this.items[r.from].beats;
    const sounding = soundingMelody(this.items).some((n) => n.start < e && n.start + n.beats > s);
    return sounding ? r.from : -1;
  }

  /** Alternativen für das gewählte Element. */
  alternatives(limit = 8): HarmonyAlternative[] {
    const i = this.alternativeIndex;
    return i < 0 ? [] : alternativesAt($state.snapshot(this.items) as TimelineItem[], this.meter, this.key, i, limit, {
      style: this.leadStyle, asTop: this.melodyAsTop,
    });
  }

  /** Folge mit chord an der Stelle index (Vorschau = Ergebnis, Länge, Wechsel und Noten bleiben). */
  alternativePlan(index: number, chord: Chord): TimelineItem[] {
    const items = $state.snapshot(this.items) as TimelineItem[];
    if (this.legacyVoicing) return items;
    return this.ledLikeAuto(replaceOneItem(items, this.key, index, chord, this.leadStyle, this.melodyAsTop));
  }

  /** Ersetzt das Element index durch chord (ein Verlaufsschritt); false während der Sperre. */
  replaceWithAlternative(index: number, chord: Chord): boolean {
    // alte Darstellung: der Reiter zeigt keine Alternativen; der Store erzeugt keinen Mischzustand
    if (this.keyLocked || this.legacyVoicing || index < 0 || index >= this.items.length) return false;
    this.commit({ items: this.alternativePlan(index, chord) }, false, false);
    return true;
  }

  /**
   * Wie `replaceMelody`, aber an den Grenzen gekürzt statt verworfen (Aufnahme, Schritt-Eingabe; `clampMelodyTake`):
   * übernimmt so viel wie möglich in einem Verlaufsschritt. Rückgabe: übernommen (false: keine neue Note übernehmbar
   * bzw. Zeitraum leer – kein Verlaufsschritt), Zahl der übernommenen Noten und der Grund einer Kürzung (zu viele
   * Elemente bzw. Noten).
   */
  replaceMelodyClamped(start: number, end: number, notes: readonly AbsNote[]): { applied: boolean; notes: number; cut: ClampedTake["cut"] } {
    const items = $state.snapshot(this.items) as TimelineItem[];
    const c = clampMelodyTake(items, this.meter, start, end, notes, MAX_ITEMS);
    if (c.cut !== null && !c.notes.length) return { applied: false, notes: 0, cut: c.cut };
    const next = replaceMelodyRange(items, this.meter, start, c.end, c.notes);
    if (!next || next.length > MAX_ITEMS) return { applied: false, notes: 0, cut: next ? "items" : "notes" };
    this.commit({ items: next });
    return { applied: true, notes: c.notes.length, cut: c.cut };
  }

  // Patterns ---------------------------------------------------------------

  /** Ändert ein Pattern; record=false ohne Verlaufsschritt (z. B. während Ziehbewegungen nach checkpoint()). */
  updatePattern(id: string, change: (p: Pattern) => Pattern, record = true): void {
    const next = this.patterns.map((p) => {
      if (p.id !== id) return p;
      const changed = change($state.snapshot(p) as Pattern);
      return changed.name.length > MAX_PATTERN_NAME ? { ...changed, name: changed.name.slice(0, MAX_PATTERN_NAME) } : changed;
    });
    if (record) this.commit({ patterns: next });
    else this.patterns = next;
  }

  /** Übernimmt Inhalt und Namen von source in das Pattern id (ID bleibt; Vorlagen mit dem Namen der aktuellen Sprache). */
  loadIntoPattern(id: string, source: Pattern): void {
    this.updatePattern(id, () => ({ ...structuredClone($state.snapshot(source) as Pattern), id, name: sourceName(source) }));
  }

  /** Gibt dem ausgewählten Akkord ein eigenes Pattern (Kopie des Standards oder einer Vorlage). */
  giveSelectedOwnPattern(from: Pattern = this.defaultPattern): boolean {
    const item = this.selected;
    if (!item?.chord || this.patternsFull) return false;
    const copy = clonePattern($state.snapshot(from) as Pattern, copyName(sourceName(from), `(${item.chord.root})`));
    this.commit({ patterns: [...this.patterns, copy], items: assignPattern(this.items, item.id, copy.id) });
    return true;
  }

  /** Höchstzahl an Patterns erreicht (Grenze der Projektdatei). */
  get patternsFull(): boolean {
    return this.patterns.length >= MAX_PATTERNS;
  }

  /** Weist dem Akkord ein vorhandenes Projekt-Pattern zu; undefined = Standard verwenden. */
  assignPattern(itemId: string, patternId: string | undefined): void {
    this.commit({ items: assignPattern(this.items, itemId, patternId) });
  }

  /**
   * Zeigt ein Pattern im Editor: mit ausgewähltem Akkord wird es ihm zugewiesen (Standard = eigene Zuweisung
   * entfernen), sonst nur angezeigt.
   */
  choosePattern(id: string): void {
    if (!this.pattern(id)) return;
    const sel = this.patternItem;
    if (sel) this.assignPattern(sel.id, id === this.defaultPatternId ? undefined : id);
    else this.viewPatternId = id;
  }

  /**
   * Macht ein Pattern zum Standard; nutzt der ausgewählte Akkord es als eigenes, entfällt diese Zuweisung.
   * record=false ohne eigenen Verlaufsschritt (Pattern-Regler: weitere Schritte einer Drehbewegung fallen in den
   * Schritt der ersten Änderung).
   */
  setDefaultPattern(id: string, record = true): void {
    if (!this.pattern(id)) return;
    const sel = this.patternItem;
    const items = sel?.patternId === id ? assignPattern(this.items, sel.id, undefined) : undefined;
    if (record) {
      this.commit({ defaultPatternId: id, items });
      return;
    }
    // Ohne eigenen Schritt (z. B. Teil einer Reglerbewegung): ein Wiederholen stellte einen überholten Stand her.
    this.history.clearFuture();
    this.defaultPatternId = id;
    if (items) this.items = items;
  }

  duplicatePattern(id: string): string | null {
    const p = this.pattern(id);
    if (!p || this.patternsFull) return null;
    const copy = clonePattern($state.snapshot(p) as Pattern, copyName(sourceName(p), t("common.copySuffix")));
    this.commit({ patterns: [...this.patterns, copy] });
    return copy.id;
  }

  /** Dupliziert das angezeigte Pattern und zeigt die Kopie (mit Auswahl: dem Akkord zugewiesen, ein Verlaufsschritt). */
  duplicateEditing(): string | null {
    const p = this.editingPattern;
    if (this.patternsFull) return null;
    const copy = clonePattern($state.snapshot(p) as Pattern, copyName(sourceName(p), t("common.copySuffix")));
    const sel = this.patternItem;
    this.commit({ patterns: [...this.patterns, copy], items: sel ? assignPattern(this.items, sel.id, copy.id) : undefined });
    if (!sel) this.viewPatternId = copy.id;
    return copy.id;
  }

  /** Löscht ein Pattern (nicht das Standard-Pattern); Akkorde fallen auf den Standard zurück. */
  deletePattern(id: string): void {
    if (id === this.defaultPatternId || !this.pattern(id)) return;
    this.commit({ patterns: this.patterns.filter((p) => p.id !== id), items: unassignPattern(this.items, id) });
    if (this.viewPatternId === id) this.viewPatternId = null;
  }

  // Griffbilder ------------------------------------------------------------

  /**
   * Gemerkter Griff-Text zum angezeigten Akkordsymbol (eigene Töne → erkannter Akkord); null = keiner gemerkt.
   * Ob er (noch) passt, prüft die Anzeige (`gripMatches`).
   */
  gripFor(chord: Chord, instrument: InstrumentId): string | null {
    const table = this.grips[instrument];
    const key = chordKey(displayChord(chord));
    return table && Object.hasOwn(table, key) ? table[key] : null;
  }

  /**
   * Merkt die Griffwahl (Verlaufsschritt). null, ungültiger Text oder der Standardgriff (Griff 1) entfernen den
   * Eintrag. false, wenn die Grenze von 512 Einträgen je Instrument erreicht ist.
   */
  setGrip(chord: Chord, instrument: InstrumentId, grip: string | null): boolean {
    const shown = displayChord(chord);
    const key = chordKey(shown);
    const inst = INSTRUMENTS[instrument];
    const first = findGrips(shown, inst).grips[0];
    const keep = grip !== null && parseGripId(grip, inst) !== null && (!first || gripId(first) !== grip);
    const table = { ...($state.snapshot(this.grips[instrument]) ?? {}) };
    if (keep) {
      if (!Object.hasOwn(table, key) && Object.keys(table).length >= MAX_GRIPS_PER_INSTRUMENT) return false;
      table[key] = grip;
    } else {
      delete table[key];
    }
    const next: ProjectGrips = { ...($state.snapshot(this.grips) as ProjectGrips) };
    if (Object.keys(table).length) next[instrument] = table;
    else delete next[instrument];
    this.commit({ grips: next });
    return true;
  }

  // Projekt ----------------------------------------------------------------

  toData(): ProjectData {
    return $state.snapshot({
      version: PROJECT_VERSION,
      name: this.name,
      key: this.key,
      sevenths: this.sevenths,
      bpm: this.bpm,
      meter: this.meter,
      loop: this.loop,
      voiceLeading: this.voiceLeading,
      autoRevoice: this.autoRevoice,
      ...(this.legacyVoicing ? { legacyVoicing: true } : {}),
      items: this.items,
      patterns: this.patterns,
      defaultPatternId: this.defaultPatternId,
      soundId: this.soundId,
      melodySoundId: this.melodySoundId,
      melodyVolume: this.melodyVolume,
      melodyMuted: this.melodyMuted,
      chordsMuted: this.chordsMuted,
      melodyAsTop: this.melodyAsTop,
      seed: this.seed,
      ...(Object.keys(this.grips).length ? { grips: this.grips } : {}),
      ...(this.rejectedBass.length ? { rejectedBass: this.rejectedBass } : {}),
    }) as ProjectData;
  }

  load(data: ProjectData): void {
    const d = structuredClone(data);
    const changed = normalizeChanges(d.items, d.key, d.meter);
    this.name = d.name;
    this.key = changed.startKey;
    this.meter = changed.startMeter;
    this.sevenths = d.sevenths;
    this.bpm = d.bpm;
    this.loop = d.loop;
    this.voiceLeading = d.voiceLeading;
    this.autoRevoice = d.autoRevoice;
    this.legacyVoicing = !!d.legacyVoicing;
    this.rejectedBass = d.rejectedBass ?? [];
    // Keine Mischzustände: alte Darstellung ohne, neue mit getrenntem Bass.
    this.items = changed.items.map((it) => {
      if (!it.chord) return it;
      const chord = this.legacyVoicing ? withoutLeadFields(it.chord) : toSplit(it.chord);
      return chord === it.chord ? it : { ...it, chord };
    });
    this.migrationPending = this.legacyVoicing;
    // abgelehnte Tonart-Hinweise gelten für das Projekt, in dem sie abgelehnt wurden
    this.keyHintsDismissed = [];
    this.patterns = d.patterns.length ? d.patterns : [presetCopy(DEFAULT_PRESET_ID, presetName(DEFAULT_PRESET_ID))];
    this.defaultPatternId = this.patterns.some((p) => p.id === d.defaultPatternId) ? d.defaultPatternId : this.patterns[0].id;
    this.soundId = d.soundId;
    this.melodySoundId = d.melodySoundId;
    this.melodyVolume = d.melodyVolume;
    this.melodyMuted = d.melodyMuted;
    this.chordsMuted = d.chordsMuted;
    this.melodyAsTop = d.melodyAsTop;
    this.seed = d.seed;
    this.grips = d.grips ?? {};
    this.selectedId = null;
    this.selectionAnchor = null;
    this.suggestAnchor = null;
    this.viewPatternId = null;
    this.draft = makeChord("C", "maj7");
    this.history = new History<Snapshot>();
    this.historyRevision++;
    this.loadCount++;
  }

  reset(): void {
    this.load(defaultProjectData());
  }
}

export const project = new ProjectStore();
