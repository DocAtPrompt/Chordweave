// Weg einer MIDI-Nachricht während der Melodie-Eingabe, rein. Belegte Nachrichten (Akkord-Zone, Pads, Aktionen, Regler)
// hat der Controller schon verbraucht – sie bleiben Live-Auslöser und erreichen diese Entscheidung nie.

export interface RouteState {
  /** Melodie-Aufnahme (auch Vorzähler, Warten auf die DAW) oder Schritt-Eingabe aktiv. */
  melody: boolean;
  thru: boolean;
  /** Eingang hört den eigenen Ausgang (Rückkopplung): kein Thru. */
  echo: boolean;
  chordChannel: number;
  melodyChannel: number;
}

export interface Route {
  /** Kanal für Thru (1–16) bzw. null (kein Thru). */
  thru: number | null;
  /** Ziel der Töne: Melodie, Akkord-Erkennung (Tracker) bzw. keines (keine Note). */
  notes: "melody" | "tracker" | null;
}

/**
 * Thru geht während der Melodie-Eingabe auf den Melodie-Kanal, sonst auf den Akkord-Kanal; Noten gehen dann in die
 * Melodie statt in die Akkord-Erkennung (keine Erkennung, kein Übernehmen).
 */
export function routeMidi(type: string, s: RouteState): Route {
  const thru = s.thru && !s.echo ? (s.melody ? s.melodyChannel : s.chordChannel) : null;
  const isNote = type === "noteOn" || type === "noteOff";
  return { thru, notes: isNote ? (s.melody ? "melody" : "tracker") : null };
}
