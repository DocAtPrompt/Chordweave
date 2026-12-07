import { describe, expect, it, vi } from "vitest";
import type { Chord, LeadOptions, LeadStyle, LeadWork, Quality } from "../theory";

// Arbeitsmaß des Stores: die Uhr ist unter Last unzuverlässig (Anhängen mit Nachführen ≥ 521 ms bei Load ≈ 108),
// deshalb zählt dieser Test ohne Uhr, wie oft die Engine die ganze Folge führt und wie viel sie dabei rechnet – eine
// doppelte Neuführung je Schritt oder eine algorithmische Regression fällt auf.
const h = vi.hoisted(() => ({ full: 0, partial: 0, work: { candidates: 0, transitions: 0 } as LeadWork }));
vi.mock("../theory", async (importOriginal) => {
  const m = await importOriginal<typeof import("../theory")>();
  return {
    ...m,
    leadSequence: (chords: readonly Chord[], style: LeadStyle, opts: LeadOptions = {}) => {
      const n = chords.length;
      if ((opts.from ?? 0) === 0 && (opts.to ?? n) >= n) h.full++;
      else h.partial++;
      return m.leadSequence(chords, style, { ...opts, work: h.work });
    },
  };
});

const { makeChord } = await import("../theory");
const { ProjectStore } = await import("./project.svelte");

const ch = (t: string): Chord => {
  const [r, q] = t.split(":");
  return makeChord(r, (q ?? "maj") as Quality);
};
const reset = () => {
  h.full = 0;
  h.partial = 0;
  h.work = { candidates: 0, transitions: 0 };
};

describe("Arbeitsmaß des Stores über 512 Akkorde (ohne Uhr)", () => {
  it("Anhängen mit „automatisch nachführen“: genau ein Vollauf; „Neu führen“: genau einer; Arbeit begrenzt", () => {
    const roots = ["C", "A:m", "F", "G:7", "D:m7", "E:7", "B:m7b5", "C:maj7"];
    const p = new ProjectStore();
    p.voiceLeading = "off";
    p.insertMany(Array.from({ length: 511 }, (_, i) => ch(roots[i % roots.length])), Array(511).fill(1), "append");
    p.voiceLeading = "classical";
    p.autoRevoice = true;
    reset();
    p.append(ch("F"));
    expect(p.items).toHaveLength(512);
    const append = { ...h, work: { ...h.work } };
    reset();
    expect(p.revoicePlan()!.total).toBe(512);
    const plan = { ...h, work: { ...h.work } };
    console.log(`Anhängen: ${append.full} Vollauf, ${append.partial} Teil, ${append.work.candidates}/${append.work.transitions}; ` +
      `Neu führen: ${plan.full} Vollauf, ${plan.work.candidates}/${plan.work.transitions}`);
    expect(append.full).toBe(1);
    expect(plan.full).toBe(1);
    // gemessen (Kandidaten / bewertete Wechsel): Anhängen 8851 / 67 624 (Vollauf plus Einfügen des Akkords), Neu führen
    // 8831 / 67 605 – Grenze × 1,5
    expect(append.work.candidates).toBeLessThanOrEqual(13_277);
    expect(append.work.transitions).toBeLessThanOrEqual(101_436);
    expect(plan.work.candidates).toBeLessThanOrEqual(13_247);
    expect(plan.work.transitions).toBeLessThanOrEqual(101_408);
  }, 60_000);
});
