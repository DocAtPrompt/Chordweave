import type { VoiceLeading } from "../../store/leading";
import {
  QUALITIES, chordSymbol, detectionLabel, displayChord, pretty, type BassSuggestion, type Chord, type Violation, type ViolationKind,
} from "../../theory";
import type { Fmt } from "../fmt";

const KIND_ORDER: readonly ViolationKind[] = [
  "parallelOctaves", "parallelFifths", "antiParallel", "hiddenParallel", "leadingTone", "doubledLeadingTone", "seventh",
  "guideTone", "overlap", "range",
];

/** Regelverstöße je Art (feste Reihenfolge, nur vorkommende). */
export function violationCounts(vs: readonly Violation[]): { kind: ViolationKind; count: number }[] {
  return KIND_ORDER.map((kind) => ({ kind, count: vs.filter((v) => v.kind === kind).length })).filter((x) => x.count > 0);
}

/** Form-Schlüssel einer Umkehrung für den Hinweistext (Dreiklang: Sext-/Quartsext-, Septakkord: Quintsext- … ). */
export function inversionForm(chord: Chord, inversion: number): "triad1" | "triad2" | "seventh1" | "seventh2" | "seventh3" {
  const seventh = QUALITIES[chord.quality].intervals.length > 3;
  const inv = Math.max(1, Math.min(inversion, seventh ? 3 : 2));
  return seventh ? (`seventh${inv}` as "seventh1" | "seventh2" | "seventh3") : (`triad${inv}` as "triad1" | "triad2");
}


/** Eintrag der Stil-Auswahl mit Kurzbeschreibung: „Jazz/Pop · Terz und Septime führen“. */
export function voiceLeadingOptionText(f: Fmt, v: VoiceLeading): string {
  return f.t("header.voiceLeadingOption", { style: f.t(`header.voiceLeadingStyles.${v}`), hint: f.t(`header.voiceLeadingHints.${v}`) });
}

/** Basslinie Vorgänger – Akkord – Nachfolger: „C – B – A“. */
export function bassLineText(f: Fmt, names: readonly [string, string, string]): string {
  return f.t("voicing.suggestion.line", { a: pretty(names[0]), b: pretty(names[1]), c: pretty(names[2]) });
}

/** Erklärung eines Bass-Vorschlags: „G als Sextakkord (G/B): Bass stufenweise C – B – A statt Sprung“. */
export function bassSuggestionText(f: Fmt, s: BassSuggestion, chord: Chord): string {
  const shown = displayChord(chord);
  return f.t("voicing.suggestion.text", {
    chord: chordSymbol(shown),
    form: f.t(`voicing.suggestion.forms.${inversionForm(shown, s.inversion)}`),
    slash: detectionLabel({ ...shown, bass: undefined, inversion: s.inversion }),
    reason: f.t(`voicing.suggestion.reasons.${s.reason}`, { after: bassLineText(f, s.after) }),
  });
}

/** Regelverstöße als Aufzählung („2 Quintparallelen, 1× Leitton nicht aufgelöst“); leer ohne Verstöße. */
export function violationsText(f: Fmt, vs: readonly Violation[]): string {
  return violationCounts(vs)
    .map(({ kind, count }) => f.t(`voicing.violations.${kind}`, { count }))
    .join(", ");
}

/** Bewegung mit einer Nachkommastelle („2,6“ / „2.6“). */
export function movementText(f: Fmt, n: number): string {
  return f.num(n, 1);
}
