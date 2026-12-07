// Vorschau = Ergebnis: eine kurze Vorlage bzw. Route auf einem längeren N.C. mit Melodie und „automatisch nachführen“ –
// das Übernehmen füllt den Rest mit N.C. (`fill`), die Vorschau muss ebenso rechnen; dazu der Inspektor-Entwurf nach
// einem Vorschlags-Bezug mitten in der Folge.
import { expect, it } from "vitest";
import { VOICINGS, buildPalette, voiceChord, type Chord, type Key } from "../theory";
import { KEY_TONICS } from "../theory/scales";
import { ProjectStore } from "./project.svelte";
import { sameChord } from "./progression";
import { distributeNotes, type AbsNote } from "./melody";

function mulberry(seed: number): () => number {
  let t = seed >>> 0;
  return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), t | 1); r ^= r + Math.imul(r ^ (r >>> 7), r | 61); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}
it("Vorschau = Ergebnis: kurze Vorlage/Route auf langem N.C. mit Melodie", () => {
  const rand = mulberry(3);
  const R = (n: number) => Math.floor(rand() * n);
  const pick = <T,>(a: readonly T[]) => a[R(a.length)];
  const fails: string[] = []; const cnt = { v: 0, r: 0, d: 0 };
  for (let run = 0; run < 3000; run++) {
    const key: Key = { tonic: pick(KEY_TONICS), scale: pick(["major", "minor"] as const) };
    const pal = buildPalette(key, true).flatMap((r) => r.entries.map((e) => e.chord));
    const chord = (): Chord => ({ ...pick(pal), voicing: pick(VOICINGS) });
    const p = new ProjectStore();
    p.key = key; p.voiceLeading = pick(["classical", "jazzPop"] as const); p.autoRevoice = true;
    const init = Array.from({ length: 3 + R(4) }, chord);
    p.insertMany(init, init.map(() => 4), "append");
    for (let j = 0; j < 1 + R(2); j++) p.insertNc(1 + R(p.items.length - 1), 4 + R(5));
    const total = p.items.reduce((s, i) => s + i.beats, 0);
    const notes: AbsNote[] = [];
    for (let t = 0; t < total - 1e-9;) {
      const len = Math.min(total - t, pick([1, 2, 3, 4, 6, 8]));
      if (rand() < 0.5) notes.push({ start: t, beats: len, pitch: 52 + R(20), velocity: 90 });
      t += len;
    }
    p.items = distributeNotes(p.items, notes);
    const ncs = p.items.map((it, i) => (it.chord ? -1 : i)).filter((i) => i >= 0);
    const at = pick(ncs);
    const cs = [chord()];
    const bs = [1 + R(2)];
    const kind = R(3);
    if (kind === 0) {
      p.select(p.items[at].id);
      const place = p.insertPlace("afterSelection", bs, null);
      const prev = p.voicedPreview(cs, undefined, 0, place, bs);
      if (!p.insertMany(cs, bs, "afterSelection")) continue;
      cnt.v++;
      const got = p.items.slice(place.at, place.at + cs.length).map((i) => i.chord);
      if (!prev.every((c, k) => sameChord(c, got[k]))) fails.push(`Vorlage run ${run}: ${prev.map((c) => c && voiceChord(c).join(","))} vs ${got.map((c) => c && voiceChord(c).join(","))}`);
    } else if (kind === 1) {
      p.select(p.items[at].id);
      const place = p.insertPlace("route", bs, null);
      // wie ModulatePanel: die Route-Vorschau spielt vorn den Bezugsakkord (from = null)
      const ref = p.items[p.reference.index];
      const lead = ref.chord ? [ref.chord] : [null];
      const prev = p.voicedPreview([...lead, ...cs], null, 0, place, [ref.beats, ...bs]);
      if (!p.insertRoute(cs, bs, null)) continue;
      cnt.r++;
      const got = p.items.slice(place.at, place.at + cs.length).map((i) => i.chord);
      const want = prev.slice(1);
      if (!want.every((c, k) => sameChord(c, got[k]))) fails.push(`Route run ${run}: ${want.map((c) => c && voiceChord(c).join(","))} vs ${got.map((c) => c && voiceChord(c).join(","))}`);
    } else {
      // Entwurf nach einem Vorschlag-Bezug mitten in der Folge
      const ch = p.items.map((it, i) => (it.chord ? i : -1)).filter((i) => i >= 0 && i < p.items.length - 1);
      if (!ch.length) continue;
      p.select(p.items[pick(ch)].id);
      p.showSuggestion(chord());
      const prev = p.draftVoiced;
      const idx = p.draftIndex;
      if (!p.addDraft()) continue;
      cnt.d++;
      if (!sameChord(prev, p.items[idx].chord)) fails.push(`Entwurf run ${run}`);
    }
  }
    expect(Math.min(cnt.v, cnt.r, cnt.d)).toBeGreaterThan(500);
  expect(fails).toEqual([]);
}, 120_000);
