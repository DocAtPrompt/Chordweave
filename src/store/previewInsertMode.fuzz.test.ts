// Vorschau = Ergebnis je Einfügeart: ▶ einer Vorlage bzw. Generator-Variante spielt das Element davor, die eingefügten
// Akkorde und das Element danach („Timeline ersetzen“: nur die neuen Akkorde) genau so, wie `insertMany` sie in der
// gewählten Art einfügt – Stimmführung (auch „automatisch nachführen“ unter der Melodie und die alte Darstellung),
// Längen, Taktart, Tonart- und Taktartwechsel und die Melodie dieser Stelle. Das Ergebnis wird unabhängig aus der Folge
// nach dem Einfügen ausgeschnitten.
import { expect, it } from "vitest";
import { METERS } from "../meter";
import { VOICINGS, buildPalette, voiceChord, type Chord, type Key } from "../theory";
import { KEY_TONICS } from "../theory/scales";
import { ProjectStore, type InsertMode } from "./project.svelte";
import { barMap, meterAt, sameChord, startBeats, type TimelineItem } from "./progression";
import { sectionBarIndices } from "../pattern/render";
import type { Meter } from "../meter";
import { distributeNotes, soundingMelody, type AbsNote } from "./melody";
import { previewSlice } from "./harmonize";

function mulberry(seed: number): () => number {
  let t = seed >>> 0;
  return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), t | 1); r ^= r + Math.imul(r ^ (r >>> 7), r | 61); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}
const notesOf = (items: TimelineItem[]) => soundingMelody(items).map((n) => `${n.start}/${n.beats}/${n.pitch}`).join(" ");
const sound = (c: Chord | null) => (c ? voiceChord(c).join(",") : "N.C.");
/**
 * Taktlage des Elements i: Abstand zum Taktanfang, Taktlänge bis höchstens zum Ende des gespielten Ausschnitts (Element
 * last; dahinter klingt nichts), Takt im Pattern-Abschnitt, Taktart.
 */
function barPos(items: TimelineItem[], meter: Meter, i: number, last: number): string {
  const starts = startBeats(items);
  const s = starts[i];
  const end = starts[last] + items[last].beats;
  const bars = barMap(items, meter);
  const sec = sectionBarIndices(bars);
  let b = 0;
  while (b + 1 < bars.length && bars[b + 1].start <= s + 1e-9) b++;
  const bar = bars[b];
  return `${s - bar.start}|${Math.min(bar.length, end - bar.start)}|${sec[b]}|${bar.meter.num}/${bar.meter.den}${bar.meter.groups ?? ""}`;
}

it("Vorschau = Ergebnis je Einfügeart (ans Ende, nach der Auswahl, N.C. füllen, Timeline ersetzen)", () => {
  const rand = mulberry(29);
  const R = (n: number) => Math.floor(rand() * n);
  const pick = <T,>(a: readonly T[]) => a[R(a.length)];
  const fails: string[] = [];
  const cnt: Record<string, number> = { offset: 0, append: 0, afterSelection: 0, fill: 0, replace: 0, auto: 0, legacy: 0, melody: 0 };
  for (let run = 0; run < 1500; run++) {
    const key: Key = { tonic: pick(KEY_TONICS), scale: pick(["major", "minor"] as const) };
    const pal = buildPalette(key, true).flatMap((r) => r.entries.map((e) => e.chord));
    const chord = (): Chord => ({ ...pick(pal), voicing: pick(VOICINGS) });
    const p = new ProjectStore();
    p.key = key;
    const legacy = rand() < 0.15;
    if (legacy) p.legacyVoicing = true;
    else {
      p.voiceLeading = pick(["classical", "jazzPop", "off"] as const);
      p.autoRevoice = rand() < 0.5;
    }
    p.meter = pick(METERS);
    const init = Array.from({ length: R(6) }, chord);
    if (init.length) p.insertMany(init, init.map(() => pick([2, 3, 4, 6])), "append");
    if (!legacy) for (let j = 0; j < R(3); j++) p.insertNc(R(p.items.length + 1), pick([2, 4, 6]));
    if (p.items.length > 2 && rand() < 0.4) p.setKeyChange(1 + R(p.items.length - 1), { tonic: pick(KEY_TONICS), scale: "major" }, "reinterpret");
    if (p.items.length > 2 && rand() < 0.3) p.setMeterChange(1 + R(p.items.length - 1), pick(METERS));
    if (!legacy && p.items.length && rand() < 0.7) {
      const total = p.items.reduce((s, i) => s + i.beats, 0);
      const notes: AbsNote[] = [];
      for (let t = 0; t < total - 1e-9;) {
        const len = Math.min(total - t, pick([0.5, 1, 2, 3, 4]));
        if (rand() < 0.6) notes.push({ start: t, beats: len, pitch: 55 + R(20), velocity: 90 });
        t += len;
      }
      p.items = distributeNotes(p.items, notes);
    }
    // Auswahl: keine, ein Element oder ein Bereich
    const sel = p.items.length ? R(3) : 0;
    if (sel >= 1) {
      const a = R(p.items.length);
      p.select(p.items[a].id);
      if (sel === 2) p.extendSelection(p.items[Math.min(p.items.length - 1, a + R(3))].id);
    } else p.select(null);
    const mode: InsertMode = pick(["append", "afterSelection", "replace"] as const);
    if (mode === "afterSelection" && !p.selectionRange) continue;
    const n = 1 + R(4);
    const cs = Array.from({ length: n }, chord);
    const bs = cs.map(() => pick([1, 2, 3, 4, 6]));
    const insKey = rand() < 0.5 ? key : { tonic: pick(KEY_TONICS), scale: "minor" as const };
    const insMeter = rand() < 0.5 ? null : pick(METERS);

    // unabhängig: Einfügestelle vor dem Einfügen
    const oldLen = p.items.length;
    const range = p.selectionRange;
    const fill = mode === "afterSelection" && range !== null && p.items[range.from].chord === null;
    const index = mode === "replace" ? 0 : mode === "append" ? oldLen : fill ? range!.from : range!.to + 1;

    const preview = p.insertPreview(cs, bs, mode, insKey, insMeter);
    const ok = p.insertMany(cs, bs, mode, undefined, insKey, insMeter);
    if (!ok) {
      if (preview) fails.push(`run ${run}: Vorschau ohne Einfügen`);
      continue;
    }
    if (!preview) { fails.push(`run ${run}: Einfügen ohne Vorschau`); continue; }
    cnt[fill ? "fill" : mode]++;
    if (p.autoRevoice) cnt.auto++;
    if (legacy) cnt.legacy++;
    if (p.melodyNoteCount) cnt.melody++;

    const after = p.items as TimelineItem[];
    const from = mode === "replace" ? 0 : Math.max(0, index - 1);
    const to = mode === "replace" ? n - 1 : Math.min(after.length - 1, index + n);
    const want = previewSlice(after, from, to);
    // Vorlauf: Elemente vor `start` klingen nicht und stellen nur die Taktlage her
    const start = preview.start ?? 0;
    const leadN = startBeats(preview.items).findIndex((s) => s >= start - 1e-9);
    if (preview.items.slice(0, leadN).some((it) => it.chord || it.melody?.length)) fails.push(`run ${run}: Vorlauf klingt`);
    const got = preview.items.slice(leadN);
    const tag = `run ${run} ${fill ? "fill" : mode}`;
    if (got.length !== want.length) { fails.push(`${tag}: ${got.length} statt ${want.length} Elemente`); continue; }
    got.forEach((g, k) => {
      if (!sameChord(g.chord, want[k].chord)) fails.push(`${tag} #${k}: ${sound(g.chord)} statt ${sound(want[k].chord)}`);
      if (g.beats !== want[k].beats) fails.push(`${tag} #${k}: Länge ${g.beats} statt ${want[k].beats}`);
      if (JSON.stringify(g.meter) !== JSON.stringify(want[k].meter)) fails.push(`${tag} #${k}: Taktartwechsel`);
      if ((g.patternId ?? null) !== (want[k].patternId ?? null)) fails.push(`${tag} #${k}: Pattern`);
    });
    if (notesOf(got) !== notesOf(want)) fails.push(`${tag}: Melodie ${notesOf(got)} statt ${notesOf(want)}`);
    if (JSON.stringify(meterAt(preview.items, preview.meter, leadN)) !== JSON.stringify(p.meterAtIndex(from))) fails.push(`${tag}: Taktart am Anfang`);
    // Taktlage jedes gespielten Elements wie nach dem Einfügen (Pattern-Schritte, Taktanfänge, Abschnitt)
    got.forEach((_, k) => {
      const g = barPos(preview.items, preview.meter, leadN + k, preview.items.length - 1);
      const w = barPos(after, p.meter, from + k, to);
      if (g !== w) fails.push(`${tag} #${k}: Taktlage ${g} statt ${w}`);
    });
    if (start) cnt.offset++;
    // die neuen Akkorde stehen in der Vorschau an der erwarteten Stelle
    const lead = mode === "replace" ? 0 : index - from;
    if (startBeats(got)[lead] === undefined) fails.push(`${tag}: neue Akkorde fehlen`);
  }
  expect(fails.slice(0, 10)).toEqual([]);
  expect(Math.min(cnt.append, cnt.afterSelection, cnt.fill, cnt.replace)).toBeGreaterThan(60);
  expect(Math.min(cnt.auto, cnt.legacy, cnt.melody, cnt.offset)).toBeGreaterThan(60);
}, 120_000);
