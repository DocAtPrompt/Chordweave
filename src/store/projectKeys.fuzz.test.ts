import { describe, expect, it } from "vitest";
import { Random } from "../generator/random";
import { parseProject, serializeProject } from "../persistence/projectFile";
import { SCALES, buildPalette, keysEqual, normalizeKey, type Key } from "../theory";
import { ProjectStore } from "./project.svelte";
import { keyAt } from "./progression";

// Store-Fuzz mit Tonartwechseln: zufällige Aktionen, je höchstens ein Verlaufsschritt, bereinigte Stände, Undo/Redo und
// Projektdatei konsistent.
const TONICS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
const RAW: Key[] = SCALES.flatMap((s) => TONICS.map((t) => ({ tonic: t, scale: s.id })));
const RUNS = 300;
const STEPS = 40;

const state = (p: ProjectStore) => JSON.stringify({ key: p.key, items: p.items });

describe("Fuzz: Store mit Tonartwechseln", () => {
  it("zufällige Aktionen: ≤ 1 Verlaufsschritt je Aktion, keiner ohne Änderung; bereinigt; Undo/Redo; Datei", () => {
    const r = new Random(4242);
    const rnd = (n: number) => Math.floor(r.next() * n);
    const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
    const palette = (p: ProjectStore) => buildPalette(p.keyAtReference, false).flatMap((row) => row.entries.map((e) => e.chord));
    const fails: string[] = [];
    for (let run = 0; run < RUNS; run++) {
      const p = new ProjectStore();
      p.voiceLeading = rnd(2) === 0 ? "jazzPop" : "off";
      const states = [state(p)];
      for (let step = 0; step < STEPS; step++) {
        const revision = p.historyRevision;
        const before = state(p);
        const n = p.items.length;
        const id = n ? p.items[rnd(n)].id : null;
        let name = "";
        switch (rnd(11)) {
          case 0:
          case 1:
            name = "anhängen";
            p.append(pick(palette(p)));
            break;
          case 2:
            if (id) {
              name = "Wechsel neu deuten";
              p.setKeyChange(id, pick(RAW), "reinterpret");
            }
            break;
          case 3:
            if (id) {
              name = "Wechsel transponieren";
              p.setKeyChange(id, pick(RAW), "transpose");
            }
            break;
          case 4:
            if (id) {
              name = "Wechsel entfernen";
              p.removeKeyChange(id);
            }
            break;
          case 5:
            if (id) {
              name = "verschieben";
              p.move(id, rnd(n + 1));
            }
            break;
          case 6:
            if (id) {
              name = "Auswahl transponieren";
              p.select(id);
              p.extendSelection(p.items[rnd(n)].id);
              p.transposeSelection(rnd(23) - 11);
            }
            break;
          case 7:
            name = "Tonartwahl";
            if (id) p.select(id);
            p.setSectionKey(pick(RAW));
            break;
          case 8:
            if (id) {
              name = "löschen";
              p.select(id);
              p.removeRange();
            }
            break;
          case 9: {
            name = "Modulation";
            if (id) p.select(id);
            const pal = palette(p);
            p.insertRoute([pick(pal), pick(pal)], [4, 4], rnd(2) ? pick(RAW) : null);
            break;
          }
          case 10:
            if (id) {
              name = "Pattern zuweisen";
              p.select(id);
              if (rnd(3) === 0 && !p.patternsFull) p.giveSelectedOwnPattern();
              else p.assignPattern(id, pick([undefined, ...p.patterns.map((x) => x.id)]));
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
        if (p.items[0]?.key) fails.push(`${at}: Wechsel am ersten Akkord`);
        let cur = p.key;
        for (const it of p.items) {
          if (!it.key) continue;
          if (keysEqual(it.key, cur)) fails.push(`${at}: redundanter Wechsel`);
          cur = it.key;
        }
        if (JSON.stringify(normalizeKey(p.key)) !== JSON.stringify(p.key)) fails.push(`${at}: Anfangstonart nicht normalisiert`);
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
        // Gespeicherter Text gleich (Merker „ungesichert“ vergleicht ihn), unabhängig von der Feldreihenfolge im Store.
        if (serializeProject(q.toData()) !== serializeProject(p.toData())) fails.push(`Lauf ${run}: Datei hin und zurück weicht ab`);
        q.items.forEach((_, i) => {
          if (!keysEqual(keyAt(q.items, q.key, i), keyAt(p.items, p.key, i))) fails.push(`Lauf ${run}: Datei Tonart @${i}`);
        });
      }
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 120_000);
});
