// Fuzz der Store-Aktionen in der neuen Darstellung gegen die Anti-Ziele: Bass ohne Nutzerwahl, Festgenageltes, Nachbarn
// ohne Nachführen, keine Mischzustände, Bass unter den Oberstimmen und „Klang übersteht Speichern/Laden“.
import { expect, it } from "vitest";
import { VOICINGS, bassPc, buildPalette, splitVoices, topChoices, voiceChord, type Chord, type Key } from "../theory";
import { qualityPatch } from "../ui/voiceDialogs";
import { KEY_TONICS } from "../theory/scales";
import { parseProject, serializeProject } from "../persistence/projectFile";
import { ProjectStore } from "./project.svelte";
import { sameChordAll } from "./progression";

function mulberry(seed: number): () => number {
  let t = seed >>> 0;
  return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), t | 1); r ^= r + Math.imul(r ^ (r >>> 7), r | 61); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}
it("Store-Fuzz: Bass, Festgenageltes, keine Mischzustände, Klang übersteht Speichern/Laden", () => {
  const RUNS = 200;
  const rand = mulberry(2026);
  const R = (n: number) => Math.floor(rand() * n);
  const pick = <T,>(a: readonly T[]) => a[R(a.length)];
  const fails: Record<string, string[]> = {};
  const fail = (k: string, s: string) => { (fails[k] ??= []).length < 3 && fails[k].push(s); };
  let steps = 0;
  for (let run = 0; run < RUNS; run++) {
    const key: Key = { tonic: pick(KEY_TONICS), scale: pick(["major", "minor"] as const) };
    const pal = buildPalette(key, rand() < 0.5).flatMap((r) => r.entries.map((e) => e.chord));
    const chord = (): Chord => {
      let c: Chord = { ...pick(pal), voicing: pick(VOICINGS) };
      if (R(5) === 0) c = { ...c, inversion: R(4) };
      if (R(8) === 0) c = { ...c, extensions: [pick(["9", "13", "11", "b9"] as const)] };
      return c;
    };
    const p = new ProjectStore();
    p.voiceLeading = pick(["classical", "jazzPop", "off"] as const);
    p.autoRevoice = rand() < 0.5;
    const n0 = 3 + R(6);
    const init = Array.from({ length: n0 }, chord);
    p.insertMany(init, init.map(() => 2 + R(3)), "append");
    const log: string[] = [];
    for (let s = 0; s < 30; s++) {
      steps++;
      const before = new Map(p.items.map((it) => [it.id, JSON.parse(JSON.stringify(it.chord)) as Chord]));
      const targets = new Set<string>();
      // Bass-Vorschlag übernommen: die freien Nachbarn gehen mit – Bass und Festgenageltes prüfen wie sonst
      const carried = new Set<string>();
      let skipBass = false;
      let skipAll = false;
      const len = p.items.length;
      const id = len ? pick(p.items).id : null;
      const op = R(18);
      log.push(String(op));
      switch (op) {
        case 0: p.append(chord()); break;
        case 1: p.insertAt(R(len + 1), chord()); break;
        case 2: { const cs = Array.from({ length: 1 + R(3) }, chord); p.insertMany(cs, cs.map(() => 2), pick(["append", "afterSelection"] as const)); break; }
        case 3: if (len > 1) { const f = R(len); const t = Math.min(len - 1, f + R(2)); for (let k = f; k <= t; k++) targets.add(p.items[k].id); const cs = [chord()]; p.replaceRange(f, t, cs, [2]); } break;
        case 4: if (id) p.move(id, R(len + 1)); break;
        case 5: if (id && len > 2) { targets.add(id); p.remove(id); } break;
        case 6: if (id) { targets.add(id); p.setInversion(id, R(4)); } break;
        case 7: if (id) { targets.add(id); p.setOctave(id, 2 + R(5)); } break;
        case 8: if (id && p.leadStyle) { targets.add(id); const c = p.items.find((x) => x.id === id)!.chord!; p.setTop(id, pick(topChoices(c, p.leadStyle))); } break;
        case 9: if (id) { targets.add(id); p.unpin(id); } break;
        case 10: if (id) { p.select(id); targets.add(id); const c = JSON.parse(JSON.stringify(p.selected!.chord)) as Chord; p.setCurrent({ ...c, ...pick([{ voicing: pick(VOICINGS) }, { extensions: [] }, { octave: 2 + R(5) }, { inversion: R(4) }, qualityPatch(c, pick(["maj", "m", "7", "maj7", "m7", "sus4"] as const), true)]) }); p.select(null); } break;
        case 11: p.setVoiceLeading(pick(["classical", "jazzPop", "off"] as const)); break;
        case 12: p.setAutoRevoice(rand() < 0.5); break;
        case 13: p.revoice(); break;
        case 14: { const sg = p.bassSuggestions; if (sg.length) { const x = pick(sg); targets.add(p.items[x.index].id); if (R(2)) { carried.add(p.items[x.index - 1].id).add(p.items[x.index + 1].id); p.acceptBassSuggestion(x.index); } else p.rejectBassSuggestion(x.index); } break; }
        case 15: if (id) { p.select(id); p.transposeSelection(R(11) - 5); targets.add(id); skipBass = true; skipAll = true; p.select(null); } break;
        case 16: p.undo(); skipAll = true; break;
        case 17: p.redo(); skipAll = true; break;
      }
      const ctx = () => `run ${run} ops ${log.join(",")} style ${p.voiceLeading} auto ${p.autoRevoice}`;
      for (const it of p.items) {
        const c = it.chord!;
        if (!c.split) fail("kein split (Mischzustand)", ctx());
        if (!c.customNotes?.length) {
          const { bass, upper } = splitVoices(c);
          if (bass > upper[0]) fail("Bass über Oberstimme", ctx() + ` ${JSON.stringify(c)}`);
        }
        const b = before.get(it.id);
        if (!b || skipAll || targets.has(it.id)) continue;
        if (!skipBass && bassPc(b) !== bassPc(c)) fail("Bass geändert ohne Nutzerwahl", ctx() + ` ${JSON.stringify(b)} → ${JSON.stringify(c)}`);
        if (b.pinned && !sameChordAll(b, c)) fail("Festgenagelter Akkord verändert", ctx() + ` ${JSON.stringify(b)} → ${JSON.stringify(c)}`);
        if (!p.autoRevoice && op !== 13 && op !== 11 && op !== 12 && !carried.has(it.id) && !sameChordAll(b, c)) fail("Nachbar ohne Nachführen verändert", ctx() + ` op ${op} ${JSON.stringify(b)} → ${JSON.stringify(c)}`);
      }
      // Klang übersteht Speichern/Laden
      const r = parseProject(serializeProject(p.toData()));
      if (!r.ok) { fail("Datei ungültig", ctx() + JSON.stringify(r.error)); continue; }
      const q = new ProjectStore(r.data);
      p.items.forEach((it, k) => {
        if (voiceChord(it.chord!).join() !== voiceChord(q.items[k].chord!).join()) fail("Klang nach Speichern/Laden anders", ctx() + ` ${JSON.stringify(it.chord!)} → ${JSON.stringify(q.items[k].chord!)}`);
      });
    }
  }
  expect(steps).toBe(RUNS * 30);
  expect(fails).toEqual({});
}, 600000);
