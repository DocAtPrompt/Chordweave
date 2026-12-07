/**
 * Ausgewählte Melodienote der Melodiespur: ihr Beginn in Beats; null = keine. Nicht gespeichert, kein Verlauf.
 * Pfeiltasten wirken nur mit ausgewählter Note auf die Melodie.
 */
export const melodySel = $state({ start: null as number | null });
