import type { Fmt } from "../i18n/fmt";
import { dottedTempoText } from "../i18n/format/meterSound";
import { positionText } from "../i18n/format/position";
import type { ProjectStore } from "../store/project.svelte";
import { barPosition, dottedTempo, meterAtPosition } from "../transport/barPosition";

/**
 * Anzeige der Transportzeile: „Takt x · y“ über die Takt-Abbildung (y = Zählzeit der Taktart) und in 6/8, 9/8, 12/8 das
 * Tempo in punktierten Vierteln. Im Komponenten- bzw. Effekt-Kontext anlegen; `position` liefert die angezeigte
 * Position in Beats, `tempo` das geltende Tempo in Vierteln (Standard: Projekttempo; beim Folgen der Clock deren Tempo,
 * null = noch unbekannt → kein ♩.).
 */
export function transportPosition(project: ProjectStore, position: () => number, tempo: () => number | null = () => project.bpm) {
  const bars = $derived(project.barMap);
  const pos = $derived(barPosition(bars, position()));
  const bar = $derived(pos.bar);
  const beat = $derived(pos.beat);
  const meter = $derived(meterAtPosition(bars, position(), project.meter));
  const bpm = $derived(tempo());
  const dotted = $derived(bpm === null ? null : dottedTempo(meter, bpm));
  return {
    text: (f: Fmt) => positionText(f, { bar, beat }),
    dotted: (f: Fmt) => (dotted === null ? null : dottedTempoText(f, dotted)),
  };
}
