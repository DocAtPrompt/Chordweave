// Notenzeilen des Leadsheets. Nur Typ-Importe von VexFlow – das Modul kommt über loadVexFlow().
import type { Meter } from "../meter";
import {
  barSig, keySignature, lineGeometry, lineStartsTied, slashUnits, voiceBar,
  type LeadsheetBar, type LeadsheetLine, type MelodyPart, type StaffChord, type StaffNote,
} from "../notation";
import { smuflChordText } from "../notation/symbol";
import type { Key } from "../theory";
import { HIDDEN, INK, fitSvg, verticalExtent, type VexFlowModule } from "./vexflow";

type StaveNote = InstanceType<VexFlowModule["StaveNote"]>;
type ChordSymbolMod = InstanceType<VexFlowModule["ChordSymbol"]>;
type Stave = InstanceType<VexFlowModule["Stave"]>;

/** Zeichenbreite einer Zeile; das SVG skaliert per CSS auf die Seitenbreite. */
export const LINE_WIDTH = 680;
/** Takte pro Zeile. */
export const BARS_PER_LINE = 4;

export interface LeadsheetLineSpec {
  /** Takte mit Taktart, Länge und Taktangabe (`bar.timeSig`: am Anfang, an Wechseln, bei verkürzten Takten). */
  line: LeadsheetLine;
  notation: "slashes" | "voicings" | "melody";
  /** Melodie je Takt (Index wie `bar.index`; nur „mit Melodie“, `melodyLeadsheetLayout`). */
  melody?: readonly (readonly MelodyPart[])[] | null;
  /** Violinschlüssel mit unterlegter 8 (tiefe Melodie, nur „mit Melodie“). */
  clef8vb?: boolean;
  /** Akkordsymbol je Akkord (Index wie in der Akkordliste). */
  symbols: readonly string[];
  /**
   * Klaviersystem je Akkord in der Schreibweise einer Tonart (nur Voicing-Modus); gefragt wird mit der notierten
   * Tonart des Takts (`bar.key`).
   */
  staffs: ((itemIndex: number, key: Key) => StaffChord) | null;
  /** Zwei Zeilen unter dem Akkord (Stufe, Kurzform) je Akkord; null = ohne. */
  labels: readonly (readonly [string, string])[] | null;
  /** Hinweis über dem Wechselakkord („→ G Dur“) je Akkord; null = kein Wechsel an diesem Akkord. */
  keyMarks?: readonly (string | null)[];
}

const TOP = 90;
const GAP = 90;
const X0 = 16;
const SYMBOL_SIZE = 14;
/** Mindestlänge eines halben Haltebogens am Zeilenrand. */
export const HALF_TIE = 18;
/** Zusätzlicher Platz vor der ersten Note einer Zeile, die mit einem halben Bogen beginnt. */
const TIED_START_ROOM = 12;
/** Grundlinie der Stufen-Zeile unter der untersten Notenlinie (gleich in beiden Modi) bzw. unter der tiefsten Note. */
const LABEL_BELOW_STAVE = 20;
const LABEL_BELOW_NOTE = 12;

/**
 * Abstand der ersten Note eines Takts vom Notenanfang des Takts (VexFlow `Stave.padding`): dort steht das Akkordsymbol
 * über einer Ganztaktpause – wie über einer Note auf Zählzeit 1.
 */
const FIRST_NOTE_PAD = 12;
/** Abstand zwischen Hinweis „→ G Dur“ (12 px, Textschrift) und der Grundlinie der Akkordsymbole. */
const KEY_MARK_ABOVE = 18;
/** Oberlänge des Hinweises über seiner Grundlinie (Sichtbereich der Zeile). */
const KEY_MARK_ASCENT = 13;

/** Taktangabe als VexFlow-Text („7/8“). */
const timeSpec = (m: Meter) => `${m.num}/${m.den}`;

/**
 * Zeilenanfang: Schlüssel, Vorzeichnung der notierten Tonart des ersten Takts und – falls der Takt eine trägt – die
 * Taktangabe (am Stückanfang bzw. bei einem Wechsel am Zeilenanfang; nicht an jeder Zeile wiederholt).
 */
function addBegin(stave: Stave, clef: "treble" | "bass", spec: LeadsheetLineSpec): void {
  const bar = spec.line.bars[0];
  if (clef === "treble" && spec.notation === "melody" && spec.clef8vb) stave.addClef(clef, "default", "8vb");
  else stave.addClef(clef);
  const signature = keySignature(bar.key);
  if (signature) stave.addKeySignature(signature.vexKey);
  if (bar.timeSig) stave.addTimeSignature(timeSpec(bar.timeSig));
}

/**
 * Vorzeichenwechsel am Anfang eines Takts mitten in der Zeile: neue Vorzeichnung, nicht mehr geltende Vorzeichen mit
 * Auflösungszeichen (VexFlow `cancelKeySpec`). null, wenn sich die Vorzeichnung nicht ändert (z. B. C-Dur → A-Moll;
 * dann nur der Doppelstrich) bzw. kein Wechsel ist. Skalen ohne Vorzeichnung zählen wie C-Dur.
 */
export function signatureChange(bar: LeadsheetBar): { key: string; cancel?: string } | null {
  if (!bar.keyFrom) return null;
  const next = keySignature(bar.key)?.vexKey ?? "C";
  const prev = keySignature(bar.keyFrom)?.vexKey ?? "C";
  if (next === prev) return null;
  return prev === "C" ? { key: next } : { key: next, cancel: prev };
}

/** Wechsel am Anfang eines Takts mitten in der Zeile: Vorzeichnung und/oder Taktangabe. */
function addChange(stave: Stave, change: { key: string; cancel?: string } | null, time: Meter | null): void {
  if (change) stave.addKeySignature(change.key, change.cancel);
  if (time) stave.addTimeSignature(timeSpec(time));
}

/** Zusätzliche Breite eines Takts durch Anfangs-Modifikatoren (Schlüssel, Vorzeichnung, Taktangabe bzw. Wechsel). */
function modifierWidth(VF: VexFlowModule, voicings: boolean, add: (stave: Stave, clef: "treble" | "bass") => void): number {
  const plain = new VF.Stave(0, 0, 300).getNoteStartX();
  const treble = new VF.Stave(0, 0, 300);
  add(treble, "treble");
  const staves = [treble];
  if (voicings) {
    const bass = new VF.Stave(0, 0, 300);
    add(bass, "bass");
    staves.push(bass);
  }
  VF.Stave.formatBegModifiers(staves);
  return treble.getNoteStartX() - plain;
}

/** Zusatzbreite je Takt der Zeile: erster Takt Schlüssel/Vorzeichnung/Taktangabe, sonst Vorzeichen- bzw. Taktartwechsel. */
function barExtras(VF: VexFlowModule, spec: LeadsheetLineSpec): number[] {
  const voicings = spec.notation === "voicings";
  return spec.line.bars.map((bar, i) => {
    if (i === 0) return modifierWidth(VF, voicings, (s, clef) => addBegin(s, clef, spec));
    const change = signatureChange(bar);
    return change || bar.timeSig ? modifierWidth(VF, voicings, (s) => addChange(s, change, bar.timeSig)) : 0;
  });
}

/** Punktierte Werte („wd“, „hd“, „qd“, „8d“, auch als Pause „qdr“). */
const isDotted = (duration: string) => /^(?:[whq]|8)d/.test(duration);

/**
 * Balkengruppen eines Takts (VexFlow-Brüche, Ganze = 1): je Zählzeit – x/4 je Viertel, x/8 nach Gruppierung; ein
 * verkürzter Takt schneidet die letzte Gruppe ab.
 */
export function beamGroups(bar: Pick<LeadsheetBar, "pulses" | "length">): [number, number][] {
  return bar.pulses.map((p, i) => [((bar.pulses[i + 1] ?? bar.length) - p) * 2, 8]);
}

type Beam = InstanceType<VexFlowModule["Beam"]>;

/** Achtel nach Zählzeiten balken (vor dem Formatieren, damit VexFlow keine Fähnchen zeichnet). */
function beamBar(VF: VexFlowModule, notes: StaveNote[], bar: LeadsheetBar, stemDirection?: number): Beam[] {
  const groups = beamGroups(bar).map(([n, d]) => new VF.Fraction(n, d));
  return VF.Beam.generateBeams(notes, { groups, ...(stemDirection ? { stemDirection } : {}) });
}

/**
 * Bogenrichtung je Ton eines Akkords (Index wie die Töne, tief → hoch): 1 = unter dem Notenkopf, −1 = darüber.
 * Untere Hälfte nach unten, obere nach oben; ein Einzelton und der mittlere Ton einer ungeraden Zahl liegen gegen
 * den Hals (`stem`: 1 = Hals oben → Bogen unten). So entsteht kein Fächer gleichgerichteter Bögen.
 */
export function tieDirections(count: number, stem: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    if (count % 2 === 1 && i === (count - 1) / 2) return stem >= 0 ? 1 : -1;
    return i < count / 2 ? 1 : -1;
  });
}

/** Akkord (bzw. Teil) im System; ohne Töne eine unsichtbare Pause gleicher Länge. */
function chordPart(VF: VexFlowModule, notes: StaffNote[], clef: "treble" | "bass", duration: string): { note: StaveNote; real: boolean } {
  if (!notes.length) {
    const rest = new VF.StaveNote({ clef, keys: [clef === "treble" ? "b/4" : "d/3"], duration: `${duration}r` });
    rest.setKeyStyle(0, HIDDEN);
    return { note: rest, real: false };
  }
  const note = new VF.StaveNote({ clef, keys: notes.map((n) => n.vexKey), duration, autoStem: true });
  notes.forEach((n, i) => {
    if (n.keyAccidental) note.addModifier(new VF.Accidental(n.keyAccidental), i);
  });
  if (isDotted(duration)) VF.Dot.buildAndAttach([note], { all: true });
  return { note, real: true };
}

function restPart(VF: VexFlowModule, clef: "treble" | "bass", duration: string): StaveNote {
  const rest = new VF.StaveNote({ clef, keys: [clef === "treble" ? "b/4" : "d/3"], duration });
  if (isDotted(duration)) VF.Dot.buildAndAttach([rest], { all: true });
  return rest;
}

/**
 * Pause der Melodie. Ganztaktpause (`measureRest`, ganz leerer Takt): ganze Pause in jeder Taktart, hängt an der
 * 4. Linie (`d/5`, nicht an der Mittellinie), mittig im Takt (`alignCenter`), ohne Punkt; ihre Dauer ist die
 * Taktlänge (sonst passte die ganze Pause nicht in 2/4, 3/4, 6/8 … bzw. füllte 6/4, 12/8 nicht).
 */
export function melodyRest(VF: VexFlowModule, part: Pick<MelodyPart, "duration" | "beats" | "measureRest">): StaveNote {
  if (!part.measureRest) return restPart(VF, "treble", part.duration);
  const rest = new VF.StaveNote({ clef: "treble", keys: ["d/5"], duration: "wr", alignCenter: true });
  rest.setIntrinsicTicks((part.beats * VF.VexFlow.RESOLUTION) / 4);
  return rest;
}

/**
 * Ganztaktpausen genau in die Mitte des Notenbereichs des Takts: VexFlow setzt bei `alignCenter` den linken Rand
 * des Zeichens in die Mitte – hier wird um die halbe Zeichenbreite zurückgeschoben (nach dem Formatieren).
 */
function centerMeasureRests(notes: readonly StaveNote[], stave: Stave): void {
  const mid = (stave.getNoteStartX() + stave.getNoteEndX()) / 2;
  for (const n of notes) {
    if (!n.isCenterAligned()) continue;
    n.setCenterXShift(n.getCenterXShift() + mid - (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2);
  }
}

function chordSymbol(VF: VexFlowModule, note: StaveNote, symbol: string): ChordSymbolMod | null {
  if (!symbol) return null;
  const cs = new VF.ChordSymbol().addText(smuflChordText(symbol)).setFontSize(SYMBOL_SIZE);
  cs.setStyle(INK);
  note.addModifier(cs, 0);
  return cs;
}

/** Akkordsymbol über einer Ganztaktpause: wird nach dem Formatieren an den Taktanfang verschoben. */
interface StartSymbol {
  note: StaveNote;
  symbol: ChordSymbolMod | null;
  label: Label;
}

/**
 * Akkordsymbole über Ganztaktpausen an den Taktanfang (nicht in die Taktmitte über das Pausenzeichen): Verschiebung so,
 * dass das Symbol – wie über einer Note auf Zählzeit 1 – beim ersten Notenplatz des Takts beginnt; Stufe und
 * Tonart-Hinweis wandern mit (`Label.shift`). Die SVG-Gruppe des Symbols wird beim Ausrichten der Grundlinie verschoben
 * (`alignChordSymbols`), daher die Verschiebung je Gruppen-ID.
 */
function startSymbolShifts(items: readonly StartSymbol[], stave: Stave, shifts: Map<string, number>): void {
  for (const { note, symbol, label } of items) {
    const dx = stave.getNoteStartX() + FIRST_NOTE_PAD - note.getAbsoluteX();
    label.shift = dx;
    if (symbol) shifts.set(`vf-${symbol.getAttribute("id")}`, dx);
  }
}

interface TieEntry {
  note: StaveNote;
  real: boolean;
  tieOut: boolean;
  tiedIn: boolean;
}

type Ctx = ReturnType<InstanceType<VexFlowModule["Renderer"]>["getContext"]>;

/**
 * Ein Bogen je Ton (eigene Richtung, siehe tieDirections). Halbe Bögen über den Zeilenrand: bis zum Zeilenende
 * (`to: "end"`) bzw. ab dem Zeilenanfang (`from: "start"`), mindestens HALF_TIE lang (am Zeilenende höchstens 6 über den Rand) – VexFlow zöge sie sonst bis
 * zum Rand des Takts, und sehr kurze Bögen bekämen die steile Kurzform.
 */
function tieNotes(
  VF: VexFlowModule, ctx: Ctx, from: StaveNote | "start", to: StaveNote | "end",
): void {
  const ref = from === "start" ? (to as StaveNote) : from;
  const directions = tieDirections(ref.getKeys().length, ref.getStemDirection());
  directions.forEach((direction, k) => {
    const tie = new VF.StaveTie({
      ...(from === "start" ? {} : { firstNote: from }),
      ...(to === "end" ? {} : { lastNote: to }),
      firstIndexes: [k],
      lastIndexes: [k],
    });
    tie.setDirection(direction);
    if (to === "end" && from !== "start") {
      const firstX = from.getTieRightX();
      const endX = from.checkStave().getTieEndX();
      // höchstens knapp über den Schlussrand hinaus (das SVG zeigt Überstand)
      tie.renderOptions.lastXShift = Math.min(Math.max(endX - 2, firstX + HALF_TIE), endX + 6) - endX;
    }
    if (from === "start" && to !== "end") {
      const lastX = to.getTieLeftX();
      const startX = to.checkStave().getTieStartX();
      tie.renderOptions.firstXShift = Math.min(startX, lastX - HALF_TIE) - startX;
    }
    tie.setContext(ctx).draw();
  });
}

/** Haltebögen einer Zeile; über den Zeilenrand als halbe Bögen bis zum Rand bzw. ab dem Zeilenanfang. */
function drawTies(VF: VexFlowModule, ctx: Ctx, seq: TieEntry[], startsTied: boolean): void {
  seq.forEach((e, i) => {
    if (i === 0 && startsTied && e.tiedIn && e.real) tieNotes(VF, ctx, "start", e.note);
    if (!e.tieOut || !e.real) return;
    const next = seq[i + 1];
    if (!next) tieNotes(VF, ctx, e.note, "end");
    else if (next.real) tieNotes(VF, ctx, e.note, next.note);
  });
}

/**
 * Akkordsymbole einer Zeile auf eine gemeinsame Grundlinie heben (die höchste, die VexFlow für eines davon gewählt
 * hat): VexFlow setzt jedes Symbol über seine höchste Note, das wirkt unruhig. Verschoben wird die SVG-Gruppe.
 */
function alignChordSymbols(svg: SVGSVGElement, shifts: ReadonlyMap<string, number> = new Map()): number | null {
  const groups = [...svg.querySelectorAll(".vf-chordsymbol")];
  const baselines = groups.map((g) => Number(g.querySelector("text")?.getAttribute("y") ?? NaN));
  const valid = baselines.filter((y) => Number.isFinite(y));
  if (!valid.length) return null;
  const line = Math.min(...valid);
  groups.forEach((g, i) => {
    const dy = Number.isFinite(line - baselines[i]) ? line - baselines[i] : 0;
    const dx = shifts.get(g.getAttribute("id") ?? "") ?? 0;
    if (dx !== 0 || dy !== 0) g.setAttribute("transform", `translate(${dx} ${dy})`);
  });
  return line;
}

interface Label {
  note: StaveNote;
  itemIndex: number;
  /** Waagerechte Verschiebung von Stufe und Hinweis (Symbol über einer Ganztaktpause am Taktanfang). */
  shift?: number;
}

/**
 * Noten eines Takts im Schrägstrich-Modus: je Zählzeit ein Schrägstrich ohne Hals (Viertel bzw. punktierte Viertel),
 * Achtel-Schrägstriche mit Hals (gebalkt nach Zählzeiten, `beamBar`); Pausen nach dem Ende.
 */
function slashBar(VF: VexFlowModule, bar: LeadsheetBar, spec: LeadsheetLineSpec, labels: Label[]): StaveNote[] {
  const notes: StaveNote[] = [];
  const units = slashUnits(bar);
  // in zeitlicher Reihenfolge: Schrägstriche der Akkorde, Pausen am Ende und an N.C. (Symbol darüber)
  for (const e of bar.events) {
    if (e.kind === "rest" || e.nc) {
      e.parts.forEach((p, k) => {
        const r = restPart(VF, "treble", p.duration);
        if (e.nc && e.start && k === 0) chordSymbol(VF, r, spec.symbols[e.itemIndex]);
        notes.push(r);
      });
      continue;
    }
    for (const b of units) {
      if (b.rest || b.start < e.startBeat || b.start >= e.startBeat + e.beats) continue;
      const n = new VF.StaveNote({ keys: ["b/4"], duration: b.duration, type: "s", stemDirection: 1 });
      if (b.duration !== "8") n.getStem()?.setVisibility(false);
      if (isDotted(b.duration)) VF.Dot.buildAndAttach([n], { all: true });
      if (b.itemIndex !== null) {
        chordSymbol(VF, n, spec.symbols[b.itemIndex]);
        labels.push({ note: n, itemIndex: b.itemIndex });
      }
      notes.push(n);
    }
  }
  return notes;
}

/** Noten eines Takts im Voicing-Modus (Violin- und Bassschlüssel) samt Bogen-Folge. */
function voicedBar(
  VF: VexFlowModule, bar: LeadsheetBar, spec: LeadsheetLineSpec, labels: Label[], ties: { treble: TieEntry[]; bass: TieEntry[] },
  hidden: Set<StaveNote>,
): { treble: StaveNote[]; bass: StaveNote[] } {
  const treble: StaveNote[] = [];
  const bass: StaveNote[] = [];
  const staffOf = spec.staffs ?? (() => ({ treble: [], bass: [] }));
  for (const ve of voiceBar(bar, staffOf)) {
    ve.parts.forEach((vp, pi) => {
      if (!vp.staff) {
        const r = restPart(VF, "treble", vp.part.duration);
        // N.C.: Symbol über der ersten Pause
        if (ve.event.nc && ve.event.start && pi === 0) chordSymbol(VF, r, spec.symbols[ve.event.itemIndex]);
        treble.push(r);
        bass.push(restPart(VF, "bass", vp.part.duration));
        return;
      }
      const t = chordPart(VF, vp.staff.treble, "treble", vp.part.duration);
      const b = chordPart(VF, vp.staff.bass, "bass", vp.part.duration);
      if (!t.real) hidden.add(t.note);
      if (!b.real) hidden.add(b.note);
      if (ve.event.start && pi === 0) {
        chordSymbol(VF, t.note, spec.symbols[ve.event.itemIndex]);
        labels.push({ note: t.real || !b.real ? t.note : b.note, itemIndex: ve.event.itemIndex });
      }
      treble.push(t.note);
      bass.push(b.note);
      ties.treble.push({ ...t, tieOut: vp.part.tie, tiedIn: vp.tiedIn });
      ties.bass.push({ ...b, tieOut: vp.part.tie, tiedIn: vp.tiedIn });
    });
  }
  return { treble, bass };
}

/**
 * Noten eines Takts „mit Melodie“: ein Violinschlüssel-System, Noten und Pausen der Melodie bis zur 16tel (Balken nach
 * Zählzeiten, `beamBar`), Akkordsymbol bzw. „N.C.“ über dem Notenwert, an dem der Akkord beginnt.
 */
function melodyBar(
  VF: VexFlowModule, bar: LeadsheetBar, spec: LeadsheetLineSpec, labels: Label[], ties: TieEntry[], starts: StartSymbol[],
): StaveNote[] {
  const notes: StaveNote[] = [];
  for (const p of spec.melody?.[bar.index] ?? []) {
    let n: StaveNote;
    if (p.kind === "rest" || !p.staff) {
      n = melodyRest(VF, p);
    } else {
      n = new VF.StaveNote({ clef: "treble", keys: [p.staff.vexKey], duration: p.duration, autoStem: true });
      if (p.staff.keyAccidental) n.addModifier(new VF.Accidental(p.staff.keyAccidental), 0);
      if (isDotted(p.duration)) VF.Dot.buildAndAttach([n], { all: true });
      ties.push({ note: n, real: true, tieOut: p.tieOut, tiedIn: p.tiedIn });
    }
    if (p.itemIndex !== null) {
      const symbol = chordSymbol(VF, n, spec.symbols[p.itemIndex]);
      const label: Label = { note: n, itemIndex: p.itemIndex };
      labels.push(label);
      if (p.measureRest) starts.push({ note: n, symbol, label });
    }
    notes.push(n);
  }
  return notes;
}

/** SVG-Text (Beschriftung unter den Noten); Schrift und Farbe setzt das CSS der Druckseite. */
function svgText(svg: SVGSVGElement, x: number, y: number, text: string, cls: string, anchor: "middle" | "start" = "middle"): void {
  if (!text) return;
  const el = document.createElementNS("http://www.w3.org/2000/svg", "text");
  el.setAttribute("x", x.toFixed(1));
  el.setAttribute("y", y.toFixed(1));
  el.setAttribute("text-anchor", anchor);
  el.setAttribute("class", cls);
  el.textContent = text;
  svg.append(el);
}

/**
 * Zeichnet eine Notenzeile (4 Takte; eine kürzere letzte Zeile endet früher) als SVG in `host`: Schlüssel und
 * Vorzeichnung am Zeilenanfang, Taktangabe in der ersten Zeile, Akkordsymbole über dem Startschlag, Schlussstrich nach
 * dem letzten Takt, optional Stufe + Kurzform unter den Akkorden. Tonartwechsel: Doppelstrich am Ende des Takts vor dem
 * Wechsel, neue Vorzeichnung (mit Auflösungszeichen) am Taktanfang, Hinweis über dem Wechselakkord. Die viewBox umfasst
 * die volle Zeilenbreite (alle Zeilen gleich skaliert) und senkrecht den Inhalt.
 */
export function drawLeadsheetLine(VF: VexFlowModule, host: HTMLElement, spec: LeadsheetLineSpec): void {
  host.replaceChildren();
  const voicings = spec.notation === "voicings";
  const renderer = new VF.Renderer(host as HTMLDivElement, VF.Renderer.Backends.SVG);
  renderer.resize(LINE_WIDTH, voicings ? TOP + GAP + 200 : TOP + 160);
  const ctx = renderer.getContext();
  const boxes = lineGeometry(
    spec.line.bars.length, BARS_PER_LINE, X0, LINE_WIDTH - X0 - 2, barExtras(VF, spec), spec.line.bars.map((b) => b.length),
  );

  const staves: Stave[] = [];
  const allNotes: StaveNote[] = [];
  const beams: Beam[] = [];
  const labels: Label[] = [];
  /** Verschiebung der Akkordsymbole über Ganztaktpausen (SVG-Gruppen-ID → dx). */
  const symbolShifts = new Map<string, number>();
  const ties = { treble: [] as TieEntry[], bass: [] as TieEntry[] };
  /** Unsichtbare Pausen (Träger): zählen nicht für die Lage der Stufen-Zeile. */
  const hidden = new Set<StaveNote>();
  const melodyMode = spec.notation === "melody";
  const startsTied = melodyMode
    ? !!spec.melody?.[spec.line.bars[0]?.index ?? -1]?.[0]?.tiedIn
    : voicings && lineStartsTied(spec.line);

  spec.line.bars.forEach((bar, i) => {
    const box = boxes[i];
    const treble = new VF.Stave(box.x, TOP, box.width);
    const bass = voicings ? new VF.Stave(box.x, TOP + GAP, box.width) : null;
    if (i === 0) {
      addBegin(treble, "treble", spec);
      if (bass) addBegin(bass, "bass", spec);
    } else {
      const change = signatureChange(bar);
      if (change || bar.timeSig) {
        addChange(treble, change, bar.timeSig);
        if (bass) addChange(bass, change, bar.timeSig);
      }
    }
    if (bar.final) {
      treble.setEndBarType(VF.BarlineType.END);
      bass?.setEndBarType(VF.BarlineType.END);
    } else if (bar.doubleEnd) {
      treble.setEndBarType(VF.BarlineType.DOUBLE);
      bass?.setEndBarType(VF.BarlineType.DOUBLE);
    }
    const group = bass ? [treble, bass] : [treble];
    VF.Stave.formatBegModifiers(group);
    // Platz für den halben Bogen ab dem Zeilenanfang
    if (i === 0 && startsTied) for (const s of group) s.setNoteStartX(s.getNoteStartX() + TIED_START_ROOM);
    for (const s of group) s.setContext(ctx).draw();
    staves.push(...group);
    if (bass) {
      const types = [...(i === 0 ? (["brace", "singleLeft"] as const) : []), bar.final ? "boldDoubleRight" : "singleRight"] as const;
      for (const type of types) new VF.StaveConnector(treble, bass).setType(type).setContext(ctx).draw();
    }

    const width = Math.max(40, treble.getNoteEndX() - treble.getNoteStartX() - 12);
    // Stimme in der eigenen Taktart des Takts (verkürzte Takte: z. B. 5/8)
    const sig = barSig(bar);
    const time = { numBeats: sig.num, beatValue: sig.den };
    if (bass) {
      const notes = voicedBar(VF, bar, spec, labels, ties, hidden);
      notes.treble.forEach((n) => n.setStave(treble));
      notes.bass.forEach((n) => n.setStave(bass));
      beams.push(...beamBar(VF, notes.treble, bar), ...beamBar(VF, notes.bass, bar));
      const tv = new VF.Voice(time).addTickables(notes.treble);
      const bv = new VF.Voice(time).addTickables(notes.bass);
      new VF.Formatter().joinVoices([tv]).joinVoices([bv]).format([tv, bv], width);
      tv.draw(ctx, treble);
      bv.draw(ctx, bass);
      allNotes.push(...notes.treble, ...notes.bass);
    } else if (melodyMode) {
      const starts: StartSymbol[] = [];
      const notes = melodyBar(VF, bar, spec, labels, ties.treble, starts);
      notes.forEach((n) => n.setStave(treble));
      beams.push(...beamBar(VF, notes, bar));
      const v = new VF.Voice(time).addTickables(notes);
      new VF.Formatter().joinVoices([v]).format([v], width);
      centerMeasureRests(notes, treble);
      startSymbolShifts(starts, treble, symbolShifts);
      v.draw(ctx, treble);
      allNotes.push(...notes);
    } else {
      const notes = slashBar(VF, bar, spec, labels);
      notes.forEach((n) => n.setStave(treble));
      beams.push(...beamBar(VF, notes, bar, 1));
      const v = new VF.Voice(time).addTickables(notes);
      new VF.Formatter().joinVoices([v]).format([v], width);
      v.draw(ctx, treble);
      allNotes.push(...notes);
    }
  });

  for (const beam of beams) beam.setContext(ctx).draw();
  if (voicings) {
    drawTies(VF, ctx, ties.treble, startsTied);
    drawTies(VF, ctx, ties.bass, startsTied);
  }
  if (melodyMode) drawTies(VF, ctx, ties.treble, startsTied);

  let { top, bottom } = verticalExtent(staves, allNotes);
  const svg = host.querySelector("svg");
  const symbolLine = svg ? alignChordSymbols(svg, symbolShifts) : null;
  if (svg && spec.keyMarks) {
    // Hinweis „→ G Dur“ über dem Akkordsymbol des Wechselakkords (linksbündig am Notenkopf)
    const y = (symbolLine ?? Math.min(...staves.map((s) => s.getYForLine(0)))) - KEY_MARK_ABOVE;
    let marked = false;
    for (const l of labels) {
      const text = spec.keyMarks[l.itemIndex];
      if (!text) continue;
      svgText(svg, l.note.getNoteHeadBeginX() + (l.shift ?? 0), y, text, "ls-key", "start");
      marked = true;
    }
    if (marked) top = Math.min(top, y - KEY_MARK_ASCENT);
  }
  if (svg && spec.labels) {
    // Gleicher Abstand zur untersten Notenlinie in beiden Modi; tiefe Noten (Hilfslinien, Hälse) schieben tiefer.
    const lastLine = Math.max(...staves.map((s) => s.getBottomLineBottomY()));
    const visible = allNotes.filter((n) => !hidden.has(n));
    const lowest = Math.max(lastLine, ...visible.map((n) => n.getBoundingBox().getY() + n.getBoundingBox().getH()));
    const y1 = Math.max(lastLine + LABEL_BELOW_STAVE, lowest + LABEL_BELOW_NOTE);
    const y2 = y1 + 11;
    for (const l of labels) {
      const x = (l.note.getNoteHeadBeginX() + l.note.getNoteHeadEndX()) / 2 + (l.shift ?? 0);
      const [roman, tag] = spec.labels[l.itemIndex] ?? ["", ""];
      svgText(svg, x, y1, roman, "ls-roman");
      svgText(svg, x, y2, tag, "ls-tag");
    }
    bottom = Math.max(bottom, y2 + 4);
  }
  const pad = 4;
  top -= pad;
  fitSvg(host, 0, top, LINE_WIDTH, bottom + pad - top);
}
