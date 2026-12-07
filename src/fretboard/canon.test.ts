import { describe, expect, it } from "vitest";
import { chordSymbol, makeChord, type Extension, type Quality } from "../theory/chords";
import { findGrips, gripMatches } from "./find";
import { gripId, parseGripId } from "./grip";
import { GUITAR, UKULELE } from "./instruments";

/**
 * Regressionsliste „übliche Griffe“ (aus Akkordtabellen): 168 gängige Akkorde, mehrere Griffe =
 * gleichwertig üblich. Erwartung: ein üblicher Griff auf Platz 1; bei Grenzfällen (`edge`, zwei gleich übliche
 * Formen) auf Platz ≤ 2; bei bekannten Abweichungen (`known`, offen) höchstens auf dem genannten Platz. In jedem
 * Fall in der Liste. Drei Einträge der Tabellen waren keine gültigen Griffe und sind entfernt (Fm7♭5 1x121x = F7,
 * A°7 x0121x ohne G♭, Ukulele D7 2020 ohne Grundton).
 */
type Canon = { root: string; quality: Quality; ext: Extension[]; inst: "g" | "u"; ids: string[]; maxRank: number; note?: string };
const mk = (inst: "g" | "u") => (root: string, quality: Quality, ids: string, ext: Extension[] = []): Canon => ({
  root, quality, ext, inst, ids: ids.split(" "), maxRank: 1,
});
const g = mk("g");
const u = mk("u");
/** Grenzfall: Platz ≤ 2 genügt. */
const edge = (c: Canon, note: string): Canon => ({ ...c, maxRank: 2, note });
/** Bekannte Abweichung von üblichen Griff-Tabellen: höchstens Platz `maxRank`. */
const known = (c: Canon, maxRank: number, note: string): Canon => ({ ...c, maxRank, note });

// 2x2210 und 3x2320: dieselbe Form mit leerer hoher E-Saite – Teilgriffe eines besseren Griffs blendet die
// Auswahl aus (wie x3201x neben x32010), deshalb gilt die volle Form als gleichwertig.
const CANON: Canon[] = [
  // Gitarre Dur
  g("C","maj","x32010"), g("Db","maj","x46664"), g("D","maj","xx0232"), g("Eb","maj","x68886 xx1343"), g("E","maj","022100"),
  g("F","maj","133211"), g("F#","maj","244322"), g("G","maj","320003 320033"), g("Ab","maj","466544"), g("A","maj","x02220"),
  g("Bb","maj","x13331"), g("B","maj","x24442"),
  // Moll
  known(g("C","m","x35543"), 3, "Platz 1: x3101x (Teilform ohne Barré)"), edge(g("C#","m","x46654"), "Platz 1: x42120 (offene Form)"), g("D","m","xx0231"), g("Eb","m","x68876 xx1342"), g("E","m","022000"),
  g("F","m","133111"), g("F#","m","244222"), g("G","m","355333"), g("G#","m","466444"), g("A","m","x02210"),
  g("Bb","m","x13321"), g("B","m","x24432"),
  // 7
  g("C","7","x32310"), g("C#","7","x46464"), g("D","7","xx0212"), g("Eb","7","x68686 xx1323"), g("E","7","020100"),
  g("F","7","131211"), g("F#","7","242322"), g("G","7","320001"), g("Ab","7","464544"), g("A","7","x02020"),
  g("Bb","7","x13131"), g("B","7","x21202"),
  // maj7
  g("C","maj7","x32000"), g("Db","maj7","x43111 x46564"), g("D","maj7","xx0222"), g("Eb","maj7","x68786 xx1333"),
  g("E","maj7","021100"), g("F","maj7","xx3210"), g("G","maj7","320002"), g("A","maj7","x02120"),
  g("Bb","maj7","x13231"), edge(g("B","maj7","x24342"), "Platz 1: x21302 (offene Form)"),
  // m7
  g("C","m7","x35343"), g("C#","m7","x46454 x42100"), g("D","m7","xx0211"), g("Eb","m7","x68676 xx1322"),
  g("E","m7","020000 022030"), g("F","m7","131111"), g("F#","m7","242222"), g("G","m7","353333"), g("G#","m7","464444"),
  g("A","m7","x02010"), g("Bb","m7","x13121"), g("B","m7","x24232 x20202"),
  // m7♭5
  g("A","m7b5","x0101x x01013"), g("B","m7b5","x2323x"), g("C","m7b5","x3434x"), g("D","m7b5","xx0111"),
  edge(g("F","m7b5","xx3444"), "Platz 1: 1x1101 (Drop-3 mit leeren und gegriffenen hohen Saiten)"), g("F#","m7b5","2x221x 2x2210"), edge(g("G","m7b5","3x332x"), "Platz 1: xx5666 (Grundton auf der D-Saite)"), known(g("C#","m7b5","x4545x"), 4, "Platz 1: x42000 (offene Form)"),
  // °7
  g("C","dim7","x3424x"), g("D","dim7","xx0101"), g("E","dim7","012020"), edge(g("F#","dim7","2x121x"), "Platz 1: xx4545 (Grundton auf der D-Saite)"), g("G","dim7","3x232x 3x2320"),
  g("A","dim7","x01212"), g("B","dim7","x2313x"),
  // sus4
  g("C","sus4","x33011"), g("D","sus4","xx0233"), g("E","sus4","022200"), g("F","sus4","133311"), g("F#","sus4","244422"),
  g("G","sus4","330013 330033"), g("A","sus4","x02230"), edge(g("Bb","sus4","x13341"), "Platz 1: x11341 (Barré, Quarte auf der D-Saite)"), known(g("B","sus4","x24452"), 4, "Platz 1: x24400 (offene Form)"), edge(g("C#","sus4","x46674"), "Platz 1: x44674 (Barré, Quarte auf der D-Saite)"),
  // 6, 9, add9, sus2
  g("C","6","x32210"), g("D","6","xx0202"), g("E","6","022120"), g("G","6","320000"), g("A","6","x02222"),
  g("C","7","x32330",["9"]), g("E","7","020102",["9"]), g("B","7","x2122x",["9"]), edge(g("D","7","x5455x",["9"]), "Platz 1: x54530 (mit leerer E-Saite)"),
  g("C","maj","x32030",["9"]), g("E","maj","024100",["9"]), g("A","maj","x02420",["9"]),
  g("D","sus2","xx0230"), g("A","sus2","x02200"), g("C","sus2","x30013 x30033"),
  // Ukulele
  u("C","maj","0003"), u("Db","maj","1114"), u("D","maj","2220"), u("Eb","maj","0331"), u("E","maj","4442 1402"),
  u("F","maj","2010"), u("F#","maj","3121"), u("G","maj","0232"), u("Ab","maj","5343 1343"), u("A","maj","2100"),
  u("Bb","maj","3211"), u("B","maj","4322"),
  u("C","m","0333"), u("C#","m","1104"), u("D","m","2210"), u("Eb","m","3321"), u("E","m","0432"), u("F","m","1013"),
  u("F#","m","2120"), u("G","m","0231"), edge(u("G#","m","4342"), "Platz 1: 1342"), u("A","m","2000"), u("Bb","m","3111"), u("B","m","4222"),
  u("C","7","0001"), u("Db","7","1112"), u("D","7","2223"), u("Eb","7","3334 0334"), u("E","7","1202"), u("F","7","2310"),
  u("F#","7","3424"), u("G","7","0212"), u("Ab","7","1323 1023"), u("A","7","0100"), u("Bb","7","1211"), u("B","7","2322"),
  u("C","maj7","0002"), u("D","maj7","2224"), u("E","maj7","1302"), edge(u("F","maj7","2410"), "Platz 1: 2413 (mit Quinte)"), u("G","maj7","0222"),
  u("A","maj7","1100"), u("Bb","maj7","3210"), u("Db","maj7","1113"), u("Eb","maj7","3335"),
  u("C","m7","3333"), u("D","m7","2213"), u("E","m7","0202"), u("F","m7","1313"), u("G","m7","0211"), u("A","m7","0000"),
  u("B","m7","2222"), u("Bb","m7","1111"), u("C#","m7","1102"),
  u("B","m7b5","2212"), u("E","m7b5","0201"), u("A","m7b5","2333"), u("D","m7b5","1213"),
  u("C","sus4","0013"), u("D","sus4","0230"), u("G","sus4","0233"), u("A","sus4","2200"), edge(u("F","sus4","3011"), "Platz 1: 3013 (ohne Doppelton)"),
  u("C","6","0000"), u("D","6","2222"), u("G","6","0202"), u("F","6","2213"),
  u("C","sus2","0233"), u("D","sus2","2200"), u("G","sus2","0230"),
];

function rank(c: Canon): { rank: number; list: string[] } {
  const chord = makeChord(c.root, c.quality, { extensions: c.ext });
  const list = findGrips(chord, c.inst === "g" ? GUITAR : UKULELE).grips.map(gripId);
  const ranks = c.ids.map((id) => list.indexOf(id)).filter((r) => r >= 0);
  return { rank: ranks.length ? Math.min(...ranks) + 1 : 0, list };
}

const label = (c: Canon) =>
  `${c.inst === "g" ? "Gitarre" : "Ukulele"} ${chordSymbol(makeChord(c.root, c.quality, { extensions: c.ext }))}`;

describe("Übliche Griffe (Regressionsliste)", () => {
  it("Trefferquote", () => {
    const misses = CANON.map((c) => ({ c, ...rank(c) })).filter((r) => r.rank !== 1);
    console.log(
      `Übliche Griffe: ${CANON.length - misses.length}/${CANON.length} auf Platz 1\n` +
        misses.map((m) => `${label(m.c)}\t${m.list[0]}\t${m.c.ids.join("/")}\t${m.rank || "–"}${m.c.maxRank > 1 ? ` (≤ ${m.c.maxRank})` : ""}`).join("\n"),
    );
    expect(CANON.length).toBe(168);
  });
  it("jeder übliche Griff ist gültig (Liste selbst geprüft)", () => {
    const bad = CANON.flatMap((c) => {
      const inst = c.inst === "g" ? GUITAR : UKULELE;
      const chord = makeChord(c.root, c.quality, { extensions: c.ext });
      return c.ids.filter((id) => {
        const grip = parseGripId(id, inst);
        return !grip || !gripMatches(grip, chord, inst);
      }).map((id) => `${label(c)} ${id}`);
    });
    expect(bad).toEqual([]);
  });
  for (const c of CANON) {
    it(`${label(c)}: ${c.ids.join(" oder ")}${c.maxRank > 1 ? ` (Platz ≤ ${c.maxRank}; ${c.note})` : ""}`, () => {
      const r = rank(c);
      expect(r.rank, r.list.slice(0, 3).join(" ")).toBeGreaterThan(0);
      expect(r.rank, r.list.slice(0, 3).join(" ")).toBeLessThanOrEqual(c.maxRank);
    });
  }
});
