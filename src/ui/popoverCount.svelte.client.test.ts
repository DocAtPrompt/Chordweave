// Zähler offener Popover (Projekt „client“): beim Öffnen +1, beim Schließen und beim Zerstören der Komponente −1 –
// sonst bliebe die Menüleiste der Desktop-App gesperrt.
import { describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { countOpenPopover } from "./popoverCount.svelte";
import { ui } from "./uiState.svelte";

function mount(open: boolean) {
  const state = $state({ open });
  const stop = $effect.root(() => {
    countOpenPopover(() => state.open);
  });
  flushSync();
  return { state, stop };
}

describe("Zähler offener Popover", () => {
  it("zählt beim Öffnen und Schließen", () => {
    const start = ui.popovers;
    const { state, stop } = mount(false);
    expect(ui.popovers).toBe(start);
    state.open = true;
    flushSync();
    expect(ui.popovers).toBe(start + 1);
    state.open = false;
    flushSync();
    expect(ui.popovers).toBe(start);
    stop();
    expect(ui.popovers).toBe(start);
  });
  it("zerstört, während es offen ist: wieder abgezogen", () => {
    const start = ui.popovers;
    const a = mount(true);
    const b = mount(true);
    expect(ui.popovers).toBe(start + 2);
    a.stop();
    expect(ui.popovers).toBe(start + 1);
    b.stop();
    expect(ui.popovers).toBe(start);
  });
  it("mehrfaches Öffnen ohne Schließen zählt einmal", () => {
    const start = ui.popovers;
    const { state, stop } = mount(true);
    state.open = true;
    flushSync();
    expect(ui.popovers).toBe(start + 1);
    stop();
    expect(ui.popovers).toBe(start);
  });
});
