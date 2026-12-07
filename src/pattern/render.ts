import { chroma, splitVoices, voiceChord, type Chord } from "../theory";
import { barMap, startBeats, type Bar, type TimelineItem } from "../store/progression";
import { DEFAULT_METER, metersEqual, type Meter } from "../meter";
import { NOTE_GAP, type NoteEvent, type NotePart } from "../transport/events";
import { stepsPerBar, type Pattern } from "./model";
import { DEFAULT_PRESET_ID, PRESETS } from "./presets";

/** Ein Pattern-Schritt ist eine 16tel (in jeder Taktart; Schritte je Takt: `stepsPerBar`). */
export const STEP_BEATS = 0.25;
/**
 * Abstand der Anschläge beim Strum. Auch für das Vorhören mit Samples: der längste Strum (6 Saiten, 5 × 15 = 75 ms)
 * muss innerhalb des smplr-Lookaheads (200 ms) bleiben, sonst entgehen späte Stimmen captureGains (audio/samples.ts;
 * Test in samples.test.ts).
 */
export const STRUM_MS = 15;
/** Tiefster Basston (E1). */
export const MIN_BASS = 28;

export interface RenderOptions {
  patterns: Pattern[];
  defaultPatternId: string;
  bpm: number;
  seed: number;
  /** Blockakkorde als Strum anschlagen (Gitarren-Sounds). */
  strumBlocks?: boolean;
  /** Anfangstaktart der Folge (Takt-Abbildung); ohne Angabe 4/4. Wechsel stehen an den Akkorden. */
  meter?: Meter;
}

/**
 * Takt-Abbildung für Patterns: je Takt der Index seit dem letzten Taktartwechsel (bzw. seit Beat 0). Ein Wechsel auf
 * die gleiche Taktart steht nach den Aufräumregeln nur mitten im Takt („Taktanfang hier“) – der Takt
 * davor ist dann verkürzt, die Zählung beginnt also auch dort neu.
 */
export function sectionBarIndices(bars: readonly Bar[]): number[] {
  const out: number[] = [];
  bars.forEach((b, i) => out.push(i > 0 && metersEqual(bars[i - 1].meter, b.meter) && !bars[i - 1].short ? out[i - 1] + 1 : 0));
  return out;
}

/**
 * Pattern-Schritt zum globalen 16tel g: Schritt relativ zum Taktanfang aus der Takt-Abbildung; der
 * Pattern-Takt zählt ab dem letzten Taktartwechsel. Ist der Takt länger als der Pattern-Takt, beginnt dieser im Rest
 * von vorn; ist er kürzer, entfällt der Rest des Pattern-Takts. `cursor` merkt den Takt für fortlaufende Abfragen.
 */
export function patternStep(
  g: number, p: Pick<Pattern, "bars" | "meter">, bars: readonly Bar[], sectionIdx: readonly number[], cursor = { bar: 0 },
): number {
  const beat = g * STEP_BEATS;
  let b = Math.min(cursor.bar, bars.length - 1);
  if (b > 0 && bars[b].start > beat + 1e-9) b = 0;
  while (b + 1 < bars.length && bars[b + 1].start <= beat + 1e-9) b++;
  cursor.bar = b;
  const per = stepsPerBar(p.meter);
  const inBar = Math.max(0, Math.round((beat - bars[b].start) / STEP_BEATS));
  return (sectionIdx[b] % p.bars) * per + (inBar % per);
}

/** Pattern-Schritt an einer Position in Beats (Playhead im Pattern-Editor); ohne Takte wie 4/4 ab 0. */
export function patternStepAt(position: number, p: Pick<Pattern, "bars" | "meter" | "steps">, bars: readonly Bar[]): number {
  const map = bars.length ? bars : barMap([], DEFAULT_METER);
  const g = Math.floor(Math.max(0, position) / STEP_BEATS + 1e-9);
  return patternStep(g, p, map, sectionBarIndices(map)) % Math.max(1, p.steps.length);
}

const HOLD = PRESETS.find((p) => p.id === `preset-${DEFAULT_PRESET_ID}`)!;

/** Deterministische Pseudozufallszahl in [0, 1) aus Seed und zwei Indizes. */
export function hashRandom(seed: number, a: number, b: number): number {
  let t = (seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca77)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Grundton bzw. Slash-Bass mindestens eine Oktave unter dem tiefsten Akkordton, nicht unter MIN_BASS
 * (an der Untergrenze darf er dann näher am Akkord liegen).
 */
export function bassNote(chordNotes: number[], chord: Chord): number {
  const pc = chroma(chord.bass ?? chord.root);
  let b = chordNotes[0] - 1;
  while (((b % 12) + 12) % 12 !== pc) b--;
  if (chordNotes[0] - b < 12) b -= 12;
  while (b < MIN_BASS) b += 12;
  return b;
}

function arpSequence(p: Pattern, notes: number[]): number[] {
  if (p.mode === "arpDown") return [...notes].reverse();
  if (p.mode === "arpUpDown") return [...notes, ...notes.slice(1, -1).reverse()];
  return notes;
}

interface Row {
  id: number;
  part: NotePart;
  on: (g: number) => boolean;
  /** Töne (mit Versatz in Beats) für den k-ten Anschlag der Zeile innerhalb des Akkords; span = Tonlänge in Beats. */
  pick: (k: number, span: number) => { midi: number; offset: number }[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function renderEvents(items: TimelineItem[], opts: RenderOptions): NoteEvent[] {
  const byId = new Map(opts.patterns.map((p) => [p.id, p]));
  const fallback = byId.get(opts.defaultPatternId) ?? HOLD;
  const beatsPerMs = opts.bpm / 60000;
  const starts = startBeats(items);
  const bars = barMap(items, opts.meter ?? DEFAULT_METER);
  const sectionIdx = sectionBarIndices(bars);
  const cursor = { bar: 0 };
  const out: NoteEvent[] = [];

  items.forEach((item, idx) => {
    // N.C. spielt kein Pattern; das Taktraster läuft weiter.
    const chord = item.chord;
    if (!chord) return;
    const p = (item.patternId && byId.get(item.patternId)) || fallback;
    const notes = [...voiceChord(chord)].sort((a, b) => a - b);
    if (!notes.length) return;
    const s = starts[idx];
    const e = s + item.beats;
    const first = Math.ceil(s / STEP_BEATS - 1e-9);
    const last = Math.ceil(e / STEP_BEATS - 1e-9);
    // Pattern-Schritt je globalem 16tel des Akkords (Takt-Abbildung); außerhalb [first, last) Schritt 0.
    // Modulo der Schrittzahl nur als Sicherheitsnetz (geprüfte Patterns haben bars × stepsPerBar Schritte).
    const n = Math.max(1, p.steps.length);
    const steps = Array.from({ length: Math.max(0, last - first) }, (_, k) => patternStep(first + k, p, bars, sectionIdx, cursor) % n);
    const at = (g: number) => steps[g - first] ?? 0;
    const stepTime = (g: number) => g * STEP_BEATS + (g % 2 === 1 ? p.swing * STEP_BEATS : 0);

    const rows: Row[] = [];
    if (p.voiceGrid) {
      const grid = p.voiceGrid;
      // Neue Darstellung: Bass-Zeile = getrennter Bass, Stimmen = Oberstimmen. Alte Darstellung: im Raster ist
      // der Slash-Bass nur Bass, keine zusätzliche tiefste Stimme.
      const split = chord.split && !chord.customNotes?.length ? splitVoices(chord) : null;
      const voices = split
        ? split.upper
        : chord.bass && !chord.customNotes?.length
          ? [...voiceChord({ ...chord, bass: undefined })].sort((a, b) => a - b)
          : notes;
      const bass = split ? split.bass : bassNote(voices, chord);
      rows.push({ id: 0, part: "bass", on: (g) => grid.bass[at(g)], pick: () => [{ midi: bass, offset: 0 }] });
      grid.voices.forEach((row, k) => {
        rows.push({
          id: k + 1,
          part: "chord",
          on: (g) => row[at(g)],
          pick: () => (voices[k] === undefined ? [] : [{ midi: voices[k], offset: 0 }]),
        });
      });
    } else {
      const strumBeats = STRUM_MS * beatsPerMs;
      const seq = arpSequence(p, notes);
      rows.push({
        id: 0,
        part: "chord",
        on: (g) => p.steps[at(g)].on,
        pick: (k, span) => {
          const strum = p.mode === "strum" || (p.mode === "block" && !!opts.strumBlocks);
          if (!strum && p.mode === "block") return notes.map((midi) => ({ midi, offset: 0 }));
          if (strum) {
            // Bei kurzen Anschlägen gestaucht, damit alle Töne klingen.
            const d = Math.min(strumBeats, (span * 0.5) / Math.max(1, notes.length - 1));
            return notes.map((midi, i) => ({ midi, offset: i * d }));
          }
          return [{ midi: seq[k % seq.length], offset: 0 }];
        },
      });
    }

    // Anker: Akkord ohne Anschlag auf seinem ersten Schritt wird dort trotzdem angeschlagen.
    // Entscheidend sind nur die Akkordzeilen; ein Bass-Anschlag allein unterdrückt den Anker nicht.
    const anchored =
      p.anchor &&
      first < last &&
      !rows.some((r) => r.part === "chord" && r.on(first) && r.pick(0, Infinity).length > 0);
    const usesBass = !!p.voiceGrid?.bass.some(Boolean);

    for (const row of rows) {
      const forced = anchored && (row.part === "chord" || usesBass);
      const hits: number[] = [];
      for (let g = first; g < last; g++) if (row.on(g) || (forced && g === first)) hits.push(g);
      // Erst alle Anschlagzeiten der Zeile, dann die Enden: Ein Ton endet vor dem (verschobenen) nächsten.
      // Der Jitter ist auf den halben Abstand zu den Nachbarn (abzüglich Lücke und Mindestlänge) begrenzt,
      // damit die Reihenfolge erhalten bleibt und jeder Ton mindestens NOTE_GAP lang klingt.
      const base = hits.map(stepTime);
      const t = hits.map((g, k) => {
        if (!p.humanize.timingMs) return Math.max(s, base[k]);
        const left = k > 0 ? base[k] - base[k - 1] : Infinity;
        const right = (k + 1 < hits.length ? base[k + 1] : e) - base[k];
        const limit = Math.max(0, (Math.min(left, right) - 2 * NOTE_GAP) / 2);
        const jitter = (hashRandom(opts.seed, g, row.id) * 2 - 1) * p.humanize.timingMs * beatsPerMs;
        return Math.max(s, base[k] + clamp(jitter, -limit, limit));
      });
      hits.forEach((g, k) => {
        const t0 = t[k];
        const end = Math.min(t[k + 1] ?? e, e) - NOTE_GAP;
        let velocity = p.steps[at(g)].velocity;
        if (p.humanize.velocityPct) {
          const r = hashRandom(opts.seed, g, row.id + 100) * 2 - 1;
          velocity = clamp(velocity * (1 + (r * p.humanize.velocityPct) / 100), 0.05, 1);
        }
        for (const { midi, offset } of row.pick(k, end - t0)) {
          const time = t0 + offset;
          if (end - time > 0) out.push({ midi, time, duration: end - time, velocity, part: row.part });
        }
      });
    }
  });

  return out.sort((a, b) => a.time - b.time || a.midi - b.midi);
}
