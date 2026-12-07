import type { Chord, Extension } from "../theory/chords";
import { findGrips, gripMatches } from "./find";
import { gripId, parseGripId, type Grip } from "./grip";
import type { Instrument } from "./instruments";

/** Gezeigte Griffe eines Akkords samt gewähltem Griff (Inspektor und Leadsheet). */
export interface GripChoice {
  /** Gefundene Griffe; ein passender gemerkter Griff außerhalb der Liste wird angehängt. */
  grips: readonly Grip[];
  /** Index des gewählten Griffs in `grips` (0 ohne passenden gemerkten Griff). */
  index: number;
  /** Gewählter Griff; null = kein spielbarer Griff. */
  grip: Grip | null;
  omitted: readonly Extension[];
  noBass: boolean;
}

/**
 * Griffwahl zum angezeigten Akkord (`displayChord`): der gemerkte Griff (`stored`, z. B. "x32000"), sofern er
 * (noch) zum Akkord passt, sonst Griff 1. Verglichen wird die Normalform (`gripId`), damit auch die
 * Bindestrich-Form ("x-3-2-0-1-0") den Listengriff trifft.
 */
export function chooseGrip(shown: Chord, instrument: Instrument, stored: string | null): GripChoice {
  const result = findGrips(shown, instrument);
  const parsed = stored ? parseGripId(stored, instrument) : null;
  const storedGrip = parsed && gripMatches(parsed, shown, instrument) ? parsed : null;
  const storedId = storedGrip ? gripId(storedGrip) : null;
  const inList = result.grips.some((g) => gripId(g) === storedId);
  const grips = storedGrip && !inList ? [...result.grips, storedGrip] : [...result.grips];
  const index = storedGrip ? Math.max(0, grips.findIndex((g) => gripId(g) === storedId)) : 0;
  return { grips, index, grip: grips[index] ?? null, omitted: result.omitted, noBass: result.noBass };
}
