import { meterLabel, metersEqual, type Meter } from "../meter";
import { analyze, displayChord, pretty, slotSymbol, type Key } from "../theory";
import type { TimelineItem } from "../store/progression";
import { leadsheetLayout, slashUnits, type LeadsheetBar } from "../notation";

export type TextFormat = "bars" | "barsRoman" | "list" | "chordpro";

export interface TextOptions {
  /** ♭ ♯ 𝄪 ø ° durch ASCII ersetzen. */
  ascii: boolean;
  /** Kopfangaben für ChordPro (Titel = Projektname, Tempo in BPM); leerer Titel entfällt. Die Tonart kommt aus `key`. */
  chordpro?: { title: string; tempo: number };
  /**
   * Beschriftung eines Tonartwechsels („→ G Dur“, Sprache der Oberfläche); ohne Angabe „→“ + sprachneutrale Kurzform
   * wie im ChordPro-Kopf („→ F♯m“). ChordPro schreibt stattdessen `{key: …}`.
   */
  keyChange?: (key: Key) => string;
}

/** Takte pro Zeile in allen Takt-Formaten. */
const BARS_PER_LINE = 4;

const UMLAUTS: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", Ä: "Ae", Ö: "Oe", Ü: "Ue", ß: "ss" };

/**
 * ASCII-Schreibweise: ø7/ø → m7b5, 𝄪 → ##, ♭ → b, ♯ → #, ♮ → nat, ° → o, → → ->; Umlaute umschrieben (ä → ae, ß → ss),
 * damit auch Skalennamen der Tonartwechsel-Hinweise ASCII bleiben („-> F# Lokrisch nat6“, „uebermaessig“).
 */
export function toAscii(text: string): string {
  return text
    .replace(/→/g, "->")
    .replace(/ø7?/g, "m7b5")
    .replace(/𝄪/g, "##")
    .replace(/♭/g, "b")
    .replace(/♯/g, "#")
    .replace(/♮/g, "nat")
    .replace(/°/g, "o")
    .replace(/[äöüÄÖÜß]/g, (c) => UMLAUTS[c]);
}

/** Moll-Tonarten (ChordPro-Kurzform mit „m“). */
const MINOR_SCALES = new Set(["minor", "harmonicMinor", "melodicMinor"]);

/**
 * Tonart für ChordPro in der sprachneutralen Kurzform: Grundton bei Dur, Grundton + „m“ bei Moll (auch harmonisch
 * bzw. melodisch Moll), bei anderen Skalen nur der Grundton („C“, „Am“, „F♯m“).
 */
export function chordProKey(key: Key): string {
  return pretty(key.tonic) + (MINOR_SCALES.has(key.scale) ? "m" : "");
}

/**
 * Taktart sprachneutral: „6/8“, bei wählbarer Gruppierung (5/8, 7/8) „7/8 (2+2+3)“. Gleiche Ausgabe wie `meterText`
 * (`i18n/format/meter.ts`, Test dort); bleibt hier, weil `export/` nichts aus `i18n/` importiert.
 */
export function meterHint(meter: Meter): string {
  const l = meterLabel(meter);
  // Bruch per join: der Sprach-Wächter hielte „den“ im Text für ein deutsches Wort
  const fraction = [l.num, l.den].join("/");
  return l.groups ? `${fraction} (${l.groups.join("+")})` : fraction;
}

/** Taktart für ChordPro (`{time: 7/8}`, ohne Gruppierung). */
const chordProTime = (meter: Meter) => "{time: " + [meter.num, meter.den].join("/") + "}";

/** Titel für eine ChordPro-Kopfzeile: ohne „}“ (beendete die Angabe) und ohne Zeilenumbrüche. */
function chordProTitle(title: string): string {
  return title.replace(/\}/g, "").replace(/\s*[\r\n]+\s*/g, " ").trim();
}

/** Breite in Zeichen (Codepoints; 𝄪 ist in UTF-16 zwei Einheiten). */
const width = (s: string) => [...s].length;
const pad = (s: string, w: number) => s + " ".repeat(Math.max(0, w - width(s)));

interface Token {
  text: string;
  /** Akkord, dessen Symbol hier steht (für die Stufe); null bei „/“ und „%“. */
  itemIndex: number | null;
}

/**
 * Wird der volle Takt von genau einem Akkord ausgefüllt? Ein verkürzter Takt nie: er bleibt an seinen Schrägstrichen
 * erkennbar (sonst sähe er aus wie ein voller Takt).
 */
function filledByOne(bar: LeadsheetBar): boolean {
  return !bar.short && bar.events.length === 1 && bar.events[0].kind === "chord" && bar.events[0].beats === bar.length;
}

/**
 * Teilen sich mehrere Akkorde den vollständigen Takt gleichmäßig (alle beginnen hier, alle gleich lang, z. B. 2+2
 * oder 4×1)? Der erste beginnt dann zwangsläufig auf Schlag 1. Ein verkürzter Takt nie (siehe `filledByOne`).
 */
function evenSplit(bar: LeadsheetBar): boolean {
  const ev = bar.events;
  return !bar.short && ev.length > 1 && ev.every((e) => e.kind === "chord" && e.start && e.beats === ev[0].beats)
    && ev[0].startBeat === 0 && ev[0].beats * ev.length === bar.length;
}

/**
 * Inhalt eines Takts: taktfüllender Akkord ab Schlag 1 → nur sein Symbol; gleichmäßig geteilter Takt → nur die
 * Symbole; Takt ohne Akkordstart, ganz vom Akkord des gleich langen, taktfüllenden Vortakts ausgefüllt → „%“; sonst je
 * Zählzeit (x/4 Viertel, 6/8 9/8 12/8 punktierte Viertel, 5/8 7/8 Gruppen; in Achtel geteilt, wo ein Akkord innerhalb
 * beginnt) Symbol bzw. „/“. ChordPro schreibt jede Zählzeit aus und setzt Symbole in eckige Klammern. Pausen am Ende
 * der Folge erscheinen nicht.
 */
function barTokens(bar: LeadsheetBar, prev: LeadsheetBar | undefined, chordpro: boolean, symbol: (i: number) => string): Token[] {
  const first = bar.events[0];
  if (!chordpro && filledByOne(bar)) {
    if (first.start) return [{ text: symbol(first.itemIndex), itemIndex: first.itemIndex }];
    if (prev && filledByOne(prev) && prev.length === bar.length && metersEqual(prev.meter, bar.meter)) {
      return [{ text: "%", itemIndex: null }];
    }
  }
  if (!chordpro && evenSplit(bar)) {
    return bar.events.map((e) => ({ text: symbol(e.itemIndex), itemIndex: e.itemIndex }));
  }
  return slashUnits(bar, { eighths: false }).flatMap((u): Token[] => {
    // N.C.: Symbol „N.C.“ am Anfang, danach wie ein Akkord „/“
    if (u.rest && !u.nc) return [];
    if (u.itemIndex === null) return [{ text: "/", itemIndex: null }];
    return [{ text: chordpro ? `[${symbol(u.itemIndex)}]` : symbol(u.itemIndex), itemIndex: u.itemIndex }];
  });
}

/** Eine Taktzeile, optional mit darunter ausgerichteter Stufen-Zeile. */
function barLine(bars: Token[][], roman?: (i: number) => string): string[] {
  const cells = bars.map((tokens) =>
    tokens.map((t) => {
      const r = roman && t.itemIndex !== null ? roman(t.itemIndex) : "";
      const w = Math.max(width(t.text), width(r));
      return { top: pad(t.text, w), bottom: pad(r, w) };
    }),
  );
  const top = `| ${cells.map((c) => c.map((x) => x.top).join(" ")).join(" | ")} |`;
  if (!roman) return [top];
  const bottom = `  ${cells.map((c) => c.map((x) => x.bottom).join(" ")).join("   ")}`.trimEnd();
  return [top, bottom];
}

/** Hinweise vor einer Zeile: Taktartwechsel (Taktart des Takts) und Tonartwechsel (Akkorde, die im Takt beginnen). */
interface LineHints {
  meter: Meter | null;
  keys: { key: Key; atStart: boolean }[];
}

/**
 * Zeilen der Takt-Formate: höchstens BARS_PER_LINE Takte; ein Takt mit Taktartwechsel bzw. einem Akkord mit
 * Tonartwechsel beginnt eine neue Zeile (davor die Hinweise – auch bei einem Wechsel mitten im Takt, damit der Hinweis
 * vor dem ganzen Takt steht). Taktartwechsel = Takt mit anderer Taktart als der Vortakt (verkürzte Takte zeigen sonst
 * nur ihre Zählzeiten); `showStart`: Anfangstaktart als Hinweis vor der ersten Zeile.
 */
function textLines(
  bars: LeadsheetBar[], marks: readonly (Key | null)[], showStart: boolean,
): { bars: LeadsheetBar[]; hints: LineHints }[] {
  const lines: { bars: LeadsheetBar[]; hints: LineHints }[] = [];
  bars.forEach((bar, i) => {
    const keys = bar.events.flatMap((e) =>
      e.kind === "chord" && e.start && marks[e.itemIndex] ? [{ key: marks[e.itemIndex]!, atStart: e.startBeat === 0 }] : []);
    // Abschnittsanfang: andere Taktart als der Vortakt (die Folge ist bereinigt; auch ein einzelner verkürzter Takt)
    const changed = i === 0 ? showStart : !metersEqual(bar.meter, bars[i - 1].meter);
    const meter = changed ? bar.meter : null;
    const last = lines[lines.length - 1];
    if (!last || last.bars.length >= BARS_PER_LINE || keys.length || meter) lines.push({ bars: [bar], hints: { meter, keys } });
    else last.bars.push(bar);
  });
  return lines;
}

/**
 * Akkordfolge als Text: „bars“ (Takte mit „/“ und „%“), „barsRoman“ (dazu Stufen-Zeilen), „list“ (Symbole), „chordpro“
 * (Kopf + Taktzeilen mit [Akkord]). Symbole und Stufen wie in der Timeline (angezeigter Akkord, Analyse in der
 * geltenden Tonart). `key` = Anfangstonart; Tonartwechsel als eigene Zeile vor dem Takt bzw. Eintrag vor dem Akkord, in
 * ChordPro als `{key: …}`. `meter` = Anfangstaktart; Takte aus der Takt-Abbildung, Taktartwechsel als Hinweis „7/8
 * (2+2+3)“ vor dem Takt (mit einem Tonartwechsel am selben Akkord in einer Zeile) bzw. Eintrag vor dem Akkord, in
 * ChordPro als `{time: …}`; die Anfangstaktart steht vorn, wenn die Folge nicht durchgehend 4/4 ist. Zeilen mit "\n"
 * getrennt, ohne abschließenden Zeilenumbruch.
 */
export function progressionText(
  items: TimelineItem[], key: Key, meter: Meter, format: TextFormat, options: TextOptions,
): string {
  const conv = options.ascii ? toAscii : (s: string) => s;
  const shown = items.map((i) => (i.chord ? displayChord(i.chord) : null));
  // Symbol wie in der Timeline (neue Darstellung: Umkehrung als Slash; N.C. als „N.C.“)
  const symbol = (i: number) => conv(slotSymbol(items[i].chord));
  const layout = leadsheetLayout(items, meter, { barsPerLine: BARS_PER_LINE, key });
  const all = layout.lines.flatMap((l) => l.bars);
  const chordpro = format === "chordpro";
  const change = (k: Key) =>
    chordpro ? `{key: ${conv(chordProKey(k))}}` : conv(options.keyChange ? options.keyChange(k) : `→ ${chordProKey(k)}`);
  const m44 = { num: 4, den: 4 } as const;
  const showStart = all.some((b) => !metersEqual(b.meter, m44));
  if (format === "list") {
    // Taktart je Akkord: Eintrag, wo ein Akkord eine andere Taktart beginnt (bzw. vorn, wenn nicht durchgehend 4/4)
    let current: Meter | null = null;
    const meterOf = all.flatMap((b) => b.events.filter((e) => e.kind === "chord" && e.start).map((e) => [e.itemIndex, b.meter] as const));
    const meters = new Map(meterOf);
    return shown.flatMap((_, i) => {
      const own = meters.get(i) ?? current;
      const out: string[] = [];
      if (own && (current ? !metersEqual(own, current) : showStart)) out.push(meterHint(own));
      current = own;
      if (layout.keyMarks[i]) out.push(change(layout.keyMarks[i]!));
      out.push(symbol(i));
      return out;
    }).join(" ");
  }

  // N.C. hat keine Stufe
  const romanOf = (i: number) => {
    const c = shown[i];
    return c ? conv(analyze(c, layout.keys[i]).roman) : "";
  };
  const roman = format === "barsRoman" ? romanOf : undefined;
  const blocks = textLines(all, layout.keyMarks, showStart && !chordpro).map((line) => [
    ...hintLines(line.hints, chordpro, change),
    ...barLine(line.bars.map((bar) => barTokens(bar, all[bar.index - 1], chordpro, symbol)), roman),
  ]);
  // Takte mit Stufen: Leerzeile zwischen den Zeilenpaaren (Taktzeile + Stufen-Zeile, ggf. mit Hinweis davor).
  if (roman) return blocks.map((p) => p.join("\n")).join("\n\n");
  const lines = blocks.flat();
  if (!chordpro) return lines.join("\n");

  const head = options.chordpro;
  const title = head ? chordProTitle(head.title) : "";
  const header = [
    ...(title ? [`{title: ${title}}`] : []),
    ...(head ? [`{key: ${conv(chordProKey(key))}}`, `{tempo: ${Math.round(head.tempo)}}`] : []),
    chordProTime(layout.meter),
  ];
  return (lines.length ? [...header, "", ...lines] : header).join("\n");
}

/**
 * Hinweiszeilen vor einer Taktzeile: Taktart und ein Tonartwechsel am ersten Akkord des Takts in einer Zeile
 * („3/4  → G Dur“), weitere Tonartwechsel je eine Zeile; ChordPro je Angabe eine Zeile (`{time: …}`, `{key: …}`).
 */
function hintLines(hints: LineHints, chordpro: boolean, change: (k: Key) => string): string[] {
  const keys = hints.keys.map((k) => ({ ...k, text: change(k.key) }));
  if (!hints.meter) return keys.map((k) => k.text);
  if (chordpro) return [chordProTime(hints.meter), ...keys.map((k) => k.text)];
  const first = keys[0]?.atStart ? keys.shift()! : null;
  return [first ? `${meterHint(hints.meter)}  ${first.text}` : meterHint(hints.meter), ...keys.map((k) => k.text)];
}
