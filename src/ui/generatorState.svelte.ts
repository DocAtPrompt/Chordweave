import { DEFAULT_PARAMS, type GenParams } from "../generator/generate";

export function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000);
}

/** Parameter des Generators; zufälliger Seed beim ersten Laden, danach bis zum Neuladen der Seite gemerkt. */
export const gen = $state<GenParams>({ ...DEFAULT_PARAMS, seed: randomSeed() });
