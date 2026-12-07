import { describe, expect, it } from "vitest";
import { commentTexts, findNotes } from "./commentScan";

const lines = (...parts: string[]) => parts.join("\n");
const texts = (source: string, lang: Parameters<typeof commentTexts>[1]) =>
  commentTexts(source, lang).map((c) => [c.line, c.text.trim()]);

describe("findNotes: Arbeitsnotizen", () => {
  it.each([
    ["Review K1: der Ton hing", ["Review", "K1"]],
    ["(Abschluss-Review W1)", ["Review", "W1"]],
    ["Re-Review 6d1", ["Review", "6d1"]],
    ["Spec § 19", ["Spec", "§"]],
    ["(Spec 6d § 8)", ["Spec", "§", "6d"]],
    ["GUI-Feinschliff 2 § 7", ["§", "GUI-Feinschliff"]],
    ["(Review GUI-2a K2)", ["Review", "GUI-2", "K2", "2a"]],
    ["Nutzerentscheidung Frage 17", ["Nutzerentscheidung", "Frage 1"]],
    ["Gegenprüfung N3", ["Gegenprüfung"]],
    ["Fix-Welle 6c", ["Fix-Welle", "6c"]],
    ["so im Prototyp übersehen", ["Prototyp"]],
    ["wie in Phase 4a", ["Phase 4a", "4a"]],
    ["Blockakkorde aus Phase 1", ["Phase 1"]],
    ["Ergebnis aus Teil B", ["Teil B"]],
    ["Melodiespur (6d1)", ["6d1"]],
    ["wie vor 6d", ["6d"]],
    ["Stimmführung 6c: Bass getrennt", ["6c"]],
    ["seit 2c über popover", ["2c"]],
    ["plan-6b-sim", ["6b"]],
    ["im synchronisierten Ordner (Tresorit)", ["Tresor"]],
    ["Rechner in der Ordination", ["Ordination"]],
    ["in der Praxis selten", ["Praxis"]],
    ["siehe /Users/someone/x", ["/Users/"]],
    ["Fallstrick aus CLAUDE.md", ["CLAUDE.md"]],
    ["siehe claude.md im Projekt", ["claude.md"]],
  ])("%s", (text, hits) => {
    expect(findNotes(text)).toEqual(hits);
  });

  it.each([
    "Taktart 6/8, auch 7/8 (2+2+3) und 5/8 (3+2)",
    "x/8 mit 5, 6, 7, 9, 12",
    "b9 über V7, ♭13 und ♯11",
    "C4 = 60, A4 = 440 Hz",
    "C7 E7 G7 und Cmaj9",
    "N6 (Neapolitaner), N3",
    'Tonal-Intervall "5d" bzw. `4d` und "3M"',
    "Regler „K0“ … „K7“ des Controllers",
    "Phase 0 des Ticks",
    "code review in lowercase",
    "Music Theory Spectrum 32/2 (2010)",
    "0x2c als Byte, Farbe #4a4a4a",
  ])("kein Treffer: %s", (text) => {
    expect(findNotes(text)).toEqual([]);
  });
});

describe("commentTexts: TypeScript", () => {
  it("liest Zeilen- und Blockkommentare je Zeile", () => {
    const src = lines("const a = 1; // eins", "/**", " * zwei", " */", "/* drei */ const b = 2;");
    expect(texts(src, "ts")).toEqual([
      [1, "eins"],
      [2, "*"],
      [3, "* zwei"],
      [4, ""],
      [5, "drei"],
    ]);
  });

  it("Code und Strings außerhalb von Testnamen zählen nicht", () => {
    const src = lines(
      "const review = 1;",
      'const s = "// Review K1";',
      "const t = '/* Spec § 19 */';",
      'foo("Fix-Welle 6c");',
      "const u = `a ${b ? \"x\" : \"y\"} // keine ${`inner // nein`}`;",
      "// echt",
    );
    expect(texts(src, "ts")).toEqual([[6, "echt"]]);
  });

  it("reguläre Ausdrücke mit Schrägstrichen sind kein Kommentar", () => {
    const src = lines("const r = /\\/\\/ nein/g;", "const c = /[/]/.test(x) ? a / b : 1; // ja", "return /\\/*nein/;");
    expect(texts(src, "ts")).toEqual([[2, "ja"]]);
  });

  it("liest das erste String-Argument von describe, it und test", () => {
    const src = lines(
      'describe("Gruppe (Abschluss-Review W1)", () => {',
      "  it('Fall eins', () => {",
      '    expect(f("kein Titel")).toBe(1);',
      "  });",
      "  it.skip(`Fall ${2}`, () => {});",
      '  test.only("drei", () => {});',
      '  it.each([["a", 1]])("Fall %s", (n) => {});',
      '  describe.each([[1], [2]] as const)(',
      '    "Liste %s",',
      "    () => {},",
      "  );",
      '  it("A" + "B", () => {});',
      '  bit("kein Test", () => {});',
      '  x.it("auch keiner", () => {});',
      "});",
    );
    expect(texts(src, "ts")).toEqual([
      [1, "Gruppe (Abschluss-Review W1)"],
      [2, "Fall eins"],
      [5, "Fall ${2}"],
      [6, "drei"],
      [7, "Fall %s"],
      [9, "Liste %s"],
      [12, "A"],
    ]);
  });

  it("Testnamen über mehrere Zeilen beginnen in ihrer ersten Zeile", () => {
    const src = lines("it(", '  "lang",', "  () => {},", ");", "// danach");
    expect(texts(src, "ts")).toEqual([
      [2, "lang"],
      [5, "danach"],
    ]);
  });
});

describe("commentTexts: Svelte", () => {
  it("liest HTML-Kommentare, Kommentare im Skript und im Stil; Markup sonst nicht", () => {
    const src = lines(
      "<script lang=\"ts\">",
      "  // im Skript",
      "  const url = \"https://example.org\";",
      "</script>",
      "",
      "<!-- im Markup",
      "     zweite Zeile -->",
      "<a href=\"https://example.org\">it's // kein Kommentar</a>",
      "<style>",
      "  a { color: red; } /* im Stil */",
      "</style>",
    );
    expect(texts(src, "svelte")).toEqual([
      [2, "im Skript"],
      [6, "im Markup"],
      [7, "zweite Zeile"],
      [10, "im Stil"],
    ]);
  });
});

describe("commentTexts: Rust und CSS", () => {
  it("liest Doku-, Modul- und verschachtelte Blockkommentare; Strings und Zeichen nicht", () => {
    const src = lines(
      "//! Modul",
      "/// Doku",
      'let s = "// nein";',
      'let r = r#"/* nein */"#;',
      "let c = '/'; // ja",
      "fn f<'a>(x: &'a str) {} // Lebensdauer",
      "/* außen /* innen */ weiter */",
    );
    expect(texts(src, "rust")).toEqual([
      [1, "! Modul"],
      [2, "/ Doku"],
      [5, "ja"],
      [6, "Lebensdauer"],
      [7, "außen /* innen */ weiter"],
    ]);
  });

  it("liest in CSS nur Blockkommentare", () => {
    const src = lines("a { background: url(http://x/y); }", "/* eins", "   zwei */");
    expect(texts(src, "css")).toEqual([
      [2, "eins"],
      [3, "zwei"],
    ]);
  });
});
