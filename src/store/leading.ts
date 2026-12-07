// Anbindung der Stimmführung an die Folge (rein): Stil des Projekts, neue Darstellung neuer Akkorde, Einfügen per
// Engine, Neu führen, Festnageln, Bass-Vorschläge, Umstellung alter Projekte.
import {
  INVERTIBLE_VOICINGS, MAX_OCTAVE, MIN_OCTAVE, QUALITIES, arrangeNear, bassPc, chroma, fourPartValid, leadCandidates,
  leadMetrics, leadPath, leadSequence, normalizeLeadFields, splitVoices, semitones, suggestBass, topChoices, upperValid,
  voiceChord, type BassSuggestion, type Chord, type Key, type LeadMetrics, type LeadPath, type LeadStyle, type MelodyLimit,
  type Voiced,
} from "../theory";

/** Geltende Tonart je Akkord (Index wie die Akkorde; Store `chordKeys`) für die Dominantfunktion der Engine. */
export type ChordKeys = readonly (Key | null | undefined)[];
/** Melodie über jedem Akkord bzw. Platz (`melodyLimits`; Index wie die Akkorde bzw. Plätze). */
export type MelodyLimits = readonly (MelodyLimit | undefined)[];

/** Stimmführung des Projekts: zwei Stile oder „Aus“ (Lagen bleiben, wie gesetzt). */
export type VoiceLeading = LeadStyle | "off";
export const VOICE_LEADINGS: readonly VoiceLeading[] = ["classical", "jazzPop", "off"];
/** Stil neuer Projekte. */
export const DEFAULT_VOICE_LEADING: VoiceLeading = "jazzPop";
/** Höchstzahl gespeicherter Ablehnungen von Bass-Vorschlägen (wie andere Listen der Projektdatei: 512). */
export const MAX_REJECTED_BASS = 512;
/** Länge eines Kontext-Schlüssels (`bassContextKey`) – großzügig über dem längsten möglichen Schlüssel. */
export const MAX_BASS_KEY = 512;

/** Stil der Engine; null bei „Aus“. */
export function leadStyleOf(v: VoiceLeading): LeadStyle | null {
  return v === "off" ? null : v;
}

/** Stil aus dem Schalter „Auto-Stimmführung“ alter Projekte (true → Jazz/Pop, false → Aus). */
export function voiceLeadingFromLegacy(autoVoiceLead: boolean): VoiceLeading {
  return autoVoiceLead ? "jazzPop" : "off";
}

/** Felder der neuen Darstellung; fehlen alle, klingt ein Akkord wie in der alten Darstellung. */
export const LEAD_FIELDS = ["split", "rotation", "upper", "bassOctave", "top", "pinned"] as const;

/** Akkord in der alten Darstellung (ohne die Felder der getrennten Bass-Stimme; Projekte mit `legacyVoicing`). */
export function withoutLeadFields(c: Chord): Chord {
  if (!LEAD_FIELDS.some((f) => c[f] !== undefined)) return c;
  const out = { ...c };
  for (const f of LEAD_FIELDS) delete out[f];
  return out;
}

/** Neue Darstellung (Bass getrennt): `inversion` bedeutet ab hier den Bass-Akkordton. */
export function toSplit(c: Chord): Chord {
  return c.split ? c : { ...c, split: true };
}

/** Oktave (Tonklassen-Oktave wie `Chord.octave`) eines Basstons pc, die der Tonhöhe midi am nächsten liegt. */
function nearestOctave(pc: number, midi: number): number {
  let b = midi - ((((midi - pc) % 12) + 12) % 12);
  if (midi - b > 6) b += 12;
  return (b - pc) / 12 - 1;
}

/**
 * Eingespielter Akkord (MIDI-In: Übernehmen, Aufnahme; feste Pad-Akkorde) in der neuen Darstellung, festgenagelt
 * (bewusst so: wer einen Griff spielt, will ihn hören): er klingt **exakt wie gespielt** – der tiefste gespielte Ton
 * ist die Bass-Stimme (Umkehrung bzw. Slash-Bass aus der Erkennung, `bassOctave` = gespielte Oktave), die übrigen
 * gespielten Töne sind die Oberstimmen (`upper`, in jedem Voicing und Stil; nichts ergänzt, verlegt oder weggelassen).
 * Er bleibt ein normales, bearbeitbares Akkordmodell (keine eigenen Töne): erst eine Bearbeitung im Inspektor
 * (Akkordart, Voicing, Lage, Spitzenton; `modelOnEdit`) bzw. „Neu führen“ mit Festgenagelten wendet das Modell an.
 * played = gespielte Töne (ohne: die vorhandenen eigenen Töne bzw. die Lage der Erkennung). Passen die Töne nicht zum
 * Akkord (Nicht-Akkordton, außerhalb der Lagen), nehmen die Oberstimmen die Anordnung und Lage, die ihnen am nächsten
 * liegt (style: vierstimmiger Satz bei Klassisch + Eng; „Aus“ wie Jazz/Pop). Schon geführte Akkorde (Tastatur-Spiel,
 * Pads in der neuen Darstellung) bleiben, wie sie klingen.
 */
export function playedToSplit(c: Chord, played?: readonly number[], style: LeadStyle | null = null): Chord {
  if (c.split) return c.pinned ? c : { ...c, pinned: true };
  const plain = withoutLeadFields(c);
  const notes = [...(played?.length ? played : plain.customNotes?.length ? plain.customNotes : voiceChord(plain))].sort((a, b) => a - b);
  const { customNotes: _c, ...model } = plain;
  const base: Chord = slashAsInversion({ ...model, split: true, pinned: true });
  const exact = exactlyPlayed(base, notes);
  if (exact) return exact;
  const bass = notes[0];
  const target = notes.length > 1 ? notes.slice(1) : [bass + 12];
  const arranged = arrangeNear(base, style ?? "jazzPop", target, bass);
  return { ...arranged, bassOctave: nearestOctave(bassPc(arranged), bass), pinned: true };
}

/**
 * Slash-Bass, der ein Akkordton ist (die Erkennung liefert C/E als `bass: "E"`), als Umkehrung: der Slash ginge sonst
 * vor, die Inspektor-Knöpfe „Umkehrung (Bass)“ wirkten nicht. Der Klang bleibt gleich (gleiche Tonklasse im Bass); ein
 * Bass, der kein Akkordton ist, bleibt Slash.
 */
function slashAsInversion(c: Chord): Chord {
  if (!c.bass) return c;
  const root = chroma(c.root);
  const pc = chroma(c.bass);
  const inv = QUALITIES[c.quality].intervals.findIndex((iv) => (root + semitones(iv)) % 12 === pc);
  if (inv < 0) return c;
  const { bass: _b, ...rest } = c;
  return { ...rest, inversion: inv };
}

/** Akkord mit genau diesen Tönen (tiefster = Bass, übrige = `upper`), oder null, wenn sie nicht dazu passen. */
function exactlyPlayed(c: Chord, notes: readonly number[]): Chord | null {
  if (notes.length < 2) return null;
  const root = chroma(c.root);
  const up = notes.slice(1);
  const octave = Math.floor((up[0] - root) / 12) - 1;
  if (octave < MIN_OCTAVE || octave > MAX_OCTAVE) return null;
  const base = 12 * (octave + 1) + root;
  const { rotation: _r, top: _t, ...rest } = c;
  const upper = up.map((n) => n - base);
  const pc = bassPc(rest);
  if (!upperValid({ ...rest, octave }, upper) || ((notes[0] % 12) + 12) % 12 !== pc) return null;
  const out: Chord = { ...rest, octave, upper, bassOctave: (notes[0] - pc) / 12 - 1 };
  const sounding = voiceChord(out);
  return sounding.length === notes.length && sounding.every((n, i) => n === notes[i]) ? out : null;
}

/**
 * Gespeicherte Oberstimmen, die als gespielt gelten: jede gültige Angabe – außer im Stil Klassisch ein gültiger
 * vierstimmiger Satz (Voicing „Eng“), den die Engine selbst schreibt (gespielt oder nicht, er klingt dort wie das
 * Modell).
 */
export function playedUpper(c: Chord, style: LeadStyle | null): boolean {
  if (!c.split || !c.upper || c.customNotes?.length || !upperValid(c, c.upper)) return false;
  return style !== "classical" || !fourPartValid(c, c.upper);
}

/**
 * Inspektor-Änderung mit gespeicherten Oberstimmen (`upper`): ändert sie Grundton, Akkordart, Optionen, Voicing, Lage
 * oder Spitzenton, gilt ab hier das Modell – die gespeicherten Oberstimmen entfallen, die Anordnung und Lage des
 * Voicings, die ihnen am nächsten liegt, tritt an ihre Stelle (bei geänderter Lage um dieselben Oktaven verschoben, in
 * der gewählten Lage). Nur der Bass gewählt: sie bleiben (`rebassPinned`). Ein im Stil Klassisch weiter gültiger
 * vierstimmiger Satz bleibt erhalten (die Lage verschiebt ihn).
 */
export function modelOnEdit(before: Chord, after: Chord, style: LeadStyle | null): Chord {
  if (after.upper === undefined || after.customNotes?.length || !before.split || !before.upper) return after;
  const sameExt = after.extensions.length === before.extensions.length && after.extensions.every((e, i) => e === before.extensions[i]);
  const edited =
    after.root !== before.root || after.quality !== before.quality || !sameExt || after.voicing !== before.voicing ||
    after.octave !== before.octave || after.top !== before.top;
  if (!edited) return after;
  if (!playedUpper(before, style) && style === "classical" && fourPartValid(after, after.upper)) return after;
  const { upper: _u, ...rest } = after;
  const was = splitVoices(before);
  const shift = 12 * (after.octave - before.octave);
  return arrangeNear({ ...rest, split: true }, style ?? "jazzPop", was.upper.map((n) => n + shift), was.bass + shift, shift ? after.octave : undefined);
}

/**
 * Fester Pad-Akkord (Controller-Belegung, gespeichert in der alten Darstellung): in einem umgestellten Projekt mit
 * getrenntem Bass in der gespeicherten Lage – der tiefste Ton der gespeicherten Lage ist der Bass, die Oberstimmen
 * liegen ihr am nächsten (wie ein eingespielter Akkord). Alte Darstellung und schon geführte Akkorde (`split`) wie
 * gespeichert.
 */
export function fixedPadChord(chord: Chord, legacy: boolean, style: LeadStyle | null): Chord {
  if (legacy || chord.split) return chord;
  const { pinned: _p, ...out } = playedToSplit(chord, voiceChord(chord), style);
  return out;
}

/**
 * Bass gewählt an einem festgenagelten Akkord (Umkehrung, Slash-Bass): die von Hand gesetzte Lage bleibt – die
 * Oberstimmen nehmen die Anordnung, die den bisherigen am nächsten liegt (Satz bzw. Spitzenton passend zum neuen Bass),
 * der Bass die Oktave nächst dem bisherigen Basston unter den Oberstimmen (mit mindestens einer Oktave Abstand, wenn er
 * ihn vorher hatte). Eingespielte Oberstimmen bleiben exakt, eigene Töne ebenso.
 */
export function rebassPinned(before: Chord, after: Chord, style: LeadStyle | null): Chord {
  if (after.customNotes?.length || before.customNotes?.length) return after;
  const was = splitVoices(before);
  // eingespielt: die gespielten Oberstimmen bleiben exakt, nur der Bass wechselt
  const keep = playedUpper(before, style) && after.upper !== undefined && upperValid(after, after.upper);
  const arranged = keep ? { ...after, split: true as const } : arrangeNear({ ...after, split: true }, style ?? "jazzPop", was.upper);
  const up = splitVoices({ ...arranged, bassOctave: undefined }).upper;
  const pc = bassPc(arranged);
  const gap = up[0] - was.bass >= 12 && was.upper[0] - was.bass >= 12 ? 12 : 1;
  let bo = nearestOctave(pc, was.bass);
  while (12 * (bo + 1) + pc > up[0] - gap && bo > 0) bo--;
  return { ...arranged, bassOctave: bo };
}

/**
 * Neue Akkorde an einer Stelle der Folge führen (Einfügen, Vorlagen, Generator, Reharmonisierung, Modulation und ihre
 * Vorschauen – Vorschau = Ergebnis): vom Vorgänger prev aus, mit dem Nachfolger next als Fixpunkt (nur, wo das
 * Übernehmen ihn unverändert lässt: Reharmonisierung). Ohne Vorgänger bleibt der erste Akkord, wie er ist (wie die
 * alte Kette `voiceSequence`; Vorschauen mit dem Timeline-Akkord vorn), die übrigen folgen ihm. Ohne Stil (`null` =
 * „Aus“) bleiben die Lagen. Optimiert wird über die neuen Akkorde zusammen (`leadSequence`), nicht gierig.
 */
export function leadInserted(
  prev: Chord | null, chords: readonly Chord[], next: Chord | null, style: LeadStyle | null, key: Key | null = null,
): Chord[] {
  const own = chords.map(toSplit);
  if (!style || !own.length) return own;
  if (!prev) return [own[0], ...leadInserted(own[0], own.slice(1), next, style, key)];
  const seq = [prev, ...own, ...(next ? [next] : [])];
  // Tonart der Einfügestelle für alle (Dominantfunktion; Vorschau und Übernehmen rechnen gleich)
  return leadSequence(seq, style, { from: 1, to: 1 + own.length, keys: seq.map(() => key) }).slice(1, 1 + own.length);
}

/** Ganze Folge neu führen (automatisch nachführen): festgenagelte Akkorde und eigene Töne bleiben als Fixpunkte. */
export function revoiceChords(
  chords: readonly Chord[], style: LeadStyle, includePinned = false, from = 0, to = chords.length, keys?: ChordKeys,
  melody?: MelodyLimits,
): Chord[] {
  return leadSequence(chords, style, { from, to, includePinned, keys, melody });
}

/** Ein Akkord neu geführt, Nachbarn als Fixpunkte (Spitzenton, übernommener Bass-Vorschlag); Festnageln bleibt. */
export function revoiceAt(chords: readonly Chord[], index: number, style: LeadStyle, keys?: ChordKeys): Chord {
  const { pinned, ...free } = chords[index];
  const seq = [...chords];
  seq[index] = free;
  const out = leadSequence(seq, style, { from: index, to: index + 1, keys })[index];
  return pinned ? { ...out, pinned } : out;
}

/**
 * Spitzenton ohne Führung („Aus“) bzw. an einem festgenagelten Akkord: die Anordnung mit diesem Ton oben, deren
 * Oberstimmen den bisherigen am nächsten liegen (Stil für die Anordnungen: Projektstil, „Aus“ wie Jazz/Pop); Bass-Lage
 * und Festnageln bleiben.
 */
export function arrangeTop(c: Chord, style: LeadStyle | null = null): Chord {
  if (c.top === undefined || c.customNotes?.length) return c;
  const was = splitVoices(c);
  const out = arrangeNear(c, style ?? "jazzPop", was.upper, was.bass);
  return out;
}

/**
 * Festnageln bei einer Änderung im Inspektor: Umkehrung bzw. Slash-Bass oder Lage geändert → fest. Voicing-,
 * Qualitäts-, Options- und Grundton-Wahl ändern nichts daran. Eigene Töne bleiben, wie sie sind (sie wirken ohnehin als
 * Fixpunkt). Neue Darstellung bleibt erhalten.
 */
export function pinOnEdit(before: Chord, after: Chord): Chord {
  const next = toSplit(after);
  // Eine Umkehrung, die nur wegen einer Qualität ohne diesen Akkordton auf Grund fällt, ist keine Bass-Wahl.
  const inversionChosen = after.inversion !== before.inversion && after.quality === before.quality;
  const pin = inversionChosen || (after.bass ?? "") !== (before.bass ?? "") || after.octave !== before.octave;
  return pin && !next.pinned ? { ...next, pinned: true } : next;
}

/**
 * Felder der neuen Darstellung nach einer Inspektor-Änderung passend halten: Anordnung begrenzt, ungültiger Satz
 * entfällt (beides klingt unverändert), ein Spitzenton, den das Voicing nicht mehr oben haben kann, entfällt (Auswahl
 * „automatisch“).
 */
export function fitLeadFields(c: Chord, style: LeadStyle | null): Chord {
  const n = normalizeLeadFields(c);
  if (n.top === undefined || n.customNotes?.length || topChoices(n, style ?? "jazzPop").includes(n.top)) return n;
  const { top: _t, ...rest } = n;
  return rest;
}

/**
 * Inspektor-Änderung ohne Neuführung (Lage, Voicing, Qualität, Optionen, Grundton): der Bass bleibt in seinem Register
 * – `bassOctave` wird auf die Oktave gesetzt, in der er bisher klang (bei geändertem Basston die nächstgelegene), und
 * nur so weit tiefer, wie der Abstand zu den Oberstimmen es verlangt (eine Oktave; lag er vorher näher – eingespielt –,
 * bleibt er knapp darunter). Für eigene Töne und in der alten Darstellung unverändert.
 */
export function keepBassRegister(before: Chord, after: Chord): Chord {
  if (!after.split || after.customNotes?.length) return after;
  const was = voiceChord(before);
  const pc = bassPc(after);
  const up = splitVoices({ ...after, bassOctave: undefined }).upper;
  const gap = was.length > 1 && was[1] - was[0] < 12 ? 1 : 12;
  let bo = nearestOctave(pc, was[0]);
  while (12 * (bo + 1) + pc > up[0] - gap && bo > 0) bo--;
  // klingt der Bass ohnehin so, bleibt der Akkord, wie er ist (kein Verlaufsschritt für eine Nicht-Änderung)
  if (splitVoices(after).bass === splitVoices({ ...after, bassOctave: bo }).bass) return after;
  return { ...after, bassOctave: bo };
}

/** Festnageln lösen: Spitzenton automatisch, Lage frei; die gewählte Umkehrung (Bass) bleibt. */
export function unpinChord(c: Chord): Chord {
  if (!c.pinned && c.top === undefined) return c;
  const { pinned: _p, top: _t, ...rest } = c;
  return rest;
}

/**
 * Umstellung eines alten Projekts: Umkehrungen auf Grund (sie stammen oft von der alten Automatik), Slash-Bässe
 * bleiben, neue Darstellung, dann neu führen (bei „Aus“ bleiben die Lagen). Eigene Töne bleiben.
 */
export function migrateChords(chords: readonly Chord[], style: LeadStyle | null, keys?: ChordKeys, melody?: MelodyLimits): Chord[] {
  const split = chords.map((c): Chord => {
    const plain = withoutLeadFields(c);
    if (c.customNotes?.length) return { ...plain, split: true };
    // Die alte Umkehrung war bei Eng/Drop die Anordnung: als `rotation` bleiben die Oberstimmen exakt (bei „Aus“
    // hörbar); der Bass (Grundton bzw. Slash) kommt darunter.
    const rot = INVERTIBLE_VOICINGS.includes(c.voicing) ? Math.min(Math.max(c.inversion, 0), QUALITIES[c.quality].intervals.length - 1) : 0;
    return { ...plain, inversion: 0, split: true, ...(rot > 0 ? { rotation: rot } : {}) };
  });
  return style ? leadSequence(split, style, { keys, melody }) : split;
}

/** Vergleich „Neu führen“: Kennzahlen bisher/neu über den Bereich samt Übergängen zu den Nachbarn. */
export interface RevoiceComparison {
  before: LeadMetrics;
  after: LeadMetrics;
}

export function compareRevoice(
  before: readonly Chord[], after: readonly Chord[], from: number, to: number, style: LeadStyle, keys?: ChordKeys,
): RevoiceComparison {
  const lo = Math.max(0, from - 1);
  const hi = Math.min(before.length, to + 2);
  const k = keys?.slice(lo, hi);
  return { before: leadMetrics(before.slice(lo, hi), style, undefined, k), after: leadMetrics(after.slice(lo, hi), style, undefined, k) };
}

/**
 * Bass-Vorschläge der Folge: nur in der neuen Darstellung und mit Stil, und nur, wo das Übernehmen die Basslinie in
 * echter Tonhöhe so stufenweise macht, wie der Vorschlag es beschreibt (nur nach Tonklassen geprüft, sprangen ≈ 20 %
 * der übernommenen Vorschläge doch, etwa C3 – B1 – A1 oder B♭ – C – C eine Oktave auseinander). Der Schlüssel einer
 * Ablehnung gilt nur an dieser Stelle: ID des Akkords (`ids`, wie die Timeline-Einträge) vor dem Kontext aus Vorgänger,
 * Akkord und Nachfolger.
 */
export function bassSuggestionsOf(
  chords: readonly Chord[], style: LeadStyle | null, rejected: readonly string[], ids?: readonly string[], keys?: ChordKeys,
  melody?: MelodyLimits,
): BassSuggestion[] {
  if (!style || chords.length < 3) return [];
  const skip = new Set(rejected);
  return suggestBass(chords, style, undefined, keys)
    .map((s) => (ids ? { ...s, key: rejectionKey(ids[s.index], s.key) } : s))
    .filter((s) => !skip.has(s.key) && realizable(chords, s, style, keys, melody));
}

/**
 * Lässt sich der Vorschlag übernehmen (stufenweise, unter der Melodie)? Schnell, wenn beide Nachbarn schon passen und der
 * Akkord mit dem neuen Bass eine Lage unter der Melodie hat (bzw. schon vorher darüber lag), sonst über das Übernehmen
 * ohne Nachführen. Mit Nachführen (whole) gilt dieselbe Bass-Lage: ob ein Akkord mit vorgegebenem Bass unter die Melodie
 * passt, hängt nur an diesem Bass (Kandidaten unter der Melodie zuerst) – die Folge über die ganze Länge zu führen, kostete
 * je Vorschlag eine volle Führung (Messung 256 Akkorde mit Melodie: ≈ 0,8 s statt ≈ 40 ms).
 */
function realizable(chords: readonly Chord[], s: BassSuggestion, style: LeadStyle, keys?: ChordKeys, melody?: MelodyLimits): boolean {
  const plan = bassPlan(chords, s);
  if (!plan) return false;
  const { seq, sounding, steps } = plan;
  const i = s.index;
  const lim = melody?.[i];
  const wasOver = overMelody(chords[i], lim);
  const fits = (c: Voiced) =>
    c.bass - steps[0] === sounding[0] && c.bass + steps[1] === sounding[1] && (wasOver || !overTop(c.upper[c.upper.length - 1], lim));
  if (leadCandidates(seq[i], style, false, undefined, lim).some(fits)) return true;
  return applyBassSuggestion(chords, s, style, keys, false, melody) !== null;
}

const overTop = (top: number, limit: MelodyLimit | undefined): boolean =>
  limit?.ceiling !== undefined && top >= limit.ceiling && top !== limit.top;

/** Spitzenton nicht unter dem tiefsten Melodieton (außer als Melodieton selbst, „Melodie als Spitzenton“)? */
function overMelody(c: Chord, limit: MelodyLimit | undefined): boolean {
  if (limit?.ceiling === undefined) return false;
  const notes = voiceChord(c);
  return overTop(notes[notes.length - 1], limit);
}

/** Folge mit der Umkehrung des Vorschlags (Akkord nicht festgenagelt), klingende Bässe der Nachbarn, Schritte dazu. */
function bassPlan(
  chords: readonly Chord[], s: Pick<BassSuggestion, "index" | "inversion">,
): { seq: Chord[]; sounding: [number, number]; steps: [number, number] } | null {
  const i = s.index;
  if (i < 1 || i + 1 >= chords.length) return null;
  const cur = chords[i];
  const { pinned: _p, ...free } = cur;
  const seq = [...chords];
  seq[i] = { ...free, inversion: Math.min(s.inversion, QUALITIES[cur.quality].intervals.length - 1) };
  const pc = bassPc(seq[i]);
  const sounding: [number, number] = [voiceChord(chords[i - 1])[0], voiceChord(chords[i + 1])[0]];
  const steps: [number, number] = [pcStep(pcOf(sounding[0]), pc), pcStep(pc, pcOf(sounding[1]))];
  return Math.abs(steps[0]) > 2 || Math.abs(steps[1]) > 2 ? null : { seq, sounding, steps };
}

/** Schlüssel einer Ablehnung an einer Stelle: ID des Akkords und Kontext (`bassContextKey`). */
export function rejectionKey(id: string, context: string): string {
  return `${id}@${context}`;
}

const pcOf = (n: number) => ((n % 12) + 12) % 12;
/** Kürzester Weg zwischen zwei Tonklassen mit Richtung (−5 … +6), wie in `suggestBass`. */
function pcStep(from: number, to: number): number {
  const d = pcOf(to - from);
  return d > 6 ? d - 12 : d;
}

/**
 * Folge mit übernommenem Bass-Vorschlag: Umkehrung gesetzt, festgenagelt; der Bass liegt in der Oktave, in der er zu
 * Vorgänger und Nachfolger in echter Tonhöhe die versprochenen Schritte macht (höchstens ein Ganzton). Passt ein
 * Nachbar mit seinem klingenden Bass nicht dazu, geht er mit (neu geführt mit vorgegebenem Basston), sofern er nicht
 * festgenagelt ist und keine eigenen Töne hat; Nachbarn, die schon passen, bleiben, wie sie sind. Unter den möglichen
 * Bass-Oktaven gewinnt die mit den wenigsten mitgeführten Nachbarn, dann der günstigste Weg (Fixpunkte: die Akkorde
 * davor und danach). Mit whole (= „automatisch nachführen“) wird die ganze Folge unter denselben Vorgaben geführt
 * (sonst führte das Nachführen die Nachbarn wieder frei) – Vorschau und Übernehmen rechnen so gleich. Mit Melodie in
 * beiden Fällen unter ihr; eine Bass-Lage, die einen Akkord über die Melodie brächte, der vorher darunter lag, scheidet
 * aus (sonst schob das Übernehmen den Akkord bzw. einen mitgeführten Nachbarn über die Melodie). null, wenn es keine
 * solche Lage gibt (dann erscheint kein Vorschlag).
 */
export function applyBassSuggestion(
  chords: readonly Chord[], s: Pick<BassSuggestion, "index" | "inversion">, style: LeadStyle, keys?: ChordKeys, whole = false,
  melody?: MelodyLimits,
): Chord[] | null {
  const plan = bassPlan(chords, s);
  if (!plan) return null;
  const i = s.index;
  const { seq, sounding, steps } = plan;
  const fixedNeighbor = (c: Chord) => !!c.pinned || !!c.customNotes?.length;
  let best: { path: LeadPath; moved: number; keep: boolean[] } | null = null;
  const tried = new Set<number>();
  for (const cand of leadCandidates(seq[i], style, false, undefined, melody?.[i])) {
    const b = cand.bass;
    if (tried.has(b)) continue;
    tried.add(b);
    const want = [b - steps[0], b + steps[1]];
    const keep = [want[0] === sounding[0], want[1] === sounding[1]];
    if ((!keep[0] && fixedNeighbor(chords[i - 1])) || (!keep[1] && fixedNeighbor(chords[i + 1]))) continue;
    const moved = (keep[0] ? 0 : 1) + (keep[1] ? 0 : 1);
    if (best && !whole && moved > best.moved) continue;
    const trial = [...seq];
    // passende Nachbarn bleiben (ohne Nachführen): für die Rechnung als Fixpunkt, danach wieder der Akkord selbst
    if (!whole) [i - 1, i + 1].forEach((k, n) => keep[n] && (trial[k] = { ...trial[k], pinned: true }));
    const basses: (number | undefined)[] = [];
    basses[i - 1] = want[0];
    basses[i] = b;
    basses[i + 1] = want[1];
    const range = whole ? { from: 0, to: chords.length } : { from: i - 1, to: i + 2 };
    // unter der Melodie, mit Nachführen die ganze Folge wie das Nachführen
    const path = leadPath(trial, style, { ...range, keys, basses, ...(melody ? { melody } : {}) });
    if (!path) continue;
    if (melody && path.chords.some((c, k) => overMelody(c, melody[k]) && !overMelody(chords[k], melody[k]))) continue;
    if (!best || (!whole && moved < best.moved) || path.cost < best.path.cost) best = { path, moved, keep };
  }
  if (!best) return null;
  const out = best.path.chords;
  if (!whole) [i - 1, i + 1].forEach((k, n) => best!.keep[n] && (out[k] = chords[k]));
  out[i] = { ...out[i], pinned: true };
  return out;
}

/** Ablehnung merken: am Ende angefügt, doppelte entfallen, höchstens MAX_REJECTED_BASS (die ältesten fallen weg). */
export function addRejected(list: readonly string[], key: string): string[] {
  const next = [...list.filter((k) => k !== key), key];
  return next.length > MAX_REJECTED_BASS ? next.slice(next.length - MAX_REJECTED_BASS) : next;
}

// Plätze mit N.C. ---------------------------------------------------------------------------------
// Ein N.C. (null) wird von der Stimmführung übersprungen: die Führung läuft vom Akkord davor zum Akkord danach. Die
// folgenden Funktionen nehmen die Plätze der Folge (Index wie die Timeline), rechnen über die Akkorde allein und
// setzen die N.C. an ihren Plätzen wieder ein.

/** Platz der Folge: Akkord oder N.C. (null). */
export type ChordSlot = Chord | null;

interface Packed {
  chords: Chord[];
  /** Platz je Akkord. */
  at: number[];
  keys?: (Key | null | undefined)[];
}

function pack(slots: readonly ChordSlot[], keys?: ChordKeys): Packed {
  const chords: Chord[] = [];
  const at: number[] = [];
  const k: (Key | null | undefined)[] = [];
  slots.forEach((c, i) => {
    if (!c) return;
    chords.push(c);
    at.push(i);
    k.push(keys?.[i]);
  });
  return { chords, at, keys: keys ? k : undefined };
}

function unpack(slots: readonly ChordSlot[], p: Packed, chords: readonly Chord[]): ChordSlot[] {
  const out = [...slots];
  p.at.forEach((i, k) => (out[i] = chords[k]));
  return out;
}

/** Akkord-Index des ersten Akkords ab Platz index (Bereichsgrenzen über Plätze → über Akkorde). */
function packedIndex(p: Packed, index: number): number {
  const k = p.at.findIndex((i) => i >= index);
  return k < 0 ? p.chords.length : k;
}

/** `revoiceChords` über Plätze: Bereich [from, to) in Plätzen, N.C. bleiben. */
export function revoiceSlots(
  slots: readonly ChordSlot[], style: LeadStyle, includePinned = false, from = 0, to = slots.length, keys?: ChordKeys,
  melody?: MelodyLimits,
): ChordSlot[] {
  const p = pack(slots, keys);
  if (!p.chords.length) return [...slots];
  const m = melody && p.at.map((i) => melody[i]);
  return unpack(slots, p, revoiceChords(p.chords, style, includePinned, packedIndex(p, from), packedIndex(p, to), p.keys, m));
}

/** `revoiceAt` über Plätze (index muss ein Akkord sein); Nachbarn = nächste Akkorde davor und danach. */
export function revoiceSlotAt(slots: readonly ChordSlot[], index: number, style: LeadStyle, keys?: ChordKeys): Chord {
  const p = pack(slots, keys);
  const k = p.at.indexOf(index);
  if (k < 0) throw new Error(`Kein Akkord an Platz ${index}`);
  return revoiceAt(p.chords, k, style, p.keys);
}

/** `migrateChords` über Plätze. */
export function migrateSlots(slots: readonly ChordSlot[], style: LeadStyle | null, keys?: ChordKeys, melody?: MelodyLimits): ChordSlot[] {
  const p = pack(slots, keys);
  return unpack(slots, p, migrateChords(p.chords, style, p.keys, melody && p.at.map((i) => melody[i])));
}

/** `compareRevoice` über Plätze (Bereich [from, to] inklusive, in Plätzen). */
export function compareRevoiceSlots(
  before: readonly ChordSlot[], after: readonly ChordSlot[], from: number, to: number, style: LeadStyle, keys?: ChordKeys,
): RevoiceComparison {
  const pb = pack(before, keys);
  const pa = pack(after, keys);
  const lo = packedIndex(pb, from);
  const hi = Math.max(lo, packedIndex(pb, to + 1) - 1);
  return compareRevoice(pb.chords, pa.chords, lo, hi, style, pb.keys);
}

/**
 * Bass-Vorschläge über Plätze (Index = Platz). Ein N.C. ist eine Zäsur: ein Vorschlag braucht Akkorde als direkte
 * Nachbarn (die Basslinie läuft sonst nicht hörbar stufenweise).
 */
export function bassSuggestionsOfSlots(
  slots: readonly ChordSlot[], style: LeadStyle | null, rejected: readonly string[], ids?: readonly string[], keys?: ChordKeys,
  melody?: MelodyLimits,
): BassSuggestion[] {
  const p = pack(slots, keys);
  const packedIds = ids ? p.at.map((i) => ids[i]) : undefined;
  return bassSuggestionsOf(p.chords, style, rejected, packedIds, p.keys, melody && p.at.map((i) => melody[i]))
    .filter((s) => p.at[s.index - 1] === p.at[s.index] - 1 && p.at[s.index + 1] === p.at[s.index] + 1)
    .map((s) => ({ ...s, index: p.at[s.index] }));
}

/** `applyBassSuggestion` über Plätze (s.index = Platz). */
export function applyBassSuggestionSlots(
  slots: readonly ChordSlot[], s: Pick<BassSuggestion, "index" | "inversion">, style: LeadStyle, keys?: ChordKeys, whole = false,
  melody?: MelodyLimits,
): ChordSlot[] | null {
  const p = pack(slots, keys);
  const k = p.at.indexOf(s.index);
  if (k < 0) return null;
  const out = applyBassSuggestion(p.chords, { index: k, inversion: s.inversion }, style, p.keys, whole, melody && p.at.map((i) => melody[i]));
  return out ? unpack(slots, p, out) : null;
}
