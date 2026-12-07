import { describe, expect, it } from "vitest";
import { parseMessage } from "../../midi/messages";
import {
  ControllerResolver, emptyControllerMap, setFieldTarget, setSource,
  type ControllerEvent, type ControllerMap, type ControllerMessage, type LearnedSource, type ResolveContext,
} from "../../input/controller";
import type { Key } from "../../theory/scales";
import { makeFmt } from "../fmt";
import { controllerReasonText, learnedText, slotText, sourceText, unresolvedText } from "./controller";

const de = makeFmt("de");
const en = makeFmt("en");
const C: Key = { tonic: "C", scale: "major" };
const ctx = (key: Key = C): ResolveContext => ({ key, sevenths: false, patternCount: 3 });
const msg = (bytes: number[]): ControllerMessage => parseMessage(bytes)!;
const src = (number: number, type: LearnedSource["type"] = "note", channel = 10, port = "mpk"): LearnedSource => ({ port, channel, type, number });
type Learned = Extract<ControllerEvent, { kind: "learned" }>;

function learn(map: ControllerMap, bytes: number[], req: Parameters<ControllerResolver["learn"]>[0]): Learned {
  const r = new ControllerResolver();
  r.learn(req);
  const e = r.handle(msg(bytes), "mpk", map, ctx());
  if (e.kind !== "learned") throw new Error(e.kind);
  return e;
}

describe("slotText und sourceText", () => {
  it("beschriftet Quellen und Felder", () => {
    expect(sourceText(de, src(36))).toBe("Note 36 · K10");
    expect(sourceText(de, src(21, "cc", 1))).toBe("CC 21 · K1");
    expect(sourceText(de, src(0, "program", 2))).toBe("Program 1 · K2");
    expect(slotText(de, { kind: "field", bank: "B", index: 0 })).toBe("Pad 9");
    expect(slotText(de, { kind: "knob", index: 7 })).toBe("Regler 8");
  });
  it("Englisch: Kanal als „ch“", () => {
    expect(sourceText(en, src(36))).toBe("Note 36 · ch10");
    expect(sourceText(en, src(7, "cc", 1))).toBe("CC 7 · ch1");
    expect(sourceText(en, src(4, "program", 1))).toBe("Program 5 · ch1");
    expect(slotText(en, { kind: "field", bank: "A", index: 2 })).toBe("Pad 3");
    expect(slotText(en, { kind: "knob", index: 1 })).toBe("Knob 2");
  });
});

describe("learnedText", () => {
  it("meldet das gelernte Pad, bei Doppelbelegung mit dem geleerten", () => {
    const e = learn(emptyControllerMap(), [0x99, 36, 100], { kind: "field", bank: "A", index: 2 });
    expect(learnedText(de, e)).toBe("Pad 3: Note 36 · K10");
    expect(learnedText(en, e)).toBe("Pad 3: Note 36 · ch10");
    let map = setSource(emptyControllerMap(), { kind: "field", bank: "A", index: 0 }, src(36)).map;
    map = setFieldTarget(map, { kind: "field", bank: "A", index: 0 }, { kind: "action", action: "take" });
    const moved = learn(map, [0x99, 36, 100], { kind: "field", bank: "A", index: 2 });
    expect(learnedText(de, moved)).toBe("Pad 3: Note 36 · K10 (war Pad 1)");
    expect(learnedText(en, moved)).toBe("Pad 3: Note 36 · ch10 (was Pad 1)");
  });
  it("meldet Regler und den Beginn der Akkord-Zone", () => {
    const knob = learn(emptyControllerMap(), [0xb0, 74, 30], { kind: "knob", index: 1 });
    expect(learnedText(de, knob)).toBe("Regler 2: CC 74 · K1");
    expect(learnedText(en, knob)).toBe("Knob 2: CC 74 · ch1");
    const zone = learn(emptyControllerMap(), [0x90, 48, 100], { kind: "zoneStart" });
    expect(learnedText(de, zone)).toBe("Akkord-Zone ab Note 48");
    expect(learnedText(en, zone)).toBe("Chord zone from note 48");
  });
});

describe("Gründe", () => {
  it("Stufe ohne Akkord und volles Raster", () => {
    expect(controllerReasonText(de, "noChordForDegree")).toBe("Stufe hat in dieser Tonart keinen Akkord");
    expect(controllerReasonText(de, "noFreePad")).toBe("Kein freies Pad – zuerst ein Pad leeren");
    expect(controllerReasonText(en, "noChordForDegree")).toBe("This degree has no chord in the current key");
    expect(controllerReasonText(en, "noFreePad")).toBe("No free pad – clear a pad first");
  });
  it("stummer Trigger mit Pad bzw. Zone vorneweg", () => {
    const zone = new ControllerResolver().handle(msg([0x90, 57, 100]), "a", emptyControllerMap(), ctx({ tonic: "C", scale: "hirajoshi" }));
    if (zone.kind !== "unresolved") throw new Error(zone.kind);
    expect(unresolvedText(de, zone)).toBe("Akkord-Zone: Stufe hat in dieser Tonart keinen Akkord");
    expect(unresolvedText(en, zone)).toBe("Chord zone: This degree has no chord in the current key");
    const pad = { ...zone, slot: { kind: "field" as const, bank: "B" as const, index: 1 } };
    expect(unresolvedText(de, pad)).toBe("Pad 10: Stufe hat in dieser Tonart keinen Akkord");
  });
});
