// Bedienung der Stimmführung – reine Hilfen für Kopfleiste, Inspektor, Timeline und Dialoge (keine Texte; die entstehen
// in `i18n/format/voicing.ts`).
import { playedUpper, type VoiceLeading } from "../store/leading";
import { meterAt, startBeats } from "../store/progression";
import type { PreviewItems } from "../store/project.svelte";
import {
  QUALITIES, chordIntervals, pretty, semitones, slotSymbol, topChoices, transpose,
  type BassSuggestion, type Chord, type LeadMetrics,
  type LeadStyle,
} from "../theory";

/** Reihenfolge der Stile in der Kopfleiste: Jazz/Pop zuerst, weil es der Standard neuer Projekte ist. */
export const VOICE_LEADING_ORDER: readonly VoiceLeading[] = ["jazzPop", "classical", "off"];

export type Trend = "better" | "worse" | "same";
export type MetricId = "movement" | "topLeaps" | "violations";

export interface MetricRow {
  id: MetricId;
  before: number;
  after: number;
  /** Kleiner ist besser (alle drei Kennzahlen). */
  trend: Trend;
}

/** Bewegung wird mit einer Nachkommastelle verglichen (so wird sie angezeigt). */
const roundMovement = (n: number) => Math.round(n * 10) / 10;

function trendOf(before: number, after: number): Trend {
  return after < before ? "better" : after > before ? "worse" : "same";
}

/** Zeilen der Kennzahlen-Tabelle im Dialog „Neu führen“. */
export function metricRows(m: { before: LeadMetrics; after: LeadMetrics }): MetricRow[] {
  const mb = roundMovement(m.before.movement);
  const ma = roundMovement(m.after.movement);
  return [
    { id: "movement", before: mb, after: ma, trend: trendOf(mb, ma) },
    { id: "topLeaps", before: m.before.topLeaps, after: m.after.topLeaps, trend: trendOf(m.before.topLeaps, m.after.topLeaps) },
    {
      id: "violations",
      before: m.before.violations.length,
      after: m.after.violations.length,
      trend: trendOf(m.before.violations.length, m.after.violations.length),
    },
  ];
}

/** Wählbare Spitzentöne eines Akkords (Halbtonabstand zum Grundton und Tonname in der Schreibweise des Akkords). */
export function topOptions(chord: Chord, style: LeadStyle): { rel: number; name: string }[] {
  const names = new Map<number, string>();
  for (const i of chordIntervals(chord)) {
    const rel = semitones(i) % 12;
    if (!names.has(rel)) names.set(rel, transpose(chord.root, i));
  }
  return topChoices(chord, style).flatMap((rel) => {
    const name = names.get(rel);
    return name ? [{ rel, name }] : [];
  });
}

/**
 * Inspektor „Qualität“: in der neuen Darstellung ist die Umkehrung die Bass-Wahl des Nutzers – sie bleibt, wenn die
 * neue Qualität diesen Akkordton hat, sonst Grund (nicht die nächste Stufe); alte Darstellung: Umkehrung = Lage, Grund.
 * Eigene Töne entfallen.
 */
export function qualityPatch(chord: Chord, quality: Chord["quality"], split: boolean): Partial<Chord> {
  const keep = split && chord.inversion > 0 && chord.inversion < QUALITIES[quality].intervals.length;
  return { quality, inversion: keep ? chord.inversion : 0, customNotes: undefined };
}

/** Basston der Umkehrung inv (Akkordton; Schreibweise des Akkords). */
export function inversionBassName(chord: Chord, inv: number): string {
  const core = QUALITIES[chord.quality].intervals;
  return transpose(chord.root, core[Math.max(0, Math.min(inv, core.length - 1))]);
}

/** Umkehrungen in der Reihenfolge von `Chord.inversion` (Texte `inspector.inversions.*`, `insp2c.inversionNames.*`). */
export const INVERSION_IDS = ["root", "first", "second", "third"] as const;
export type InversionId = (typeof INVERSION_IDS)[number];

/** Bass-Knopf im Inspektor: Umkehrung, Kennung für die Texte und Tonname zur Anzeige (`pretty`, Schreibweise des Akkords). */
export interface BassChoice {
  inversion: number;
  id: InversionId;
  note: string;
}

/**
 * Bass-Knöpfe „Umkehrung (Bass)“: je Akkordton des Grundakkords einer (Optionen zählen nicht, höchstens vier); Tonname
 * groß, darunter die Umkehrung. Ein Slash-Bass ändert die Knöpfe nicht (er steht in der Auswahl daneben, dann ist kein
 * Knopf gewählt).
 */
export function bassChoices(chord: Chord): BassChoice[] {
  const count = Math.min(QUALITIES[chord.quality].intervals.length, INVERSION_IDS.length);
  return INVERSION_IDS.slice(0, count).map((id, inversion) => ({ inversion, id, note: pretty(inversionBassName(chord, inversion)) }));
}

/**
 * Änderung durch einen Bass-Knopf im Inspektor: der Bass-Akkordton ersetzt einen Slash-Bass (G/F → „B“ → G/B:
 * Umkehrung, `bass` entfernt) und eigene Töne.
 */
export function bassChoicePatch(inversion: number): Pick<Chord, "inversion" | "bass" | "customNotes"> {
  return { inversion, bass: undefined, customNotes: undefined };
}

/** Zeigt der Inspektor „festgenagelt · lösen“? (festgenagelt oder Spitzenton-Vorgabe – `unpin` entfernt beides) */
export function showsPin(chord: Chord): boolean {
  return !!chord.pinned || chord.top !== undefined;
}

/** Grund des Festnagelns (Inspektor); „manual“ = von Hand gesetzt (Grund nicht eindeutig). */
export type PinReason = "bass" | "top" | "played" | "manual";

/**
 * Grund des Festnagelns, nur soweit er sich aus den Feldern ableiten lässt (kein eigenes Feld in der Projektdatei):
 * eingespielt (gespeicherte Oberstimmen wie gespielt, `playedUpper`; der Bass gehört dann zum Gespielten), Spitzenton
 * gewählt, Bass gewählt (Umkehrung bzw. Slash-Bass, auch ein übernommener Bass-Vorschlag). Nicht eindeutig → „manual“
 * (bewusst „von Hand gesetzt“ statt eines geratenen Grunds): Bass und Spitzenton zugleich, eine festgenagelte
 * Grundstellung (Lage gewählt, Bass zurück auf Grund und ein im Stil schon geführter, eingespielter Akkord –
 * Tastatur-Spiel – sehen gleich aus), eigene Töne. Ohne Festnageln und ohne Spitzenton null (keine Zeile).
 */
export function pinReason(chord: Chord, style: LeadStyle | null): PinReason | null {
  if (!showsPin(chord)) return null;
  const top = chord.top !== undefined;
  if (playedUpper(chord, style)) return top ? "manual" : "played";
  const bass = !chord.customNotes?.length && (chord.inversion > 0 || !!chord.bass);
  if (top) return bass ? "manual" : "top";
  return bass ? "bass" : "manual";
}

/** Offenes Fenster eines Bass-Vorschlags (Akkord-Index und Kontext-Schlüssel des Vorschlags). */
export interface SuggestionRef {
  index: number;
  key: string;
}

/** Vorschlag zum offenen Fenster; null, wenn er nicht mehr gilt (Folge geändert, übernommen, abgelehnt). */
export function openSuggestion(list: readonly BassSuggestion[], ref: SuggestionRef | null): BassSuggestion | null {
  if (!ref) return null;
  return list.find((s) => s.index === ref.index && s.key === ref.key) ?? null;
}

/** Vorschlag je Akkord-Index (für die Rufzeichen der Timeline). */
export function suggestionsByIndex(list: readonly BassSuggestion[]): Map<number, BassSuggestion> {
  return new Map(list.map((s) => [s.index, s]));
}

/** Vorschau-IDs (Anhören): ▶ bisher/neu im Dialog, Bass-Vorschlag bisher/mit Vorschlag. */
export const REVOICE_PREVIEW = { before: "revoice:before", after: "revoice:after" } as const;
export function bassPreviewId(s: Pick<BassSuggestion, "index" | "key">): string {
  return `bass:${s.index}:${s.key}`;
}

/** Die gespielten Einträge einer Vorschau (ab `start`, ohne den stummen Vorlauf) und die Taktart am ersten. */
export function playedPart(p: PreviewItems): PreviewItems {
  const start = p.start ?? 0;
  if (!start) return { items: p.items, meter: p.meter };
  const starts = startBeats(p.items);
  const n = starts.findIndex((s) => s >= start - 1e-9);
  const k = n < 0 ? p.items.length : n;
  return { items: p.items.slice(k), meter: meterAt(p.items, p.meter, k) };
}

/**
 * „Anhören“ eines Bass-Vorschlags: erst bisher, dann mit dem Vorschlag (Vorgänger, Akkord, Nachfolger je zweimal). Die
 * erste Hälfte liegt in der Taktlage der Timeline (Vorlauf und `start` von before); die zweite schließt direkt an (ohne
 * Stille) und beginnt einen Takt in der Taktart ihres ersten Elements, damit die Patterns dort neu ansetzen; IDs
 * eindeutig.
 */
export function beforeThenAfter(before: PreviewItems, after: PreviewItems): PreviewItems {
  const tail = playedPart(after);
  const second = tail.items.map((it, k) => ({ ...it, id: `${it.id}~2`, ...(k === 0 ? { meter: { ...tail.meter } } : {}) }));
  return { items: [...before.items, ...second], meter: before.meter, ...(before.start ? { start: before.start } : {}) };
}

/**
 * Akkordsymbol in Timeline und Inspektor: in der neuen Darstellung ist die Umkehrung der Bass (Wahl des Nutzers) und
 * steht deshalb als Slash im Symbol („G/B“); alte Darstellung: Umkehrung = Lage, ohne Slash.
 */
export function chordLabel(chord: Chord | null): string {
  return slotSymbol(chord);
}
