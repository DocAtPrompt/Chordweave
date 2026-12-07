/**
 * Stile der Stimmführung mit Bereichen und Gewichten als benannte Konstanten.
 *
 * Literatur (Kurzbelege an den Regeln):
 * - [dlM] Diether de la Motte, „Harmonielehre“ (Bärenreiter): Kadenz im vierstimmigen Satz, Verdopplung, Parallelen,
 *   Leittonauflösung, Septimenauflösung, Trugschluss mit Terzverdopplung.
 * - [Hin] Paul Hindemith, „Aufgaben für Harmonieschüler“: Stimmabstände, verdeckte Parallelen in den Außenstimmen,
 *   möglichst wenig Bewegung, liegenbleibende gemeinsame Töne.
 * - [Lev] Mark Levine, „The Jazz Piano Book“: Guide Tones (3 und 7) stufenweise, 7 → 3 im Quintfall, Voicings in
 *   kompakter Mittellage („low interval limits“), Blockbewegung erlaubt.
 * - [Sik] Frank Sikora, „Neue Jazz-Harmonielehre“: Voice Leading als kleinste Bewegung, Leittöne/Septimen als
 *   Spannungstöne, Parallelen im Jazz nur in den Außenstimmen problematisch.
 */

export type LeadStyle = "classical" | "jazzPop";

export interface Band {
  low: number;
  high: number;
  /** Lage-Mitte (Mittelwert der Oberstimmen bzw. Basston) gegen Wegdriften. */
  center: number;
}

export interface LeadWeights {
  /** je Halbton Bewegung der Oberstimmen (Grundregel 3, [Hin]). */
  move: number;
  /** je Halbton Bewegung des Basses (nur die Oktavwahl des Basses ist frei). */
  bassMove: number;
  /**
   * Bass springt weiter als eine Quinte (je Halbton darüber, deutlich steigend). Bis zur Quinte ist der Weg frei: ein
   * Quartsprung aufwärts und ein Quintsprung abwärts sind gleichwertig, damit der Bass bei Quart-Bassgängen die Oktave
   * wechselt, statt die Oberstimmen nach oben mitzuziehen (Lage stabil hat Vorrang).
   */
  bassLeap: number;
  /**
   * Bass springt eine Oktave oder weiter: praktisch hart – kein Oktavsprung des Basses, um Parallelen auszuweichen
   * (bewusst so: der Bass bleibt in seiner Oktave); anders nur, wenn Bereich oder Mindestabstand zu den Oberstimmen es
   * erzwingen.
   */
  bassFar: number;
  /** gemeinsamer Ton nicht liegen gelassen (Grundregel 2, [Hin], [dlM]). */
  commonTone: number;
  /**
   * Stimmüberschneidung zwischen benachbarten Stimmen (Grundregel 4). Jazz/Pop 10 statt 6, seit der Spitzenton stärker
   * gegen Sprünge gewichtet ist – sonst wich die Führung öfter in Überschneidungen aus.
   */
  overlap: number;
  /** offene Quint-/Oktavparallele zwischen beliebigen Stimmen (Klassisch, [dlM]). */
  parallel: number;
  /** offene Parallele in den Außenstimmen (Bass–Sopran), Jazz/Pop ([Sik]). */
  parallelOuter: number;
  /** offene Parallele Bass–Mittelstimme (Jazz/Pop: Blockbewegung, kaum bestraft). */
  parallelBassInner: number;
  /** Gegenbewegungs-Parallele (Quinte/Oktave in Gegenbewegung, Klassisch), außer zwischen den Außenstimmen. */
  antiParallel: number;
  /**
   * Gegenbewegungs-Quinte/-Oktave in den Außenstimmen (Bass–Spitzenton). Jazz/Pop eigenes Gewicht:
   * mit 0 (wie `antiParallel`) wich der Einzelschritt (Einfügen, Live) einer Außenstimmen-Parallele per Bass-Sprung über
   * eine Sexte oder Septime aus (C G Am F: G2 → A1 statt A2) – die Gegenoktave klingt wie die Parallele plus Sprung. Mit
   * dem Gewicht der Parallele (`parallelOuter`) ist ein solcher Sprung nie billiger als die Parallele, der er ausweicht
   * (mit 6 blieb in Drop 2 ein Fall); die Mittelstimmen-Regel (`antiParallel` 0) bleibt. Klassisch wie `antiParallel`.
   */
  antiParallelOuter: number;
  /** verdeckte Quinte/Oktave in den Außenstimmen mit Sprung im Sopran ([Hin]). */
  hidden: number;
  /** Leitton nicht aufwärts aufgelöst (Sopran voll; Mittelstimme bei V–I × leadingInner – frei abspringender Leitton, [dlM]). */
  leadingTone: number;
  leadingInner: number;
  /** Leitton verdoppelt ([dlM]). */
  doubledLeadingTone: number;
  /**
   * Leitton im Bass zusätzlich als Spitzenton (Sextakkord der Dominante mit vollem Voicing, z. B. G/B mit H oben):
   * klingt dick; wo die Anordnung es zulässt, liegt oben ein anderer Ton (klassisch gilt ohnehin
   * `doubledLeadingTone`).
   */
  leadingTopDoubled: number;
  /** Septime nicht abwärts aufgelöst bzw. liegen gelassen ([dlM]; Jazz: Guide Tone 7 → 3, [Lev]). */
  seventh: number;
  seventhHeld: number;
  /** Guide Tone (3 oder 7) springt (mehr als ein Ganzton), [Lev]. */
  guideTone: number;
  /**
   * Sprung des Spitzentons (mehr als ein Ganzton): fest + je Halbton darüber (Grundregel 7). Nach dem Regressionsmaß
   * „Sprünge Spitzenton“ gesetzt (mit 3 + 0,5 sprang der Spitzenton bei Drop 2/3 öfter als in der alten
   * Kette, weil die Parallelenregeln überwogen).
   */
  topLeap: number;
  topLeapStep: number;
  /**
   * Dasselbe im vierstimmigen Satz (Klassisch + Eng): schwächer, weil dort Leittonauflösung (auch im Trugschluss) und
   * Parallelenfreiheit vor einem glatten Sopran gehen – mit dem stärkeren Gewicht blieb der Leitton im Trugschluss gut
   * doppelt so oft unaufgelöst (gemessen vom unabhängigen Satzprüfer). Sprünge in Terzen sind im Choralsopran üblich.
   */
  topLeapFourPart: number;
  topLeapStepFourPart: number;
  /** je Halbton außerhalb des Bereichs (praktisch hart: es werden nur die besten Lagen zugelassen). */
  range: number;
  /** je Halbton Abstand der Lage-Mitte (Grundregel 8). */
  drift: number;
  /**
   * je Halbton² Abstand der Lage-Mitte jenseits von `DRIFT_FREE` bzw. `DRIFT_FREE_LOW`: in langen
   * Quintfall-/Quartgängen stieg die kleinste Bewegung um etwa eine Oktave je Zyklus; quadratisch wiegt ein Lagenwechsel
   * rechtzeitig auf.
   */
  driftFar: number;
  bassDrift: number;
  /** Verdopplungen im vierstimmigen Satz ([dlM]). */
  doubledMajorThird: number;
  doubledMinorThird: number;
  doubledFifth: number;
  fifthOmitted: number;
  tripledRoot: number;
  rootMissing: number;
}

export interface StyleRules {
  upper: Band;
  bass: Band;
  /** Septimen, die aufgelöst werden müssen: alle (Klassisch) oder nur Dominant-/Moll-/Halbvermindert-/°7 (Jazz). */
  resolveMaj7: boolean;
  /** Leitton darf liegen bleiben, wenn der Folgeakkord ihn enthält (Jazz: 3 von V7 → 7 von Imaj7, [Lev]). */
  leadingMayHold: boolean;
  /**
   * Leitton darf einen Halbton zur Septime des Folgeakkords fallen (Jazz: chromatisch absteigende Guide-Tone-Linie im
   * Quintfall, 3 von E7 → 7 von Am7, [Lev], [Sik]).
   */
  leadingToSeventh: boolean;
  /** Vierstimmiger Satz bei Voicing „Eng“. */
  fourPart: boolean;
  w: LeadWeights;
}

/**
 * Bereiche (MIDI): Klassisch nach den Stimmumfängen des Chorsatzes, als Klaviersatz in enger Lage (Tenor ab E3,
 * Sopran bis A5; Bass C2–G3, [dlM]). Jazz/Pop etwas höher und kompakter (Mittellage um G4; unter G3 werden Terzen
 * dumpf – „low interval limits“, [Lev]; Bass G1–E3). Nach Lehrbuch gesetzt und nach Gehör kontrolliert.
 */
export const STYLE_RULES: Record<LeadStyle, StyleRules> = {
  classical: {
    upper: { low: 52, high: 81, center: 65 },
    bass: { low: 36, high: 55, center: 45 },
    resolveMaj7: true,
    leadingMayHold: false,
    leadingToSeventh: false,
    fourPart: true,
    w: {
      move: 1,
      bassMove: 0.3,
      bassLeap: 3,
      bassFar: 40,
      commonTone: 2,
      overlap: 8,
      parallel: 30,
      parallelOuter: 30,
      parallelBassInner: 30,
      antiParallel: 12,
      antiParallelOuter: 12,
      hidden: 5,
      leadingTone: 14,
      leadingInner: 0.5,
      doubledLeadingTone: 40,
      leadingTopDoubled: 0,
      seventh: 12,
      seventhHeld: 3,
      guideTone: 0,
      topLeap: 8,
      topLeapStep: 2,
      topLeapFourPart: 3,
      topLeapStepFourPart: 0.5,
      range: 50,
      drift: 0.25,
      driftFar: 1,
      bassDrift: 0.1,
      doubledMajorThird: 5,
      doubledMinorThird: 2,
      doubledFifth: 1,
      fifthOmitted: 2,
      tripledRoot: 2,
      rootMissing: 8,
    },
  },
  jazzPop: {
    upper: { low: 55, high: 81, center: 67 },
    bass: { low: 31, high: 52, center: 42 },
    resolveMaj7: false,
    leadingMayHold: true,
    leadingToSeventh: true,
    fourPart: false,
    w: {
      move: 1,
      bassMove: 0.3,
      bassLeap: 3,
      bassFar: 40,
      commonTone: 1,
      overlap: 10,
      parallel: 0,
      parallelOuter: 12,
      parallelBassInner: 1,
      antiParallel: 0,
      antiParallelOuter: 12,
      hidden: 1,
      leadingTone: 6,
      leadingInner: 0.5,
      doubledLeadingTone: 0,
      leadingTopDoubled: 3,
      seventh: 5,
      seventhHeld: 0,
      guideTone: 3,
      topLeap: 6,
      topLeapStep: 1,
      topLeapFourPart: 6,
      topLeapStepFourPart: 1,
      range: 50,
      drift: 0.25,
      driftFar: 1,
      bassDrift: 0.1,
      doubledMajorThird: 0,
      doubledMinorThird: 0,
      doubledFifth: 0,
      fifthOmitted: 0,
      tripledRoot: 0,
      rootMissing: 0,
    },
  },
};
