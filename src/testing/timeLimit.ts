/** Umgebung des Testprozesses (das Projekt hat keine Node-Typen). */
declare const process: { env: Record<string, string | undefined> } | undefined;

/**
 * Faktor für die Zeitgrenzen der Laufzeit-Tests: auf geteilten CI-Rechnern (Umgebungsvariable `CI`, z. B. GitHub
 * Actions) dreifach, lokal 1 – die lokalen Grenzen bleiben unverändert streng.
 */
export const TIME_FACTOR = (() => {
  const ci = typeof process === "undefined" ? undefined : process.env.CI;
  return ci && ci !== "false" && ci !== "0" ? 3 : 1;
})();

/** Zeitgrenze in ms, auf CI mit `TIME_FACTOR` erweitert. */
export const timeLimit = (ms: number) => ms * TIME_FACTOR;
