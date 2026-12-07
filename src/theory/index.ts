export * from "./notes";
export * from "./scales";
export * from "./chords";
export * from "./voicing";
export * from "./detect";
export * from "./diatonic";
export * from "./functions";
export * from "./analysis";
export * from "./palette";
export * from "./roman";
export * from "./suggest";
export * from "./circle";
export * from "./reharm";
export * from "./modulate";
export * from "./voiceLeading";
export * from "./transpose";
export * from "./chordTones";
export * from "./fourPart";
export * from "./leadStyles";
export * from "./leadCandidates";
export * from "./leadEngine";
export * from "./bassSuggestions";
export * from "./melodyFit";
export * from "./keyDetect";
export * from "./harmonyVariants";
// ohne die Test-Exporte HARMONIZE_INTERNALS (Tests importieren sie direkt aus ./harmonize)
export {
  ALTERNATIVE_FIT, AVOID_STEPS, CHANGE_AT, DOMINANT_TO_SUB, DOMINANT_TO_TONIC, MAX_FREE_BARS, MIN_DIFFERENT, REPEAT, RESOLVED,
  ROOT_MOTION, SYNCOPATED, TWO_FIVE, UNRESOLVED, degreeOf, harmonize, harmonyAlternatives, harmonyVocabulary, minHarmonyChords,
  sameShare,
} from "./harmonize";
export type {
  AlternativesInput, Harmonization, HarmonizedChord, HarmonizeInput, HarmonizeWork, HarmonyAlternative, HarmonyContext,
  HarmonyReason, HarmonyUnit,
} from "./harmonize";
