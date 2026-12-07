// VexFlow wird erst bei Bedarf nachgeladen (eigener Chunk). Nur Typ-Importe oben – ein Wert-Import zöge VexFlow ins
// Haupt-Bundle.
import type { StaffChord, StaffNote } from "../notation";
import { smuflChordText } from "../notation/symbol";

export type VexFlowModule = typeof import("vexflow/bravura");

let loaded: VexFlowModule | null = null;
let pending: Promise<VexFlowModule> | null = null;

/** Höchstdauer des Nachladens (Chunk + Schriften); danach Fehler → „Erneut versuchen“ statt endloser Ladeanzeige. */
export const LOAD_TIMEOUT_MS = 15_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`VexFlow: Timeout (${ms} ms)`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Lädt VexFlow mit eingebetteten Schriften (Bravura für Noten, Academico für Text – offline, als data:-URL) und
 * wartet, bis beide Schriften bereit sind; vorher stimmen Textbreiten und Glyphen nicht. Das Modul-Promise wird
 * zwischengespeichert; nach einem Fehler oder dem Zeitlimit (LOAD_TIMEOUT_MS) startet der nächste Aufruf neu
 * („Erneut versuchen“). Kommt ein abgelaufener Ladevorgang doch noch an, gilt VexFlow danach als geladen.
 */
export function loadVexFlow(): Promise<VexFlowModule> {
  if (loaded) return Promise.resolve(loaded);
  if (!pending) {
    const p = withTimeout((async () => {
      const mod = await import("vexflow/bravura");
      // Der Einstieg „vexflow/bravura“ legt die FontFaces beim Import synchron an (Font.load); fonts.load wartet
      // auf genau diese Gesichter und liefert sie zurück (leer = Schrift nicht verfügbar).
      const [notation] = await Promise.all([document.fonts.load("30px Bravura"), document.fonts.load("12px Academico")]);
      if (!notation.length) throw new Error("VexFlow: Schrift Bravura nicht verfügbar");
      loaded = mod;
      return mod;
    })(), LOAD_TIMEOUT_MS);
    pending = p;
    p.catch(() => {
      if (pending === p) pending = null;
    });
  }
  return pending;
}

/** Bereits geladenes VexFlow (ohne zu warten), sonst null. */
export function loadedVexFlow(): VexFlowModule | null {
  return loaded;
}

/** Schwarz zeichnen; das CSS der Darstellungen färbt alle gefüllten/gestrichenen Elemente auf currentColor um. */
export const INK = { fillStyle: "#000", strokeStyle: "#000" };
/** Unsichtbarer Träger (leeres System bzw. Akkordsymbol ohne Noten im Violinschlüssel). */
export const HIDDEN = { fillStyle: "none", strokeStyle: "none" };

/** Senkrechter Bereich des Gezeichneten (Zeichenkoordinaten). */
export interface VerticalExtent {
  top: number;
  bottom: number;
}

/**
 * Senkrechter Inhalt aus VexFlows eigenen Maßen: Notenlinien (mit Rand für Schlüssel) und die Begrenzungsrahmen der
 * Noten samt Modifikatoren (Akkordsymbol, Vorzeichen, Hilfslinien-Noten). Nicht über SVG-getBBox: Notenköpfe,
 * Schlüssel und Klammer sind Bravura-Textzeichen, deren Text-Rahmen die riesigen Ober-/Unterlängen der Schrift
 * enthalten (viel Leerraum), und ausgeblendet liefert getBBox nichts.
 */
export function verticalExtent(
  staves: { getTopLineTopY(): number; getBottomLineBottomY(): number }[],
  notes: { getBoundingBox(): { getY(): number; getH(): number } }[],
  clefMargin = 14,
): VerticalExtent {
  let top = Math.min(...staves.map((s) => s.getTopLineTopY() - clefMargin));
  let bottom = Math.max(...staves.map((s) => s.getBottomLineBottomY() + clefMargin));
  for (const n of notes) {
    const b = n.getBoundingBox();
    top = Math.min(top, b.getY());
    bottom = Math.max(bottom, b.getY() + b.getH());
  }
  return { top, bottom };
}

/** Setzt die viewBox und ersetzt VexFlows Inline-Größen (die Größe bestimmt das CSS über die viewBox). */
export function fitSvg(host: HTMLElement, x: number, y: number, w: number, h: number): void {
  const svg = host.querySelector("svg");
  if (!svg) return;
  svg.removeAttribute("style");
  host.style.removeProperty("width");
  svg.setAttribute("viewBox", `${x} ${y} ${w} ${h}`);
  svg.setAttribute("width", String(Math.round(w)));
  svg.setAttribute("height", String(Math.round(h)));
}

/** Akkord als ganze Note (Vorzeichen ohne Tonart-Vorzeichnung); ohne Töne eine unsichtbare ganze Pause. */
function chordNote(VF: VexFlowModule, notes: StaffNote[], clef: "treble" | "bass") {
  if (!notes.length) {
    const rest = new VF.StaveNote({ clef, keys: [clef === "treble" ? "b/4" : "d/3"], duration: "wr" });
    rest.setKeyStyle(0, HIDDEN);
    return rest;
  }
  const note = new VF.StaveNote({ clef, keys: notes.map((n) => n.vexKey), duration: "w" });
  notes.forEach((n, i) => {
    if (n.accidental) note.addModifier(new VF.Accidental(n.accidental), i);
  });
  return note;
}

/**
 * Zeichnet einen Akkord im Klaviersystem (Violin- + Bassschlüssel, Klammer, ganze Noten, Akkordsymbol darüber)
 * als SVG in `host` und passt die viewBox an den gezeichneten Inhalt an (Hilfslinien, Akkordsymbol).
 */
export function drawGrandStaff(VF: VexFlowModule, host: HTMLElement, chord: StaffChord, symbol: string): void {
  host.replaceChildren();
  const W = 180;
  const H = 520;
  const X = 14;
  const TOP = 170;
  const GAP = 80;
  const renderer = new VF.Renderer(host as HTMLDivElement, VF.Renderer.Backends.SVG);
  renderer.resize(W, H);
  const ctx = renderer.getContext();
  const treble = new VF.Stave(X, TOP, W - X - 4).addClef("treble");
  const bass = new VF.Stave(X, TOP + GAP, W - X - 4).addClef("bass");
  VF.Stave.formatBegModifiers([treble, bass]);
  treble.setContext(ctx).draw();
  bass.setContext(ctx).draw();
  for (const type of ["brace", "singleLeft", "singleRight"] as const) {
    new VF.StaveConnector(treble, bass).setType(type).setContext(ctx).draw();
  }

  const top = chordNote(VF, chord.treble, "treble");
  const low = chordNote(VF, chord.bass, "bass");
  top.setStave(treble);
  low.setStave(bass);
  if (symbol) {
    const cs = new VF.ChordSymbol().addText(smuflChordText(symbol)).setFontSize(15);
    cs.setStyle(INK);
    top.addModifier(cs, 0);
  }
  const tv = new VF.Voice({ numBeats: 4, beatValue: 4 }).addTickables([top]);
  const bv = new VF.Voice({ numBeats: 4, beatValue: 4 }).addTickables([low]);
  const width = Math.max(40, treble.getNoteEndX() - treble.getNoteStartX() - 20);
  new VF.Formatter().joinVoices([tv]).joinVoices([bv]).format([tv, bv], width);
  tv.draw(ctx, treble);
  bv.draw(ctx, bass);

  // Auf den Inhalt zuschneiden (Notenlinien, Noten, Akkordsymbol) – unabhängig davon, ob das SVG sichtbar ist.
  const { top: y0, bottom: y1 } = verticalExtent([treble, bass], [top, low]);
  const pad = 6;
  fitSvg(host, 0, y0 - pad, W, y1 - y0 + 2 * pad);
}
