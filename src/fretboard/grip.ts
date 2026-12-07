import type { Instrument } from "./instruments";

/** Barré mit Finger 1 über die Saiten from…to (Saitenindizes, inklusive). */
export interface Barre {
  readonly fret: number;
  readonly from: number;
  readonly to: number;
}

/**
 * Griff: je Saite (Reihenfolge wie `Instrument.strings`) ein Bund, 0 = leer, null = stumm.
 * `baseFret` = oberster gezeigter Bund im Griffbild (1 = mit Sattel); das Griffbild zeigt 4 Bünde.
 * `fingers` je Saite 1–4 (Zeigefinger = 1), null bei leeren und stummen Saiten.
 * Händigkeit gehört nicht zum Griff (Linkshänder = gespiegelte Darstellung).
 */
export interface Grip {
  readonly frets: readonly (number | null)[];
  readonly baseFret: number;
  readonly barre?: Barre;
  readonly fingers: readonly (number | null)[];
}

/** Größter Abstand zwischen gegriffenen Bünden (leere Saiten zählen nicht): 3 = vier Bünde. */
export const MAX_STRETCH = 3;
export const MAX_FINGERS = 4;
/** Mindestzahl klingender Saiten eines Griffs. */
export const MIN_STRINGS = 3;
/** Ab so vielen Tönen im tiefsten Bund greift Finger 1 sie als Barré (auch bei ≤ 4 Tönen). */
const SMALL_BARRE = 3;

/** Verteilt Finger ab `first` nach Bund (aufsteigend) und Saite, möglichst ein Finger pro Bund ab `base`. */
function assign(fingers: (number | null)[], notes: { s: number; f: number }[], first: number, base: number): void {
  notes.sort((a, b) => a.f - b.f || a.s - b.s);
  let prev = first - 1;
  notes.forEach((n, i) => {
    const room = MAX_FINGERS - (notes.length - 1 - i);
    const finger = Math.min(Math.max(prev + 1, first + n.f - base), room);
    fingers[n.s] = finger;
    prev = finger;
  });
}

/**
 * Fingersatz: Barré mit Finger 1 im tiefsten Bund, wenn sonst mehr als 4 Finger nötig wären oder
 * ≥ 3 Töne in diesem Bund liegen (Ukulele 2222, Gitarre xx3111) – sofern ein Barré dort zulässig ist; sonst ein
 * Finger je Ton nach Bund (aufsteigend) und Saite. null = mit 4 Fingern nicht greifbar.
 */
export function fingering(frets: readonly (number | null)[]): { fingers: (number | null)[]; barre?: Barre } | null {
  const notes = frets.flatMap((f, s) => (f !== null && f > 0 ? [{ s, f }] : []));
  if (notes.length === 0) return { fingers: frets.map(() => null) };
  const min = Math.min(...notes.map((n) => n.f));
  if (notes.length <= MAX_FINGERS) {
    if (notes.filter((n) => n.f === min).length >= SMALL_BARRE) {
      const b = barreFingering(frets, notes, min);
      if (b) return b;
    }
    const fingers: (number | null)[] = frets.map(() => null);
    assign(fingers, notes, 1, min);
    return { fingers };
  }
  return barreFingering(frets, notes, min);
}

/**
 * Barré mit Finger 1 im tiefsten Bund über alle Saiten zwischen dessen äußersten Vorkommen (keine leere/stumme
 * Saite darunter, keine leere Saite oberhalb), höchstens 3 weitere Finger. null = so nicht greifbar.
 */
function barreFingering(
  frets: readonly (number | null)[],
  notes: { s: number; f: number }[],
  min: number,
): { fingers: (number | null)[]; barre: Barre } | null {
  const at = notes.filter((n) => n.f === min).map((n) => n.s);
  const from = at[0];
  const to = at[at.length - 1];
  if (from === to) return null;
  for (let s = from; s <= to; s++) if (frets[s] === null || frets[s] === 0) return null;
  for (let s = to + 1; s < frets.length; s++) if (frets[s] === 0) return null;
  const rest = notes.filter((n) => n.f > min);
  if (rest.length > MAX_FINGERS - 1) return null;
  const fingers: (number | null)[] = frets.map(() => null);
  for (let s = from; s <= to; s++) if (frets[s] === min) fingers[s] = 1;
  assign(fingers, rest, 2, min + 1);
  return { fingers, barre: { fret: min, from, to } };
}

/** Baut einen Griff aus Bünden (Fingersatz, baseFret); null bei Spannweite > 4 Bünde oder > 4 Fingern. */
export function buildGrip(frets: readonly (number | null)[]): Grip | null {
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  const min = fretted.length ? Math.min(...fretted) : 0;
  const max = fretted.length ? Math.max(...fretted) : 0;
  if (max - min > MAX_STRETCH) return null;
  const fing = fingering(frets);
  if (!fing) return null;
  const baseFret = max <= 4 ? 1 : min;
  return fing.barre
    ? { frets: [...frets], baseFret, barre: fing.barre, fingers: fing.fingers }
    : { frets: [...frets], baseFret, fingers: fing.fingers };
}

/** Klingende MIDI-Töne, tief → hoch. */
export function gripNotes(grip: Pick<Grip, "frets">, instrument: Instrument): number[] {
  return grip.frets
    .flatMap((f, s) => (f === null ? [] : [instrument.strings[s] + f]))
    .sort((a, b) => a - b);
}

/**
 * Text eines Griffs je Saite in Saitenreihenfolge: `x` = stumm, Zahl = Bund.
 * Alle Bünde < 10 → ein Zeichen je Saite (`"x32010"`); sonst Saiten mit `-` getrennt (`"x-10-12-12-11-x"`).
 */
export function gripId(grip: Pick<Grip, "frets">): string {
  const parts = grip.frets.map((f) => (f === null ? "x" : String(f)));
  return grip.frets.some((f) => f !== null && f >= 10) ? parts.join("-") : parts.join("");
}

const TOKEN = /^(x|0|[1-9]\d?)$/;

/**
 * Liest einen Griff-Text (beide Formen von `gripId`, die Bindestrich-Form auch mit einstelligen Bünden).
 * null bei falschem Format, falscher Saitenzahl, Bund > maxFret, weniger als MIN_STRINGS klingenden Saiten
 * oder unspielbarem Griff.
 */
export function parseGripId(id: string, instrument: Instrument): Grip | null {
  const tokens = id.includes("-") ? id.split("-") : [...id];
  if (tokens.length !== instrument.strings.length || !tokens.every((t) => TOKEN.test(t))) return null;
  const frets = tokens.map((t) => (t === "x" ? null : Number(t)));
  if (frets.some((f) => f !== null && f > instrument.maxFret)) return null;
  if (frets.filter((f) => f !== null).length < MIN_STRINGS) return null;
  return buildGrip(frets);
}
