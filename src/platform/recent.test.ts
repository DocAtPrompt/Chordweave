import { describe, expect, it } from "vitest";
import { addRecent, parseRecent, RECENT_MAX, recentLabels, removeRecent } from "./recent";

describe("Zuletzt geöffnet", () => {
  it("neuester vorn, ohne Doppelte, höchstens RECENT_MAX", () => {
    let list: string[] = [];
    for (let i = 0; i < 12; i++) list = addRecent(list, `/p/${i}.chordweave`);
    list = addRecent(list, "/p/5.chordweave");
    expect(list).toHaveLength(RECENT_MAX);
    expect(list[0]).toBe("/p/5.chordweave");
    expect(list.filter((p) => p === "/p/5.chordweave")).toHaveLength(1);
  });

  it("entfernt einen Eintrag", () => {
    expect(removeRecent(["/a", "/b"], "/a")).toEqual(["/b"]);
  });

  it("liest nur gültige Listen", () => {
    expect(parseRecent(null)).toEqual([]);
    expect(parseRecent("{")).toEqual([]);
    expect(parseRecent('{"a":1}')).toEqual([]);
    expect(parseRecent('["/a", 3, "", "/b"]')).toEqual(["/a", "/b"]);
  });

  it("Anzeigenamen mit Ordner nur bei gleichen Dateinamen", () => {
    expect(recentLabels(["/x/Demos/Lied.chordweave", "/x/Alt/Lied.chordweave", "/x/Blues.chordweave"])).toEqual([
      "Lied.chordweave — Demos",
      "Lied.chordweave — Alt",
      "Blues.chordweave",
    ]);
    expect(recentLabels(["C:\\Musik\\Song.chordweave"])).toEqual(["Song.chordweave"]);
  });
});
