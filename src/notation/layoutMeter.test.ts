import { describe, expect, it } from "vitest";
import type { Meter } from "../meter";
import type { TimelineItem } from "../store/progression";
import { makeChord, type Key } from "../theory";
import { barSig, hasMeterChanges, leadsheetHeadTime, leadsheetLayout, slashUnits, type LeadsheetBar } from "./layout";

// Leadsheet-Layout mit Taktarten: Takte aus barMap, Taktangaben, Notenwerte in ½ Vierteln.
const m = (num: number, den: 4 | 8, groups?: number[]): Meter => (groups ? { num, den, groups } : { num, den });
const M44 = m(4, 4);

/** Akkorde mit Längen; `meters[i]` bzw. `keys[i]` = Wechsel am Akkord i. */
function seq(beats: number[], meters: Record<number, Meter> = {}, keys: Record<number, Key> = {}): TimelineItem[] {
  return beats.map((b, i) => ({
    id: `i${i}`, chord: makeChord("C", "maj"), beats: b,
    ...(keys[i] ? { key: keys[i] } : {}), ...(meters[i] ? { meter: meters[i] } : {}),
  }));
}
const bars = (l: ReturnType<typeof leadsheetLayout>) => l.lines.flatMap((line) => line.bars);
const short = (bar: LeadsheetBar) =>
  bar.events
    .map((e) => `${e.kind === "rest" ? "R" : e.itemIndex}${e.start ? "*" : ""}:${e.parts.map((p) => p.duration + (p.tie ? "~" : "")).join(",")}`)
    .join(" ");
const shapes = (beats: number[], meter: Meter, meters: Record<number, Meter> = {}) => bars(leadsheetLayout(seq(beats, meters), meter)).map(short);
const sigText = (s: Meter | null) => (s ? `${s.num}/${s.den}` : null);

describe("leadsheetLayout – Notenwerte je Taktart", () => {
  it("3/4: punktierte Halbe je Takt, Halbe + Viertel", () => {
    expect(shapes([3, 3], m(3, 4))).toEqual(["0*:hd", "1*:hd"]);
    expect(shapes([2, 1], m(3, 4))).toEqual(["0*:h 1*:q"]);
    expect(shapes([1, 2], m(3, 4))).toEqual(["0*:q 1*:q~,q"]);
  });

  it("6/8: punktierte Halbe bzw. punktierte Viertel; Viertel + Achtel innerhalb einer Gruppe", () => {
    expect(shapes([3], m(6, 8))).toEqual(["0*:hd"]);
    expect(shapes([1.5, 1.5], m(6, 8))).toEqual(["0*:qd 1*:qd"]);
    expect(shapes([2, 1], m(6, 8))).toEqual(["0*:qd~,8 1*:q"]);
    expect(shapes([1, 2], m(6, 8))).toEqual(["0*:q 1*:8~,qd"]);
  });

  it("9/8 und 12/8: punktierte Ganze im 12/8, punktierte Halbe + punktierte Viertel im 9/8", () => {
    expect(shapes([6], m(12, 8))).toEqual(["0*:wd"]);
    expect(shapes([4.5], m(9, 8))).toEqual(["0*:hd~,qd"]);
    // 12/8: punktierte Halbe nur auf Zählzeit 1 und 3 (nicht über die Taktmitte)
    expect(shapes([1.5, 3, 1.5], m(12, 8))).toEqual(["0*:qd 1*:qd~,qd 2*:qd"]);
    expect(shapes([3, 3], m(12, 8))).toEqual(["0*:hd 1*:hd"]);
  });

  it("5/8 und 7/8: Werte nach Gruppierung", () => {
    expect(shapes([2.5], m(5, 8))).toEqual(["0*:qd~,q"]);
    expect(shapes([2.5], m(5, 8, [2, 3]))).toEqual(["0*:q~,qd"]);
    expect(shapes([3.5], m(7, 8))).toEqual(["0*:h~,qd"]);
    expect(shapes([3.5], m(7, 8, [3, 2, 2]))).toEqual(["0*:qd~,h"]);
    expect(shapes([3.5], m(7, 8, [2, 3, 2]))).toEqual(["0*:q~,qd~,q"]);
    expect(shapes([1.5, 2], m(7, 8))).toEqual(["0*:q~,8 1*:8~,qd"]);
  });

  it("4/4 mit halben Schlägen: punktierte Viertel, Achtel und Synkopen mit Bögen", () => {
    expect(shapes([1.5, 2.5], M44)).toEqual(["0*:qd 1*:8~,h"]);
    expect(shapes([0.5, 3.5], M44)).toEqual(["0*:8 1*:8~,q~,h"]);
    expect(shapes([2.5, 1.5], M44)).toEqual(["0*:h~,8 1*:8~,q"]);
  });

  it("6/4: punktierte Ganze", () => {
    expect(shapes([6], m(6, 4))).toEqual(["0*:wd"]);
    expect(shapes([3, 3], m(6, 4))).toEqual(["0*:hd 1*:hd"]);
  });

  it("Haltebögen über Taktgrenzen in 7/8; letzter Takt mit Pausen nach Gruppierung", () => {
    expect(shapes([5], m(7, 8))).toEqual(["0*:h~,qd~", "0:q~,8 R:8r,qdr"]);
    expect(shapes([1], m(6, 8))).toEqual(["0*:q R:8r,qdr"]);
  });

  it("Summe der Notenwerte = Taktlänge, Startschläge lückenlos", () => {
    const l = leadsheetLayout(seq([1.5, 2, 0.5, 3, 2.5, 1], { 2: m(7, 8), 4: m(6, 8) }), M44);
    for (const bar of bars(l)) {
      let at = 0;
      for (const e of bar.events) {
        expect(e.startBeat).toBe(at);
        for (const p of e.parts) {
          expect(p.startBeat).toBe(at);
          at += p.beats;
        }
      }
      expect(at).toBe(bar.length);
    }
  });
});

describe("leadsheetLayout – Takte und Taktangaben", () => {
  it("Takte aus der Takt-Abbildung: Anfang, Länge, Taktart; Taktangabe nur am Anfang", () => {
    const l = leadsheetLayout(seq([3, 3, 3]), m(3, 4));
    expect(bars(l).map((b) => [b.startBeat, b.length, sigText(b.timeSig)])).toEqual([[0, 3, "3/4"], [3, 3, null], [6, 3, null]]);
    expect(l.meter).toEqual(m(3, 4));
  });

  it("Taktartwechsel: neue Taktangabe am Wechseltakt", () => {
    const l = leadsheetLayout(seq([4, 3.5, 3.5], { 1: m(7, 8) }), M44);
    expect(bars(l).map((b) => [b.startBeat, b.length, sigText(b.timeSig)])).toEqual([[0, 4, "4/4"], [4, 3.5, "7/8"], [7.5, 3.5, null]]);
    expect(bars(l).map((b) => b.meter)).toEqual([M44, m(7, 8), m(7, 8)]);
  });

  it("verkürzter Takt: eigene Angabe (2/4, 5/8), danach die geltende Taktart", () => {
    const a = leadsheetLayout(seq([4, 2, 3], { 2: m(3, 4) }), M44);
    expect(bars(a).map((b) => [b.length, b.short, sigText(b.timeSig)])).toEqual([[4, false, "4/4"], [2, true, "2/4"], [3, false, "3/4"]]);
    const b = leadsheetLayout(seq([2.5, 3], { 1: m(3, 4) }), M44);
    expect(bars(b).map((x) => sigText(x.timeSig))).toEqual(["5/8", "3/4"]);
    expect(bars(b).map(short)).toEqual(["0*:h~,8", "1*:hd"]);
    // verkürzter 7/8-Takt (5 Achtel) vor 4/4
    const c = leadsheetLayout(seq([2.5, 4], { 0: m(7, 8), 1: M44 }), M44);
    expect(bars(c).map((x) => sigText(x.timeSig))).toEqual(["5/8", "4/4"]);
  });

  it("verkürzter x/8-Takt: angeschnittene Achtel-Gruppe zählt zur vorigen Zweiergruppe (3/8 → punktierte Viertel)", () => {
    // 7/8 2+2+3 auf 1½ Viertel verkürzt (3/8), ein Akkord füllt ihn
    expect(shapes([1.5, 3], m(7, 8), { 1: m(3, 4) })[0]).toBe("0*:qd");
    // 5/8 2+3 auf 1½ verkürzt
    expect(shapes([1.5, 3], m(5, 8, [2, 3]), { 1: m(3, 4) })[0]).toBe("0*:qd");
    // 7/8 2+2+3 auf 2½ verkürzt (5/8 = 2+3)
    expect(shapes([2.5, 3], m(7, 8), { 1: m(3, 4) })[0]).toBe("0*:q~,qd");
    // sauber abgeschnittene Gruppen bleiben: 7/8 2+2+3 auf 2 Viertel → Halbe über beide Gruppen
    expect(shapes([2, 3], m(7, 8), { 1: m(3, 4) })[0]).toBe("0*:h");
    // 12/8 auf 2 Viertel (4/8): Dreiergruppe + angeschnittene Achtel – ganze Gruppen ab Taktanfang → Halbe
    expect(shapes([2, 3], m(12, 8), { 1: m(3, 4) })[0]).toBe("0*:h");
    expect(shapes([1, 1, 3], m(12, 8), { 2: m(3, 4) })[0]).toBe("0*:q 1*:8~,8");
  });

  it("verkürzter Takt gleich der neuen Taktart: Angabe nur einmal", () => {
    const l = leadsheetLayout(seq([4, 3, 3], { 2: m(3, 4) }), M44);
    expect(bars(l).map((b) => sigText(b.timeSig))).toEqual(["4/4", "3/4", null]);
  });

  it("Gruppierungswechsel (7/8 2+2+3 → 3+2+2) zeigt die Taktangabe erneut", () => {
    const l = leadsheetLayout(seq([3.5, 3.5], { 1: m(7, 8, [3, 2, 2]) }), m(7, 8));
    expect(bars(l).map((b) => sigText(b.timeSig))).toEqual(["7/8", "7/8"]);
    expect(bars(l).map(short)).toEqual(["0*:h~,qd", "1*:qd~,h"]);
  });

  it("barSig: volle Takte = Taktart, verkürzte nach Länge (Nenner 8 bei halben Vierteln)", () => {
    const l = leadsheetLayout(seq([4, 1, 3, 1.5, 3], { 2: m(6, 8), 4: m(3, 4) }), M44);
    expect(bars(l).map((b) => sigText(barSig(b)))).toEqual(["4/4", "1/4", "6/8", "3/8", "3/4"]);
  });

  it("Zählzeiten je Takt relativ zum Taktanfang (verkürzte Takte abgeschnitten)", () => {
    const l = leadsheetLayout(seq([3.5, 2, 3], { 2: m(3, 4) }), m(7, 8));
    expect(bars(l).map((b) => b.pulses)).toEqual([[0, 1, 2], [0, 1], [0, 1, 2]]);
  });

  it("Taktart- und Tonartwechsel am selben Akkord: Taktangabe und Vorzeichenwechsel im selben Takt", () => {
    const G: Key = { tonic: "G", scale: "major" };
    const C: Key = { tonic: "C", scale: "major" };
    const l = leadsheetLayout(seq([4, 3, 3], { 1: m(3, 4) }, { 1: G }), M44, { key: C });
    expect(bars(l).map((b) => [b.key.tonic, b.keyFrom?.tonic ?? null, b.doubleEnd, sigText(b.timeSig)])).toEqual([
      ["C", null, true, "4/4"], ["G", "C", false, "3/4"], ["G", null, false, null],
    ]);
    expect(l.keyMarks).toEqual([null, G, null]);
  });

  it("Tonartwechsel mitten im verkürzten Takt: Vorzeichen ab dem nächsten Takt", () => {
    const G: Key = { tonic: "G", scale: "major" };
    const l = leadsheetLayout(seq([4, 1, 1, 3], { 3: m(3, 4) }, { 2: G }), M44, { key: { tonic: "C", scale: "major" } });
    expect(bars(l).map((b) => [b.key.tonic, sigText(b.timeSig), b.short])).toEqual([["C", "4/4", false], ["C", "2/4", true], ["G", "3/4", false]]);
  });

  it("hasMeterChanges: Taktart- oder Gruppierungswechsel; verkürzte Takte allein zählen nicht", () => {
    expect(hasMeterChanges(leadsheetLayout(seq([4, 4]), M44))).toBe(false);
    expect(hasMeterChanges(leadsheetLayout(seq([4, 3]), M44))).toBe(false);
    expect(hasMeterChanges(leadsheetLayout(seq([4, 3, 3], { 2: m(3, 4) }), M44))).toBe(true);
    expect(hasMeterChanges(leadsheetLayout(seq([3.5, 3.5], { 1: m(7, 8, [3, 2, 2]) }), m(7, 8)))).toBe(true);
    expect(hasMeterChanges(leadsheetLayout(seq([3.5, 3.5], { 0: m(7, 8) }), M44))).toBe(false);
  });

  it("Zeilen zu vier Takten auch bei wechselnden Taktlängen", () => {
    const l = leadsheetLayout(seq([3.5, 3.5, 3.5, 3.5, 3.5]), m(7, 8));
    expect(l.lines.map((line) => line.bars.length)).toEqual([4, 1]);
    expect(l.lines[1].bars[0].startBeat).toBe(14);
  });

  it("Längen auf ½ geklemmt (wie die Timeline)", () => {
    expect(shapes([0.3, 3.7], M44)).toEqual(["0*:8 1*:8~,q~,h"]);
  });
});

describe("slashUnits – Schrägstriche je Zählzeit", () => {
  const units = (beats: number[], meter: Meter, meters: Record<number, Meter> = {}) =>
    bars(leadsheetLayout(seq(beats, meters), meter)).map((b) =>
      slashUnits(b).map((u) => `${u.duration}${u.rest ? "r" : ""}${u.itemIndex !== null ? `@${u.itemIndex}` : ""}`).join(" "));

  it("x/4: Viertel je Schlag; ein Akkord auf der halben Zählzeit teilt den Schlag in Achtel", () => {
    expect(units([4, 2, 1], M44)).toEqual(["q@0 q q q", "q@1 q q@2 qr"]);
    expect(units([1.5, 2.5], M44)).toEqual(["q@0 8 8@1 q q"]);
    expect(units([3], m(3, 4))).toEqual(["q@0 q q"]);
  });

  it("6/8, 9/8, 12/8: punktierte Viertel; Achtel nur, wo ein Akkord bzw. eine Pause innerhalb beginnt", () => {
    expect(units([3, 1.5, 1.5], m(6, 8))).toEqual(["qd@0 qd", "qd@1 qd@2"]);
    expect(units([4.5], m(9, 8))).toEqual(["qd@0 qd qd"]);
    expect(units([2, 1], m(6, 8))).toEqual(["qd@0 8 8@1 8"]);
    expect(units([1], m(6, 8))).toEqual(["8@0 8 8r qdr"]);
  });

  it("5/8, 7/8: je Achtel ein Schrägstrich, Gruppen über `group`", () => {
    const l = leadsheetLayout(seq([2, 1.5]), m(7, 8));
    const u = slashUnits(bars(l)[0]);
    expect(u.map((x) => `${x.duration}${x.itemIndex !== null ? `@${x.itemIndex}` : ""}`)).toEqual(["8@0", "8", "8", "8", "8@1", "8", "8"]);
    expect(u.map((x) => x.group)).toEqual([0, 0, 1, 1, 2, 2, 2]);
    expect(units([2.5], m(5, 8))).toEqual(["8@0 8 8 8 8"]);
  });

  it("verkürzter Takt: angeschnittene Zählzeit in Achteln", () => {
    expect(units([4, 2.5, 3], M44, { 2: m(3, 4) })).toEqual(["q@0 q q q", "q@1 q 8", "q@2 q q"]);
    expect(units([1, 3], m(6, 8), { 1: m(3, 4) })).toEqual(["8@0 8", "q@1 q q"]);
  });

  it("Start und Länge je Einheit lückenlos bis Taktende", () => {
    const l = leadsheetLayout(seq([1.5, 2, 0.5, 3, 2.5, 1], { 2: m(7, 8), 4: m(12, 8) }), M44);
    for (const bar of bars(l)) {
      let at = 0;
      for (const u of slashUnits(bar)) {
        expect(u.start).toBe(at);
        at += u.beats;
      }
      expect(at).toBe(bar.length);
    }
  });
});

describe("Kopf des Leadsheets", () => {
  const head = (l: ReturnType<typeof leadsheetLayout>) => {
    const h = leadsheetHeadTime(l);
    return [sigText(h.meter), h.changes];
  };

  it("voller erster Takt: Anfangstaktart, Wechsel wie bisher (hasMeterChanges)", () => {
    expect(head(leadsheetLayout(seq([4, 4]), M44))).toEqual(["4/4", false]);
    expect(head(leadsheetLayout(seq([4, 3]), M44, { barsPerLine: 4 }))).toEqual(["4/4", false]);
    const changed = leadsheetLayout(seq([4, 2, 3], { 2: m(3, 4) }), M44);
    expect(head(changed)).toEqual(["4/4", true]);
    expect(leadsheetHeadTime(changed).changes).toBe(hasMeterChanges(changed));
    // Wechsel am ersten Akkord gilt als Anfangstaktart
    expect(head(leadsheetLayout(seq([3, 3], { 0: m(3, 4) }), M44))).toEqual(["3/4", false]);
  });

  it("verkürzter erster Takt: Kopf nennt dessen Taktangabe wie das System, danach Wechsel", () => {
    // 2½ Viertel 7/8, dann 4/4 → System beginnt mit 5/8
    const a = leadsheetLayout(seq([2.5, 4], { 0: m(7, 8), 1: M44 }), M44);
    expect(bars(a)[0].timeSig).toEqual(barSig(bars(a)[0]));
    expect(head(a)).toEqual(["5/8", true]);
    // „Taktanfang hier“ in 4/4 nach zwei Vierteln → 2/4, danach 4/4
    expect(head(leadsheetLayout(seq([2, 4], { 1: M44 }), M44))).toEqual(["2/4", true]);
    // verkürzt auf die Länge der neuen Taktart (3 Viertel → 3/4, danach 3/4): eine Angabe, kein Wechsel
    expect(head(leadsheetLayout(seq([3, 3, 3], { 1: m(3, 4) }), M44))).toEqual(["3/4", false]);
  });

  it("leere Folge: Anfangstaktart ohne Wechsel", () => {
    expect(head(leadsheetLayout([], m(6, 8)))).toEqual(["6/8", false]);
  });
});
