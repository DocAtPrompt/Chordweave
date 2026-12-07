import type { Key } from "../../theory/scales";
import type { Fmt } from "../fmt";
import { keyText } from "./key";

/** Hinweis, wenn in einer anderen Tonart erzeugt wurde: „in C Dur erzeugt“ / „generated in C major“. */
export function generatorHintText(f: Fmt, key: Key): string {
  return f.t("generator.hint", { key: keyText(f, key) });
}
