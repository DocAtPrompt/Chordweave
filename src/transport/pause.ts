// Pause, Fortsetzen und Stop der Transportzeile als reine Logik ohne Audio. Positionen in Beats ab Timeline-Anfang.

export interface PlayRange {
  start: number;
  end: number;
}

const EPS = 1e-9;

/**
 * Position, ab der Play beginnt: die Pause-Position, wenn sie im Abspielbereich liegt (Start einschließlich, Ende
 * ausschließlich), sonst der Bereichsanfang – z. B. nach Kürzen der Folge oder einer Loop-Änderung.
 */
export function resumePosition(paused: number | null, range: PlayRange): number {
  if (paused === null || !Number.isFinite(paused)) return range.start;
  if (paused < range.start - EPS || paused >= range.end - EPS) return range.start;
  return Math.max(range.start, paused);
}

/**
 * Position beim Pausieren: während der Wiedergabe die Player-Position; wartet der Lauf noch auf den Start
 * (Tone.start), die Position, ab der er beginnen sollte. Ein Vorlauf vor dem Loop-Start zählt als Anfang.
 */
export function pausePosition(s: { playing: boolean; position: number; startedFrom: number }): number {
  const p = s.playing ? s.position : s.startedFrom;
  return Number.isFinite(p) ? Math.max(0, p) : 0;
}

/** Stop setzt auf den Anfang des Abspielbereichs (Loop-Start bei Loop, sonst 0). */
export function stopPosition(range: PlayRange): number {
  return range.start;
}

/** Angezeigte Position: laufend die des Players, sonst die, ab der Play beginnen würde. */
export function displayPosition(s: { playing: boolean; position: number; paused: number | null; range: PlayRange }): number {
  return s.playing ? s.position : resumePosition(s.paused, s.range);
}
