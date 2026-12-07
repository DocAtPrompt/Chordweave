// Vorschau = Ergebnis mit N.C.: Vorlage auf N.C.-Plätzen, Reharmonisierung neben N.C. – die Vorschau führt wie das
// Übernehmen (Fixpunkt = Akkord nach dem N.C.).
import { expect, it } from "vitest";
import { VOICINGS, buildPalette, type Chord, type Key } from "../theory";
import { KEY_TONICS } from "../theory/scales";
import { ProjectStore } from "./project.svelte";
import { sameChord } from "./progression";
import { distributeNotes, type AbsNote } from "./melody";
import { rangePreview } from "../ui/rangePreview";

function mulberry(seed: number): () => number {
  let t = seed >>> 0;
  return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), t | 1); r ^= r + Math.imul(r ^ (r >>> 7), r | 61); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}

it("Vorschau = Ergebnis mit N.C. (Vorlage auf N.C., Reharmonisierung über N.C.)", () => {
  const rand = mulberry(5);
  const R = (n: number) => Math.floor(rand() * n);
  const pick = <T,>(a: readonly T[]) => a[R(a.length)];
  const fails: Record<string, string[]> = {};
  const fail = (k: string, s: string) => { (fails[k] ??= []).length < 4 && fails[k].push(s); };
  let n1 = 0, n2 = 0;
  for (let run = 0; run < 400; run++) {
    const key: Key = { tonic: pick(KEY_TONICS), scale: pick(["major", "minor"] as const) };
    const pal = buildPalette(key, true).flatMap((r) => r.entries.map((e) => e.chord));
    const chord = (): Chord => ({ ...pick(pal), voicing: pick(VOICINGS) });
    const p = new ProjectStore();
    p.key = key;
    p.voiceLeading = pick(["classical", "jazzPop", "off"] as const);
    p.autoRevoice = rand() < 0.4;
    const init = Array.from({ length: 3 + R(5) }, chord);
    p.insertMany(init, init.map(() => (2 + R(6)) / 2), "append");
    for (let j = 0; j < 1 + R(3); j++) p.insertNc(R(p.items.length + 1), 1 + R(6));
    const tag = `run ${run} style ${p.voiceLeading} auto ${p.autoRevoice} slots ${p.items.map((i) => (i.chord ? "C" : "N")).join("")}`;
    if (R(2)) {
      // Vorlage auf N.C.
      const ncs = p.items.map((it, i) => (it.chord ? -1 : i)).filter((i) => i >= 0);
      const at = pick(ncs);
      p.select(p.items[at].id);
      const cs = Array.from({ length: 1 + R(3) }, chord);
      const bs = cs.map(() => (1 + R(6)) / 2);
      const place = p.insertPlace("afterSelection", bs, null);
      const prev = p.voicedPreview(cs, undefined, 0, place, bs);
      if (!p.insertMany(cs, bs, "afterSelection")) continue;
      n1++;
      const got = p.items.slice(place.at, place.at + cs.length).map((i) => i.chord);
      if (!prev.every((c, k) => sameChord(c, got[k]))) fail("Vorlage auf N.C.: Vorschau ≠ Ergebnis", `${tag} at ${at}`);
    } else {
      // Reharmonisierung eines Bereichs (mit bzw. neben N.C.)
      const len = p.items.length;
      const from = R(len);
      const to = Math.min(len - 1, from + R(3));
      const cs: (Chord | null)[] = p.items.slice(from, to + 1).map((it) => (it.chord ? chord() : null));
      const bs = p.items.slice(from, to + 1).map((it) => it.beats);
      if (!cs.some((c) => c)) continue;
      const rp = rangePreview(JSON.parse(JSON.stringify(p.items)), p.meter, from, to, cs, bs);
      const prev = p.voicedPreview(rp.chords, null, rp.fixedTail, { at: from, remove: to - from + 1 }, rp.beats);
      if (!p.replaceRange(from, to, cs, bs)) continue;
      n2++;
      const lead = from > 0 ? 1 : 0;
      const got = p.items.slice(from, from + cs.length).map((i) => i.chord);
      const want = prev.slice(lead, lead + cs.length);
      if (!want.every((c, k) => sameChord(c, got[k]))) fail("Reharm über N.C.: Vorschau ≠ Ergebnis", `${tag} ${from}-${to}`);
    }
  }
  expect(n1).toBeGreaterThan(50);
  expect(n2).toBeGreaterThan(50);
  expect(fails).toEqual({});
}, 600_000);

it("Vorschau = Ergebnis mit Melodie und „automatisch nachführen“", () => {
  const rand = mulberry(17);
  const R = (n: number) => Math.floor(rand() * n);
  const pick = <T,>(a: readonly T[]) => a[R(a.length)];
  const fails: Record<string, string[]> = {};
  const fail = (k: string, s: string) => { (fails[k] ??= []).length < 4 && fails[k].push(s); };
  const count: Record<string, number> = {};
  const done = (k: string) => (count[k] = (count[k] ?? 0) + 1);
  for (let run = 0; run < 300; run++) {
    const key: Key = { tonic: pick(KEY_TONICS), scale: pick(["major", "minor"] as const) };
    const pal = buildPalette(key, true).flatMap((r) => r.entries.map((e) => e.chord));
    const chord = (): Chord => ({ ...pick(pal), voicing: pick(VOICINGS) });
    const p = new ProjectStore();
    p.key = key;
    p.voiceLeading = pick(["classical", "jazzPop"] as const);
    p.autoRevoice = rand() < 0.8;
    const init = Array.from({ length: 3 + R(5) }, chord);
    p.insertMany(init, init.map(() => (2 + R(6)) / 2), "append");
    for (let j = 0; j < 1 + R(3); j++) p.insertNc(R(p.items.length + 1), 1 + R(6));
    // Melodie über die ganze Folge (Viertel und Halbe, mittlere bis tiefe Lage – sie drückt die Akkorde nach unten)
    const total = p.items.reduce((s, i) => s + i.beats, 0);
    const notes: AbsNote[] = [];
    for (let t = 0; t < total - 1e-9;) {
      const len = Math.min(total - t, pick([1, 1, 2]));
      if (rand() < 0.85) notes.push({ start: t, beats: len, pitch: 55 + R(17), velocity: 90 });
      t += len;
    }
    p.items = distributeNotes(p.items, notes);
    const tag = `run ${run} ${p.voiceLeading} auto ${p.autoRevoice} ${p.items.map((i) => (i.chord ? "C" : "N")).join("")}`;
    const kind = R(4);
    if (kind === 0) {
      // Vorlage auf N.C.-Plätzen bzw. nach der Auswahl
      const at = R(p.items.length);
      p.select(p.items[at].id);
      const cs = Array.from({ length: 1 + R(3) }, chord);
      const bs = cs.map(() => (1 + R(6)) / 2);
      const place = p.insertPlace("afterSelection", bs, null);
      const prev = p.voicedPreview(cs, undefined, 0, place, bs);
      if (!p.insertMany(cs, bs, "afterSelection")) continue;
      done("Vorlage");
      const got = p.items.slice(place.at, place.at + cs.length).map((i) => i.chord);
      if (!prev.every((c, k) => sameChord(c, got[k]))) fail("Vorlage", tag);
    } else if (kind === 1) {
      // Reharmonisierung eines Bereichs
      const len = p.items.length;
      const from = R(len);
      const to = Math.min(len - 1, from + R(3));
      const cs: (Chord | null)[] = p.items.slice(from, to + 1).map((it) => (it.chord ? chord() : null));
      const bs = p.items.slice(from, to + 1).map((it) => it.beats);
      if (!cs.some((c) => c)) continue;
      const rp = rangePreview(JSON.parse(JSON.stringify(p.items)), p.meter, from, to, cs, bs);
      const prev = p.voicedPreview(rp.chords, null, rp.fixedTail, { at: from, remove: to - from + 1 }, rp.beats);
      if (!p.replaceRange(from, to, cs, bs)) continue;
      done("Reharmonisierung");
      const lead = from > 0 ? 1 : 0;
      const got = p.items.slice(from, from + cs.length).map((i) => i.chord);
      if (!prev.slice(lead, lead + cs.length).every((c, k) => sameChord(c, got[k]))) fail("Reharmonisierung", `${tag} ${from}-${to}`);
    } else if (kind === 2) {
      // Palette auf ein gewähltes N.C. (`fillNc`)
      const ncs = p.items.map((it, i) => (it.chord ? -1 : i)).filter((i) => i >= 0);
      const at = pick(ncs);
      const c = chord();
      const prev = p.voicedAt(c, at, true);
      if (!p.fillNc(p.items[at].id, c)) continue;
      done("N.C. füllen");
      if (!sameChord(prev, p.items[at].chord)) fail("N.C. füllen", `${tag} @${at}`);
    } else {
      // Inspektor-Entwurf anhängen
      const c = chord();
      p.draft = c;
      const prev = p.draftVoiced;
      if (!p.addDraft()) continue;
      done("Entwurf");
      if (!sameChord(prev, p.items.at(-1)!.chord)) fail("Entwurf", tag);
    }
  }
  for (const k of ["Vorlage", "Reharmonisierung", "N.C. füllen", "Entwurf"]) expect(count[k] ?? 0, k).toBeGreaterThan(40);
  expect(fails).toEqual({});
}, 600_000);
