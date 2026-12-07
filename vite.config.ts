import { configDefaults, defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import pkg from "./package.json";

/** Umgebung des Build-Prozesses (das Projekt hat keine Node-Typen). */
declare const process: { env: Record<string, string | undefined> };

/** Laufzeit-Tests der Reaktivität (Svelte im Browser-Modus, `$effect` läuft); alle übrigen Tests im Projekt „node“. */
const CLIENT_TESTS = "src/**/*.client.test.ts";

export default defineConfig({
  plugins: [svelte()],
  // Basispfad: lokal und in der Desktop-App „/“, die Web-Fassung auf GitHub Pages baut mit CHORDWEAVE_BASE=/Chordweave/.
  base: process.env.CHORDWEAVE_BASE ?? "/",
  // Version der App (`src/appVersion.ts`) aus `package.json`.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // Lizenzkommentare (`/*! … */`, `@license`) bleiben beim Minifizieren erhalten – Vite entfernt sie sonst
  // (u. a. der Lucide-Hinweis in `src/ui/icons.ts`; Lizenztexte der Schriften in `public/licenses/`).
  build: { rolldownOptions: { output: { comments: { legal: true } } } },
  test: {
    // CSS bleibt in Tests sonst leer; der Kontrast-Test liest `app.css` als Rohtext.
    css: { include: [/\/src\/app\.css\?raw$/] },
    // Zwei Vitest-Projekte, `npm test` führt beide aus und meldet die Gesamtzahl:
    // - „node“: Standard, Svelte im SSR-Modus (reine Logik, Stores ohne Effekte, Quelltext-Prüfungen).
    // - „client“: `*.client.test.ts` in der Umgebung `src/testing/clientEnvironment.ts` (Vite-Umgebung „client“,
    //   Svelte kompiliert für den Browser, `resolve.conditions` „browser“ → Client-Laufzeit von Svelte). Dort laufen
    //   `$effect`/`$effect.root` mit `flushSync` – z. B. um zu prüfen, wann ein Effekt erneut läuft. Kein DOM.
    //   Tests mit Runes heißen `*.svelte.client.test.ts` (nur Dateien mit „.svelte.“ im Namen übersetzt der Compiler).
    //   Einzeln: `npx vitest run --project client`.
    projects: [
      {
        extends: true,
        test: { name: "node", include: ["src/**/*.test.ts"], exclude: [...configDefaults.exclude, CLIENT_TESTS], environment: "node" },
      },
      {
        extends: true,
        resolve: { conditions: ["browser"] },
        test: { name: "client", include: [CLIENT_TESTS], environment: "./src/testing/clientEnvironment.ts" },
      },
    ],
  },
});
