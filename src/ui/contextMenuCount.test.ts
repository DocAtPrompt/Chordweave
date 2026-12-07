import { describe, expect, it } from "vitest";

const raw = import.meta.glob<string>("/src/ui/*.svelte", { query: "?raw", import: "default", eager: true });

// Rechtsklick-Menüs und Fenster an der Timeline zählen einheitlich als Popover: sie fangen App-Kürzel ab, also soll
// auch die Menüleiste der Desktop-App nicht wirken, solange eines offen ist (`ui.popovers`, `menuState`).
describe("Rechtsklick-Menüs zählen als Popover", () => {
  const withMenu = Object.entries(raw).filter(([, src]) => /role="menu"/.test(src));
  it("Palette, Zirkel und Timeline haben Rechtsklick-Menüs", () => {
    expect(withMenu.map(([path]) => path.split("/").pop()).sort()).toEqual(["CircleView.svelte", "Palette.svelte", "Timeline.svelte"]);
  });
  it.each(withMenu)("%s zählt sein Menü", (_path, src) => {
    expect(src).toMatch(/countOpenPopover\(\(\) => !!menu\)/);
  });
});
