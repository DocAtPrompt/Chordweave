import { chroma, corePcs, type Chord } from "../theory";

const subset = (a: number[], b: Set<number>) => a.every((p) => b.has(p));

/**
 * Indizes der Kandidaten, die den gespielten Akkord darstellen: gleicher Grundton und gleiche Qualität (alle
 * Treffer). Sonst genau ein Kandidat mit gleichem Grundton, dessen Kern (ohne Optionen) den gespielten Kern enthält
 * oder in ihm liegt – z. B. Cmaj7 für gespieltes C, Dm für gespieltes Dm7, aber nie C7 oder Cmaj7 für C6;
 * bevorzugt der erste, für den `preferred` gilt (leitereigen).
 */
export function playedMatches(candidates: Chord[], played: Chord | null, preferred: (i: number) => boolean = () => false): Set<number> {
  const out = new Set<number>();
  if (!played) return out;
  const root = chroma(played.root);
  candidates.forEach((c, i) => {
    if (chroma(c.root) === root && c.quality === played.quality) out.add(i);
  });
  if (out.size) return out;
  const core = corePcs(played);
  const coreSet = new Set(core);
  const hits: number[] = [];
  candidates.forEach((c, i) => {
    if (chroma(c.root) !== root) return;
    const cc = corePcs(c);
    if (subset(core, new Set(cc)) || subset(cc, coreSet)) hits.push(i);
  });
  const pick = hits.find(preferred) ?? hits[0];
  if (pick !== undefined) out.add(pick);
  return out;
}
