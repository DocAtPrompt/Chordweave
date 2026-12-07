import { describe, expect, it } from "vitest";

const raw = import.meta.glob<string>(["/src/ui/Timeline.svelte", "/src/ui/Keyboard.svelte"], {
  query: "?raw", import: "default", eager: true,
});

// Die Tönungen, die `contrast.test.ts` prüft, stehen so in den Komponenten.
describe("geprüfte Tönungen in den Komponenten", () => {
  it("Fähnchen beim Hover 12 %, N.C.-Schraffur 10 %", () => {
    const src = raw["/src/ui/Timeline.svelte"];
    expect(src).not.toMatch(/var\(--(key|meter)-change\) 20%/);
    expect(src).toMatch(/\.flag:hover[^{]*\{[^}]*var\(--key-change\) 12%/);
    expect(src).toMatch(/\.flag\.meter:hover[^{]*\{[^}]*var\(--meter-change\) 12%/);
    expect(src).toMatch(/\.block\.nc \{[^}]*var\(--muted\) 10%/);
  });
  it("Bass-Taste mit eigener Farbe je Tastenfarbe", () => {
    const src = raw["/src/ui/Keyboard.svelte"];
    expect(src).toMatch(/\.white\.bass \{ fill: var\(--bass-key-white\); \}/);
    expect(src).toMatch(/\.black\.bass \{ fill: var\(--bass-key-black\); \}/);
  });
});
