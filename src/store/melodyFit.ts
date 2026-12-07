// Reibungen der Melodie in der Folge, rein: klingende Melodie × klingende Akkorde × Tonart je Akkord × Betonung aus der
// Takt-Abbildung. Grundlage der Markierung in der Melodiespur und des Hinweises „≈“ am Akkord.
import { barBeats, pulses, strongPulse, type Meter } from "../meter";
import { DEFAULT_PULSE, melodyFitsOver, type FitSpan, type Key, type MelodyBeat, type MelodyFitAt } from "../theory";
import { soundingMelody, type AbsNote } from "./melody";
import { barMap, itemKeys, startBeats, type Bar, type TimelineItem } from "./progression";

/** Reibung einer klingenden Note über einem Akkord (Teil von `MelodyFitAt` mit `kind: "friction"`). */
export type MelodyFriction = Extract<MelodyFitAt, { kind: "friction" }>;

export interface MelodyFrictions {
  /** Klingende Melodie (wie `soundingMelody`); die Indizes unten beziehen sich darauf. */
  notes: AbsNote[];
  /** Je klingender Note ihre Reibungen (meist höchstens eine; ein gehaltener Ton kann über mehreren Akkorden reiben). */
  byNote: MelodyFriction[][];
  /** Je Timeline-Element die Reibungen der Noten, die über ihm klingen (Index wie `items`; N.C. leer). */
  byItem: MelodyFriction[][];
}

const EPS = 1e-9;

/** Zählzeiten einer Taktart ab Taktanfang mit ihrer Länge und die schwere Zählzeit (gemerkt je Taktart-Objekt). */
interface MeterBeats {
  starts: number[];
  lengths: number[];
  strong: number | null;
}
const meterBeats = new WeakMap<Meter, MeterBeats>();
function beatsOf(m: Meter): MeterBeats {
  const cached = meterBeats.get(m);
  if (cached) return cached;
  const starts = pulses(m);
  const out = { starts, lengths: starts.map((p, i) => (starts[i + 1] ?? barBeats(m)) - p), strong: strongPulse(m) };
  meterBeats.set(m, out);
  return out;
}

/**
 * Betonungsstufe und Zählzeit-Länge einer Position nach der Takt-Abbildung: Taktanfang „downbeat“, schwere Zählzeit
 * „strong“ (`strongPulse` der Taktart: 3 in 4/4, 4 in 6/4, zweite Gruppe in 6/8, Mitte in 12/8), übrige Zählzeiten
 * „light“ (x/4 jede Viertel, x/8 die Gruppenanfänge), sonst „offbeat“. Verkürzte Takte: Anfang = Eins, der Rest nach
 * ihrer Taktart bis zum Ende (`Bar.pulses`). Zählzeit-Länge = Länge der Zählzeit, in der die Position liegt (Viertel
 * bzw. Gruppe, nach der Taktart, nicht gekürzt). Hinter der letzten Zählzeit der Abbildung unbetont.
 */
export function accentIn(bars: readonly Bar[]): (beat: number) => MelodyBeat {
  let b = 0;
  return (beat) => {
    if (b >= bars.length || bars[b].start > beat + EPS) b = 0;
    while (b + 1 < bars.length && bars[b + 1].start <= beat + EPS) b++;
    const bar = bars[b];
    if (!bar) return { accent: "offbeat", pulse: DEFAULT_PULSE };
    const mb = beatsOf(bar.meter);
    const off = beat - bar.start;
    let i = 0;
    while (i + 1 < mb.starts.length && mb.starts[i + 1] <= off + EPS) i++;
    const pulse = mb.lengths[i] ?? DEFAULT_PULSE;
    if (Math.abs(off) < EPS) return { accent: "downbeat", pulse };
    if (!bar.pulses.some((p) => Math.abs(p - beat) < EPS)) return { accent: "offbeat", pulse };
    return { accent: mb.strong !== null && Math.abs(off - mb.strong) < EPS ? "strong" : "light", pulse };
  };
}

/**
 * Reibungen der Melodie: jede klingende Note über jedem Akkord, unter dem sie klingt (`melodyFitsOver`), in der Tonart
 * des Akkords und mit der Betonung der Takt-Abbildung (`meter` = Anfangstaktart, `key` = Anfangstonart). N.C. und
 * Noten hinter dem Ende der Folge erzeugen keine.
 */
export function melodyFrictions(items: readonly TimelineItem[], meter: Meter, key: Key): MelodyFrictions {
  const list = items as TimelineItem[];
  const notes = soundingMelody(list);
  const byNote: MelodyFriction[][] = notes.map(() => []);
  const byItem: MelodyFriction[][] = items.map(() => []);
  if (!notes.length) return { notes, byNote, byItem };
  const starts = startBeats(list);
  const keys = itemKeys(list, key);
  const spans: FitSpan[] = items.map((item, i) => ({ start: starts[i], beats: item.beats, chord: item.chord, key: keys[i] }));
  for (const f of melodyFitsOver(notes, spans, accentIn(barMap(list, meter)))) {
    if (f.kind !== "friction") continue;
    byNote[f.note].push(f);
    byItem[f.span].push(f);
  }
  return { notes, byNote, byItem };
}
