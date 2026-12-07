import { describe, expect, it } from "vitest";
import { Random } from "../generator/random";
import { METERS, groupingsFor, type Meter } from "../meter";
import { presetCopy } from "../pattern/presets";
import { normalizeChanges, insertItems, type TimelineItem } from "../store/progression";
import { VOICE_LEADINGS, withoutLeadFields } from "../store/leading";
import { VOICINGS, leadSequence, makeChord, normalizeKey, rotationCount, voiceChord, type Chord, type Key } from "../theory";
import { PROJECT_VERSION, parseProject, serializeProject, type ProjectData } from "./projectFile";

// Fuzz: Projektdatei hin und zurück mit Takt- und Tonartwechseln und den Feldern der Stimmführung (gültig von der
// Engine bzw. zufällig, auch ungültig), alte Darstellung; v1/v2/v3 → v4.
const RUNS = 500;
const KEYS: Key[] = ["C", "G", "Eb", "F#", "A"].flatMap((t) => [normalizeKey({ tonic: t, scale: "major" }), normalizeKey({ tonic: t, scale: "minor" })]);
const RAW: Meter[] = [...METERS, ...METERS.flatMap((m) => groupingsFor(m).map((groups) => ({ ...m, groups }))), { num: 7, den: 8, groups: [1, 6] }];
const LEAD = ["rotation", "upper", "bassOctave", "top", "pinned"] as const;

function randomProject(seed: number): ProjectData {
  const r = new Random(seed);
  const rnd = (n: number) => Math.floor(r.next() * n);
  const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
  const len = rnd(12);
  const legacy = rnd(3) === 0;
  const style = pick(["classical", "jazzPop"] as const);
  let chords: Chord[] = Array.from({ length: len }, () =>
    makeChord(pick(["C", "D", "E", "F", "G", "A", "Bb"]), pick(["maj", "m", "7", "maj7", "m7b5"] as const), {
      voicing: pick(VOICINGS),
      inversion: rnd(3),
      octave: 2 + rnd(4),
      ...(rnd(5) === 0 ? { extensions: ["9" as const] } : {}),
      ...(rnd(8) === 0 ? { bass: "F#" } : {}),
    }),
  );
  if (!legacy) {
    // Von der Engine geführt (gültige Felder), dann teils Spitzenton/Festnageln bzw. ungültige Feinheiten.
    chords = leadSequence(chords.map((c) => ({ ...c, split: true as const })), style).map((c) => {
      let out: Chord = c;
      if (rnd(4) === 0) out = { ...out, pinned: true };
      if (rnd(5) === 0) out = { ...out, top: 0 };
      if (rnd(10) === 0) out = { ...out, rotation: 9 };
      if (rnd(10) === 0) out = { ...out, upper: [0, 0, 0] };
      if (rnd(10) === 0) out = { ...out, top: 1 };
      return out;
    });
  }
  const items: TimelineItem[] = insertItems([], 0, chords, chords.map(() => (1 + rnd(128)) / 2)).map((it) => {
    let next: TimelineItem = it;
    if (rnd(3) === 0) next = { ...next, meter: pick(RAW) };
    if (rnd(4) === 0) next = { ...next, key: pick(KEYS) };
    return next;
  });
  const hold = presetCopy("hold");
  const rejected = Array.from({ length: rnd(3) }, (_, i) => `k${seed}-${i}`);
  return {
    version: PROJECT_VERSION,
    name: `P${seed}`,
    key: pick(KEYS),
    sevenths: true,
    bpm: 96,
    meter: pick(RAW),
    loop: { enabled: true, start: rnd(20) / 2, end: rnd(80) / 2 },
    voiceLeading: pick(VOICE_LEADINGS),
    autoRevoice: rnd(2) === 0,
    ...(legacy ? { legacyVoicing: true as const } : {}),
    items,
    patterns: [hold],
    defaultPatternId: hold.id,
    soundId: "keys",
    melodySoundId: "lead", melodyVolume: 0.5, melodyMuted: false, chordsMuted: false, melodyAsTop: false,
    seed,
    ...(rejected.length ? { rejectedBass: rejected } : {}),
  };
}

/**
 * Ungültige Feinheiten, die das Lesen still entfernt bzw. begrenzt (s. Generator oben): eine zu große Anordnung wird
 * wie in `voiceChord` auf die letzte begrenzt (gleicher Klang).
 */
function invalidDropped(c: Chord): Chord {
  const out = { ...c };
  if (out.rotation === 9) {
    const max = rotationCount(out) - 1;
    if (max > 0) out.rotation = max;
    else delete out.rotation;
  }
  if (out.upper && out.upper.join() === "0,0,0") delete out.upper;
  if (out.top === 1) delete out.top;
  return out;
}

describe("Fuzz: Projektdatei v5", () => {
  it("hin und zurück: bereinigt gelesen, Felder der Stimmführung erhalten (ungültige entfallen), danach textgleich stabil", () => {
    const fails: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const data = randomProject(n);
      const r = parseProject(serializeProject(data));
      if (!r.ok) {
        fails.push(`${n}: ${JSON.stringify(r.error)}`);
        continue;
      }
      const clean = normalizeChanges(data.items, data.key, data.meter);
      const expected = clean.items.map((i) => ({ ...i, chord: invalidDropped(i.chord!) }));
      const order = (items: TimelineItem[]) => JSON.parse(serializeProject({ ...data, items })).items;
      if (JSON.stringify(order(r.data.items)) !== JSON.stringify(order(expected))) fails.push(`${n}: Akkorde`);
      const legacy = !!data.legacyVoicing;
      if (r.data.items.some((i) => !!i.chord!.split === legacy)) fails.push(`${n}: Darstellung gemischt`);
      if (!r.data.items.every((i, k) => {
        const e = expected[k].chord;
        return LEAD.every((f) => JSON.stringify(i.chord![f]) === JSON.stringify(e[f]));
      })) fails.push(`${n}: Felder der Stimmführung`);
      // Klang übersteht Speichern/Laden: Lesen und voiceChord behandeln Feinheiten gleich
      if (!r.data.items.every((i, k) => legacy || voiceChord(i.chord!).join() === voiceChord({ ...clean.items[k].chord!, split: true }).join())) {
        fails.push(`${n}: Klang`);
      }
      if (r.data.voiceLeading !== data.voiceLeading || r.data.autoRevoice !== data.autoRevoice) fails.push(`${n}: Stil`);
      if (!!r.data.legacyVoicing !== legacy) fails.push(`${n}: Kennzeichen`);
      if (JSON.stringify(r.data.rejectedBass) !== JSON.stringify(data.rejectedBass)) fails.push(`${n}: Ablehnungen`);
      if (JSON.stringify(r.data.meter) !== JSON.stringify(clean.startMeter)) fails.push(`${n}: Anfangstaktart`);
      const again = parseProject(serializeProject(r.data));
      if (!again.ok || serializeProject(again.data) !== serializeProject(r.data)) fails.push(`${n}: nicht stabil`);
      if (!again.ok || JSON.stringify(again.data) !== JSON.stringify(r.data)) fails.push(`${n}: Daten nicht stabil`);
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 30_000);

  it("v1/v2/v3 → v5: alte Darstellung, Stil aus autoVoiceLead, 4/4 bei v1/v2, danach stabil", () => {
    const fails: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const v = (1 + (n % 3)) as 1 | 2 | 3;
      const data = randomProject(n);
      const auto = n % 4 !== 0;
      const { meter, voiceLeading: _v, autoRevoice: _a, legacyVoicing: _l, rejectedBass: _r, ...rest } = JSON.parse(serializeProject(data));
      const old = { ...rest, version: v, autoVoiceLead: auto, ...(v === 3 ? { meter } : { beatsPerBar: 4 }) };
      const r = parseProject(JSON.stringify(old));
      if (!r.ok) {
        fails.push(`${n}: ${JSON.stringify(r.error)}`);
        continue;
      }
      if (v < 3 && JSON.stringify(r.data.meter) !== JSON.stringify({ num: 4, den: 4 })) fails.push(`${n}: Anfangstaktart`);
      if (v < 3 && r.data.items.some((i) => "meter" in i)) fails.push(`${n}: Taktartwechsel aus v${v}`);
      if (v === 1 && r.data.items.some((i) => "key" in i)) fails.push(`${n}: Tonartwechsel aus v1`);
      if (!r.data.legacyVoicing || r.data.voiceLeading !== (auto ? "jazzPop" : "off") || r.data.autoRevoice) fails.push(`${n}: Stimmführung`);
      if (r.data.items.some((i) => withoutLeadFields(i.chord!) !== i.chord!)) fails.push(`${n}: Felder der Stimmführung aus v${v}`);
      if ("rejectedBass" in r.data) fails.push(`${n}: Ablehnungen aus v${v}`);
      const again = parseProject(serializeProject(r.data));
      if (!again.ok || JSON.stringify(again.data) !== JSON.stringify(r.data)) fails.push(`${n}: nicht stabil`);
      if (JSON.parse(serializeProject(r.data)).version !== 5) fails.push(`${n}: Version`);
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 30_000);
});
