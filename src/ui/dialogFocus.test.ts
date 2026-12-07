import { describe, expect, it } from "vitest";
import { focusOnOpen } from "./dialogFocus";

const raw = import.meta.glob<string>(["/src/ui/MigrationDialog.svelte", "/src/ui/RevoiceDialog.svelte", "/src/ui/Timeline.svelte"], {
  query: "?raw", import: "default", eager: true,
});

// Fokus beim Öffnen eines Dialogs: als Aktion am Dialog-Element, die beim Einhängen läuft – beim Laden eines alten
// Projekts wie beim Öffnen über die Kopfleiste („Auf neue Stimmführung umstellen …“), sodass Enter dort „Umstellen und
// neu führen“ auslöst (wie RevoiceDialog; ein `$effect` über `bind:this` hing von der Reihenfolge der Effekte ab).
describe("Fokus beim Öffnen eines Dialogs", () => {
  it("focusOnOpen setzt den Fokus auf den gewählten Knopf (einmal, beim Einhängen)", () => {
    const calls: string[] = [];
    const button = { focus: () => calls.push("focus") };
    const node = { querySelector: (sel: string) => (sel === "button.primary" ? button : null) } as unknown as HTMLElement;
    focusOnOpen("button.primary")(node);
    expect(calls).toEqual(["focus"]);
    // ohne passenden Knopf: nichts
    focusOnOpen("button.none")(node);
    expect(calls).toEqual(["focus"]);
  });
  it("Rückfrage zur Umstellung: Aktion am Dialog-Element auf „Umstellen …“ (button.primary), kein Effekt über bind:this", () => {
    const src = raw["/src/ui/MigrationDialog.svelte"];
    expect(src).toMatch(/role="alertdialog"[^>]*use:focusPrimary/);
    expect(src).toMatch(/focusPrimary = focusOnOpen\("button\.primary"\)/);
    expect(src).not.toMatch(/bind:this/);
    expect(src).toMatch(/class="primary"/);
  });
  it("Rufzeichen-Fenster: Fokus beim Einhängen auf die erste Aktion, vor dem Platzieren nur durchsichtig", () => {
    const src = raw["/src/ui/Timeline.svelte"];
    // `visibility: hidden` nähme keinen Fokus an – der Fokus bliebe am „!“ und Esc schlösse nicht
    expect(src).not.toMatch(/style:visibility/);
    expect(src).toMatch(/class="bass-pop floating"[^>]*use:focusFirstAction/);
    expect(src).toMatch(/focusFirstAction = focusOnOpen\("button"\)/);
  });
  it("Rufzeichen-Knöpfe mit Akkord und Takt im Namen (sonst hießen alle gleich)", () => {
    const src = raw["/src/ui/Timeline.svelte"];
    expect(src).toMatch(/class="bass-mark"[\s\S]*?aria-label=\{t\("tl2c\.bassMarkAt", \{ chord: chordLabel\(item\.chord\), bar: barIndexAt\(project\.barMap, starts\[i\]\) \+ 1 \}\)\}/);
  });
});

