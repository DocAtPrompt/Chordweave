// Unabhängiger Satzprüfer: prüft den vierstimmigen Satz der Engine
// (Klassisch + Eng, Tonart wie im Store je Akkord) mit eigenen, einfachen Regeln – nicht mit `leadMetrics` –, damit
// Regressionen der Gewichte auffallen, die die Engine selbst nicht meldet.
import { expect, it } from "vitest";
import { type Chord } from "./chords";
import { diatonicChords } from "./diatonic";
import { leadMetrics, leadSequence } from "./leadEngine";
import { chroma, midiToName } from "./notes";
import { KEY_TONICS, type Key } from "./scales";
import { voiceChord } from "./voicing";

function mulberry(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const pc = (n: number) => ((n % 12) + 12) % 12;
const sg = Math.sign;
// gängige Dur-Übergänge (Stufen 0–6): I→IV,V,vi,ii,iii; ii→V,vii; iii→vi,IV; IV→V,I,ii; V→I,vi; vi→ii,IV; vii→I
const NEXT: number[][] = [[3, 4, 5, 1, 2], [4, 6], [5, 3], [4, 0, 1], [0, 5], [1, 3], [0]];

it("Satzprüfer: 600 funktionale Dur-Folgen, Klassisch + Eng, mit Tonart", () => {
  const rand = mulberry(99);
  const stats: Record<string, number> = {};
  const examples: Record<string, string[]> = {};
  const add = (k: string, s: string) => {
    stats[k] = (stats[k] ?? 0) + 1;
    if ((examples[k] ??= []).length < 3) examples[k].push(s);
  };
  let changes = 0;
  for (let n = 0; n < 600; n++) {
    const tonic = KEY_TONICS[Math.floor(rand() * KEY_TONICS.length)];
    const key: Key = { tonic, scale: "major" };
    const sevenths = rand() < 0.3;
    const dia = diatonicChords(key, sevenths);
    const tri = diatonicChords(key, false);
    let deg = 0;
    const degs = [0];
    const len = 4 + Math.floor(rand() * 8);
    for (let i = 1; i < len; i++) {
      const o = NEXT[deg];
      deg = o[Math.floor(rand() * o.length)];
      degs.push(deg);
    }
    if (degs[degs.length - 1] !== 0) degs.push(4, 0);
    // nur V darf Septakkord sein (klassisch üblich), sonst Dreiklänge
    const chords: Chord[] = degs.map((d) => ({ ...(d === 4 && sevenths ? dia[d] : tri[d]), voicing: "close" as const }));
    const keys = chords.map(() => key);
    const r = leadSequence(chords, "classical", { keys });
    const v = r.map(voiceChord);
    const lt = pc(chroma(tonic) + 11);
    const desc = () => `${degs.map((d) => d + 1).join("-")} in ${tonic}: ${v.map((x) => x.map(midiToName).join(" ")).join(" | ")}`;
    for (const e of leadMetrics(r, "classical", undefined, keys).violations) add(`engine:${e.kind} ${degs[e.index - 1] + 1}->${degs[e.index] + 1}`, desc());
    v.forEach((cur, i) => {
      if (cur.length !== 4) add("nicht vierstimmig", desc());
      if (cur[3] - cur[2] > 12 || cur[2] - cur[1] > 12) add("Abstand > Oktave", desc());
      if ((degs[i] === 4 || degs[i] === 6) && cur.filter((x) => pc(x) === lt).length > 1) add("Leitton verdoppelt", desc());
      if (i === 0) return;
      changes++;
      const prev = v[i - 1];
      if (prev.length !== cur.length) return;
      for (let a = 0; a < 4; a++) {
        for (let b = a + 1; b < 4; b++) {
          const i0 = pc(prev[b] - prev[a]);
          const i1 = pc(cur[b] - cur[a]);
          const ma = cur[a] - prev[a];
          const mb = cur[b] - prev[b];
          if ((i0 === 0 || i0 === 7) && i0 === i1 && ma !== 0 && mb !== 0) {
            add(sg(ma) === sg(mb) ? "offene Parallele" : "Gegenbewegungsparallele", `${desc()} @${i} ${a}${b}`);
          }
        }
      }
      const ds = cur[3] - prev[3];
      const db = cur[0] - prev[0];
      const after = pc(cur[3] - cur[0]);
      if (ds && sg(ds) === sg(db) && Math.abs(ds) > 2 && (after === 0 || after === 7) && pc(prev[3] - prev[0]) !== after) {
        add("verdeckte Parallele Außenstimmen", `${desc()} @${i}`);
      }
      for (let a = 0; a < 3; a++) if (cur[a] > prev[a + 1] || cur[a + 1] < prev[a]) add("Überschneidung", `${desc()} @${i}`);
      if ((degs[i - 1] === 4 || degs[i - 1] === 6) && degs[i] === 0 && pc(prev[3]) === lt && cur[3] - prev[3] !== 1) {
        add("Leitton im Sopran unaufgelöst (V–I)", `${desc()} @${i}`);
      }
      if (degs[i - 1] === 4 && sevenths && degs[i] === 0) {
        const sev = pc(chroma(tonic) + 5);
        for (let a = 1; a < 4; a++) if (pc(prev[a]) === sev && !(cur[a] - prev[a] === -1 || cur[a] - prev[a] === -2)) add("Septime V7–I unaufgelöst", `${desc()} @${i}`);
      }
    });
  }
  const msg = Object.keys(stats).sort().map((k) => `${k}: ${stats[k]}\n   ${examples[k].join("\n   ")}`).join("\n");
  const count = (k: string) => stats[k] ?? 0;
  expect(changes, msg).toBe(4843);
  for (const k of ["nicht vierstimmig", "Abstand > Oktave", "Leitton verdoppelt", "offene Parallele", "verdeckte Parallele Außenstimmen", "Leitton im Sopran unaufgelöst (V–I)"]) {
    expect(count(k), `${k}\n${msg}`).toBe(0);
  }
  expect(count("Gegenbewegungsparallele"), msg).toBeLessThanOrEqual(3);
  expect(count("Überschneidung"), msg).toBeLessThanOrEqual(3);
  expect(count("Septime V7–I unaufgelöst"), msg).toBeLessThanOrEqual(3);
  // Meldungen der Engine: I–ii ist keine Dominante, vii° in Grundstellung hat keine Quint-Regel;
  // übrig bleibt der Trugschluss mit dem Leitton in einer Mittelstimme (im engen Satz ohne Einklang nicht auflösbar).
  // Gemessen 64 ohne, 79 mit der Drift-Strafe `driftFar` (die Lage bleibt um die Mitte,
  // der Leitton fällt dafür öfter) von 4843 Wechseln. Grenze 95 (≈ 2 % der Wechsel): Luft für Gewichts-Feinschliff,
  // ein Rückfall auf 174 (gemessen mit höherem `topLeapFourPart`) fällt weiter auf.
  const engine = Object.keys(stats).filter((k) => k.startsWith("engine:"));
  expect(engine.filter((k) => k !== "engine:leadingTone 5->6" && count(k) > 2), msg).toEqual([]);
  expect(count("engine:leadingTone 5->6"), msg).toBeLessThanOrEqual(95);
  expect(count("engine:leadingTone 1->2"), msg).toBe(0);
}, 120000);
