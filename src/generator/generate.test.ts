import { describe, expect, it } from "vitest";
import { analyze, chordNoteNames, chordSymbol, chroma, parseRoman, type Chord, type Key } from "../theory";
import { generate, generationKey, type GenParams, type GenRhythm } from "./generate";
import { STYLES, STYLE_ORDER, type Complexity, type GenEnd, type GenMode, type GenStart } from "./styles";

const C: Key = { tonic: "C", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };
const ENDS: GenEnd[] = ["tonic", "loop", "half", "deceptive", "plagal"];
const STARTS: GenStart[] = ["tonic", "subdominant", "any"];
const RHYTHMS: GenRhythm[] = ["bar", "half", "mixed"];
const COMPLEXITIES: Complexity[] = [1, 2, 3];
const Flyd: Key = { tonic: "F", scale: "lydian" };
const Ephr: Key = { tonic: "E", scale: "phrygian" };
const BARS: GenParams["bars"][] = [4, 8, 12, 16];
const TONICS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];

const params = (p: Partial<GenParams> = {}): GenParams => ({
  style: "pop", bars: 8, rhythm: "mixed", complexity: 2, start: "tonic", end: "tonic", seed: 1, ...p,
});

function* combos() {
  for (const style of STYLE_ORDER)
    for (const end of ENDS)
      for (const rhythm of RHYTHMS)
        for (const complexity of COMPLEXITIES)
          for (const start of STARTS)
            for (const key of [C, Am])
              for (const seed of [1, 99])
                yield { p: params({ style, end, rhythm, complexity, start, seed }), key };
}

/** Breiter Sweep: alle Stile, Ziele, Rhythmen, Komplexitäten, Starts, Längen; Dur/Moll und die Modi. */
function* sweep(seeds = [1, 99]) {
  for (const style of STYLE_ORDER)
    for (const end of ENDS)
      for (const rhythm of RHYTHMS)
        for (const complexity of COMPLEXITIES)
          for (const start of STARTS)
            for (const bars of BARS)
              for (const key of style === "modal" ? [C, Am, Flyd, Ephr] : [C, Am])
                for (const seed of seeds)
                  yield { p: params({ style, end, rhythm, complexity, start, bars, seed }), key };
}

const modelOf = (p: GenParams, key: Key) => STYLES[p.style].modes[generationKey(p.style, key).mode]!;
const allowedAt = (p: GenParams, key: Key, from: string, to: string) =>
  modelOf(p, key).table[from]?.some((t) => t.to === to && t.min <= p.complexity) ?? false;
const labelOf = (p: GenParams, key: Key) =>
  `${p.style} ${p.end} ${p.rhythm} c${p.complexity} ${p.start} ${p.bars} ${key.tonic} ${key.scale} seed ${p.seed}`;
const pcsOf = (c: Chord) => new Set(chordNoteNames(c).map(chroma));

describe("generate", () => {
  it("ist mit gleichem Seed reproduzierbar und mit anderem Seed meist verschieden", () => {
    const a = generate(params({ seed: 42 }), C);
    expect(generate(params({ seed: 42 }), C)).toEqual(a);
    const others = [43, 44, 45].map((seed) => generate(params({ seed }), C).chords.map(chordSymbol).join(" "));
    expect(others.some((o) => o !== a.chords.map(chordSymbol).join(" "))).toBe(true);
  });

  it("füllt die Länge exakt, ohne direkte Wiederholung, mit erfülltem Kadenzziel", () => {
    for (const { p, key } of combos()) {
      const g = generate(p, key);
      const label = `${p.style} ${p.end} ${p.rhythm} c${p.complexity} ${p.start} ${key.scale} seed ${p.seed}`;
      expect(g.beats.reduce((s, b) => s + b, 0), label).toBe(p.bars * 4);
      expect(g.chords).toHaveLength(g.beats.length);
      for (let i = 1; i < g.tokens.length; i++) expect(g.tokens[i], label).not.toBe(g.tokens[i - 1]);
      const { mode } = generationKey(p.style, key);
      const model = STYLES[p.style].modes[mode]!;
      const fits = model.endings[p.end].some((e) => e.steps.join(" ") === g.tokens.slice(-e.steps.length).join(" "));
      expect(fits, label).toBe(true);
    }
  }, 30_000);

  it("schließt den Loop: der letzte Akkord führt laut Tabelle zum ersten", () => {
    for (const style of STYLE_ORDER) {
      for (const start of STARTS) {
        const g = generate(params({ style, start, end: "loop", seed: 5 }), C);
        const model = STYLES[style].modes[generationKey(style, C).mode]!;
        const last = g.tokens[g.tokens.length - 1];
        expect(model.table[last].some((t) => t.to === g.tokens[0]), `${style} ${start}`).toBe(true);
      }
    }
  });

  it("startet wie gewählt", () => {
    expect(generate(params({ start: "tonic" }), C).tokens[0]).toBe("I");
    expect(["IV", "ii"]).toContain(generate(params({ start: "subdominant" }), C).tokens[0]);
    expect(generate(params({ start: "tonic" }), Am).tokens[0]).toBe("i");
  });

  it("erzeugt mit Komplexität 1 nur leitereigene Akkorde", () => {
    for (const { p, key } of combos()) {
      if (p.complexity !== 1) continue;
      const g = generate(p, key);
      for (const c of g.chords) {
        expect(analyze(c, g.key).category, `${p.style} ${key.scale} ${chordSymbol(c)}`).toBe("diatonic");
      }
    }
  }, 30_000);

  it("nutzt Stilfarben: Jazz Septakkorde, Pop Dreiklänge, Neo-Soul Nonen", () => {
    const jazz = generate(params({ style: "jazz", complexity: 1 }), C);
    expect(jazz.chords.every((c) => !["maj", "m", "dim"].includes(c.quality))).toBe(true);
    const pop = generate(params({ style: "pop", complexity: 1 }), C);
    expect(pop.chords.every((c) => ["maj", "m", "dim"].includes(c.quality))).toBe(true);
    const neo = generate(params({ style: "neosoul", complexity: 2 }), C);
    expect(neo.chords.some((c) => c.extensions.includes("9"))).toBe(true);
  });

  it("teilt Takte je nach Rhythmus", () => {
    expect(generate(params({ rhythm: "bar" }), C).beats.every((b) => b === 4)).toBe(true);
    expect(generate(params({ rhythm: "half" }), C).beats.every((b) => b === 2)).toBe(true);
    const mixed = Array.from({ length: 20 }, (_, seed) => generate(params({ style: "jazz", rhythm: "mixed", seed }), C).beats);
    expect(mixed.some((b) => b.includes(2)) && mixed.some((b) => b.includes(4))).toBe(true);
  });

  it("über alle Längen: ohne direkte Wiederholung, nur Übergänge der Tabelle, Tritonus-Substitute erst ab 3", () => {
    for (const { p, key } of sweep()) {
      const g = generate(p, key);
      const label = `${labelOf(p, key)}: ${g.tokens.join(" ")}`;
      for (let i = 1; i < g.tokens.length; i++) {
        expect(g.tokens[i], label).not.toBe(g.tokens[i - 1]);
        expect(allowedAt(p, key, g.tokens[i - 1], g.tokens[i]), label).toBe(true);
      }
      if (p.complexity < 3) expect(g.tokens.some((t) => t.startsWith("subV")), label).toBe(false);
    }
  }, 120_000);

  it("Loop schließt in jeder Kombination Stil × Modus × Start ohne Rückfall", () => {
    for (const { p, key } of sweep([1, 2, 3, 4, 5])) {
      if (p.end !== "loop" || p.rhythm === "half") continue;
      const g = generate(p, key);
      const first = g.tokens[0];
      const last = g.tokens[g.tokens.length - 1];
      expect(last, `${labelOf(p, key)}: ${g.tokens.join(" ")}`).not.toBe(first);
      expect(allowedAt(p, key, last, first), `${labelOf(p, key)}: ${g.tokens.join(" ")}`).toBe(true);
    }
    // Beispiel: F Lydisch, Start Subdominante
    const g = generate(params({ style: "modal", end: "loop", start: "subdominant", bars: 4, rhythm: "bar", seed: 1 }), Flyd);
    expect(g.tokens[0]).toBe("II");
    expect(g.tokens[g.tokens.length - 1]).not.toBe("II");
  }, 30_000);

  it("Neo-Soul: fällt die None weg, entfällt auch die 11 (Em7 statt Em11 als iii in C)", () => {
    const g = generate(params({ style: "neosoul", bars: 8, rhythm: "bar", complexity: 3, seed: 2 }), C);
    g.tokens.forEach((t, i) => t === "iii" && expect(chordSymbol(g.chords[i])).toBe("Em7"));
    expect(g.tokens).toContain("iii");
  });

  it("Klangfarben passen zur Zieltonart: Dominanten mit Moll-Ziel ohne natürliche 9/13", () => {
    const has = (c: Chord, ...names: string[]) => names.some((n) => pcsOf(c).has(chroma(n)));
    for (const style of ["jazz", "neosoul"] as const) {
      for (const complexity of [2, 3] as Complexity[]) {
        for (let seed = 1; seed <= 60; seed++) {
          for (const key of [C, Am]) {
            const g = generate(params({ style, complexity, seed, bars: 16, rhythm: "half" }), key);
            g.tokens.forEach((t, i) => {
              const c = g.chords[i];
              const label = `${style} c${complexity} ${key.scale} seed ${seed} ${t} ${chordSymbol(c)}`;
              if (key === Am && t === "V") expect(has(c, "F#", "C#"), label).toBe(false);
              if (key === C && t === "V/vi") expect(has(c, "F#", "C#"), label).toBe(false);
              if (key === C && t === "V/ii") expect(has(c, "B", "F#"), label).toBe(false);
              if (key === Am && t === "V/iv") expect(has(c, "B", "F#"), label).toBe(false);
              if (key === Am && t === "IV") expect(c.quality, label).toBe("7");
              if (key === Am && t === "v") expect(has(c, "F#"), label).toBe(false);
              if (c.quality !== "7") expect(c.extensions.filter((e) => e.startsWith("b")), label).toEqual([]);
              if (c.extensions.includes("11")) expect(c.extensions, label).toContain("9");
            });
          }
        }
      }
    }
  }, 30_000);
});

describe("generationKey", () => {
  it("nutzt Dur/Moll bzw. für Modal den Modus der Tonart", () => {
    expect(generationKey("pop", C)).toEqual({ key: C, mode: "major", hint: null });
    expect(generationKey("jazz", { tonic: "D", scale: "dorian" })).toMatchObject({ mode: "minor", key: { tonic: "D", scale: "minor" } });
    expect(generationKey("jazz", { tonic: "D", scale: "dorian" }).hint).toEqual({ tonic: "D", scale: "minor" });
    expect(generationKey("pop", { tonic: "F", scale: "lydian" }).hint).toEqual({ tonic: "F", scale: "major" });
    expect(generationKey("modal", C).hint).toEqual({ tonic: "C", scale: "mixolydian" });
    expect(generationKey("modal", { tonic: "D", scale: "dorian" })).toMatchObject({ mode: "dorian", hint: null });
    expect(generationKey("modal", C)).toMatchObject({ mode: "mixolydian", key: { tonic: "C", scale: "mixolydian" } });
    expect(generationKey("modal", Am)).toMatchObject({ mode: "dorian" });
    expect(generationKey("pop", { tonic: "D#", scale: "major" }).key).toEqual({ tonic: "Eb", scale: "major" });
  });
});

describe("Stil-Daten", () => {
  it("verweisen nur auf vorhandene Stufen und haben Start und Schluss für jedes Ziel", () => {
    for (const style of STYLE_ORDER) {
      for (const [mode, model] of Object.entries(STYLES[style].modes)) {
        const nodes = new Set(Object.keys(model!.table));
        const label = `${style} ${mode}`;
        for (const list of Object.values(model!.table)) for (const t of list) expect(nodes.has(t.to), `${label} → ${t.to}`).toBe(true);
        for (const s of STARTS) {
          expect(model!.starts[s].length, `${label} start ${s}`).toBeGreaterThan(0);
          for (const t of model!.starts[s]) expect(nodes.has(t), `${label} start ${t}`).toBe(true);
        }
        for (const e of ENDS) {
          expect(model!.endings[e].some((x) => x.min === 1), `${label} ${e}`).toBe(true);
          for (const x of model!.endings[e]) for (const t of x.steps) expect(nodes.has(t), `${label} ${e} ${t}`).toBe(true);
        }
      }
    }
  });

  it("alle Stufen lassen sich in allen Grundtönen ohne Doppelvorzeichen auflösen", () => {
    for (const style of STYLE_ORDER) {
      for (const [mode, model] of Object.entries(STYLES[style].modes) as [GenMode, NonNullable<(typeof STYLES)["pop"]["modes"]["major"]>][]) {
        for (const tonic of TONICS) {
          const { key } = generationKey(style, { tonic, scale: mode });
          for (const token of Object.keys(model.table)) {
            const c = parseRoman(token.startsWith("subV") ? "subV7" + token.slice(4) : token, key);
            expect(c, `${style} ${mode} ${tonic} ${token}`).not.toBeNull();
            expect(c!.root, `${style} ${mode} ${tonic} ${token}`).not.toMatch(/##|bb/);
          }
        }
      }
    }
  });

  it("jede Stufe der Tabelle ist bei Komplexität 3 erreichbar", () => {
    for (const style of STYLE_ORDER) {
      for (const [mode, model] of Object.entries(STYLES[style].modes)) {
        const seen = new Set<string>([...Object.values(model!.starts).flat()]);
        for (const list of Object.values(model!.endings)) for (const e of list) e.steps.forEach((t) => seen.add(t));
        const queue = [...seen];
        while (queue.length) for (const t of model!.table[queue.pop()!] ?? []) if (!seen.has(t.to)) { seen.add(t.to); queue.push(t.to); }
        for (const node of Object.keys(model!.table)) expect(seen.has(node), `${style} ${mode} ${node}`).toBe(true);
      }
    }
  });

  it("Schlussformeln nutzen nur Übergänge der Tabelle (bei ihrer Mindest-Komplexität)", () => {
    const bad: string[] = [];
    for (const style of STYLE_ORDER) {
      for (const [mode, model] of Object.entries(STYLES[style].modes)) {
        for (const [end, list] of Object.entries(model!.endings)) {
          for (const e of list) {
            for (let i = 1; i < e.steps.length; i++) {
              const ok = model!.table[e.steps[i - 1]].some((t) => t.to === e.steps[i] && t.min <= e.min);
              if (!ok) bad.push(`${style} ${mode} ${end}: ${e.steps.join(" ")}`);
            }
          }
        }
      }
    }
    expect(bad).toEqual([]);
  });
});

