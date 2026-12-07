import { chordSymbol } from "../../theory/chords";
import type { ModulationReason } from "../../theory/modulate";
import type { Fmt } from "../fmt";
import { keyText } from "./key";

const sym = chordSymbol;

/** Text zum Grund einer Modulations-Route; Tonarten wie `keyText` („G Dur“ / „G major“). */
export function modulationText(f: Fmt, r: ModulationReason): string {
  switch (r.kind) {
    case "pivot":
      return f.t("modulate.reasons.pivot", {
        pivot: sym(r.pivot), inFrom: r.inFrom, fromKey: keyText(f, r.fromKey), inTo: r.inTo, toKey: keyText(f, r.toKey),
      });
    case "dominant":
      return f.t("modulate.reasons.dominant", { chord: sym(r.chord), key: keyText(f, r.toKey) });
    case "iiV":
      return f.t("modulate.reasons.iiV", { ii: sym(r.ii), v: sym(r.v), key: keyText(f, r.toKey) });
    case "leadingToneChord":
    case "tritoneSub":
      return f.t(`modulate.reasons.${r.kind}`, { approach: sym(r.approach), tonic: sym(r.tonic) });
    case "direct":
      return f.t("modulate.reasons.direct", { key: keyText(f, r.toKey) });
  }
}
