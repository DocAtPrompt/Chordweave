import { describe, expect, it } from "vitest";
import {
  absoluteNotes, changedNote, cleanItemMelody, cleanNotes, distributeNotes, foldPitch, overwriteNotes, sameMelody, soundingMelody,
  transposeNotes, trimMelody, withMelody, type AbsNote, type MelodyNote, type MelodyOwner,
} from "./melody";

const n = (start: number, beats: number, pitch: number, velocity = 100): AbsNote => ({ start, beats, pitch, velocity });
const m = (at: number, beats: number, pitch: number, velocity = 100): MelodyNote => ({ at, beats, pitch, velocity });

describe("Melodie: Noten bereinigen", () => {
  it("legt Beginn und Länge aufs 16tel-Raster, Mindestlänge ¼, Anschlag 1–127", () => {
    expect(cleanNotes([n(0.1, 0.1, 60, 0), n(1.13, 1.38, 62, 300)])).toEqual([n(0, 0.25, 60, 1), n(1.25, 1.5, 62, 127)]);
  });
  it("verwirft Tonhöhen außerhalb 0–127, keine ganzen Zahlen und ungültige Zahlen", () => {
    expect(cleanNotes([n(0, 1, -1), n(1, 1, 128), n(2, 1, 60.5), n(3, Number.NaN, 60), n(4, 1, 60)])).toEqual([n(4, 1, 60)]);
  });
  it("einstimmig: gleichzeitig beginnende → die oberste, eine Note endet spätestens mit dem Beginn der nächsten", () => {
    expect(cleanNotes([n(0, 2, 60), n(0, 1, 67), n(0, 1, 64), n(1.5, 1, 62)])).toEqual([n(0, 1, 67), n(1.5, 1, 62)]);
    expect(cleanNotes([n(0, 4, 67), n(1.5, 1, 62)])).toEqual([n(0, 1.5, 67), n(1.5, 1, 62)]);
  });
  it("sortiert nach Beginn", () => {
    expect(cleanNotes([n(2, 1, 60), n(0, 1, 62)]).map((x) => x.start)).toEqual([0, 2]);
  });
  it("Noten eines Elements: nur die im Element beginnenden", () => {
    expect(cleanItemMelody([m(0, 8, 60), m(3.75, 1, 62), m(4, 1, 64)], 4)).toEqual([m(0, 3.75, 60), m(3.75, 1, 62)]);
    expect(cleanItemMelody([m(3.9, 1, 62)], 4)).toEqual([]);
  });
});

describe("Melodie: Besitz am Element", () => {
  const items: MelodyOwner[] = [{ beats: 4 }, { beats: 2 }, { beats: 4 }];
  it("jede Note gehört dem Element, in dem sie beginnt (Abstand zu dessen Anfang), auch wenn sie hinausklingt", () => {
    const out = distributeNotes(items, [n(0, 1, 60), n(3, 3, 62), n(4, 1, 64), n(6.5, 1, 65)]);
    expect(out.map((i) => i.melody)).toEqual([[m(0, 1, 60), m(3, 3, 62)], [m(0, 1, 64)], [m(0.5, 1, 65)]]);
    expect(absoluteNotes(out)).toEqual([n(0, 1, 60), n(3, 3, 62), n(4, 1, 64), n(6.5, 1, 65)]);
  });
  it("ohne Noten entfällt das Feld; Noten hinter dem Ende entfallen", () => {
    const out = distributeNotes(items, [n(11, 1, 60)]);
    expect(out.every((i) => !("melody" in i))).toBe(true);
  });
  it("im Element einstimmig: eine früher beginnende Note endet am Beginn der nächsten", () => {
    expect(distributeNotes<MelodyOwner>([{ beats: 4 }], [n(0, 3, 60), n(1, 1, 62)])[0].melody).toEqual([m(0, 1, 60), m(1, 1, 62)]);
  });
  it("klingend: über Elementgrenzen endet eine gehaltene Note am Beginn der nächsten, gespeichert bleibt sie lang", () => {
    const owned: MelodyOwner[] = [{ beats: 2, melody: [m(1, 4, 60)] }, { beats: 2, melody: [m(0.5, 1, 62)] }];
    expect(soundingMelody(owned)).toEqual([n(1, 1.5, 60), n(2.5, 1, 62)]);
    expect(owned[0].melody![0].beats).toBe(4);
  });
  it("withMelody: gleiche Noten → dasselbe Objekt, leere Liste → Feld entfällt", () => {
    const it0: MelodyOwner = { beats: 4, melody: [m(0, 1, 60)] };
    expect(withMelody(it0, [m(0, 1, 60)])).toBe(it0);
    expect("melody" in withMelody(it0, [])).toBe(false);
  });
});

describe("Melodie: Länge, Transponieren, Vergleich", () => {
  it("Länge kürzen: nur Noten, deren Beginn hinter dem neuen Ende läge, entfallen; überstehende bleiben lang", () => {
    expect(trimMelody([m(0, 4, 60), m(1.5, 2, 62), m(2, 1, 64)], 2)).toEqual([m(0, 4, 60), m(1.5, 2, 62)]);
  });
  it("Transponieren: um die Halbtöne, außerhalb 0–127 oktaviert", () => {
    expect(transposeNotes([m(0, 1, 60), m(1, 1, 125), m(2, 1, 3)], 5)!.map((x) => x.pitch)).toEqual([65, 118, 8]);
    expect(transposeNotes([m(0, 1, 3)], -5)!.map((x) => x.pitch)).toEqual([10]);
    expect(foldPitch(140)).toBe(116);
    expect(foldPitch(Number.NaN)).toBeNull();
  });
  it("sameMelody: fehlend = leer", () => {
    expect(sameMelody(undefined, [])).toBe(true);
    expect(sameMelody([m(0, 1, 60)], [m(0, 1, 61)])).toBe(false);
  });
});

describe("Melodie überschreiben (Aufnahme mit Punch, Schritt-Eingabe)", () => {
  const old = [n(0, 1, 60), n(1, 2.5, 62), n(4, 1, 64), n(5, 1, 65), n(8, 1, 67)];
  it("Punch: was im Zeitraum beginnt, entfällt, eine davor beginnende endet am Zeitraumanfang, danach bleibt alles", () => {
    const out = overwriteNotes(old, 2, 6, [n(2, 1, 70), n(3, 4, 72)]);
    expect(out).toEqual([n(0, 1, 60), n(1, 1, 62), n(2, 1, 70), n(3, 3, 72), n(8, 1, 67)]);
  });
  it("neue Noten außerhalb des Zeitraums entfallen, gleichzeitige → die oberste", () => {
    expect(overwriteNotes([], 2, 4, [n(1, 1, 60), n(2, 1, 62), n(2, 1, 66), n(4, 1, 64)])).toEqual([n(2, 1, 66)]);
  });
  it("Schritt-Eingabe überschreibt, nichts verschiebt sich; Pause löscht unter der Marke", () => {
    expect(overwriteNotes(old, 4, 4.5, [n(4, 0.5, 71)])).toEqual([n(0, 1, 60), n(1, 2.5, 62), n(4, 0.5, 71), n(5, 1, 65), n(8, 1, 67)]);
    expect(overwriteNotes(old, 1.5, 4.5, [])).toEqual([n(0, 1, 60), n(1, 0.5, 62), n(5, 1, 65), n(8, 1, 67)]);
  });
});

describe("Note bearbeiten ändert nur die bearbeitete Note", () => {
  // gespeichert: 0+1, 1+3 (klingt bis 2, weil 2 folgt), 2+1; Folge 4 Beats lang
  const stored = [n(0, 1, 60), n(1, 3, 62), n(2, 1, 64)];
  it("Tonhöhe: nur die Tonhöhe, die gespeicherte Länge bleibt; Grenzen 0–127", () => {
    expect(changedNote(stored, 1, { kind: "pitch", semis: 1 }, 4)).toEqual(n(1, 3, 63));
    expect(changedNote([n(0, 1, 127)], 0, { kind: "pitch", semis: 1 }, 4)).toBeNull();
    expect(changedNote([n(0, 1, 5)], 0, { kind: "pitch", semis: -12 }, 4)).toBeNull();
  });
  it("Länge: ab der klingenden Länge, höchstens bis zur nächsten Note bzw. zum Folgenende, mindestens ¼", () => {
    expect(changedNote(stored, 1, { kind: "length", steps: -1 }, 4)).toEqual(n(1, 0.75, 62));
    expect(changedNote(stored, 1, { kind: "length", steps: 1 }, 4)).toBeNull(); // stößt an die nächste Note
    expect(changedNote(stored, 0, { kind: "length", steps: 1 }, 4)).toBeNull(); // legato
    expect(changedNote(stored, 2, { kind: "length", steps: 4 }, 4)).toEqual(n(2, 2, 64)); // bis zum Ende der Folge
    expect(changedNote(stored, 2, { kind: "length", steps: 9 }, 4)).toEqual(n(2, 2, 64));
    expect(changedNote(stored, 2, { kind: "length", steps: -9 }, 4)).toEqual(n(2, 0.25, 64));
    expect(changedNote([n(0, 0.25, 60)], 0, { kind: "length", steps: -1 }, 4)).toBeNull();
    // Ziehen: absolute Länge, ebenso begrenzt
    expect(changedNote(stored, 0, { kind: "setLength", beats: 3 }, 4)).toBeNull();
    expect(changedNote(stored, 2, { kind: "setLength", beats: 1.6 }, 4)).toEqual(n(2, 1.5, 64));
    expect(changedNote(stored, 2, { kind: "setLength", beats: 8 }, 4)).toEqual(n(2, 2, 64));
  });
  it("Länge einer über das Folgenende klingenden Note: wächst nicht weiter, kürzen geht schrittweise", () => {
    const held = [n(3, 3, 60)];
    expect(changedNote(held, 0, { kind: "length", steps: 1 }, 4)).toBeNull();
    expect(changedNote(held, 0, { kind: "length", steps: -1 }, 4)).toEqual(n(3, 2.75, 60));
  });
  it("Lage: verschiebt mit der klingenden Länge und stoppt am Nachbarn bzw. am Anfang/Ende der Folge", () => {
    const loose = [n(0, 1, 60), n(1.5, 1, 62), n(3, 0.5, 64)];
    expect(changedNote(loose, 1, { kind: "move", steps: -1 }, 4)).toEqual(n(1.25, 1, 62));
    expect(changedNote(loose, 1, { kind: "move", steps: -3 }, 4)).toEqual(n(1, 1, 62)); // stoppt am Ende der vorigen
    expect(changedNote(loose, 1, { kind: "move", steps: 1 }, 4)).toEqual(n(1.75, 1, 62));
    expect(changedNote(loose, 1, { kind: "move", steps: 3 }, 4)).toEqual(n(2, 1, 62)); // stoppt an der nächsten
    expect(changedNote(loose, 0, { kind: "move", steps: -1 }, 4)).toBeNull(); // Anfang
    expect(changedNote(loose, 2, { kind: "move", steps: 3 }, 4)).toEqual(n(3.5, 0.5, 64)); // Ende der Folge
    expect(changedNote(stored, 1, { kind: "move", steps: 1 }, 4)).toBeNull(); // legato: kein Platz
    // gespeicherte Länge 3, klingend 1: verschoben wird die klingende Gestalt
    expect(changedNote(stored, 1, { kind: "move", steps: -1 }, 4)).toBeNull();
    expect(changedNote([n(0, 1, 60), n(1.5, 3, 62), n(2.5, 1, 64)], 1, { kind: "move", steps: -1 }, 4)).toEqual(n(1.25, 1, 62));
  });
  it("eine davor beginnende, über die Note gehaltene Note begrenzt nicht und wird nicht gekürzt", () => {
    // 0+4 klingt bis 2 (Note bei 2); die Note bei 2 kann nicht nach links (die vorige klingt bis zu ihr)
    const held = [n(0, 4, 60), n(2, 1, 64)];
    expect(changedNote(held, 1, { kind: "move", steps: -1 }, 4)).toBeNull();
    expect(changedNote(held, 1, { kind: "move", steps: 1 }, 4)).toEqual(n(2.25, 1, 64));
  });
});
