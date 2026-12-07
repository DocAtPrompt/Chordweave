import type { Environment } from "vitest/runtime";

/**
 * Vitest-Umgebung für Laufzeit-Tests der Reaktivität (`*.client.test.ts`, Projekt „client“ in `vite.config.ts`):
 * läuft in Node (kein DOM), Module werden aber für die Vite-Umgebung „client“ übersetzt – Svelte kompiliert
 * `.svelte.ts` und Komponenten dann für den Browser, und `$effect`/`$effect.root` laufen (mit `flushSync`). In der
 * Standardumgebung „node“ (SSR) laufen Effekte nicht.
 */
export default <Environment>{
  name: "svelte-client",
  viteEnvironment: "client",
  setup() {
    return { teardown() {} };
  },
};
