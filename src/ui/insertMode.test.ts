import { describe, expect, it } from "vitest";
import { INSERT_MODES, defaultInsertMode, insertModeLabel, insertModePossible, resolveInsertMode, type InsertSituation } from "./insertMode";

const none: InsertSituation = { hasSelection: false, selectionStartsNc: false };
const sel: InsertSituation = { hasSelection: true, selectionStartsNc: false };
const nc: InsertSituation = { hasSelection: true, selectionStartsNc: true };

describe("Einfügeart", () => {
  it("Vorgabe nach Lage: Auswahl → nach der Auswahl, sonst ans Ende", () => {
    expect(defaultInsertMode(none)).toBe("append");
    expect(defaultInsertMode(sel)).toBe("afterSelection");
    expect(defaultInsertMode(nc)).toBe("afterSelection");
  });

  it("„nach der Auswahl“ ohne Auswahl unmöglich (ausgegraut), die anderen immer", () => {
    expect(INSERT_MODES.filter((m) => insertModePossible(m, none))).toEqual(["append", "replace"]);
    expect(INSERT_MODES.filter((m) => insertModePossible(m, sel))).toEqual(INSERT_MODES);
  });

  it("die Wahl gilt, bis sie unmöglich wird; dann die Vorgabe", () => {
    expect(resolveInsertMode(null, sel)).toBe("afterSelection");
    expect(resolveInsertMode("replace", sel)).toBe("replace");
    expect(resolveInsertMode("append", sel)).toBe("append");
    expect(resolveInsertMode("replace", none)).toBe("replace");
    expect(resolveInsertMode("afterSelection", none)).toBe("append");
    expect(resolveInsertMode("afterSelection", nc)).toBe("afterSelection");
  });

  it("beginnt die Auswahl mit einem N.C., heißt „nach der Auswahl“ „N.C. füllen“", () => {
    expect(insertModeLabel("afterSelection", nc)).toBe("fillNc");
    expect(insertModeLabel("afterSelection", sel)).toBe("afterSelection");
    expect(insertModeLabel("afterSelection", none)).toBe("afterSelection");
    expect(insertModeLabel("append", nc)).toBe("append");
    expect(insertModeLabel("replace", nc)).toBe("replace");
  });
});
