import { analyze, fitsKey } from "./analysis";
import { chordSymbol, makeChord, type Chord, type Quality } from "./chords";
import { diatonicChordsShared } from "./diatonic";
import { isMajorLike } from "./functions";
import { chroma, pcDistance, simpleName, simplifyDouble, transpose } from "./notes";
import type { Key } from "./scales";

/** Art einer Route (Name: i18n `modulate.routes.<kind>`). */
export type RouteKind = "pivot" | "dominant" | "iiV" | "chromatic" | "direct";
export const ROUTE_KINDS: readonly RouteKind[] = ["pivot", "dominant", "iiV", "chromatic", "direct"];

export interface ModulationRoute {
  kind: RouteKind;
  chords: Chord[];
  beats: number[];
  /** Ein Grund je Route (Text über i18n). */
  reason: ModulationReason;
}

/** Begründung einer Route; Stufen (`inFrom`/`inTo`) in Stufen-Notation. */
export type ModulationReason =
  | { kind: "pivot"; pivot: Chord; inFrom: string; fromKey: Key; inTo: string; toKey: Key }
  | { kind: "dominant"; chord: Chord; toKey: Key }
  | { kind: "iiV"; ii: Chord; v: Chord; toKey: Key }
  /** approach führt als Leittonakkord halbtonaufwärts zur Tonika */
  | { kind: "leadingToneChord"; approach: Chord; tonic: Chord }
  /** approach löst als Tritonus-Substitut halbtonabwärts zur Tonika auf */
  | { kind: "tritoneSub"; approach: Chord; tonic: Chord }
  | { kind: "direct"; toKey: Key };

// Bevorzugte Pivot-Stufen der Zieltonart (Halbtöne über ihrer Tonika); nicht das ii – das ist die ii–V-Route.
const PIVOT_MAJOR = [5, 9, 4];
const PIVOT_MINOR = [5, 8, 3];

const sameKey = (a: Key, b: Key) => chroma(a.tonic) === chroma(b.tonic) && a.scale === b.scale;

function degreeChord(key: Key, semis: number, sevenths: boolean): Chord | undefined {
  const found = diatonicChordsShared(key, sevenths).find((c) => pcDistance(key.tonic, c.root) === semis);
  return found ? makeChord(found.root, found.quality) : undefined;
}

/**
 * Routen vom Bezugsakkord (from) in die Zieltonart; jede endet auf deren Tonika. Septakkorde, wenn sevenths,
 * die Dominante immer als V7. Gleiche Tonart → keine Routen.
 */
export function modulationRoutes(from: Chord | null, fromKey: Key, toKey: Key, sevenths: boolean): ModulationRoute[] {
  if (sameKey(fromKey, toKey)) return [];
  const minorTarget = !isMajorLike(toKey);
  const tonic = degreeChord(toKey, 0, sevenths) ?? makeChord(toKey.tonic, minorTarget ? "m" : "maj");
  const v7 = makeChord(transpose(toKey.tonic, "5P"), "7");
  const iiQuality: Quality = minorTarget ? (sevenths ? "m7b5" : "dim") : sevenths ? "m7" : "m";
  const ii = makeChord(transpose(toKey.tonic, "2M"), iiQuality);
  const routes: ModulationRoute[] = [];

  const pivots = (minorTarget ? PIVOT_MINOR : PIVOT_MAJOR)
    .map((s) => degreeChord(toKey, s, sevenths))
    .filter((c): c is Chord => !!c && fitsKey(c, fromKey) && pcDistance(fromKey.tonic, c.root) !== 0);
  const pivot = pivots[0];
  if (pivot) {
    const inFrom = analyze(pivot, fromKey).roman;
    const inTo = analyze(pivot, toKey).roman;
    routes.push({
      kind: "pivot",
      chords: [pivot, v7, tonic],
      beats: [2, 2, 4],
      reason: { kind: "pivot", pivot, inFrom, fromKey, inTo, toKey },
    });
  }

  routes.push({
    kind: "dominant",
    chords: [v7, tonic],
    beats: [4, 4],
    reason: { kind: "dominant", chord: v7, toKey },
  });

  routes.push({
    kind: "iiV",
    chords: [ii, v7, tonic],
    beats: [2, 2, 4],
    reason: { kind: "iiV", ii, v: v7, toKey },
  });

  const subV = makeChord(simpleName(transpose(toKey.tonic, "2m")), "7");
  const onSub = !!from && chroma(from.root) === chroma(subV.root);
  const approach = onSub ? makeChord(simplifyDouble(transpose(toKey.tonic, "7M")), "dim7") : subV;
  routes.push({
    kind: "chromatic",
    chords: [approach, tonic],
    beats: [4, 4],
    reason: { kind: onSub ? "leadingToneChord" : "tritoneSub", approach, tonic },
  });

  routes.push({
    kind: "direct",
    chords: [tonic],
    beats: [4],
    reason: { kind: "direct", toKey },
  });
  // Identische Routen entfallen (die erste bleibt).
  const seen = new Set<string>();
  return routes.filter((r) => {
    const id = r.chords.map(chordSymbol).join(" ") + "|" + r.beats.join(" ");
    return !seen.has(id) && !!seen.add(id);
  });
}
