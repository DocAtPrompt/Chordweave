// Fuzz der Store-Aktionen mit Melodie, N.C., Tonart- und Taktartwechseln: Besitz und Nachrücken, keine Note geht beim
// Ersetzen verloren, Einstimmigkeit, gültige Noten, Rückgängig/Wiederholen, Rundlauf der Datei.
import { expect, it } from "vitest";
import { VOICINGS, buildPalette, type Chord, type Key } from "../theory";
import { KEY_TONICS } from "../theory/scales";
import { normalizeMeter, type Meter } from "../meter";
import { parseProject, serializeProject } from "../persistence/projectFile";
import { ProjectStore } from "./project.svelte";
import { MAX_NOTES, absoluteNotes, sameMelody, soundingMelody, type AbsNote } from "./melody";
import { startBeats, type TimelineItem } from "./progression";

function mulberry(seed: number): () => number {
  let t = seed >>> 0;
  return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), t | 1); r ^= r + Math.imul(r ^ (r >>> 7), r | 61); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}
const METERS: Meter[] = [{ num: 4, den: 4 }, { num: 3, den: 4 }, { num: 6, den: 8 }, { num: 7, den: 8, groups: [2, 2, 3] }, { num: 5, den: 8 }];
const json = (x: unknown) => JSON.stringify(x);
/** Noten ohne Länge (beim Ersetzen kann eine Note im Element am Beginn der nächsten enden – klingend gleich). */
const heads = (notes: readonly AbsNote[]) => notes.map((n) => `${n.start}/${n.pitch}/${n.velocity}`).sort().join(" ");
const melodies = (items: readonly TimelineItem[]) => new Map(items.map((it) => [it.id, it.melody]));

it("Store-Fuzz Melodie: Besitz, Ersetzen ohne Verlust, Einstimmigkeit, Rückgängig, Datei", () => {
  const RUNS = 150;
  const STEPS = 30;
  const rand = mulberry(6401);
  const R = (n: number) => Math.floor(rand() * n);
  const pick = <T,>(a: readonly T[]) => a[R(a.length)];
  const fails: Record<string, string[]> = {};
  const fail = (k: string, s: string) => { (fails[k] ??= []).length < 3 && fails[k].push(s); };
  let steps = 0;
  let withNotes = 0;
  let withNc = 0;
  for (let run = 0; run < RUNS; run++) {
    const key: Key = { tonic: pick(KEY_TONICS), scale: pick(["major", "minor"] as const) };
    const pal = buildPalette(key, rand() < 0.5).flatMap((r) => r.entries.map((e) => e.chord));
    const chord = (): Chord => ({ ...pick(pal), voicing: pick(VOICINGS) });
    const notes = (from: number, to: number): AbsNote[] =>
      Array.from({ length: R(8) }, () => ({ start: from + R(Math.max(1, (to - from) * 4)) / 4, beats: (1 + R(12)) / 4, pitch: 40 + R(50), velocity: 1 + R(127) }));
    const p = new ProjectStore();
    p.voiceLeading = pick(["classical", "jazzPop", "off"] as const);
    p.autoRevoice = rand() < 0.3;
    p.meter = normalizeMeter(pick(METERS));
    const n0 = 2 + R(5);
    const init = Array.from({ length: n0 }, chord);
    p.insertMany(init, init.map(() => (2 + R(8)) / 2), "append");
    if (R(2)) p.insertNc(R(p.items.length + 1), 1 + R(6));
    p.replaceMelody(0, p.length + R(8), notes(0, p.length + 4));
    const log: string[] = [];
    for (let s = 0; s < STEPS; s++) {
      steps++;
      const before = p.items.map((it) => ({ ...it }));
      const beforeJson = json(before);
      const beforeMel = melodies(before);
      const beforeAbs = absoluteNotes(before);
      const len = p.items.length;
      const idx = len ? R(len) : -1;
      const id = idx >= 0 ? p.items[idx].id : null;
      const op = R(23);
      log.push(String(op));
      const ctx = () => `run ${run} ops ${log.join(",")}`;
      /** Elemente, deren Melodie sich ändern darf (sonst muss sie gleich bleiben). */
      let free: Set<string> | "all" = new Set();
      let replacedHeads: string | null = null;
      /** Bearbeitete bzw. gelöschte Note (Beginn vorher/nachher): alle anderen Noten bleiben, wie sie gespeichert sind. */
      let edited: { old: number; now: number | null } | null = null;
      /** Bearbeitung ohne eigenen Verlaufsschritt (Tastenfolge): Rückgängig führt vor die Folge zurück. */
      let quiet = false;
      switch (op) {
        case 0: p.append(chord()); break;
        case 1: p.insertAt(R(len + 1), chord()); break;
        case 2: p.insertNc(R(len + 1)); break;
        case 3: if (id) p.move(id, R(len + 1)); break;
        case 4: if (id) { p.remove(id); free = new Set([id]); } break;
        case 5: if (id) { p.resize(id, (1 + R(16)) / 2, true); free = new Set([id]); } break;
        case 6: if (len) {
          const from = R(len);
          const to = Math.min(len - 1, from + R(3));
          const cs = Array.from({ length: 1 + R(3) }, () => (R(5) ? chord() : null));
          free = "all";
          const lost = before.slice(from, to + 1);
          if (p.replaceRange(from, to, cs, cs.map(() => (1 + R(8)) / 2))) replacedHeads = heads(absoluteNotes(lost)) + "|" + from;
        } break;
        case 7: if (id) { p.select(id); if (R(2)) p.extendSelection(pick(p.items).id); }
          if (p.selectionRange && p.items[p.selectionRange.from].chord === null) free = "all";
          { const cs = Array.from({ length: 1 + R(3) }, chord); p.insertMany(cs, cs.map(() => (1 + R(8)) / 2), "afterSelection", undefined, R(2) ? key : null, R(2) ? pick(METERS) : null); }
          if (free === "all") replacedHeads = "run";
          p.select(null);
          break;
        case 8: if (id) { p.select(id); if (p.items[idx].chord === null) free = "all"; p.insertRoute([chord(), chord()], [2, 2], R(2) ? key : null); if (free === "all") replacedHeads = "run"; p.select(null); } break;
        case 9: if (id) { p.clearChord(id); } break;
        case 10: if (id && p.items[idx].chord === null) { p.select(id); p.insertAfterReference(chord()); p.select(null); } break;
        case 11: if (id) { p.select(id); p.transposeSelection(R(11) - 5); free = "all"; p.select(null); } break;
        case 12: if (len) { p.setKeyChange(R(len), { tonic: pick(KEY_TONICS), scale: "major" }, pick(["transpose", "reinterpret"] as const)); free = "all"; } break;
        case 13: if (len) p.setMeterChange(R(len), pick(METERS)); break;
        case 14: { const a = R(Math.max(1, p.length * 4 + 16)) / 4; const b = a + (1 + R(24)) / 4; free = "all"; p.replaceMelody(a, b, notes(a, b)); } break;
        case 15: { const a = R(Math.max(1, p.length * 4 + 8)) / 4; free = "all"; p.writeStep(a, pick([0.25, 0.5, 1, 1.5, 2, 4]), R(4) ? { pitch: 40 + R(50), velocity: 90 } : null); } break;
        case 16: { const m = p.melody; if (m.length) {
          const x = pick(m);
          const change = pick([
            { kind: "pitch", semis: pick([1, -1, 12, -12]) },
            { kind: "length", steps: pick([1, -1, 3, -3]) },
            { kind: "setLength", beats: (1 + R(16)) / 4 },
            { kind: "move", steps: pick([1, -1, 4, -4]) },
          ] as const);
          free = "all";
          quiet = R(3) === 0;
          const got = p.editNote(x.start, change, !quiet);
          edited = { old: x.start, now: got?.start ?? x.start };
          if (!got && json(p.items) !== beforeJson) fail("Bearbeiten ohne Ergebnis ändert", ctx());
        } } break;
        case 17: { const m = p.melody; if (m.length) { free = "all"; const x = pick(m); p.removeNote(x.start); edited = { old: x.start, now: null }; } } break;
        case 18: if (id) { p.select(id); p.extendSelection(pick(p.items).id); p.removeRange(); free = "all"; } break;
        case 19: p.revoice(); break;
        case 20: p.undo(); free = "all"; break;
        case 21: p.redo(); free = "all"; break;
        case 22: { const cs = Array.from({ length: 1 + R(4) }, chord); free = "all";
          if (p.insertMany(cs, cs.map(() => (1 + R(8)) / 2), "replace")) replacedHeads = "run"; } break;
      }
      // Gültige, einstimmige Noten im Element; klingend einstimmig; Grenze
      for (const it of p.items) {
        const mel = it.melody ?? [];
        if (it.melody && !it.melody.length) fail("leere Melodie-Liste", ctx());
        mel.forEach((x, k) => {
          const ok = Number.isInteger(x.pitch) && x.pitch >= 0 && x.pitch <= 127 && x.at >= 0 && x.at < it.beats &&
            Number.isInteger(x.at * 4) && Number.isInteger(x.beats * 4) && x.beats >= 0.25 && x.velocity >= 1 && x.velocity <= 127;
          if (!ok) fail("ungültige Note", ctx() + json(x));
          const next = mel[k + 1];
          if (next && (next.at <= x.at || x.at + x.beats > next.at)) fail("im Element nicht einstimmig", ctx() + json(mel));
        });
      }
      const sounding = soundingMelody(p.items);
      if (sounding.some((x, k) => sounding[k + 1] && x.start + x.beats > sounding[k + 1].start)) fail("klingend nicht einstimmig", ctx());
      if (p.melodyNoteCount > MAX_NOTES) fail("über 4096", ctx());
      if (p.melodyNoteCount) withNotes++;
      if (p.items.some((it) => it.chord === null)) withNc++;
      // Besitz: Elemente behalten ihre Noten (Verschieben, Einfügen, Nachrücken, Länge eines anderen)
      if (free !== "all") {
        for (const it of p.items) {
          if (free.has(it.id) || !beforeMel.has(it.id)) continue;
          if (!sameMelody(beforeMel.get(it.id), it.melody)) fail("Melodie eines Elements verändert", ctx() + ` op ${op}`);
        }
        if (op === 5 && id) {
          const was = before[idx];
          const now = p.items.find((x) => x.id === id)!;
          const want = (was.melody ?? []).filter((x) => x.at < now.beats);
          if (!sameMelody(want, now.melody)) fail("Länge ändern: falsche Noten", ctx());
        }
      }
      // Bearbeiten ändert nur die bearbeitete Note: keine andere Note, keine N.C.-Plätze
      if (edited) {
        const others = (notes: readonly AbsNote[], skip: number | null) =>
          notes.filter((x) => skip === null || Math.abs(x.start - skip) > 1e-9).map((x) => json(x)).join(" ");
        const now = absoluteNotes(p.items);
        if (others(beforeAbs, edited.old) !== others(now, edited.now)) fail("Bearbeiten ändert eine andere Note", ctx() + ` op ${op} ${others(beforeAbs, edited.old)} → ${others(now, edited.now)}`);
        if (p.items.length !== before.length) fail("Bearbeiten legt Elemente an", ctx());
        if (edited.now !== null && !now.some((x) => Math.abs(x.start - edited!.now!) < 1e-9)) fail("bearbeitete Note fehlt", ctx());
      }
      // Ersetzen: keine Note geht verloren, Startzeiten bleiben
      if (replacedHeads && replacedHeads !== "run") {
        const from = Number(replacedHeads.split("|")[1]);
        const t0 = startBeats(before)[from] ?? 0;
        const nowAbs = absoluteNotes(p.items).filter((x) => x.start >= t0);
        const want = replacedHeads.split("|")[0].split(" ").filter(Boolean);
        const got = new Set(nowAbs.map((x) => `${x.start - t0}/${x.pitch}/${x.velocity}`));
        const wantRel = want.map((h) => { const [st, pi, ve] = h.split("/"); return `${Number(st)}/${pi}/${ve}`; });
        if (!wantRel.every((h) => got.has(h))) fail("Ersetzen: Note verloren", ctx() + ` ${wantRel.join(" ")} → ${[...got].join(" ")}`);
      }
      if (replacedHeads === "run" && heads(beforeAbs).split(" ").length !== heads(absoluteNotes(p.items)).split(" ").length) {
        fail("N.C.-Plätze ersetzen: Note verloren", ctx());
      }
      // Rückgängig und Wiederholen stellen genau her
      if (op !== 20 && op !== 21 && !quiet && json(p.items) !== beforeJson) {
        const afterJson = json(p.items);
        if (p.undo()) {
          if (json(p.items) !== beforeJson) fail("Rückgängig stellt nicht her", ctx());
          p.redo();
          if (json(p.items) !== afterJson) fail("Wiederholen stellt nicht her", ctx());
        }
      }
      // Rundlauf der Datei
      const text = serializeProject(p.toData());
      const r = parseProject(text);
      if (!r.ok) { fail("Datei ungültig", ctx() + json(r.error)); continue; }
      const q = new ProjectStore(r.data);
      // Länge ändern räumt die Wechsel nicht auf, das Laden schon – dann ist der Text nicht gleich (auch ohne Melodie)
      if (op !== 5 && serializeProject(q.toData()) !== text) {
        const a = text.split("\n"), b = serializeProject(q.toData()).split("\n");
        const k = a.findIndex((l, i) => l !== b[i]);
        fail("Datei nicht textgleich", ctx() + ` Zeile ${k}: ${a[k]} ≠ ${b[k]}`);
      }
      if (json(q.melody) !== json(p.melody)) fail("Melodie nach Speichern/Laden anders", ctx());
      if (p.items.some((it, k) => (it.chord === null) !== (q.items[k]?.chord === null))) fail("N.C. nach Speichern/Laden anders", ctx());
    }
  }
  expect(steps).toBe(RUNS * STEPS);
  // die Zufallsfolgen enthalten tatsächlich Melodie und N.C.
  expect(withNotes).toBeGreaterThan(steps * 0.6);
  expect(withNc).toBeGreaterThan(steps * 0.3);
  expect(fails).toEqual({});
}, 600_000);
