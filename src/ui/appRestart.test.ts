import { describe, expect, it } from "vitest";

// Neustart der laufenden Wiedergabe nach Änderungen (App.svelte): die Abhängigkeiten liegen in
// `restartDependencies` (ui/restartWatch.svelte.ts); deren Laufzeitverhalten prüft `restartWatch.svelte.client.test.ts`.
// Hier nur, dass App.svelte sie verwendet und im Effekt nichts liest, was jedes neue items-Array mitbringt.
const app = Object.values(import.meta.glob<string>("/src/App.svelte", { query: "?raw", import: "default", eager: true }))[0];

describe("Neustart der Wiedergabe", () => {
  it("beobachtet nur restartDependencies(project) und den Klang", () => {
    expect(app).toContain("restartDependencies(project)");
    const block = app.slice(app.indexOf("const RESTART_DELAY_MS"), app.indexOf("restartPlayback()"));
    expect(block).toContain("restartDeps()");
    expect(block).not.toMatch(/project\.(items|playRange|loopRange|length|soundItems)\b/);
  });
});
