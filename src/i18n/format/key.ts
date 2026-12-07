import { pretty } from "../../theory/notes";
import type { Key } from "../../theory/scales";
import { dynKey, type Fmt } from "../fmt";

/** Tonart für Fließtext: „C Dur“ / „C major“, andere Skalen „D Dorisch“ / „D Dorian“ (ohne „(Ionisch)“). */
export function keyText(f: Fmt, key: Key): string {
  const mode = key.scale === "major" || key.scale === "minor" ? f.t(`keyMode.${key.scale}`) : f.t(dynKey(`scalesInline.${key.scale}`));
  return f.t("key.name", { tonic: pretty(key.tonic), mode });
}
