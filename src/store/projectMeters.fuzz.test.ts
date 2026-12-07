import { describe, expect, it } from "vitest";
import { Random } from "../generator/random";
import { METERS, barBeats, barShares, groupingsFor, metersEqual, normalizeMeter, type Meter } from "../meter";
import { TEMPLATES } from "../library/templates";
import { parseProject, serializeProject } from "../persistence/projectFile";
import { makeChord, normalizeKey, type Key } from "../theory";
import { ProjectStore } from "./project.svelte";
import { barMap, itemMeters, normalizeChanges } from "./progression";

// Store-Fuzz mit Takt- und Tonartwechseln: zufällige Aktionen, je höchstens ein Verlaufsschritt, bereinigte Stände,
// Takt-Abbildung, Undo/Redo und Projektdatei konsistent.
const RAW: Meter[] = [...METERS, ...METERS.flatMap((m) => groupingsFor(m).map((groups) => ({ ...m, groups }))), { num: 6, den: 8, groups: [2, 2, 2] }];
const KEYS: Key[] = ["C", "G", "D#", "Bb"].map((t) => ({ tonic: t, scale: "major" }));
const RUNS = 200;
const STEPS = 40;

const state = (p: ProjectStore) => JSON.stringify({ key: p.key, meter: p.meter, items: p.items });

describe("Fuzz: Store mit Taktartwechseln", () => {
  it("zufällige Aktionen: ≤ 1 Verlaufsschritt, bereinigt, barMap konsistent, Undo/Redo, Datei", () => {
    const r = new Random(6262);
    const rnd = (n: number) => Math.floor(r.next() * n);
    const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
    const fails: string[] = [];
    for (let run = 0; run < RUNS; run++) {
      const p = new ProjectStore();
      p.voiceLeading = "off";
      const states = [state(p)];
      /**
       * Seit der letzten bereinigenden Aktion nur Längen geändert: `resize` räumt nicht auf (sonst ginge ein
       * „Taktanfang hier“ beim Ziehen über einen Taktanfang verloren) – ein Wechsel auf die geltende Taktart darf dann
       * auf einem Taktanfang stehen, das Taktraster gleicht dem bereinigten.
       */
      let lengthOnly = false;
      for (let step = 0; step < STEPS; step++) {
        const revision = p.historyRevision;
        const before = state(p);
        const n = p.items.length;
        const id = n ? p.items[rnd(n)].id : null;
        let name = "";
        let expectBeats: number | null = null;
        switch (rnd(10)) {
          case 0:
          case 1:
            name = "anhängen";
            expectBeats = barBeats(p.meterAtIndex(n - 1));
            p.append(makeChord(pick(["C", "F", "G", "A"]), "maj"));
            break;
          case 2:
            if (id) {
              name = "Taktart ab hier";
              p.setMeterChange(id, pick(RAW));
            }
            break;
          case 3:
            if (id) {
              name = "Taktartwechsel entfernen";
              p.removeMeterChange(id);
            }
            break;
          case 4:
            name = "Taktartwahl";
            if (id) p.select(id);
            p.setSectionMeter(pick(RAW));
            break;
          case 5:
            if (id) {
              name = "verschieben";
              p.move(id, rnd(n + 1));
            }
            break;
          case 6:
            if (id) {
              name = "löschen";
              p.select(id);
              p.extendSelection(p.items[rnd(n)].id);
              p.removeRange();
            }
            break;
          case 7:
            if (id) {
              name = "Tonart ab hier";
              p.setKeyChange(id, pick(KEYS), "reinterpret");
            }
            break;
          case 8:
            if (id) {
              name = "Länge";
              p.resize(id, (1 + rnd(16)) / 2, true);
            }
            break;
          case 9:
            if (id) {
              name = "nach Bezug einfügen";
              p.select(id);
              const idx = p.items.findIndex((i) => i.id === id);
              expectBeats = barBeats(p.meterAtIndex(idx));
              p.insertAfterReference(makeChord("D", "m"));
            }
            break;
        }
        const after = state(p);
        const d = p.historyRevision - revision;
        const at = `Lauf ${run} Schritt ${step} ${name}`;
        if (d > 1) fails.push(`${at}: ${d} Schritte`);
        if (d === 1 && after === before) fails.push(`${at}: Schritt ohne Änderung`);
        if (d === 0 && after !== before) fails.push(`${at}: Änderung ohne Schritt`);
        if (d === 1) states.push(after);
        if (expectBeats !== null && d === 1) {
          const sel = p.selected;
          if (sel && sel.beats !== expectBeats) fails.push(`${at}: Standardlänge ${sel.beats} statt ${expectBeats}`);
        }
        if (p.items[0]?.meter) fails.push(`${at}: Wechsel am ersten Akkord`);
        if (JSON.stringify(normalizeMeter(p.meter)) !== JSON.stringify(p.meter)) fails.push(`${at}: Anfangstaktart nicht normalisiert`);
        if (name === "Länge") lengthOnly = true;
        else if (d === 1) lengthOnly = false;
        const clean = normalizeChanges(p.items, p.key, p.meter);
        if (JSON.stringify(barMap(clean.items, clean.startMeter)) !== JSON.stringify(p.barMap)) fails.push(`${at}: Taktraster ≠ bereinigt`);
        let cur = p.meter;
        let t = 0;
        let section = 0;
        for (const it of p.items) {
          // gleiche Taktart nur als „Taktanfang hier“ (ohne den Wechsel läge der Akkord mitten im Takt)
          const redundant = it.meter && metersEqual(it.meter, cur) && (t - section) % barBeats(cur) === 0;
          if (redundant && !lengthOnly) fails.push(`${at}: redundanter Wechsel`);
          if (it.meter) {
            cur = it.meter;
            section = t;
          }
          t += it.beats;
        }
        if (JSON.stringify(p.barMap) !== JSON.stringify(barMap(p.items, p.meter))) fails.push(`${at}: barMap veraltet`);
      }
      const final = state(p);
      for (let i = states.length - 1; i > 0; i--) {
        p.undo();
        if (state(p) !== states[i - 1]) {
          fails.push(`Lauf ${run}: Rückgängig ${i} weicht ab`);
          break;
        }
      }
      for (let i = 1; i < states.length; i++) {
        p.redo();
        if (state(p) !== states[i]) {
          fails.push(`Lauf ${run}: Wiederholen ${i} weicht ab`);
          break;
        }
      }
      if (state(p) !== final) fails.push(`Lauf ${run}: Endstand nach Wiederholen`);
      const parsed = parseProject(serializeProject(p.toData()));
      if (!parsed.ok) fails.push(`Lauf ${run}: Datei ${JSON.stringify(parsed.error)}`);
      else {
        const q = new ProjectStore(parsed.data);
        if (serializeProject(q.toData()) !== serializeProject(p.toData())) fails.push(`Lauf ${run}: Datei hin und zurück weicht ab`);
        const a = itemMeters(q.items, q.meter);
        const b = itemMeters(p.items, p.meter);
        a.forEach((m, i) => {
          if (!metersEqual(m, b[i])) fails.push(`Lauf ${run}: Datei Taktart @${i}`);
        });
        if (JSON.stringify(q.key) !== JSON.stringify(normalizeKey(p.key))) fails.push(`Lauf ${run}: Datei Tonart`);
      }
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 120_000);

  it("Vorlagen einfügen (alle Modi, Bezug in beliebigem Abschnitt): Vorlagen-Taktanfänge bleiben Taktanfänge, Taktart = Vorschau, Rest unverändert", () => {
    const r = new Random(1606);
    const rnd = (n: number) => Math.floor(r.next() * n);
    const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
    const fails: string[] = [];
    for (let run = 0; run < 300; run++) {
      const p = new ProjectStore();
      p.voiceLeading = "off";
      p.setSectionMeter(pick(RAW));
      for (let i = 0, n = 1 + rnd(8); i < n; i++) {
        p.append(makeChord(pick(["C", "F", "G", "A"]), "maj"));
        if (rnd(3) === 0) p.setMeterChange(p.items.length - 1, pick(RAW));
        if (rnd(3) === 0) p.resize(p.items[p.items.length - 1].id, (1 + rnd(12)) / 2);
      }
      const sel = rnd(p.items.length);
      p.select(p.items[sel].id);
      const mode = pick(["append", "afterSelection", "replace"] as const);
      const meter = p.meterAtReference;
      const tplBeats = pick(TEMPLATES).steps.map((x) => x.beats);
      const beats = barShares(tplBeats, meter);
      const index = mode === "replace" ? 0 : mode === "afterSelection" ? sel + 1 : p.items.length;
      const restIds = mode === "replace" ? [] : p.items.slice(index).map((i) => i.id);
      const restMeters = restIds.map((_, k) => p.meterAtIndex(index + k));
      const restStarts = mode === "replace" ? new Map<string, boolean>() : startsBar(p);
      p.insertMany(tplBeats.map(() => makeChord("D", "m")), beats, mode, false, null, meter);
      const at = `Lauf ${run} ${mode} @${sel}`;
      const starts = new Set(p.barMap.map((b) => b.start));
      let t = p.items.slice(0, index).reduce((a, i) => a + i.beats, 0);
      let tplAt = 0;
      tplBeats.forEach((b, k) => {
        if (tplAt % 4 === 0 && !starts.has(t)) fails.push(`${at}: Vorlagen-Akkord ${k} nicht auf einem Taktanfang`);
        if (!metersEqual(p.meterAtIndex(index + k), meter)) fails.push(`${at}: Taktart @${k}`);
        tplAt += b;
        t += p.items[index + k].beats;
      });
      const now = startsBar(p);
      restIds.forEach((id, k) => {
        const i = p.items.findIndex((x) => x.id === id);
        if (!metersEqual(p.meterAtIndex(i), restMeters[k])) fails.push(`${at}: Taktart danach @${k}`);
        // ganze Takte eingefügt: die Akkorde dahinter behalten ihren Taktanfang-Status (ohne Wechsel dazwischen …)
        if (restStarts.get(id) && !now.get(id) && p.items[i].meter) fails.push(`${at}: Wechselakkord danach beginnt keinen Takt`);
      });
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 60_000);
});

/** Je Akkord-ID: beginnt der Akkord einen Takt? */
function startsBar(p: ProjectStore): Map<string, boolean> {
  const starts = new Set(p.barMap.map((b) => b.start));
  let t = 0;
  return new Map(
    p.items.map((it) => {
      const on = starts.has(t);
      t += it.beats;
      return [it.id, on];
    }),
  );
}
