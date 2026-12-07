import { describe, expect, it } from "vitest";
import { melodyNoteFit, type MelodyAccent, type MelodyFit } from "./melodyFit";
import { chroma } from "./notes";
import { buildPalette } from "./palette";
import { KEY_TONICS, SCALES, type Key } from "./scales";

// Invarianzen der Reibungs-Bewertung (`fitInvariance`): gleiche Stufe und gleicher Abstand
// ergeben in jeder Tonart dieselbe Bewertung; Betonung und Länge wirken nur in der erwarteten Richtung.
const ACCENTS: readonly MelodyAccent[] = ["downbeat", "strong", "light", "offbeat"];
const sig = (f: MelodyFit) => `${f.kind}/${f.tone}/${f.kind === "friction" ? `${f.cause}/${f.weight}` : ""}`;

describe("melodyNoteFit – Invarianzen über alle Skalen und Palettenakkorde", () => {
  it("transpositionsfest: gleicher Palettenplatz, gleicher Abstand, gleiche Betonung → gleiche Bewertung", () => {
    const fails: string[] = [];
    for (const scale of SCALES.map((s) => s.id)) {
      for (const sevenths of [false, true]) {
        const ref = new Map<string, string>();
        for (const tonic of KEY_TONICS) {
          const key: Key = { tonic, scale };
          const chords = buildPalette(key, sevenths).flatMap((r) => r.entries.map((e) => e.chord));
          chords.forEach((chord, idx) => {
            for (let off = 0; off < 12; off++) {
              const pitch = 60 + ((chroma(tonic) + off) % 12);
              for (const accent of ACCENTS) {
                const beats = accent === "downbeat" ? 2 : 0.5;
                const f = melodyNoteFit(pitch, chord, { key, accent, beats, prev: pitch - 1, next: pitch + 1 });
                const k = `${idx}|${off}|${accent}`;
                const got = sig(f);
                const was = ref.get(k);
                if (was === undefined) ref.set(k, got);
                else if (was !== got && fails.length < 20) fails.push(`${scale} ${tonic} ${chord.root}${chord.quality} +${off} ${accent}: ${got} statt ${was}`);
              }
            }
          });
        }
      }
    }
    expect(fails).toEqual([]);
  }, 120_000);

  it("Betonung und Länge: lang reibt überall gleich; kurz-leicht und schwer-stufenweise reiben nie; die Eins reibt immer, wenn schwer-angesprungen reibt", () => {
    const fails: string[] = [];
    for (const scale of ["major", "minor", "harmonicMinor", "dorian", "mixolydian"]) {
      for (const tonic of KEY_TONICS) {
        const key: Key = { tonic, scale };
        for (const chord of buildPalette(key, true).flatMap((r) => r.entries.map((e) => e.chord))) {
          for (let p = 60; p < 72; p++) {
            const at = (accent: MelodyAccent, beats: number, prev = p - 1, next = p + 3) =>
              melodyNoteFit(p, chord, { key, accent, beats, prev, next }).kind;
            const kinds = ACCENTS.map((a) => at(a, 2));
            // lang: entweder überall Reibung oder nirgends (Betonung entscheidet nur bei kurzen Tönen)
            if (new Set(kinds).size !== 1) fails.push(`${tonic} ${scale} ${chord.root}${chord.quality} ${p} lang: ${kinds}`);
            for (const a of ["light", "offbeat"] as const) {
              for (const beats of [0.25, 0.5, 1]) if (at(a, beats) === "friction") fails.push(`${tonic} ${chord.root}${chord.quality} ${p} ${a} ${beats}`);
            }
            if (at("light", 1) === "friction" && at("strong", 1) !== "friction") fails.push(`${p} schwer < leicht`);
            // schwer: kurz und stufenweise (Durchgang, Nebenton) reibt nie; auf der Eins reibt, was schwer und angesprungen reibt
            for (const beats of [0.5, 1]) {
              if (at("strong", beats, p - 1, p + 1) === "friction" || at("strong", beats, p + 2, p + 2) === "friction") {
                fails.push(`${tonic} ${chord.root}${chord.quality} ${p} schwer stufenweise ${beats}`);
              }
              if (at("strong", beats, p - 5, p + 5) === "friction" && at("downbeat", beats, p - 1, p + 1) !== "friction") {
                fails.push(`${tonic} ${chord.root}${chord.quality} ${p} Eins < schwer`);
              }
            }
          }
        }
      }
    }
    expect(fails.slice(0, 20)).toEqual([]);
  }, 120_000);
});
