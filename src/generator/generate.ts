import {
  EXTENSIONS, QUALITIES, chroma, diatonicChordsShared, formatRoman, isMajorLike, normalizeKey,
  parseRomanSpelled, scalePcs, semitones, type Chord, type Extension, type Key, type Quality,
} from "../theory";
import { Random } from "./random";
import {
  STYLES, type Complexity, type Ending, type GenEnd, type GenMode, type GenStart, type GenStyle, type ModeModel,
  type StyleModel,
} from "./styles";

export type GenRhythm = "bar" | "half" | "mixed";

export interface GenParams {
  style: GenStyle;
  bars: 4 | 8 | 12 | 16;
  rhythm: GenRhythm;
  complexity: Complexity;
  start: GenStart;
  end: GenEnd;
  seed: number;
}

export interface GeneratedProgression {
  /** Tonart, in der erzeugt wurde. */
  key: Key;
  /** Stufen der Stil-Tabelle (ohne Klangfarbe), z. B. "ii", "V/vi". */
  tokens: string[];
  /** Stufen der fertigen Akkorde wie in der Analyse, z. B. "ii7", "V7/vi". */
  romans: string[];
  chords: Chord[];
  beats: number[];
  /** Tonart der Erzeugung, wenn sie von der aktuellen abweicht (für den Hinweis), sonst null. */
  hint: Key | null;
}

export const DEFAULT_PARAMS: Omit<GenParams, "seed"> = {
  style: "pop",
  bars: 8,
  rhythm: "mixed",
  complexity: 2,
  start: "tonic",
  end: "tonic",
};

const MODAL_MODES: GenMode[] = ["dorian", "mixolydian", "lydian", "phrygian"];
const COMPLEXITY_SPLIT: Record<Complexity, number> = { 1: 1, 2: 1.25, 3: 1.5 };

/** Tonart und Modus der Erzeugung: Dur/Moll bzw. für „Modal“ einer der vier Modi; sonst gleichnamiges Dur/Moll. */
export function generationKey(style: GenStyle, key: Key): { key: Key; mode: GenMode; hint: Key | null } {
  let mode: GenMode;
  if (style === "modal") {
    mode = (MODAL_MODES as string[]).includes(key.scale) ? (key.scale as GenMode) : isMajorLike(key) ? "mixolydian" : "dorian";
  } else if (key.scale === "major" || key.scale === "minor") {
    mode = key.scale;
  } else {
    mode = isMajorLike(key) ? "major" : "minor";
  }
  const k = normalizeKey({ tonic: key.tonic, scale: mode });
  const hint = k.scale === key.scale && k.tonic === key.tonic ? null : k;
  return { key: k, mode, hint };
}

/** Schlagraster: 1 pro Takt (4), 2 pro Takt (2+2) oder gemischt (Teilung pro Takt mit Stil-Wahrscheinlichkeit). */
function slots(params: GenParams, model: StyleModel, rng: Random): number[] {
  const out: number[] = [];
  const split = Math.min(0.9, model.splitChance * COMPLEXITY_SPLIT[params.complexity]);
  for (let bar = 0; bar < params.bars; bar++) {
    const half = params.rhythm === "half" || (params.rhythm === "mixed" && rng.chance(split));
    out.push(...(half ? [2, 2] : [4]));
  }
  return out;
}

function allowed(model: ModeModel, from: string, to: string, c: Complexity): boolean {
  return from !== to && (model.table[from] ?? []).some((t) => t.to === to && t.min <= c);
}

/** Nachfolger bei Komplexität c: nur Stufen mit eigener Tabellenzeile, keine direkte Wiederholung. */
function successors(model: ModeModel, from: string, c: Complexity) {
  return (model.table[from] ?? []).filter((t) => t.min <= c && t.to !== from && model.table[t.to]);
}

/** Zwischenspeicher der Rückwärtssuche je Modell (die Stil-Daten sind unveränderlich). */
const REACH_CACHE = new WeakMap<ModeModel, Map<string, Set<string>[]>>();

/**
 * Rückwärtssuche: reach[k] = Stufen, von denen aus target in genau k erlaubten Schritten (ohne direkte
 * Wiederholung) erreicht wird; reach[0] = {target}.
 */
function reachIn(model: ModeModel, target: string, steps: number, c: Complexity): Set<string>[] {
  let cache = REACH_CACHE.get(model);
  if (!cache) REACH_CACHE.set(model, (cache = new Map()));
  const id = `${target}|${c}`;
  const reach = cache.get(id) ?? [new Set([target])];
  cache.set(id, reach);
  const nodes = Object.keys(model.table);
  while (reach.length <= steps) {
    const next = reach[reach.length - 1];
    reach.push(new Set(nodes.filter((n) => successors(model, n, c).some((t) => next.has(t.to)))));
  }
  return reach;
}

/**
 * Wählt Schlussformel und Startstufe: bevorzugt so, dass der Start den Schluss in den freien Slots über erlaubte
 * Übergänge erreicht und (bei „Loop“) der Schluss zum Start zurückführt.
 */
function frame(
  params: GenParams, model: ModeModel, count: number, rng: Random,
): { ending: Ending; start: string } {
  const c = params.complexity;
  const fitting = model.endings[params.end].filter((e) => e.min <= c && e.steps.length < count);
  const endingsList = rng.shuffle(fitting.length ? fitting : model.endings[params.end].slice(0, 1));
  const starts = rng.shuffle(model.starts[params.start]);
  const loops = (e: Ending, start: string) =>
    params.end !== "loop" || allowed(model, e.steps[e.steps.length - 1], start, c);
  const reaches = (e: Ending, start: string) => {
    const steps = count - e.steps.length;
    return reachIn(model, e.steps[0], steps, c)[steps].has(start);
  };
  // Ohne Walk folgt der Schluss direkt auf den Start: keine direkte Wiederholung.
  const noRepeat = (e: Ending, start: string) => count - e.steps.length - 1 > 0 || e.steps[0] !== start;
  const checks = [
    (e: Ending, s: string) => loops(e, s) && reaches(e, s),
    (e: Ending, s: string) => loops(e, s) && noRepeat(e, s),
  ];
  for (const ok of checks) {
    for (const ending of endingsList) for (const start of starts) if (ok(ending, start)) return { ending, start };
  }
  return { ending: endingsList[0], start: starts[0] };
}

/**
 * Stufen, die bei Komplexität c vorkommen können: Hülle über Starts und Schlussformeln entlang der bei c
 * erlaubten Übergänge.
 */
function reachable(model: ModeModel, c: Complexity): Set<string> {
  const out = new Set(Object.values(model.starts).flat());
  for (const list of Object.values(model.endings)) for (const e of list) if (e.min <= c) e.steps.forEach((s) => out.add(s));
  const queue = [...out];
  while (queue.length) {
    for (const t of model.table[queue.pop()!] ?? []) {
      if (t.min <= c && !out.has(t.to)) {
        out.add(t.to);
        queue.push(t.to);
      }
    }
  }
  return out;
}

/** Dämpfung für die Rückkehr zur vorletzten Stufe (kein Pingpong A–B–A). */
const RETURN_DAMPING = 0.3;

/**
 * Nachfolger aus der Tabelle. Vorausschauend: nur Nachfolger, die den ersten Schlussakkord in den restlichen
 * Schritten noch erreichen (canReach). Gibt es keinen, im letzten Schritt eine Brücke (erreichbare Stufe, die zum
 * Schluss führt), sonst ein beliebiger erlaubter Nachfolger – nie eine direkte Wiederholung.
 */
function step(
  model: ModeModel, cur: string, before: string | undefined, c: Complexity, rng: Random,
  target: string, canReach: Set<string>, last: boolean,
): string {
  const options = successors(model, cur, c).filter((t) => !last || t.to !== target);
  const weight = (t: { to: string; weight: number }) => t.weight * (t.to === before ? RETURN_DAMPING : 1);
  const picked = rng.pick(options.filter((t) => canReach.has(t.to)), weight);
  if (picked) return picked.to;
  if (last) {
    const bridges = [...reachable(model, c)].filter((s) => s !== cur && s !== target && allowed(model, s, target, c));
    const bridge = rng.pick(bridges);
    if (bridge) return bridge;
  }
  return rng.pick(options, weight)?.to ?? cur;
}

/** Stufe der Tabelle → lesbarer Roman-String (subV → subV7, Tritonus-Substitut immer mit Septime). */
function romanOf(token: string): string {
  return token.startsWith("subV") && !token.startsWith("subV7") ? token.replace("subV", "subV7") : token;
}

function isDominant(token: string, model: StyleModel): boolean {
  return token.includes("/") || token.startsWith("subV") || model.dominants.includes(token);
}

/** Leitereigener Dreiklang der Tonart (gleicher Grundton, gleiche Qualität)? */
function diatonicIndex(chord: Chord, key: Key): number {
  return diatonicChordsShared(key, false).findIndex((d) => chroma(d.root) === chroma(chord.root) && d.quality === chord.quality);
}

/**
 * Septakkord-Qualität: Leitereigene Dreiklänge bekommen die Septime der Tonleiter (♭VII in Moll → 7), sonst
 * Dominante → 7, Dur → maj7 (bzw. 7, wenn nur die kleine Septime zur Tonleiter passt: IV in Moll → IV7),
 * Moll → m7, vermindert → m7♭5.
 */
function seventh(chord: Chord, dominant: boolean, key: Key): Quality {
  const q = chord.quality;
  if (q === "maj" && dominant) return "7";
  const sevenths = diatonicChordsShared(key, true);
  const i = diatonicIndex(chord, key);
  if (i >= 0 && sevenths[i] && chroma(sevenths[i].root) === chroma(chord.root)) return sevenths[i].quality;
  if (q === "maj") {
    const pcs = scalePcs(key);
    const root = chroma(chord.root);
    return !pcs.has((root + 11) % 12) && pcs.has((root + 10) % 12) ? "7" : "maj7";
  }
  if (q === "m") return "m7";
  if (q === "dim") return "m7b5";
  return q;
}

function withExt(c: Chord, quality: Quality, ext: Extension[] = []): Chord {
  return { ...c, quality, extensions: ext };
}

/** Gleichnamige Tonart des anderen Tongeschlechts (Quelle geborgter Akkorde). */
function parallel(key: Key): Key {
  return { tonic: key.tonic, scale: isMajorLike(key) ? "minor" : "major" };
}

/**
 * Tonleiter, gegen die die Optionen eines Akkords geprüft werden: bei Zwischendominanten die Tonart ihres Ziels
 * (Dur bzw. Moll), bei Dominanten die Tonart, bei anderen Akkorden die Tonart bzw. für geborgte das gleichnamige
 * Dur/Moll (sonst die Tonart, z. B. ♭II in Moll). Tritonus-Substitute (alterierte bzw. lydische Dominante) werden nicht geprüft → null.
 */
function optionScale(chord: Chord, token: string, dominant: boolean, key: Key): ReadonlySet<number> | null {
  if (token.startsWith("subV")) return null;
  const slash = token.indexOf("/");
  if (slash >= 0) {
    const target = parseRomanSpelled(token.slice(slash + 1), key);
    if (target) return scalePcs({ tonic: target.root, scale: QUALITIES[target.quality].minorThird ? "minor" : "major" });
  }
  if (dominant || diatonicIndex(chord, key) >= 0 || diatonicIndex(chord, parallel(key)) < 0) return scalePcs(key);
  return scalePcs(parallel(key));
}

/** Option, wenn sie zur Tonleiter passt; bei Dominanten statt 9/13 sonst die erniedrigte (♭9/♭13), wenn diese passt. */
function fit(chord: Chord, ext: Extension, pcs: ReadonlySet<number> | null, dominant: boolean): Extension | null {
  if (!pcs) return ext;
  const has = (e: Extension) => pcs.has((chroma(chord.root) + semitones(EXTENSIONS[e])) % 12);
  if (has(ext)) return ext;
  if (!dominant) return null;
  const flat = ext === "9" ? "b9" : ext === "13" ? "b13" : null;
  return flat && has(flat) ? flat : null;
}

/**
 * Optionen gegen die Tonleiter prüfen; nicht passende entfallen (mit der None auch die 11), bei Dominanten wird
 * eine nicht passende 13 zu ♭9♭13 (z. B. E7♭9♭13 in A-Moll).
 */
function options(chord: Chord, wanted: Extension[], pcs: ReadonlySet<number> | null, dominant: boolean): Extension[] {
  const out: Extension[] = [];
  for (const e of wanted) {
    const f = fit(chord, e, pcs, dominant);
    if (f === "b13") out.push(...[fit(chord, "9", pcs, true), "b13" as Extension].filter((x): x is Extension => !!x));
    else if (f) out.push(f);
  }
  // Ohne None keine 11 (es gibt kein m7(11)-Symbol: Em11 setzt die None voraus)
  if (wanted.includes("9") && !out.includes("9")) return [...new Set(out.filter((e) => e !== "11"))];
  return [...new Set(out)];
}

/** Klangfarbe je Stil und Komplexität (Septakkorde, Optionen passend zur Tonleiter). */
function colorize(
  chord: Chord, token: string, style: StyleModel, c: Complexity, key: Key, rng: Random,
): Chord {
  const q7 = seventh(chord, isDominant(token, style), key);
  const dom = isDominant(token, style) || chord.quality === "7" || q7 === "7";
  const pcs = optionScale(chord, token, dom, key);
  const ext = (...wanted: Extension[]) => options(chord, wanted, pcs, dom);
  switch (style.color) {
    case "triad":
      if (c === 3 && chord.quality === "maj" && !dom && rng.chance(0.2)) return withExt(chord, "maj", ext("9"));
      return chord;
    case "pop":
      if (c < 3) return chord;
      if (dom) return withExt(chord, "7");
      if (chord.quality === "maj" && rng.chance(0.25)) return withExt(chord, "maj", ext("9"));
      return chord;
    case "jazz": {
      if (c === 1) return withExt(chord, q7);
      if (dom) return withExt(chord, q7, c === 3 && rng.chance(0.5) ? ext("13") : rng.chance(0.3) ? ext("9") : []);
      if (c === 3 && (q7 === "maj7" || q7 === "m7") && rng.chance(0.4)) return withExt(chord, q7, ext("9"));
      return withExt(chord, q7);
    }
    case "neosoul": {
      if (c === 1) return withExt(chord, q7);
      if (dom) return withExt(chord, q7, c === 3 && rng.chance(0.5) ? ext("13") : ext("9"));
      if (q7 === "m7") return withExt(chord, q7, c === 3 && rng.chance(0.5) ? ext("9", "11") : ext("9"));
      if (q7 === "maj7") return withExt(chord, q7, ext("9"));
      return withExt(chord, q7);
    }
    case "modal": {
      if (c === 1) return chord;
      return withExt(chord, q7, c === 3 && rng.chance(0.5) ? ext("9") : []);
    }
  }
}

/**
 * Erzeugt eine Akkordfolge: Raster aus Takten und Rhythmus, Schlussformel des Kadenzziels, Startstufe, gewichteter
 * Walk durch die Stil-Tabelle und Klangfarbe. Gleiche Parameter und Tonart liefern das gleiche Ergebnis.
 */
export function generate(params: GenParams, currentKey: Key): GeneratedProgression {
  const style = STYLES[params.style];
  const { key, mode, hint } = generationKey(params.style, currentKey);
  const model = style.modes[mode] ?? style.modes[isMajorLike(key) ? "major" : "minor"]!;
  const rng = new Random(params.seed);
  const beats = slots(params, style, rng);
  const { ending, start } = frame(params, model, beats.length, rng);

  const tokens = [start];
  const walk = beats.length - ending.steps.length - 1;
  const reach = reachIn(model, ending.steps[0], walk, params.complexity);
  for (let i = 0; i < walk; i++) {
    const cur = tokens[tokens.length - 1];
    // Nach diesem Schritt bleiben walk - i Schritte bis zum ersten Schlussakkord.
    tokens.push(step(model, cur, tokens[tokens.length - 2], params.complexity, rng, ending.steps[0], reach[walk - i], i === walk - 1));
  }
  tokens.push(...ending.steps);
  const used = tokens.slice(0, beats.length);

  const chords = used.map((t) => {
    const triad = parseRomanSpelled(romanOf(t), key);
    if (!triad) throw new Error(`Ungültige Stufe in Stil-Tabelle: ${t}`);
    return colorize(triad, t, style, params.complexity, key, rng);
  });
  return { key, tokens: used, romans: chords.map((c) => formatRoman(c, key)), chords, beats: beats.slice(0, used.length), hint };
}
