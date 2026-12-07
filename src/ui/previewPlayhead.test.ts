import { describe, expect, it } from "vitest";

const files = import.meta.glob<string>(["/src/ui/PatternEditor.svelte", "/src/ui/Timeline.svelte", "/src/ui/TransportBar.svelte"], {
  query: "?raw", import: "default", eager: true,
});

// Während einer Player-Vorschau (Vorlagen, Generator, Varianten …) steht `player.position` in Vorschau-Koordinaten:
// Abspielkopf der Timeline, Transportzeile und Schrittmarke des Pattern-Editors folgen nur der Wiedergabe der Timeline.
describe("Abspielkopf nur bei der Wiedergabe der Timeline", () => {
  it("Timeline und Transportzeile schließen die Vorschau aus", () => {
    expect(files["/src/ui/Timeline.svelte"]).toMatch(/player\.playing && !templatePreview\.id/);
    expect(files["/src/ui/TransportBar.svelte"]).toMatch(/player\.playing && !templatePreview\.id/);
  });
  it("die Schrittmarke des Pattern-Editors läuft während einer Vorschau nicht mit", () => {
    const src = files["/src/ui/PatternEditor.svelte"];
    expect(src).toMatch(/if \(!player\.playing \|\| templatePreview\.id\) return -1;/);
    expect(src).toMatch(/import \{ player, templatePreview \} from "\.\.\/services\.svelte";/);
  });
});
