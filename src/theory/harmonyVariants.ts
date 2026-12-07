// Stufen der Harmonisierung: Vorrat in Stufen-Notation mit Vorliebe, Bewertung der Melodie und
// typische Wendungen je Stufe. Alle Werte sind Kosten (kleiner = lieber, negativ = Bonus); gegen Lehrbuch-Tests und
// nach Gehör abgestimmt.
//
// Quellen: Haupt- und Nebenfunktionen, Zwischendominanten und Mollsubdominante nach D. de la Motte, „Harmonielehre“
// (Bärenreiter 1976); Rock-Harmonik (♭VII–IV–I, „äolische“ Folge ♭VI–♭VII–i, Wechsel V–IV) nach W. Everett, „Making
// Sense of Rock's Tonal Systems“, Music Theory Online 10/4 (2004), und N. Biamonte, „Triadic Modal and Pentatonic
// Patterns in Rock Music“, Music Theory Spectrum 32/2 (2010); Jazz (ii–V-Ketten, Tritonus-Substitution, Backdoor
// ♭VII7, Optionen nach der Melodie) nach M. Levine, „The Jazz Theory Book“ (Sher 1995); chromatische Mediante nach
// D. Kopp, „Chromatic Transformations in Nineteenth-Century Music“ (Cambridge 2002).
import type { MelodyFitKind } from "./melodyFit";

export type HarmonyVariant = "plain" | "color" | "rock" | "jazz" | "surprise";
/** Reihenfolge im Reiter: von vertraut nach entfernt. */
export const HARMONY_VARIANTS: readonly HarmonyVariant[] = ["plain", "color", "rock", "jazz", "surprise"];

export interface VariantRules {
  /** Vorrat (Stufen-Notation, `parseRoman`) mit Vorliebe; Dur-Vorrat für Tonarten mit großer Terz, sonst Moll. */
  major: Record<string, number>;
  minor: Record<string, number>;
  /** Kosten der Melodie-Bewertung je Art (je Beat, × Betonung `MELODY_ACCENT_WEIGHT`). */
  fit: Record<MelodyFitKind, number>;
  /**
   * Kosten einer leiterfremden bzw. im Querstand stehenden alterierten Spannung (♭9, ♯9, ♯11, ♭13 über einer Dominante,
   * `altered` aus der Bewertung) je Beat: außerhalb von Jazzig wie eine Reibung – A♭ über G7
   * in C-Dur, ein ♯9 der Melodie gegen die große Terz (G über E7) klingen außerhalb von Jazz/Blues falsch; in Jazzig wie
   * eine Spannung (Levine). Leitereigene Alterationen (F über E7 in A-Moll) kosten in allen Stufen wie eine Spannung.
   */
  altered: number;
  /**
   * Ein Melodieton einen Halbton unter der großen Terz (♯9) ist über einem Dominantseptakkord erlaubt
   * (Blues-/Jazzfarbe) – sonst kostet er betont wie eine Reibung.
   */
  sharpNineOnSeventh: boolean;
  /** Typische Wendungen „Stufe>Stufe“ (Stufe ohne Akkordart, z. B. „♭VII>IV“, „V/ii>ii“) je Modus. */
  moves: { major: Record<string, number>; minor: Record<string, number> };
  /** Optionen nach der Melodie anhängen (Spannung auf betonter Zeit bzw. lang → 9, 11, 13 …). */
  melodyOptions: boolean;
  /** Erster Akkord am Folgenanfang nicht auf der Tonika. */
  startOffTonic: number;
  /**
   * Letzter Akkord am Folgenende nicht auf der Tonika (Schlicht, Farbig, Jazzig 6: der Schluss auf der Tonika soll
   * auch gegen eine teure Spannung im Schlusston gewinnen; Rockig und Überraschend 4).
   */
  endOffTonic: number;
  /** Rauschen beim Neu-Würfeln (Amplitude je Abschnitt). */
  noise: number;
}

/**
 * Reibung = „harmonisch eindeutig falsch“: in allen Stufen praktisch verboten – eine Reibung von
 * einer Viertel auf der Eins kostet so viel wie zwanzig ungewöhnliche Wendungen.
 */
export const FRICTION_COST = 40;
/** Durchgang/Nebenton: fast nichts (stufenweise, kurz – Lehrbuch-üblich). */
export const PASSING_COST = 0.15;
/** Spannung in Jazzig (auch alterierte): fast nichts – die Melodie bestimmt die Optionen. */
const JAZZ_TENSION = 0.05;

const fit = (tension: number): Record<MelodyFitKind, number> => ({
  chordTone: 0,
  tension,
  passing: PASSING_COST,
  friction: FRICTION_COST,
});

/**
 * Wendungen, die in allen Dur-/Moll-Stufen gelten (Kadenz, Trugschluss, Subdominante vor der Dominante); die Stufen
 * ergänzen bzw. verstärken sie.
 */
const COMMON_MAJOR: Record<string, number> = {
  "V>I": -0.8, "IV>V": -0.4, "ii>V": -0.5, "IV>I": -0.3, "vi>IV": -0.2, "vi>ii": -0.2, "V>vi": -0.3, "I>IV": -0.1,
  "I>V": -0.1, "iii>vi": -0.2, "I>vi": -0.1,
};
const COMMON_MINOR: Record<string, number> = {
  "V>i": -0.8, "iv>V": -0.4, "ii°>V": -0.5, "iv>i": -0.3, "♭VI>iv": -0.1, "V>♭VI": -0.3, "i>iv": -0.1, "i>V": -0.1,
  "♭VI>V": -0.3, "♭III>♭VI": -0.2, "♭VII>♭III": -0.3, "i>♭VI": -0.1,
};

export const VARIANT_RULES: Record<HarmonyVariant, VariantRules> = {
  // Schlicht: leitereigene Dreiklänge, Hauptfunktionen vorn; Melodietöne auf betonter Zeit möglichst Akkordtöne
  // (Spannung teuer, de la Motte: „Melodietöne der Zählzeit 1 sind Akkordtöne“).
  plain: {
    major: { I: 0, IV: 0.2, V: 0.2, vi: 0.5, ii: 0.5, iii: 1.0 },
    minor: { i: 0, iv: 0.2, V: 0.2, "♭VI": 0.5, "♭III": 0.6, "♭VII": 0.6, v: 1.0, "ii°": 1.4 },
    fit: fit(1.6),
    altered: FRICTION_COST,
    sharpNineOnSeventh: false,
    moves: { major: COMMON_MAJOR, minor: COMMON_MINOR },
    melodyOptions: false,
    startOffTonic: 2.0,
    endOffTonic: 6.0,
    noise: 1.0,
  },
  // Farbig: dazu Septakkorde, Zwischendominanten (V7/x, aufgelöst), Mollsubdominante und Entlehnungen aus Moll.
  color: {
    major: {
      I: 0, Imaj7: 0.5, IV: 0.2, IVmaj7: 0.5, V: 0.4, V7: 0.2, vi: 0.4, vi7: 0.7, ii: 0.6, ii7: 0.4, iii7: 1.0,
      "V7/ii": 0.9, "V7/iii": 1.4, "V7/IV": 0.9, "V7/V": 0.8, "V7/vi": 0.8, iv: 0.9, iv6: 1.1, "♭VI": 1.1,
      "♭VII": 1.1, "iiø7": 1.3,
    },
    minor: {
      i: 0, i7: 0.5, iv: 0.2, iv7: 0.5, V7: 0.2, V: 0.4, "♭VI": 0.5, "♭VImaj7": 0.5, "♭III": 0.6, "♭IIImaj7": 0.7,
      "♭VII": 0.6, "♭VII7": 0.8, "iiø7": 0.6, "V7/iv": 0.9, "V7/♭VI": 1.1, IV: 1.0, "♭II": 1.4,
    },
    fit: fit(0.6),
    altered: FRICTION_COST,
    sharpNineOnSeventh: false,
    moves: {
      major: { ...COMMON_MAJOR, "iv>I": -0.5, "♭VI>♭VII": -0.4, "♭VII>I": -0.4, "IV>iv": -0.4 },
      minor: { ...COMMON_MINOR, "IV>i": -0.2, "♭II>V": -0.6 },
    },
    melodyOptions: false,
    startOffTonic: 2.0,
    endOffTonic: 6.0,
    noise: 1.0,
  },
  // Rockig: Dreiklänge und sus, keine Septakkorde; ♭VII, ♭VI, ♭III als Rock-Entlehnungen, V auch zur IV zurück
  // (Everett: „double-plagal“ ♭VII–IV–I; Biamonte: äolische Folge ♭VI–♭VII–i), V seltener als ♭VII.
  rock: {
    major: {
      I: 0, IV: 0.1, V: 0.4, "♭VII": 0.3, vi: 0.5, ii: 0.9, iii: 1.0, "♭VI": 0.7, "♭III": 0.9, Isus2: 1.5,
      Isus4: 1.6, IVsus2: 1.6, Vsus4: 1.2,
    },
    // sus-Akkorde in Stufen-Notation immer groß (die Terz fehlt): „Isus2“, nicht „isus2“
    minor: { i: 0, "♭VI": 0.2, "♭VII": 0.2, iv: 0.4, "♭III": 0.4, v: 0.6, IV: 0.8, V: 0.9, Isus2: 1.5, Isus4: 1.6 },
    fit: fit(0.9),
    altered: FRICTION_COST,
    sharpNineOnSeventh: false,
    moves: {
      major: {
        ...COMMON_MAJOR, "V>I": -0.4, "I>♭VII": -0.6, "♭VII>IV": -0.7, "IV>I": -0.6, "vi>IV": -0.5, "IV>V": -0.2,
        "♭VI>♭VII": -0.6, "♭VII>I": -0.6, "I>IV": -0.3, "I>V": -0.2, "V>IV": -1.2, "♭III>IV": -0.4, "IV>♭VII": -0.3,
      },
      minor: {
        ...COMMON_MINOR, "V>i": -0.3, "i>♭VI": -0.5, "♭VI>♭VII": -0.7, "♭VII>i": -0.6, "i>♭VII": -0.5,
        "♭VII>♭VI": -0.5, "iv>i": -0.3, "♭III>♭VII": -0.4, "i>iv": -0.3, "♭VI>♭III": -0.3, "IV>i": -0.3,
      },
    },
    melodyOptions: false,
    startOffTonic: 2.0,
    endOffTonic: 4.0,
    noise: 1.0,
  },
  // Jazzig: Septakkorde, ii–V-Ketten (auch zu Zwischenzielen), Tritonus-Substitution, Backdoor ♭VII7; Melodietöne
  // dürfen Spannungen sein und werden als Option an den Akkord geschrieben (Levine).
  jazz: {
    major: {
      Imaj7: 0, I6: 0.3, ii7: 0.1, V7: 0.1, iii7: 0.6, vi7: 0.3, IVmaj7: 0.3, "viiø7": 1.0, "V7/ii": 0.5, "V7/V": 0.4,
      "V7/vi": 0.5, "V7/IV": 0.6, "V7/iii": 1.0, "ii7/IV": 0.8, subV7: 0.6, "subV7/ii": 1.0, "subV7/V": 0.9,
      "♭VII7": 0.8, iv7: 1.0, "♭VImaj7": 1.1,
    },
    minor: {
      i7: 0, i6: 0.2, "iiø7": 0.1, V7: 0.1, iv7: 0.3, "♭VImaj7": 0.4, "♭IIImaj7": 0.5, "♭VII7": 0.5, subV7: 0.6,
      "V7/iv": 0.6, IV7: 0.9, "V7/♭VI": 0.9, "i(maj7)": 0.9,
    },
    fit: fit(JAZZ_TENSION),
    altered: JAZZ_TENSION,
    sharpNineOnSeventh: true,
    moves: {
      major: { ...COMMON_MAJOR, "ii>V": -1.0, "iii>vi": -0.5, "vi>ii": -0.6, "iv>♭VII": -0.5, "♭VII>I": -0.6, "IV>♭VII": -0.3 },
      minor: { ...COMMON_MINOR, "ii°>V": -0.6, "iiø>V": -1.0, "iv>♭VII": -0.5, "♭VII>♭III": -0.5 },
    },
    melodyOptions: true,
    startOffTonic: 2.0,
    endOffTonic: 6.0,
    noise: 1.0,
  },
  // Überraschend: chromatische Mediante (♭III, ♭VI, III, VI in Dur; III, VI, ♭II in Moll), Neapolitaner, Mollsubdominante;
  // die leitereigenen Hauptakkorde sind teurer und die entfernten bekommen einen Bonus (negative Vorliebe), damit sie dort
// stehen, wo die Melodie sie trägt – die Melodie bleibt Akkordton bzw.
  // Spannung (Reibung ist auch hier verboten).
  surprise: {
    major: {
      I: 0.3, IV: 0.7, V: 0.7, vi: 0.8, ii: 0.9, "♭VI": -0.5, "♭III": -0.4, III: -0.3, VI: -0.3, "♭VII": -0.3,
      iv: -0.3, "♭II": -0.1, "♭VImaj7": -0.3, "♭IIImaj7": -0.2, VII: 0.2,
    },
    // Moll: III und VI (große Terz über der leitereigenen) nur leicht bevorzugt, dazu die Medianten
    // mit gemeinsamem Ton vi, iii, ♭vi (in A-Moll F♯m, C♯m, Fm)
    minor: {
      i: 0.3, iv: 0.7, V: 0.7, "♭VI": 0.8, "♭III": 0.8, "♭II": -0.4, VI: -0.1, III: -0.1, I: -0.2, IV: -0.2,
      "♭VII": 0.6, "♭iii": -0.1, vi: -0.3, iii: -0.3, "♭vi": -0.3,
    },
    fit: fit(0.6),
    altered: FRICTION_COST,
    sharpNineOnSeventh: false,
    moves: {
      major: { "V>I": -0.5, "♭VI>I": -0.4, "I>♭VI": -0.3, "I>III": -0.2, "♭II>I": -0.4, "III>vi": -0.3, "VI>ii": -0.3 },
      minor: { "V>i": -0.5, "♭II>i": -0.4, "i>VI": -0.2, "III>i": -0.2, "♭II>V": -0.5, "I>iv": -0.3 },
    },
    melodyOptions: false,
    startOffTonic: 2.0,
    endOffTonic: 4.0,
    noise: 1.0,
  },
};
