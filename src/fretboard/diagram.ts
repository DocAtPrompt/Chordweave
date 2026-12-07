import type { Grip } from "./grip";

/** Im Griffbild gezeigte Bünde (Spannweite eines Griffs ≤ 4 Bünde, siehe MAX_STRETCH). */
export const DIAGRAM_FRETS = 4;

/** Maße des Griffbilds in SVG-Einheiten. */
export const DIAGRAM = {
  stringGap: 14,
  fretGap: 18,
  /** Rand links/rechts neben der äußeren Saite. */
  side: 10,
  /** Platz über dem Sattel für × und ○. */
  top: 18,
  bottom: 6,
  /** Platz rechts für die Bundangabe („5. Bund“). */
  label: 40,
  dot: 5.5,
} as const;

export interface DiagramDot {
  x: number;
  y: number;
  /** Fingernummer 1–4 (null, wenn unbekannt). */
  finger: number | null;
}

export interface DiagramMarker {
  x: number;
  y: number;
  kind: "mute" | "open";
}

/** Geometrie eines Griffbilds, rein und ohne Text – Beschriftungen setzt die Darstellung. */
export interface GripDiagram {
  width: number;
  height: number;
  /** x je Saite in Saitenreihenfolge des Instruments (Linkshänder: gespiegelt). */
  strings: number[];
  /** y der Bundstäbchen von oben (Sattel bzw. obere Kante) nach unten, DIAGRAM_FRETS + 1 Linien. */
  frets: number[];
  /** Linke und rechte Kante des Gitters (äußere Saiten). */
  left: number;
  right: number;
  /** Dicker Sattel (Griff ab dem 1. Bund), sonst Bundangabe. */
  nut: boolean;
  /** Oberster gezeigter Bund (für die Bundangabe, nur ohne Sattel sinnvoll). */
  baseFret: number;
  /** Position der Bundangabe neben der ersten Bundreihe. */
  labelX: number;
  labelY: number;
  markers: DiagramMarker[];
  dots: DiagramDot[];
  barre: { x1: number; x2: number; y: number; finger: number } | null;
}

/**
 * Griffbild-Geometrie: Saiten senkrecht (tiefste Saite links, Linkshänder gespiegelt), Bünde waagrecht, × / ○ über
 * dem Sattel, Punkte mittig zwischen den Bundstäbchen, Barré als Balken über die Saiten from…to.
 */
export function gripDiagram(grip: Grip, leftHanded = false): GripDiagram {
  const { stringGap, fretGap, side, top, bottom, label } = DIAGRAM;
  const n = grip.frets.length;
  const grid = (n - 1) * stringGap;
  const left = side;
  const right = side + grid;
  const strings = grip.frets.map((_, s) => left + (leftHanded ? n - 1 - s : s) * stringGap);
  const frets = Array.from({ length: DIAGRAM_FRETS + 1 }, (_, i) => top + i * fretGap);
  const rowY = (fret: number) => top + (fret - grip.baseFret + 0.5) * fretGap;
  const inBarre = (s: number) =>
    !!grip.barre && s >= grip.barre.from && s <= grip.barre.to && grip.frets[s] === grip.barre.fret;
  const markers: DiagramMarker[] = [];
  const dots: DiagramDot[] = [];
  grip.frets.forEach((f, s) => {
    if (f === null) markers.push({ x: strings[s], y: top - 8, kind: "mute" });
    else if (f === 0) markers.push({ x: strings[s], y: top - 8, kind: "open" });
    else if (!inBarre(s)) dots.push({ x: strings[s], y: rowY(f), finger: grip.fingers[s] ?? null });
  });
  let barre: GripDiagram["barre"] = null;
  if (grip.barre) {
    const xs = [strings[grip.barre.from], strings[grip.barre.to]];
    barre = { x1: Math.min(...xs), x2: Math.max(...xs), y: rowY(grip.barre.fret), finger: 1 };
  }
  return {
    width: right + side + label,
    height: top + DIAGRAM_FRETS * fretGap + bottom,
    strings,
    frets,
    left,
    right,
    nut: grip.baseFret === 1,
    baseFret: grip.baseFret,
    labelX: right + side - 2,
    labelY: top + fretGap * 0.5 + 3,
    markers,
    dots,
    barre,
  };
}
