import type { Reason } from "../../theory/suggest";
import { dynKey, type Fmt } from "../fmt";

/** Text zu einer Begründung eines Vorschlags. */
export function reasonText(f: Fmt, r: Reason): string {
  switch (r.kind) {
    case "dominantResolution":
      return r.leadingTone
        ? f.t("reasons.dominantResolutionLeading", { target: r.target, from: r.leadingTone.from, to: r.leadingTone.to })
        : f.t("reasons.dominantResolution", { target: r.target });
    case "dominantChain":
    case "tritoneSubResolution":
    case "passingDimResolution":
    case "secondaryDominant":
    case "enterPassingDim":
      return f.t(`reasons.${r.kind}`, { target: r.target });
    case "commonTones":
      return f.t("reasons.commonTones", { count: r.count });
    case "borrowed":
      return f.t("reasons.borrowed", { source: f.t(dynKey(`scalesInline.${r.source}`)) });
    case "contextCadence":
      return f.t("reasons.contextCadence", { pattern: f.t(`reasons.cadences.${r.pattern}`) });
    case "start":
      return f.t("reasons.start", { func: f.t(`functions.inline.${r.func}`) });
    default:
      return f.t(`reasons.${r.kind}`);
  }
}
