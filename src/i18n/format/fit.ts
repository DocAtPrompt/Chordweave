import type { FitReason } from "../../input/fit";
import { pretty } from "../../theory/notes";
import type { Fmt } from "../fmt";

const prettyExt = (e: string) => e.replace("b", "♭").replace("#", "♯");

/** Text zur Ampel-Begründung. Optionen sind sprachneutral („+maj7 +9“). */
export function fitText(f: Fmt, r: FitReason): string {
  switch (r.kind) {
    case "same":
    case "core":
    case "chordTones":
      return f.t(`fit.${r.kind}`);
    case "substitute":
      return f.t("fit.substitute", { played: r.played, running: r.running, func: f.t(`functions.${r.func}`) });
    case "options":
      return [...(r.seventh ? [r.seventh] : []), ...r.options].map((e) => `+${prettyExt(e)}`).join(" ");
    case "clash":
      return f.t("fit.clash", { count: r.notes.length, notes: r.notes.map(pretty).join(", ") });
  }
}
