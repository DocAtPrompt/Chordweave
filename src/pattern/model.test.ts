import { describe, expect, it } from "vitest";
import {
  MAX_PATTERN_NAME, collapseVoiceGrid, copyName, expandVoiceGrid, gridCell, losesStepsOnShrink, makePattern, makeSteps, resizePattern,
  setStepVelocity, toggleGridCell, toggleStep, stepsPerBar, stepCount, setPatternMeter, losesStepsOnMeterChange, stepMarks, PATTERN_METERS, meterKey,
} from "./model";

const onIdx = (p: { steps: { on: boolean }[] }) => p.steps.flatMap((s, i) => (s.on ? [i] : []));

describe("Pattern-Modell", () => {
  it("legt Schritte mit Standard-Velocity an", () => {
    const p = makePattern("Test", { steps: makeSteps(16, [0, 8], { 8: 0.5 }) });
    expect(p.steps).toHaveLength(16);
    expect(onIdx(p)).toEqual([0, 8]);
    expect(p.steps[8].velocity).toBe(0.5);
    expect(p.steps[0].velocity).toBe(0.8);
    expect(p.anchor).toBe(true);
  });
  it("vergibt eindeutige IDs", () => {
    expect(makePattern("a").id).not.toBe(makePattern("b").id);
  });
  it("wiederholt den Inhalt beim Verlängern", () => {
    const p = resizePattern(makePattern("x", { steps: makeSteps(16, [0, 6]) }), 2);
    expect(p.bars).toBe(2);
    expect(onIdx(p)).toEqual([0, 6, 16, 22]);
  });
  it("schneidet beim Verkürzen ab und meldet verlorene Schritte", () => {
    const p = makePattern("x", { bars: 2, steps: makeSteps(32, [0, 20]) });
    expect(losesStepsOnShrink(p, 1)).toBe(true);
    expect(onIdx(resizePattern(p, 1))).toEqual([0]);
    expect(losesStepsOnShrink(makePattern("y", { bars: 2, steps: makeSteps(32, [0]) }), 1)).toBe(false);
  });
  it("schaltet Schritte und begrenzt die Velocity", () => {
    const p = toggleStep(makePattern("x"), 3);
    expect(p.steps[3].on).toBe(true);
    expect(toggleStep(p, 3).steps[3].on).toBe(false);
    expect(toggleStep(p, 3, true).steps[3].on).toBe(true);
    expect(setStepVelocity(p, 3, 2).steps[3].velocity).toBe(1);
    expect(setStepVelocity(p, 3, 0).steps[3].velocity).toBe(0.05);
  });
  it("verteilt Block-Anschläge beim Aufklappen auf alle Stimmen", () => {
    const g = expandVoiceGrid(makePattern("x", { steps: makeSteps(16, [0, 4]) }), 3).voiceGrid!;
    expect(g.voices).toHaveLength(6);
    expect(g.voices.slice(0, 3).every((r) => r[0] && r[4] && !r[1])).toBe(true);
    expect(g.voices[3].some(Boolean)).toBe(false);
    expect(g.bass.some(Boolean)).toBe(false);
  });
  it("verteilt Arpeggien beim Aufklappen auf einzelne Stimmen", () => {
    const up = expandVoiceGrid(makePattern("x", { mode: "arpUp", steps: makeSteps(16, [0, 1, 2, 3, 4]) }), 4).voiceGrid!;
    expect([0, 1, 2, 3, 4].map((i) => up.voices.findIndex((r) => r[i]))).toEqual([0, 1, 2, 3, 0]);
    const ud = expandVoiceGrid(makePattern("x", { mode: "arpUpDown", steps: makeSteps(16, [0, 1, 2, 3, 4, 5, 6]) }), 4).voiceGrid!;
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => ud.voices.findIndex((r) => r[i]))).toEqual([0, 1, 2, 3, 2, 1, 0]);
    const down = expandVoiceGrid(makePattern("x", { mode: "arpDown", steps: makeSteps(16, [0, 1]) }), 3).voiceGrid!;
    expect([0, 1].map((i) => down.voices.findIndex((r) => r[i]))).toEqual([2, 1]);
  });
  it("schaltet Rasterzellen und klappt wieder zu", () => {
    let p = expandVoiceGrid(makePattern("x"));
    p = toggleGridCell(p, "bass", 2);
    p = toggleGridCell(p, 1, 5);
    expect(gridCell(p, "bass", 2)).toBe(true);
    expect(gridCell(p, 1, 5)).toBe(true);
    expect(gridCell(p, 0, 5)).toBe(false);
    expect(collapseVoiceGrid(p).voiceGrid).toBeNull();
    expect(toggleGridCell(makePattern("y"), 0, 0).voiceGrid).toBeNull();
  });
  it("verlängert auch das Stimmenraster", () => {
    const p = resizePattern(toggleGridCell(expandVoiceGrid(makePattern("x")), "bass", 1), 2);
    expect(p.voiceGrid!.bass).toHaveLength(32);
    expect(p.voiceGrid!.bass[17]).toBe(true);
  });
  it("begrenzt die Stimmenzahl beim Aufklappen auf 1 bis MAX_VOICES", () => {
    const p = makePattern("x", { steps: makeSteps(16, [0]) });
    const zero = expandVoiceGrid(p, 0).voiceGrid!;
    expect(zero.voices.map((r) => r[0])).toEqual([true, false, false, false, false, false]);
    const seven = expandVoiceGrid(p, 7).voiceGrid!;
    expect(seven.voices).toHaveLength(6);
    expect(seven.voices.every((r) => r[0])).toBe(true);
    const arp = expandVoiceGrid({ ...p, mode: "arpUp", steps: makeSteps(16, [0, 1]) }, 0).voiceGrid!;
    expect(arp.voices[0][0] && arp.voices[0][1]).toBe(true);
  });
});

describe("copyName", () => {
  it("hängt die Endung an und ersetzt vorhandene, statt sie zu stapeln", () => {
    expect(copyName("Bossa", "Kopie")).toBe("Bossa Kopie");
    expect(copyName("Bossa Kopie", "Kopie")).toBe("Bossa Kopie");
    expect(copyName("Bossa (C) Kopie", "(F)")).toBe("Bossa (F)");
    expect(copyName("Bossa (C)", "Kopie")).toBe("Bossa Kopie");
  });
  it("kürzt auf die Höchstlänge und behält die Endung", () => {
    const n = copyName("x".repeat(MAX_PATTERN_NAME), "Kopie");
    expect(n).toHaveLength(MAX_PATTERN_NAME);
    expect(n.endsWith(" Kopie")).toBe(true);
  });
  it("ersetzt das Kopie-Suffix der anderen Sprache", () => {
    expect(copyName("Viertel Kopie", "Copy")).toBe("Viertel Copy");
    expect(copyName("Quarters Copy", "Kopie")).toBe("Quarters Kopie");
    expect(copyName("Bossa (C) Copy", "(F)")).toBe("Bossa (F)");
  });
  it("behält den Namen, wenn er nur aus einer Endung besteht", () => {
    expect(copyName("(C)", "Kopie")).toBe("(C) Kopie");
  });
});

describe("Pattern-Taktart", () => {
  it("Schritte je Takt: num × 16 / den", () => {
    expect(stepsPerBar({ num: 4, den: 4 })).toBe(16);
    expect(stepsPerBar({ num: 3, den: 4 })).toBe(12);
    expect(stepsPerBar({ num: 6, den: 8 })).toBe(12);
    expect(stepsPerBar({ num: 7, den: 8 })).toBe(14);
    expect(stepsPerBar({ num: 12, den: 8 })).toBe(24);
    expect(stepsPerBar({ num: 5, den: 8 })).toBe(10);
  });
  it("neues Pattern: 4/4 als Vorgabe, Schrittzahl nach Taktart und Takten", () => {
    expect(makePattern("x").meter).toEqual({ num: 4, den: 4 });
    const p = makePattern("x", { meter: { num: 7, den: 8 }, bars: 2 });
    expect(p.steps).toHaveLength(28);
    expect(stepCount(p)).toBe(28);
  });
  it("Takte ändern rechnet mit den Schritten der Pattern-Taktart", () => {
    const p = makePattern("x", { meter: { num: 3, den: 4 }, steps: makeSteps(12, [0, 4]) });
    const two = resizePattern(p, 2);
    expect(two.steps).toHaveLength(24);
    expect(onIdx(two)).toEqual([0, 4, 12, 16]);
    expect(losesStepsOnShrink(makePattern("y", { meter: { num: 3, den: 4 }, bars: 2, steps: makeSteps(24, [13]) }), 1)).toBe(true);
  });
  it("Taktart ändern passt jeden Takt an: kürzen bzw. leer auffüllen (auch das Stimmenraster)", () => {
    const p = makePattern("x", { bars: 2, steps: makeSteps(32, [0, 4, 8, 12, 14, 16, 30]) });
    const waltz = setPatternMeter(p, { num: 3, den: 4 });
    expect(waltz.meter).toEqual({ num: 3, den: 4 });
    expect(waltz.steps).toHaveLength(24);
    expect(onIdx(waltz)).toEqual([0, 4, 8, 12]);
    const back = setPatternMeter(waltz, { num: 5, den: 4 });
    expect(back.steps).toHaveLength(40);
    expect(onIdx(back)).toEqual([0, 4, 8, 20]);
    expect(back.steps[39]).toEqual({ on: false, velocity: 0.8 });
    const grid = setPatternMeter(expandVoiceGrid(makePattern("g", { steps: makeSteps(16, [0, 15]) }), 2), { num: 7, den: 8 });
    expect(grid.voiceGrid!.bass).toHaveLength(14);
    expect(grid.voiceGrid!.voices.every((r) => r.length === 14 && !r[13])).toBe(true);
    expect(grid.voiceGrid!.voices.slice(0, 2).every((r) => r[0])).toBe(true);
    expect(losesStepsOnMeterChange(p, { num: 3, den: 4 })).toBe(true);
    expect(losesStepsOnMeterChange(p, { num: 6, den: 4 })).toBe(false);
    expect(setPatternMeter(p, { num: 7, den: 8, groups: [3, 2, 2] }).meter).toEqual({ num: 7, den: 8, groups: [3, 2, 2] });
    expect(setPatternMeter(p, { num: 7, den: 8, groups: [2, 2, 3] }).meter).toEqual({ num: 7, den: 8 });
  });
  it("wählbare Pattern-Taktarten mit eindeutigem Schlüssel", () => {
    expect(PATTERN_METERS.map(meterKey)).toEqual([
      "2/4", "3/4", "4/4", "5/4", "6/4", "7/4", "5/8:3+2", "5/8:2+3", "6/8", "7/8:2+2+3", "7/8:2+3+2", "7/8:3+2+2", "9/8", "12/8",
    ]);
    expect(meterKey({ num: 7, den: 8 })).toBe("7/8:2+2+3");
  });
  it("Zählzeit-Markierung: Taktanfang, Zählzeiten nach Gruppierung, sonst keine", () => {
    expect(stepMarks({ num: 4, den: 4 })).toEqual(["bar", "", "", "", "pulse", "", "", "", "pulse", "", "", "", "pulse", "", "", ""]);
    expect(stepMarks({ num: 7, den: 8, groups: [3, 2, 2] }).flatMap((m, i) => (m ? [`${i}:${m}`] : []))).toEqual(["0:bar", "6:pulse", "10:pulse"]);
    expect(stepMarks({ num: 6, den: 8 }).flatMap((m, i) => (m ? [`${i}:${m}`] : []))).toEqual(["0:bar", "6:pulse"]);
  });
});
