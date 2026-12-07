import { describe, expect, it } from "vitest";
import {
  bassPc, chroma, detectChord, hasPlayedUpper, leadSequence, makeChord, splitVoices, voiceChord, voiceLead, type Chord,
  type Quality,
} from "../theory";
import { parseProject, serializeProject } from "../persistence/projectFile";
import { ProjectStore, defaultProjectData } from "./project.svelte";
import { leadInserted, toSplit } from "./leading";
import { sameChordAll, voiceSequence } from "./progression";
import { beforeThenAfter, playedPart, qualityPatch } from "../ui/voiceDialogs";
import { timeLimit } from "../testing/timeLimit";

const ch = (t: string, extra: Partial<Chord> = {}): Chord => {
  const [r, q] = t.split(":");
  return makeChord(r, (q ?? "maj") as Quality, extra);
};
const seq = (s: string) => s.split(" ").map((t) => ch(t));

/** Neues Projekt (neue Darstellung) mit den Akkorden s, ohne Verlaufsschritte. */
function store(s = "C G A:m F", style: "classical" | "jazzPop" | "off" = "jazzPop"): ProjectStore {
  const p = new ProjectStore();
  p.voiceLeading = style;
  if (s) p.insertMany(seq(s), seq(s).map(() => 4), "append");
  p.select(null);
  return p;
}
/** Altes Projekt (v3-Datei) mit den Akkorden s. */
function legacyStore(s = "C G A:m F", auto = true): ProjectStore {
  const data = new ProjectStore().toData();
  const raw = JSON.parse(serializeProject({ ...data, items: seq(s).map((chord, i) => ({ id: `i${i}`, chord, beats: 4 })) }));
  const { voiceLeading: _v, autoRevoice: _a, ...rest } = raw;
  const r = parseProject(JSON.stringify({ ...rest, version: 3, autoVoiceLead: auto }));
  if (!r.ok) throw new Error("ungültig");
  return new ProjectStore(r.data);
}
const chords = (p: ProjectStore) => p.items.map((i) => i.chord!);
const upperTop = (c: Chord) => {
  const up = splitVoices(c).upper;
  return ((up[up.length - 1] - chroma(c.root)) % 12 + 12) % 12;
};

describe("neue Projekte", () => {
  it("Jazz/Pop, nicht nachführen, neue Darstellung, keine Rückfrage", () => {
    const p = new ProjectStore();
    expect([p.voiceLeading, p.autoRevoice, p.legacyVoicing, p.migrationPending]).toEqual(["jazzPop", false, false, false]);
    expect(defaultProjectData()).toMatchObject({ voiceLeading: "jazzPop", autoRevoice: false });
    expect("legacyVoicing" in defaultProjectData()).toBe(false);
  });
  it("eingefügte Akkorde: neue Darstellung, Bass = Grundton, vom Vorgänger geführt", () => {
    const p = store("");
    for (const t of ["D:m7", "G:7", "C:maj7"]) p.append(ch(t));
    expect(chords(p).every((c) => c.split && !c.pinned)).toBe(true);
    expect(chords(p).map(bassPc)).toEqual([2, 7, 0]);
    // erster Akkord bleibt (kein Vorgänger), die übrigen wie leadInserted
    expect(p.items[1].chord).toEqual(leadInserted(p.items[0].chord, [ch("G:7")], null, "jazzPop")[0]);
  });
  it("C G Am F per Einzel-Einfügen (Palette, Jazz/Pop): Bass ohne Sprung über eine Quinte", () => {
    const p = store("");
    for (const t of ["C", "G", "A:m", "F"]) p.append(ch(t));
    // vorher C3 G2 A1 F2 (Oktavsprung G2 → A1, um der Außenstimmen-Oktave G2/G4 → A2/A4 auszuweichen)
    expect(chords(p).map((c) => voiceChord(c)[0])).toEqual([48, 43, 45, 41]);
  });
  it("„Aus“: Lage aus Palette/Inspektor bleibt", () => {
    const p = store("", "off");
    p.append(ch("C", { octave: 6 }));
    p.append(ch("F", { octave: 2 }));
    expect(chords(p).map((c) => c.octave)).toEqual([6, 2]);
    expect(chords(p).every((c) => c.split)).toBe(true);
  });
  it("eingespielte Akkorde (Übernehmen, Aufnahme): Lage wie gespielt, festgenagelt", () => {
    const p = store("C F");
    const played = ch("D:m", { octave: 5, inversion: 1 });
    p.insertAfterReference(played, 4, false);
    const c = p.items.at(-1)!.chord!;
    expect(c).toMatchObject({ pinned: true, split: true, inversion: 1 });
    // gespielter Bass in seiner Oktave, kein zusätzlicher Bass (Akkordmodell, Oberstimmen nah)
    expect(c.customNotes).toBeUndefined();
    expect(voiceChord(c)[0]).toBe(voiceChord(played)[0]);
    p.insertMany([ch("E:m", { octave: 5 }), ch("A:7", { octave: 3 })], [2, 2], "append", false);
    expect(chords(p).slice(-2).every((x) => x.pinned)).toBe(true);
  });
  it("Vorschau = Ergebnis: Vorlage anhängen, nach der Auswahl, Reharmonisierung, Modulation", () => {
    const tpl = seq("D:m7 G:7 C:maj7");
    let p = store();
    const preview = p.voicedPreview(tpl);
    p.insertMany(tpl, [4, 4, 4], "append");
    expect(chords(p).slice(-3)).toEqual(preview);

    // Reharmonisierung: Akkord davor fest, Akkord danach als Fixpunkt (fixedTail = 1)
    p = store("C G A:m F");
    const before = p.items[0].chord!;
    const after = p.items[2].chord!;
    const pv = p.voicedPreview([before, ch("D:m7"), ch("G:7"), after], null, 1);
    p.replaceRange(1, 1, [ch("D:m7"), ch("G:7")], [2, 2]);
    expect(chords(p).slice(1, 3)).toEqual(pv.slice(1, 3));
    expect(pv[0]).toEqual(before);
    expect(pv[3]).toEqual(after);

    // Modulation: Bezugsakkord vorn (from = null), Route danach
    p = store("C G");
    p.select(p.items[0].id);
    const route = seq("E:7 A:m");
    const mv = p.voicedPreview([p.items[0].chord, ...route], null);
    p.insertRoute(route, [2, 2], null);
    expect(chords(p).slice(1, 3)).toEqual(mv.slice(1));
  });
});

describe("Vorschau = Ergebnis mit „automatisch nachführen“", () => {
  /** Projekt mit Nachführen und einem festgenagelten Akkord (ändert die Optimierung der ganzen Folge). */
  function auto(s = "C G A:m F", style: "classical" | "jazzPop" = "jazzPop"): ProjectStore {
    const p = store(s, style);
    p.setOctave(p.items[1].id, 5);
    p.setAutoRevoice(true);
    p.select(null);
    return p;
  }

  it("Vorlage anhängen: die ganze Folge wird neu geführt, die Vorschau rechnet ebenso", () => {
    for (const style of ["jazzPop", "classical"] as const) {
      const tpl = seq("D:m7 G:7 C:maj7 A:7");
      const p = auto("C G A:m F E:m", style);
      const preview = p.voicedPreview(tpl);
      p.insertMany(tpl, [4, 4, 4, 4], "append");
      expect(chords(p).slice(-4)).toEqual(preview);
    }
  });

  it("Zufallsfolgen: Anhängen, Reharmonisierung und Modulation – Vorschau gleich Ergebnis", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
    const POOL = ["C", "D:m", "E:m", "F", "G", "A:m", "G:7", "D:m7", "C:maj7", "A:7", "E:7", "B:dim", "F:maj7", "Bb"];
    const rnd = (n: number) => Array.from({ length: n }, () => ch(pick(POOL), { voicing: pick(["close", "drop2", "shell"] as const) }));
    for (let n = 0; n < 24; n++) {
      const style = pick(["jazzPop", "classical"] as const);
      const make = () => {
        const p = store("", style);
        p.insertMany(rnd(5), [4, 4, 4, 4, 4], "append");
        p.setOctave(p.items[1 + Math.floor(rand() * 3)].id, pick([3, 4, 5]));
        p.setAutoRevoice(true);
        p.select(null);
        return p;
      };
      // Anhängen
      let p = make();
      const tpl = rnd(3);
      const pv = p.voicedPreview(tpl);
      p.insertMany(tpl, [4, 4, 4], "append");
      expect(chords(p).slice(-3)).toEqual(pv);
      // Reharmonisierung von Akkord 2–3
      p = make();
      const rep = rnd(2);
      const rv = p.voicedPreview([p.items[1].chord, ...rep, p.items[4].chord], null, 1, { at: 2, remove: 2 }, [p.items[1].beats, 2, 2, p.items[4].beats]);
      p.replaceRange(2, 3, rep, [2, 2]);
      expect(chords(p).slice(1, 5)).toEqual(rv);
      // Modulation nach Akkord 3
      p = make();
      p.select(p.items[2].id);
      const route = rnd(2);
      const mv = p.voicedPreview([p.items[2].chord, ...route], null, 0, { at: 3 }, [p.items[2].beats, 2, 2]);
      p.insertRoute(route, [2, 2], null);
      expect(chords(p).slice(2, 5)).toEqual(mv);
    }
  });

  it("Reharmonisierung: Akkord davor und danach klingen in der Vorschau, wie sie nach dem Übernehmen klingen", () => {
    const p = auto("C G A:m F D:m G");
    const pv = p.voicedPreview([p.items[1].chord, ch("D:m7"), ch("G:7"), p.items[3].chord], null, 1, { at: 2, remove: 1 }, [p.items[1].beats, 2, 2, p.items[3].beats]);
    p.replaceRange(2, 2, [ch("D:m7"), ch("G:7")], [2, 2]);
    expect(chords(p).slice(1, 5)).toEqual(pv);
  });

  it("Modulation: Bezugsakkord vorn, Route danach (Einfügestelle nach dem Bezug)", () => {
    const p = auto("C G A:m F");
    p.select(p.items[2].id);
    const route = seq("E:7 A:m D:7");
    const mv = p.voicedPreview([p.items[2].chord, ...route], null, 0, { at: 3 }, [p.items[2].beats, 2, 2, 2]);
    p.insertRoute(route, [2, 2, 2], null);
    expect(chords(p).slice(2, 6)).toEqual(mv);
  });

  it("Palette/Vorschläge: der Entwurf klingt wie der eingefügte Akkord (mit und ohne Nachführen)", () => {
    for (const on of [false, true]) {
      const p = store("C G A:m F E:m");
      p.setAutoRevoice(on);
      p.select(null);
      p.draft = ch("D:m7");
      const shown = p.draftVoiced;
      p.addDraft();
      expect(chords(p).at(-1)).toEqual(shown);
      // nach dem Bezug (gezeigter Vorschlag)
      p.select(p.items[1].id);
      p.showSuggestion(ch("E:m"));
      const sv = p.draftVoiced;
      p.addDraft();
      expect(p.items[2].chord).toEqual(sv);
    }
  });

  it("Entwurf: Lage oder Umkehrung im Inspektor nageln ihn fest (beim Einfügen bleibt er so); alte Darstellung unverändert", () => {
    const p = store("C G");
    p.select(null);
    p.draft = ch("F");
    const v = p.draftVoiced;
    p.setCurrent({ ...v, octave: v.octave + 1 });
    expect(p.draft.pinned).toBe(true);
    const shown = p.draftVoiced;
    expect(splitVoices(shown).upper[0]).toBe(splitVoices(v).upper[0] + 12);
    p.addDraft();
    expect(chords(p).at(-1)).toEqual(shown);
    // Qualitätswechsel nagelt nicht fest
    p.select(null);
    p.draft = ch("F");
    p.setCurrent({ ...p.draftVoiced, quality: "m" });
    expect(p.draft.pinned).toBeUndefined();
    const l = legacyStore("C G");
    l.draft = ch("F", { octave: 6 });
    expect(l.draftVoiced).toEqual(ch("F", { octave: 6 }));
  });
});

describe("Lage-Regler: der Bass bleibt in seinem Register", () => {
  it("Oberstimmen höher → Bass bleibt; tiefer → Bass nur um den Mindestabstand verschoben", () => {
    const p = store("C G A:m F");
    const id = p.items[2].id;
    const bass = voiceChord(p.items[2].chord!)[0];
    p.setOctave(id, p.items[2].chord!.octave + 1);
    expect(voiceChord(p.items[2].chord!)[0]).toBe(bass);
    p.setOctave(id, 2);
    const [b, ...up] = voiceChord(p.items[2].chord!);
    expect(up[0] - b).toBeGreaterThanOrEqual(12);
    expect(b).toBeLessThan(bass);
    // auch über den Inspektor (setCurrent) und bei „Aus“ (ohne gespeicherte Bass-Oktave)
    const q = store("C G A:m F", "off");
    q.select(q.items[1].id);
    const qb = voiceChord(q.items[1].chord!)[0];
    q.setCurrent({ ...q.items[1].chord!, octave: q.items[1].chord!.octave + 2 });
    expect(voiceChord(q.items[1].chord!)[0]).toBe(qb);
    expect(q.items[1].chord!.pinned).toBe(true);
  });
});

describe("alte Darstellung (legacyVoicing): altes Verhalten", () => {
  it("Laden einer v3-Datei: Kennzeichen, Rückfrage fällig, Stil aus autoVoiceLead", () => {
    const p = legacyStore("C G", false);
    expect([p.legacyVoicing, p.migrationPending, p.voiceLeading]).toEqual([true, true, "off"]);
    expect(chords(p).some((c) => c.split)).toBe(false);
    p.declineMigration();
    expect(p.migrationPending).toBe(false);
    expect(p.legacyVoicing).toBe(true);
  });
  it("Einfügen, Vorschau und Neu führen mit der alten Kette; keine Vorschläge, kein Spitzenton, kein Plan", () => {
    const p = legacyStore("C G A:m F");
    const high = ch("D:m", { octave: 6 });
    const expected = voiceLead(voiceChord(p.items[3].chord!), high);
    p.append(high);
    expect(p.items[4].chord).toEqual(expected);
    expect(p.voicedPreview(seq("E:m A:7"))).toEqual(voiceSequence(p.items[4].chord, seq("E:m A:7")));
    expect(p.bassSuggestions).toEqual([]);
    expect(p.revoicePlan()).toBeNull();
    expect(p.setTop(p.items[0].id, 4)).toBe(false);
    // Umkehrung im Inspektor: alte Bedeutung, kein Festnageln
    p.select(p.items[1].id);
    p.setCurrent({ ...p.items[1].chord!, inversion: 1 });
    expect(p.items[1].chord!.pinned).toBeUndefined();
    expect(p.items[1].chord!.split).toBeUndefined();
  });
  it("Speichern und Laden behält das Kennzeichen (v5 mit legacyVoicing)", () => {
    const p = legacyStore();
    const text = serializeProject(p.toData());
    expect(JSON.parse(text)).toMatchObject({ version: 5, legacyVoicing: true, voiceLeading: "jazzPop" });
    const r = parseProject(text);
    expect(r.ok && r.data.legacyVoicing).toBe(true);
  });
});

describe("Umstellung", () => {
  it("ein Verlaufsschritt; Rückgängig stellt den alten Stand samt Kennzeichen her, Wiederholen die Umstellung", () => {
    const p = legacyStore("C G:7 A:m F");
    p.select(p.items[1].id);
    p.setCurrent({ ...p.items[1].chord!, inversion: 2 });
    const oldChords = structuredClone(chords(p));
    const oldText = serializeProject(p.toData());
    expect(p.migrateVoicing()).toBe(true);
    expect([p.legacyVoicing, p.migrationPending]).toEqual([false, false]);
    expect(chords(p).every((c) => c.split && c.inversion === 0)).toBe(true);
    const migrated = structuredClone(chords(p));
    expect(p.migrateVoicing()).toBe(false);
    p.undo();
    expect(p.legacyVoicing).toBe(true);
    expect(chords(p)).toEqual(oldChords);
    expect(serializeProject(p.toData())).toBe(oldText);
    p.redo();
    expect(p.legacyVoicing).toBe(false);
    expect(chords(p)).toEqual(migrated);
  });
  it("Stil aus dem alten Schalter: aus → Lagen bleiben", () => {
    const p = legacyStore("C F", false);
    const octaves = chords(p).map((c) => c.octave);
    p.migrateVoicing();
    expect(p.voiceLeading).toBe("off");
    expect(chords(p).map((c) => c.octave)).toEqual(octaves);
  });
});

describe("Festnageln", () => {
  it("Umkehrung, Lage, Spitzenton nageln fest; Lösen", () => {
    const p = store();
    const [a, b, c] = p.items.map((i) => i.id);
    expect(p.setInversion(a, 1)).toBe(true);
    expect(p.items[0].chord).toMatchObject({ inversion: 1, pinned: true });
    expect(bassPc(p.items[0].chord!)).toBe(4);
    expect(p.setOctave(b, 3)).toBe(true);
    expect(p.items[1].chord).toMatchObject({ octave: 3, pinned: true });
    expect(p.setTop(c, 0)).toBe(true);
    expect(p.items[2].chord).toMatchObject({ top: 0, pinned: true });
    expect(upperTop(p.items[2].chord!)).toBe(9 - 9); // Grundton A oben
    expect(p.unpin(c)).toBe(true);
    expect(p.items[2].chord!.pinned).toBeUndefined();
    expect(p.items[2].chord!.top).toBeUndefined();
    expect(p.unpin(c)).toBe(false);
  });
  it("Inspektor (setCurrent): Umkehrung und Lage nageln fest, Voicing nicht; ein Verlaufsschritt", () => {
    const p = store();
    p.select(p.items[1].id);
    p.setCurrent({ ...p.items[1].chord!, voicing: "drop2" });
    expect(p.items[1].chord!.pinned).toBeUndefined();
    p.setCurrent({ ...p.items[1].chord!, inversion: 1 });
    expect(p.items[1].chord!.pinned).toBe(true);
    expect(bassPc(p.items[1].chord!)).toBe(11);
    p.undo();
    expect(p.items[1].chord!.pinned).toBeUndefined();
    expect(p.items[1].chord!.voicing).toBe("drop2");
  });
  it("Spitzenton bei „Aus“: Ton oben, festgenagelt", () => {
    const p = store("C F", "off");
    p.setTop(p.items[0].id, 4);
    expect(upperTop(p.items[0].chord!)).toBe(4);
    expect(p.items[0].chord!.pinned).toBe(true);
    p.setTop(p.items[0].id, null);
    expect(p.items[0].chord!.top).toBeUndefined();
    expect(p.items[0].chord!.pinned).toBe(true);
  });
  it("Festgenagelte Akkorde bleiben bei allen Aktionen der Automatik (Zufallsfolge mit Nachführen)", () => {
    for (let run = 0; run < 12; run++) {
      let r = run * 7919 + 1;
      const rnd = (n: number) => {
        r = (r * 1103515245 + 12345) % 2147483648;
        return r % n;
      };
      const p = store("C G A:m F D:m7 G:7 C:maj7 E:m", run % 2 ? "classical" : "jazzPop");
      p.setAutoRevoice(true);
      p.setOctave(p.items[2].id, 3);
      p.setTop(p.items[5].id, 4);
      p.setInversion(p.items[6].id, 1);
      const pinned = new Map(p.items.filter((i) => i.chord!.pinned).map((i) => [i.id, structuredClone(i.chord!)]));
      expect(pinned.size).toBe(3);
      for (let s = 0; s < 15; s++) {
        const free = p.items.filter((i) => !pinned.has(i.id));
        const target = free.length ? free[rnd(free.length)] : null;
        switch (rnd(8)) {
          case 0: p.append(ch(["C", "F", "B:dim", "E:7"][rnd(4)])); break;
          case 1: p.insertMany(seq("D:m G:7"), [2, 2], "append"); break;
          case 2: if (target) p.remove(target.id); break;
          case 3: if (target) p.move(target.id, rnd(p.items.length + 1)); break;
          case 4: p.setVoiceLeading(["classical", "jazzPop"][rnd(2)] as "classical"); break;
          case 5: p.revoice(); break;
          case 6: if (target) { p.select(target.id); p.setCurrent({ ...target.chord!, quality: "m7" }); } break;
          case 7: { const sug = p.bassSuggestions[0]; if (sug && rnd(2)) p.rejectBassSuggestion(sug.index); } break;
        }
        for (const it of p.items) {
          const before = pinned.get(it.id);
          if (before) expect(sameChordAll(it.chord, before), `Lauf ${run}, Schritt ${s}`).toBe(true);
        }
      }
    }
  }, 30_000);
  it("Transponieren behält Festnageln und Spitzenton (als Akkordton), Bass mit verschoben", () => {
    const p = store();
    p.setTop(p.items[1].id, 4);
    p.setInversion(p.items[1].id, 1);
    p.select(p.items[1].id);
    const before = voiceChord(p.items[1].chord!);
    expect(p.transposeSelection(2)).toBe(true);
    const c = p.items[1].chord!;
    expect(c).toMatchObject({ root: "A", pinned: true, top: 4, inversion: 1 });
    expect(voiceChord(c).map((n, i) => n - before[i])).toEqual(before.map(() => 2));
  });
});

describe("automatisch nachführen", () => {
  it("nach jeder Änderung neu geführt, ein Verlaufsschritt mit der Änderung", () => {
    const p = store("C G A:m F");
    expect(p.setAutoRevoice(true)).toBeUndefined();
    const led = leadSequence(chords(p).map((c) => $snap(c)), "jazzPop");
    expect(chords(p)).toEqual(led);
    const beforeRemove = structuredClone(chords(p));
    p.remove(p.items[1].id);
    expect(chords(p)).toEqual(leadSequence(chords(p).map((c) => $snap(c)), "jazzPop"));
    p.undo();
    expect(chords(p)).toEqual(beforeRemove);
  });
  it("Stilwechsel führt mit Nachführen neu, ohne nicht", () => {
    const p = store("C G A:m F");
    const before = structuredClone(chords(p));
    p.setVoiceLeading("classical");
    expect(chords(p)).toEqual(before);
    p.setAutoRevoice(true);
    // mit der Tonart je Akkord
    const C = { tonic: "C", scale: "major" } as const;
    expect(chords(p)).toEqual(leadSequence(before, "classical", { keys: before.map(() => C) }));
    p.setVoiceLeading("off");
    expect(p.voiceLeading).toBe("off");
    p.undo();
    expect(p.voiceLeading).toBe("classical");
  });
});

describe("Bass-Vorschläge", () => {
  it("abgeleitet; Übernehmen nagelt fest (ein Verlaufsschritt); Ablehnen gespeichert, bis sich der Kontext ändert", () => {
    const p = store("C G A:m F");
    expect(p.bassSuggestions.map((s) => s.index)).toEqual([1]);
    expect(p.rejectBassSuggestion(1)).toBe(true);
    expect(p.bassSuggestions).toEqual([]);
    expect(p.rejectedBass).toHaveLength(1);
    // gespeichert
    const r = parseProject(serializeProject(p.toData()));
    expect(r.ok && r.data.rejectedBass).toEqual(p.rejectedBass);
    const q = new ProjectStore(r.ok ? r.data : undefined);
    expect(q.bassSuggestions).toEqual([]);
    // Kontext ändert sich (Nachfolger) → Vorschlag wieder da
    p.select(p.items[2].id);
    p.setCurrent({ ...p.items[2].chord!, quality: "m7" });
    expect(p.bassSuggestions.map((s) => s.index)).toContain(1);
    p.undo();
    expect(p.bassSuggestions).toEqual([]);
    p.undo();
    expect(p.bassSuggestions.map((s) => s.index)).toEqual([1]);
    // Übernehmen
    expect(p.acceptBassSuggestion(1)).toBe(true);
    expect(p.items[1].chord).toMatchObject({ inversion: 1, pinned: true });
    expect(p.bassSuggestions).toEqual([]);
    p.undo();
    expect(p.items[1].chord!.inversion).toBe(0);
  });
  it("C G Am F per Einzel-Einfügen, Übernehmen an G: Bass C3 – B2 – A2 wie versprochen; Anhören = Übernehmen", () => {
    for (const auto of [false, true]) {
      const p = store("");
      p.setAutoRevoice(auto);
      for (const t of ["C", "G", "A:m", "F"]) p.append(ch(t));
      const s = p.bassSuggestions.find((x) => x.index === 1)!;
      expect(s.after).toEqual(["C", "B", "A"]);
      const pv = p.bassSuggestionPreview(1, "after")!;
      expect(p.acceptBassSuggestion(1)).toBe(true);
      expect(chords(p).map((c) => voiceChord(c)[0]).slice(0, 3), `nachführen ${auto}`).toEqual([48, 47, 45]);
      expect(pv.items.map((i) => voiceChord(i.chord!))).toEqual(chords(p).slice(0, 3).map(voiceChord));
      expect(chords(p)[1].pinned).toBe(true);
      // ein Verlaufsschritt
      p.undo();
      expect(chords(p)[1].inversion).toBe(0);
    }
  });
  it("Vorschläge nur, wo das Übernehmen stufenweise klingt: festgenagelte Nachbarn zählen mit ihrem klingenden Bass", () => {
    const base = store("C G A:m F");
    expect(base.bassSuggestions.map((s) => s.index)).toEqual([1]);
    // Am eine Oktave tiefer festgenagelt (A1), C ebenso fest auf C3: G/B kann nicht vermitteln (C3 – B1 bzw. B2 – A1)
    const data = base.toData();
    const items = data.items.map((it, i) =>
      i === 0 ? { ...it, chord: { ...it.chord!, pinned: true as const } } : i === 2 ? { ...it, chord: { ...it.chord!, bassOctave: 1, pinned: true as const } } : it,
    );
    const p = new ProjectStore({ ...data, items });
    expect(chords(p).map((c) => voiceChord(c)[0]).slice(0, 3)).toEqual([48, 43, 33]);
    expect(p.bassSuggestions).toEqual([]);
    // nur der Nachfolger fest: der freie Vorgänger geht mit (C2 – B1 – A1)
    const q = new ProjectStore({ ...data, items: items.map((it, i) => (i === 0 ? data.items[0] : it)) });
    expect(q.bassSuggestions.map((s) => s.index)).toEqual([1]);
    q.acceptBassSuggestion(1);
    expect(chords(q).map((c) => voiceChord(c)[0]).slice(0, 3)).toEqual([36, 35, 33]);
  });
  it("keine Vorschläge bei „Aus“", () => {
    const p = store("C G A:m F", "off");
    expect(p.bassSuggestions).toEqual([]);
  });
  it("Anhören in der Taktlage: Vorgänger mitten im Takt → stummer Vorlauf, Wiedergabe ab dem Vorgänger", () => {
    const p = store("");
    for (const [t, b] of [["F", 2], ["C", 2], ["G", 2], ["A:m", 2]] as const) p.insertMany([ch(t)], [b], "append");
    const s = p.bassSuggestions.find((x) => x.index === 2);
    expect(s).toBeTruthy();
    const before = p.bassSuggestionPreview(2, "before")!;
    expect(before.start).toBe(2);
    expect(before.items.map((i) => (i.chord ? i.chord.root : "N.C."))).toEqual(["N.C.", "C", "G", "A"]);
    const both = beforeThenAfter(before, p.bassSuggestionPreview(2, "after")!);
    expect(both.start).toBe(2);
    // zweite Hälfte direkt danach (keine Stille), ohne zweiten Vorlauf
    expect(both.items.map((i) => (i.chord ? i.chord.root : "N.C."))).toEqual(["N.C.", "C", "G", "A", "C", "G", "A"]);
  });
  it("Anhören: Vorgänger, Akkord, Nachfolger bisher bzw. mit Vorschlag", () => {
    const p = store("C G A:m F");
    const before = p.bassSuggestionPreview(1, "before")!;
    const after = p.bassSuggestionPreview(1, "after")!;
    expect(before.items.map((i) => i.chord!.root)).toEqual(["C", "G", "A"]);
    expect(bassPc(after.items[1].chord!)).toBe(11);
    // C3 – B2 – A2: die Nachbarn passen schon und bleiben (sie gehen nur mit, wo es nötig ist)
    expect(after.items.map((i) => voiceChord(i.chord!)[0])).toEqual([48, 47, 45]);
    expect(after.items[0].chord).toEqual(before.items[0].chord);
    expect(after.items[2].chord).toEqual(before.items[2].chord);
    expect(p.bassSuggestionPreview(0, "after")).toBeNull();
  });
});

describe("Neu führen (Berechnung, Übernehmen, Anhören)", () => {
  it("ganze Folge ohne Festgenagelte, Kennzahlen, ein Verlaufsschritt", () => {
    const p = store("", "jazzPop");
    p.voiceLeading = "off";
    p.insertMany(seq("C G A:m F C G"), [4, 4, 4, 4, 4, 4], "append");
    p.voiceLeading = "jazzPop";
    p.setOctave(p.items[2].id, 6);
    p.select(null);
    const plan = p.revoicePlan()!;
    expect(plan).toMatchObject({ from: 0, to: 5, total: 6, pinned: 1, includePinned: false, changed: true });
    expect(plan.after[2]).toEqual(plan.before[2]);
    expect(plan.metrics.after.movement).toBeLessThanOrEqual(plan.metrics.before.movement);
    const withPinned = p.revoicePlan(true)!;
    expect(withPinned.after[2]).not.toEqual(plan.before[2]);
    expect(withPinned.after[2]!.pinned).toBe(true);
    const before = structuredClone(chords(p));
    expect(p.applyRevoice(plan)).toBe(true);
    expect(chords(p)).toEqual(plan.after);
    p.undo();
    expect(chords(p)).toEqual(before);
    // veralteter Plan
    p.setOctave(p.items[0].id, 2);
    expect(p.applyRevoice(plan)).toBe(false);
  });
  it("Bereich = Auswahl ab zwei Akkorden; Anhören bisher/neu über den Bereich", () => {
    const p = store("C G A:m F C G");
    p.select(p.items[1].id);
    expect(p.revoicePlan()!.from).toBe(0);
    p.extendSelection(p.items[3].id);
    const plan = p.revoicePlan()!;
    expect([plan.from, plan.to, plan.total]).toEqual([1, 3, 3]);
    expect(plan.after.slice(0, 1)).toEqual(plan.before.slice(0, 1));
    expect(plan.after.slice(4)).toEqual(plan.before.slice(4));
    const pv = p.revoicePreview(plan, "after");
    // stummer Vorlauf ab dem Anfang des Pattern-Abschnitts (Taktlage wie in der Timeline)
    expect(pv.start).toBe(p.items[0].beats);
    expect(pv.items[0].chord).toBeNull();
    expect(pv.items.slice(1).map((i) => i.chord)).toEqual(plan.after.slice(1, 4));
    expect(pv.items.slice(1).map((i) => i.id)).toEqual(p.items.slice(1, 4).map((i) => i.id));
    expect(p.revoicePreview(plan, "before").items.slice(1).map((i) => i.chord)).toEqual(plan.before.slice(1, 4));
  });
  it("kein Plan bei „Aus“ bzw. ohne Akkorde", () => {
    expect(store("C F", "off").revoicePlan()).toBeNull();
    expect(store("").revoicePlan()).toBeNull();
  });
});

describe("Projektdatei", () => {
  it("Speichern und Laden: Stil, Nachführen, Ablehnungen, Felder am Akkord; textgleich stabil", () => {
    const p = store("C G A:m F", "classical");
    p.setAutoRevoice(true);
    p.setTop(p.items[0].id, 7);
    p.rejectBassSuggestion(p.bassSuggestions[0]?.index ?? -1);
    const text = serializeProject(p.toData());
    const r = parseProject(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const q = new ProjectStore(r.data);
    expect([q.voiceLeading, q.autoRevoice, q.legacyVoicing]).toEqual(["classical", true, false]);
    expect(chords(q)).toEqual(chords(p).map((c) => $snap(c)));
    expect(serializeProject(q.toData())).toBe(text);
    expect(JSON.parse(text).items[0].chord.split).toBeUndefined();
  });
  it("load: keine Mischzustände (neue Darstellung ergänzt, alte bereinigt)", () => {
    const d = defaultProjectData();
    const q = new ProjectStore({ ...d, items: [{ id: "a", chord: ch("C"), beats: 4 }] });
    expect(q.items[0].chord!.split).toBe(true);
    const l = new ProjectStore({ ...d, legacyVoicing: true, items: [{ id: "a", chord: toSplit(ch("C", { pinned: true })), beats: 4 }] });
    expect(l.items[0].chord).toEqual(ch("C"));
  });
});

/** Kopie ohne Proxy (Store-Akkorde sind `$state`). */
function $snap<T>(x: T): T {
  return structuredClone(x);
}

describe("Laufzeit", () => {
  // Minimum statt Median: allein 83–185 ms (Load ≈ 100), in der Suite unter Last Mediane bis 959 ms – Last trifft
  // selten alle Läufe. Grenze nach der langsamsten Konfiguration (Klassisch, Vierklänge) mit Abstand; das Produktziel
  // < 200 ms steht in der Messausgabe, algorithmische Regressionen fängt das Arbeitsmaß in
  // theory/leadEngine.fuzz.test.ts und store/projectVoicingWork.test.ts (genau ein Vollauf je Anhängen). Anhängen mit
  // Nachführen < 1000 ms (unter Last ≥ 521 ms gemessen).
  it("Neu führen bzw. automatisch nachführen über 512 Akkorde: Minimum < 600 bzw. 1000 ms (Ziel 200 ms)", () => {
    const roots = ["C", "A:m", "F", "G:7", "D:m7", "E:7", "B:m7b5", "C:maj7"];
    const p = new ProjectStore();
    p.voiceLeading = "off";
    p.insertMany(Array.from({ length: 511 }, (_, i) => ch(roots[i % roots.length])), Array(511).fill(1), "append");
    p.voiceLeading = "classical";
    const times: number[] = [];
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      const plan = p.revoicePlan()!;
      times.push(performance.now() - t0);
      expect(plan.total).toBe(511);
    }
    p.autoRevoice = true;
    const auto: number[] = [];
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      p.append(ch("F"));
      auto.push(performance.now() - t0);
      expect(p.items).toHaveLength(512);
      p.undo();
    }
    const show = (xs: number[]) => xs.map((t) => t.toFixed(0)).join("/");
    console.log(`512 Akkorde: Neu führen ${show(times)} ms, Anhängen mit Nachführen ${show(auto)} ms (Ziel < 200 ms)`);
    expect(Math.min(...times)).toBeLessThan(timeLimit(600));
    expect(Math.min(...auto)).toBeLessThan(timeLimit(1000));
  }, 60_000);
});

describe("Handeingriffe, Klang nach Speichern/Laden, Umstellung, eingespielte Akkorde", () => {
  const reload = (p: ProjectStore) => {
    const r = parseProject(serializeProject(p.toData()));
    if (!r.ok) throw new Error("ungültig");
    return new ProjectStore(r.data);
  };
  const ups = (c: Chord) => splitVoices(c).upper;

  it("Bass wählen an einem von Hand gelegten Akkord behält dessen Lage (setInversion und Inspektor)", () => {
    for (const style of ["jazzPop", "classical", "off"] as const) {
      const p = store("C F G C", style);
      const id = p.items[1].id;
      p.setOctave(id, 5);
      const before = ups(p.items[1].chord!);
      p.setInversion(id, 1);
      expect(p.items[1].chord!.octave, style).toBe(5);
      expect(Math.abs(ups(p.items[1].chord!)[0] - before[0]), style).toBeLessThanOrEqual(5);
      expect(bassPc(p.items[1].chord!)).toBe(9);
      // ebenso über den Inspektor (setCurrent mit geänderter Umkehrung)
      p.select(id);
      p.setCurrent({ ...p.items[1].chord!, inversion: 2 });
      expect(p.items[1].chord!.octave, style).toBe(5);
      expect(bassPc(p.items[1].chord!)).toBe(0);
      // Bass bleibt unter den Oberstimmen, nahe am vorigen Basston
      const [bass, ...up] = voiceChord(p.items[1].chord!);
      expect(bass).toBeLessThan(up[0]);
    }
  });

  it("Spitzenton an einem von Hand gelegten Akkord: Lage bleibt nahe der bisherigen", () => {
    const p = store("C F G C");
    const id = p.items[1].id;
    p.setOctave(id, 5);
    const mean = (c: Chord) => ups(c).reduce((s, n) => s + n, 0) / ups(c).length;
    const before = mean(p.items[1].chord!);
    p.setTop(id, 9);
    expect(upperTop(p.items[1].chord!)).toBe(4); // A oben (Halbtonabstand zum Grundton F: 4)
    expect(Math.abs(mean(p.items[1].chord!) - before)).toBeLessThanOrEqual(6);
  });

  it("veraltete Anordnung nach Qualitäts-/Voicingwechsel: der Klang übersteht Speichern und Laden", () => {
    const p = store("", "off");
    p.append(ch("C:maj7", { rotation: 3 }));
    p.select(p.items[0].id);
    p.setCurrent({ ...p.items[0].chord!, quality: "maj" });
    expect(voiceChord(reload(p).items[0].chord!)).toEqual(voiceChord(p.items[0].chord!));
    expect(p.items[0].chord!.rotation ?? 0).toBeLessThanOrEqual(2);
    p.setCurrent({ ...p.items[0].chord!, quality: "7", rotation: 3 });
    p.setCurrent({ ...p.items[0].chord!, voicing: "shell" });
    expect(voiceChord(reload(p).items[0].chord!)).toEqual(voiceChord(p.items[0].chord!));
  });

  it("ungültiger Spitzenton entfällt beim Wechsel von Voicing bzw. Optionen", () => {
    const p = store("C F G:7 C");
    const id = p.items[2].id;
    p.setTop(id, 7); // D oben (Quinte von G7)
    expect(p.items[2].chord!.top).toBe(7);
    p.select(id);
    p.setCurrent({ ...p.items[2].chord!, voicing: "shell" }); // Shell 1-3-7 hat keine Quinte
    expect(p.items[2].chord!.top).toBeUndefined();
  });

  it("Umstellung mit „Aus“: die Anordnung der alten Umkehrung bleibt (Oberstimmen exakt wie bisher)", () => {
    const data = new ProjectStore().toData();
    const items = [{ id: "a", chord: ch("C", { inversion: 2 }), beats: 4 }, { id: "b", chord: ch("F:maj7", { voicing: "drop2", inversion: 1, octave: 3 }), beats: 4 }];
    const raw = JSON.parse(serializeProject({ ...data, items }));
    const { voiceLeading: _v, autoRevoice: _a, ...rest } = raw;
    const r = parseProject(JSON.stringify({ ...rest, version: 3, autoVoiceLead: false }));
    if (!r.ok) throw new Error("ungültig");
    const p = new ProjectStore(r.data);
    const old = chords(p).map(voiceChord);
    expect(old[0]).toEqual([67, 72, 76]);
    p.migrateVoicing();
    chords(p).forEach((c, i) => {
      expect(ups(c)).toEqual(old[i]);
      expect(c.inversion).toBe(0);
    });
  });

  it("Qualität wählen (Inspektor) behält den gewählten Bass und nagelt nicht fest; fehlt der Akkordton, Grund", () => {
    const p = store("C G A:m");
    const id = p.items[1].id;
    p.setInversion(id, 1);
    p.unpin(id);
    p.select(id);
    p.setCurrent({ ...p.items[1].chord!, ...qualityPatch(p.items[1].chord!, "7", true) });
    expect(p.items[1].chord).toMatchObject({ quality: "7", inversion: 1 });
    expect(p.items[1].chord!.pinned).toBeUndefined();
    expect(bassPc(p.items[1].chord!)).toBe(11);
    // G7/F → Dur: die Septime fehlt → Bass = Grundton (nicht die Quinte), nicht festgenagelt
    p.setInversion(id, 3);
    p.unpin(id);
    p.setCurrent({ ...p.items[1].chord!, ...qualityPatch(p.items[1].chord!, "maj", true) });
    expect(p.items[1].chord!.inversion).toBe(0);
    expect(p.items[1].chord!.pinned).toBeUndefined();
    // alte Darstellung: Akkordart wählen setzt die Umkehrung auf Grund zurück
    expect(qualityPatch(ch("G", { inversion: 1 }), "7", false).inversion).toBe(0);
  });

  it("eingespielte Akkorde: Akkordmodell (keine eigenen Töne), gespielter Bass in seiner Oktave, Oberstimmen nah am Gespielten", () => {
    const p = store("C F");
    // C2 + E4 G4 C5 (linke Hand Bass, rechte Hand Akkord)
    p.insertAfterReference(ch("C", { octave: 2 }), 4, false, [36, 64, 67, 72]);
    let c = p.items.at(-1)!.chord!;
    expect(c.customNotes).toBeUndefined();
    expect(c).toMatchObject({ split: true, pinned: true, inversion: 0 });
    expect(voiceChord(c)).toEqual([36, 64, 67, 72]);
    // E3 G3 C4 (eine Hand, erste Umkehrung): Bass E3, kein zusätzlicher Bass, Oberstimmen darüber und nah
    p.insertAfterReference(ch("C", { inversion: 1, octave: 3 }), 4, false, [52, 55, 60]);
    c = p.items.at(-1)!.chord!;
    expect(c.customNotes).toBeUndefined();
    const [bass, ...up] = voiceChord(c);
    expect(bass).toBe(52);
    expect(up[0]).toBeGreaterThan(52);
    expect(up.filter((n) => n < 48).length).toBe(0);
    expect(Math.max(...up)).toBeLessThanOrEqual(67);
    // Aufnahme: mit den gespielten Tönen je Akkord
    p.insertMany([ch("D:m", { octave: 2 }), ch("G:7", { octave: 2 })], [2, 2], "append", false, null, null, [[38, 65, 69, 74], [43, 65, 71, 74]]);
    expect(chords(p).slice(-2).map((x) => voiceChord(x)[0])).toEqual([38, 43]);
    expect(chords(p).slice(-2).every((x) => x.pinned && !x.customNotes)).toBe(true);
    expect(ups(chords(p).at(-2)!).at(-1)).toBe(74);
  });

  it("Neu führen mit Festgenagelten und „automatisch nachführen“: Übernommenes = Plan", () => {
    for (const names of ["C G A:m F C G F C", "C A:m D:m7 G:7 C:maj7 F G C", "D:m7 G:7 C:maj7 A:7 D:m7 G:7 E:m7 A:7"]) {
      for (const oct of [2, 3, 5, 6]) {
        for (const pin of [1, 3, 5]) {
          const p = store(names);
          p.setAutoRevoice(true);
          p.setOctave(p.items[pin].id, oct);
          p.select(null);
          const plan = p.revoicePlan(true)!;
          if (!plan.changed) continue;
          p.applyRevoice(plan);
          expect(chords(p).map(voiceChord), `${names} ${oct} ${pin}`).toEqual(plan.after.map((c) => voiceChord(c!)));
        }
      }
    }
  });

  it("Bass-Vorschlag mit „automatisch nachführen“: Anhören = Übernehmen (auch die Nachbarn)", () => {
    for (const style of ["jazzPop", "classical"] as const) {
      for (const names of ["C G A:m F C G A:m E", "C F D:m G C E:m A:m D:m7 G:7 C", "A:m E F C D:m A:m E:7 A:m"]) {
        const base = store(names, style);
        base.setAutoRevoice(true);
        for (const s of base.bassSuggestions) {
          const p = new ProjectStore(base.toData());
          const pv = playedPart(p.bassSuggestionPreview(s.index, "after")!);
          p.acceptBassSuggestion(s.index);
          expect(chords(p).slice(s.index - 1, s.index + 2).map(voiceChord), `${style} ${names} ${s.index}`).toEqual(pv.items.map((i) => voiceChord(i.chord!)));
        }
      }
    }
  });

  it("Ablehnen gilt nur für den einen Akkord, nicht für denselben Kontext an anderer Stelle", () => {
    const p = store("C G A:m F C G A:m F");
    expect(p.bassSuggestions.map((s) => s.index)).toEqual([1, 4, 5]);
    p.rejectBassSuggestion(1);
    expect(p.bassSuggestions.map((s) => s.index)).toEqual([4, 5]);
    // übersteht Speichern/Laden
    expect(reload(p).bassSuggestions.map((s) => s.index)).toEqual([4, 5]);
  });

  it("Tonart je Akkord: Führung, Kennzahlen und Vorschläge kennen die Funktion (Trugschluss V–vi, I–ii)", () => {
    const C = { tonic: "C", scale: "major" } as const;
    const t = store("C G A:m", "classical");
    const tp = t.revoicePlan()!;
    expect(tp.after.map((c) => voiceChord(c!))).toEqual(leadSequence(seq("C G A:m"), "classical", { keys: [C, C, C] }).map(voiceChord));
    // Trugschluss nach Lehrbuch: Leitton aufwärts, Terz der vi verdoppelt
    expect(voiceChord(tp.after[2]!).filter((n) => n % 12 === 0).length).toBe(2);
    const p = store("C D:m G C", "classical");
    const plan = p.revoicePlan()!;
    expect(plan.metrics.after.violations.filter((v) => v.kind === "leadingTone")).toEqual([]);
    const q = store("E:m C D:m", "classical");
    expect(q.bassSuggestions.map((s) => s.inversion)).toEqual([1]);
  });
});

describe("Ladezähler (Live-Führung beginnt nach dem Laden neu)", () => {
  it("zählt jedes Laden, nicht die Verlaufsschritte", () => {
    const p = store("C G");
    const n = p.loadCount;
    p.append(ch("F"));
    p.undo();
    expect(p.loadCount).toBe(n);
    p.load(new ProjectStore().toData());
    expect(p.loadCount).toBe(n + 1);
  });
});

describe("eingespielte Akkorde exakt wie gespielt", () => {
  const GRIPS: [string, number[]][] = [
    ["Cmaj7 C3 | H3 E4 G4", [48, 59, 64, 67]],
    ["G/H H2 D3 G3", [47, 50, 55]],
    ["C/E E3 G3 C4", [52, 55, 60]],
    ["C13-Shell C2 B♭2 E3 A3", [36, 46, 52, 57]],
    ["Dm9 D2 F3 A3 C4 E4", [38, 53, 57, 60, 64]],
  ];
  const STYLES = ["classical", "jazzPop", "off"] as const;
  /** Projekt „C F“ mit dem eingespielten Akkord am Ende (Übernehmen). */
  function played(notes: number[], style: (typeof STYLES)[number], auto = false): ProjectStore {
    const p = store("C F", style);
    p.setAutoRevoice(auto);
    p.insertAfterReference(detectChord(notes)!, 4, false, notes);
    p.select(null);
    return p;
  }
  const last = (p: ProjectStore) => p.items.at(-1)!.chord!;

  it("Übernehmen, Aufnahme, Speichern/Laden, automatisch nachführen: exakt wie gespielt", () => {
    for (const [label, notes] of GRIPS) {
      for (const style of STYLES) {
        for (const auto of [false, true]) {
          const p = played(notes, style, auto);
          const msg = `${label} ${style} ${auto}`;
          expect(voiceChord(last(p)), msg).toEqual(notes);
          expect(last(p), msg).toMatchObject({ split: true, pinned: true });
          expect(last(p).customNotes, msg).toBeUndefined();
          // weitere Akkorde danach (nachführen) ändern ihn nicht
          p.append(ch("G:7"));
          expect(voiceChord(p.items[2].chord!), msg).toEqual(notes);
          const r = parseProject(serializeProject(p.toData()));
          if (!r.ok) throw new Error(msg);
          expect(voiceChord(new ProjectStore(r.data).items[2].chord!), msg).toEqual(notes);
        }
        // Aufnahme: mehrere Akkorde mit ihren Tönen
        const q = store("", style);
        q.insertMany([detectChord(notes)!, detectChord(GRIPS[0][1])!], [2, 2], "append", false, null, null, [notes, GRIPS[0][1]]);
        expect(chords(q).map(voiceChord), `${label} ${style} Aufnahme`).toEqual([notes, GRIPS[0][1]]);
      }
    }
  });

  it("Auswahl transponieren: um dieselben Halbtöne verschoben", () => {
    for (const [label, notes] of GRIPS) {
      const p = played(notes, "jazzPop");
      p.select(p.items[2].id);
      p.transposeSelection(2);
      expect(voiceChord(p.items[2].chord!), label).toEqual(notes.map((n) => n + 2));
    }
  });

  it("Bass wählen: die gespielten Oberstimmen bleiben exakt, nur der Bass wechselt", () => {
    for (const style of STYLES) {
      const p = played([48, 59, 64, 67], style); // Cmaj7 C3 | H3 E4 G4
      p.setInversion(p.items[2].id, 1);
      const { bass, upper } = splitVoices(last(p));
      expect(upper, style).toEqual([59, 64, 67]);
      expect(bass % 12, style).toBe(4);
      expect(bass, style).toBeLessThan(59);
    }
  });

  it("Akkordart, Voicing, Lage oder Spitzenton im Inspektor: ab hier gilt das Modell", () => {
    for (const style of STYLES) {
      for (const edit of ["quality", "voicing", "octave", "top"] as const) {
        const p = played([47, 50, 55], style); // G/H H2 D3 G3
        const id = p.items[2].id;
        p.select(id);
        const c = last(p);
        if (edit === "quality") p.setCurrent({ ...c, ...qualityPatch(c, "7", true) });
        if (edit === "voicing") p.setCurrent({ ...c, voicing: "drop2" });
        if (edit === "octave") p.setOctave(id, c.octave + 1);
        if (edit === "top") p.setTop(id, 4);
        const out = last(p);
        const msg = `${style} ${edit}: ${voiceChord(out)}`;
        expect(hasPlayedUpper(out), msg).toBe(false);
        expect(out.customNotes, msg).toBeUndefined();
        if (edit === "octave") expect(out.octave, msg).toBe(c.octave + 1);
        if (edit === "quality") expect(voiceChord(out).some((n) => n % 12 === 5), msg).toBe(true);
        // der Bass bleibt der gewählte (H)
        expect(splitVoices(out).bass % 12, msg).toBe(11);
      }
    }
  });

  it("„Neu führen“ mit „Festgenagelte auch“ wendet das Modell an, ohne lässt es die gespielten Töne", () => {
    for (const style of ["classical", "jazzPop"] as const) {
      const p = played([48, 59, 64, 67], style);
      p.append(ch("F"));
      p.select(null);
      const without = p.revoicePlan(false);
      if (without) expect(voiceChord(without.after[2]!), style).toEqual([48, 59, 64, 67]);
      const plan = p.revoicePlan(true)!;
      expect(hasPlayedUpper(plan.after[2]!), style).toBe(false);
      p.applyRevoice(plan);
      expect(hasPlayedUpper(p.items[2].chord!), style).toBe(false);
    }
  });
});

describe("Tonart der eingefügten Akkorde = Tonart, in der sie geschrieben sind", () => {
  const F = { tonic: "F", scale: "major" } as const;
  /** Projekt in F („F B♭“), ab dem dritten Akkord in C („G“); Bezug am Anfang (F), angehängt wird in C. */
  function sections(style: "classical" | "jazzPop", auto: boolean): ProjectStore {
    const p = new ProjectStore();
    p.voiceLeading = style;
    p.key = { ...F };
    p.insertMany(seq("F Bb G"), [4, 4, 4], "append");
    p.setKeyChange(2, { tonic: "C", scale: "major" }, "reinterpret");
    p.setAutoRevoice(auto);
    p.select(p.items[0].id);
    return p;
  }
  it("Vorlage/Generator: Vorschau = Ergebnis, Führung in der Tonart der Vorlage (V–vi in F: Leitton E → F)", () => {
    for (const style of ["classical", "jazzPop"] as const) {
      for (const auto of [false, true]) {
        const p = sections(style, auto);
        expect(p.keyAtReference.tonic).toBe("F");
        const tpl = seq("C D:m");
        const preview = p.voicedPreview(tpl, undefined, 0, { at: p.items.length, key: F }, [4, 4]);
        expect(p.insertMany(tpl, [4, 4], "append", undefined, F)).toBe(true);
        const got = chords(p).slice(3);
        const msg = `${style} ${auto}`;
        expect(got.map(voiceChord), msg).toEqual(preview.map((c) => voiceChord(c!)));
        expect(p.chordKeys.slice(3).map((k) => k.tonic), msg).toEqual(["F", "F"]);
        if (!auto) {
          const prev = p.items[2].chord!;
          expect(got.map(voiceChord), msg).toEqual(leadInserted(prev, tpl, null, style, F).map(voiceChord));
        }
        // Leitton der Dominante C (E) steigt zum Grundton F von d-Moll
        const e = voiceChord(got[0]).slice(1).find((n) => n % 12 === 4);
        if (e !== undefined) expect(voiceChord(got[1]).slice(1), msg).toContain(e + 1);
      }
    }
  });
  it("Modulations-Route: Vorschau = Ergebnis in der Zieltonart", () => {
    for (const style of ["classical", "jazzPop"] as const) {
      for (const auto of [false, true]) {
        const p = sections(style, auto);
        p.select(p.items[2].id); // Bezug G in C, Route nach F
        const route = seq("C D:m");
        const ref = p.items[2];
        const preview = p.voicedPreview([ref.chord, ...route], null, 0, { at: 3, key: F }, [ref.beats, 4, 4]).slice(1);
        expect(p.insertRoute(route, [4, 4], F)).toBe(true);
        expect(chords(p).slice(3, 5).map(voiceChord), `${style} ${auto}`).toEqual(preview.map((c) => voiceChord(c!)));
      }
    }
  });
});

describe("Bass-Knöpfe an eingespielten Slash-Akkorden", () => {
  it("C/E gespielt (E3 G3 C4): Klang exakt, danach wirken „Umkehrung (Bass)“ über setInversion und den Inspektor", () => {
    for (const style of ["classical", "jazzPop", "off"] as const) {
      const p = store("C F", style);
      p.insertAfterReference(detectChord([52, 55, 60])!, 4, false, [52, 55, 60]);
      const id = p.items[2].id;
      expect(voiceChord(p.items[2].chord!), style).toEqual([52, 55, 60]);
      p.setInversion(id, 2);
      expect(bassPc(p.items[2].chord!), style).toBe(7);
      expect(splitVoices(p.items[2].chord!).bass % 12, style).toBe(7);
      p.select(id);
      p.setCurrent({ ...p.items[2].chord!, inversion: 0 });
      expect(splitVoices(p.items[2].chord!).bass % 12, style).toBe(0);
      expect(p.items[2].chord!.bass, style).toBeUndefined();
    }
  });
});
