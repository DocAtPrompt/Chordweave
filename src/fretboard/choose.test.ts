import { describe, expect, it } from "vitest";
import { makeChord } from "../theory/chords";
import { chooseGrip } from "./choose";
import { findGrips } from "./find";
import { gripId } from "./grip";
import { GUITAR, UKULELE } from "./instruments";

const C = makeChord("C", "maj");

describe("chooseGrip", () => {
  it("ohne gemerkten Griff: Griff 1", () => {
    const c = chooseGrip(C, GUITAR, null);
    expect(c.index).toBe(0);
    expect(c.grip && gripId(c.grip)).toBe("x32010");
    expect(c.grips.map(gripId)).toEqual(findGrips(C, GUITAR).grips.map(gripId));
  });

  it("gemerkter Griff aus der Liste wird gewählt", () => {
    const second = gripId(findGrips(C, GUITAR).grips[1]);
    const c = chooseGrip(C, GUITAR, second);
    expect(c.index).toBe(1);
    expect(c.grip && gripId(c.grip)).toBe(second);
  });

  it("passender Griff außerhalb der Liste wird angehängt", () => {
    // C-Dur nur mit drei hohen Saiten (x x x 5 5 3 → C E G) – gültig, aber nicht unter den gefundenen Griffen.
    const id = "xxx553";
    expect(findGrips(C, GUITAR).grips.map(gripId)).not.toContain(id);
    const c = chooseGrip(C, GUITAR, id);
    expect(c.grips).toHaveLength(findGrips(C, GUITAR).grips.length + 1);
    expect(c.index).toBe(c.grips.length - 1);
    expect(c.grip && gripId(c.grip)).toBe(id);
  });

  it("gemerkter Griff in Bindestrich-Form wird wie die kompakte Form erkannt (keine Doppelung)", () => {
    const c = chooseGrip(C, GUITAR, "x-3-2-0-1-0");
    expect(c.grips.map(gripId)).toEqual(findGrips(C, GUITAR).grips.map(gripId));
    expect(c.index).toBe(0);
    const second = gripId(findGrips(C, GUITAR).grips[1]);
    const dashed = [...second].join("-");
    expect(chooseGrip(C, GUITAR, dashed).index).toBe(1);
  });

  it("unpassender oder ungültiger gemerkter Griff → Griff 1", () => {
    expect(chooseGrip(C, GUITAR, "022000").index).toBe(0); // Em
    expect(chooseGrip(C, GUITAR, "kaputt").index).toBe(0);
    expect(chooseGrip(C, UKULELE, "x32010").grip && gripId(chooseGrip(C, UKULELE, "x32010").grip!)).toBe("0003");
  });

  it("Hinweise aus findGrips werden durchgereicht", () => {
    const slash = makeChord("C", "maj", { bass: "G" });
    expect(chooseGrip(slash, UKULELE, null).noBass).toBe(true);
    expect(chooseGrip(slash, GUITAR, null).noBass).toBe(false);
  });
});
