import { describe, expect, it } from "vitest";
import { nameFromFile, projectFileName } from "./fileAccess";

describe("nameFromFile", () => {
  it("entfernt die Endung", () => {
    expect(nameFromFile("Idee.chordweave")).toBe("Idee");
    expect(nameFromFile("Idee.chords.json")).toBe("Idee");
    expect(nameFromFile("alt.json")).toBe("alt");
    expect(nameFromFile("ohne")).toBe("ohne");
  });
});

describe("projectFileName", () => {
  it("hängt die aktuelle Endung an bzw. ersetzt die alte", () => {
    expect(projectFileName("Lied")).toBe("Lied.chordweave");
    expect(projectFileName("Lied.chordweave")).toBe("Lied.chordweave");
    expect(projectFileName("Lied.chords.json")).toBe("Lied.chordweave");
    expect(projectFileName("Moll 2.0")).toBe("Moll 2.0.chordweave");
  });
});

describe("Dateiname zum Speichern bereinigt", () => {
  it("ersetzt Pfadtrenner, Doppelpunkt, unter Windows verbotene Zeichen und Steuerzeichen", () => {
    expect(projectFileName("AC/DC", "Akkordfolge")).toBe("AC-DC.chordweave");
    expect(projectFileName("a\\b:c", "Akkordfolge")).toBe("a-b-c.chordweave");
    expect(projectFileName("Was?<>|*\"", "Akkordfolge")).toBe("Was------.chordweave");
    expect(projectFileName("Zeile\nzwei\t", "Akkordfolge")).toBe("Zeile-zwei.chordweave");
  });
  it("leer bzw. nur Leerzeichen/Punkte → Ersatzname", () => {
    expect(projectFileName("", "Akkordfolge")).toBe("Akkordfolge.chordweave");
    expect(projectFileName("   ", "Progression")).toBe("Progression.chordweave");
    expect(projectFileName(".chordweave", "Akkordfolge")).toBe("Akkordfolge.chordweave");
    expect(projectFileName("..", "Akkordfolge")).toBe("Akkordfolge.chordweave");
  });
  it("kein versteckter Dateiname (führende Punkte entfallen), Leerzeichen getrimmt", () => {
    expect(projectFileName(" .geheim ", "Akkordfolge")).toBe("geheim.chordweave");
  });
});
