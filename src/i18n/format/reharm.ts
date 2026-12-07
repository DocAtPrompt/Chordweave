import { chordSymbol } from "../../theory/chords";
import { pretty } from "../../theory/notes";
import type { ReharmReason, ReharmVariant } from "../../theory/reharm";
import type { Fmt } from "../fmt";

const sym = chordSymbol;

/** Text zu einem Grund einer Reharmonisierung. */
export function reharmReasonText(f: Fmt, r: ReharmReason): string {
  switch (r.kind) {
    case "tritoneSub":
      return f.t("reharm.reasons.tritoneSub", { sub: sym(r.sub), original: sym(r.original), seventh: pretty(r.seventh), third: pretty(r.third) });
    case "completeCadence":
      return f.t("reharm.reasons.completeCadence", { added: sym(r.added), target: sym(r.target) });
    case "iiV":
      return f.t("reharm.reasons.iiV", { ii: sym(r.ii), v: sym(r.v), target: sym(r.target) });
    case "borrowed":
      return f.t("reharm.reasons.borrowed", {
        chord: sym(r.chord), original: sym(r.original), tonic: pretty(r.tonic), mode: f.t(`keyMode.${r.mode}`),
      });
    case "chromaticApproach":
      return f.t("reharm.reasons.chromaticApproach", { approach: sym(r.approach), target: sym(r.target) });
    case "coltrane":
      return f.t("reharm.reasons.coltrane", { tonic: pretty(r.tonic), flatSix: pretty(r.flatSix), three: pretty(r.three) });
  }
}

/** Alle Gründe einer Variante, mit „; “ verbunden. */
export function reharmText(f: Fmt, v: Pick<ReharmVariant, "reasons">): string {
  return v.reasons.map((r) => reharmReasonText(f, r)).join("; ");
}
