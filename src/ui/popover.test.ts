import { describe, expect, it } from "vitest";
import { POPOVER_GAP, POPOVER_MARGIN, placePopover, popoverKeyAction, popoverKeyPassesThrough } from "./popover";

const anchor = { left: 900, right: 930, top: 10, bottom: 40 };

describe("Lage eines Popovers am Anker", () => {
  it("unter dem Anker, rechtsbündig (end) bzw. linksbündig (start)", () => {
    expect(placePopover(anchor, 240, 150, 1440, 900, "end")).toEqual({ left: 930 - 240, top: 40 + POPOVER_GAP });
    expect(placePopover(anchor, 240, 150, 1440, 900, "start")).toEqual({ left: 900, top: 40 + POPOVER_GAP });
  });
  it("bleibt im Fenster: nach links bzw. rechts geschoben", () => {
    expect(placePopover({ left: 1400, right: 1430, top: 10, bottom: 40 }, 240, 150, 1440, 900, "start").left).toBe(1440 - POPOVER_MARGIN - 240);
    expect(placePopover({ left: 2, right: 30, top: 10, bottom: 40 }, 240, 150, 1440, 900, "end").left).toBe(POPOVER_MARGIN);
  });
  it("öffnet nach oben, wenn unten kein Platz ist, nie über den oberen Rand", () => {
    const low = { left: 100, right: 130, top: 800, bottom: 830 };
    expect(placePopover(low, 240, 150, 1440, 900, "start").top).toBe(800 - POPOVER_GAP - 150);
    const tall = placePopover({ left: 100, right: 130, top: 100, bottom: 130 }, 240, 2000, 1440, 900, "start");
    expect(tall.top).toBe(POPOVER_MARGIN);
  });
  it("breiter als das Fenster: am linken Rand", () => {
    expect(placePopover(anchor, 2000, 100, 1440, 900, "end").left).toBe(POPOVER_MARGIN);
  });
});

describe("Tasten im Popover", () => {
  it("Tab, Enter, Leertaste und ⌘/Strg+S gehen durch, alles andere fängt das Popover ab", () => {
    expect(popoverKeyPassesThrough("Tab")).toBe(true);
    expect(popoverKeyPassesThrough("Enter")).toBe(true);
    expect(popoverKeyPassesThrough(" ")).toBe(true);
    expect(popoverKeyPassesThrough("s", { meta: true })).toBe(true);
    expect(popoverKeyPassesThrough("S", { ctrl: true })).toBe(true);
    for (const k of ["Delete", "1", "z", "ArrowLeft", "s"]) expect(popoverKeyPassesThrough(k), k).toBe(false);
    expect(popoverKeyPassesThrough("z", { meta: true })).toBe(false);
  });
});


describe("Tasten-Aktion des Popovers", () => {
  const key = (k: string, m: { metaKey?: boolean; ctrlKey?: boolean } = {}) => ({ key: k, metaKey: false, ctrlKey: false, ...m });
  it("Esc schließt mit Fokus zurück zum Anker und geht nicht an die App (hebt sonst die Auswahl auf)", () => {
    expect(popoverKeyAction(key("Escape"))).toEqual({ close: true, refocus: true, stop: true, prevent: true });
  });
  it("App-Kürzel (Entf, 1–7, ⌘Z) werden abgefangen: stopPropagation, kein preventDefault", () => {
    for (const e of [key("Delete"), key("1"), key("z", { metaKey: true }), key("ArrowLeft")]) {
      expect(popoverKeyAction(e), e.key).toEqual({ close: false, refocus: false, stop: true, prevent: false });
    }
  });
  it("Tab, Enter, Leertaste und ⌘/Strg+S gehen durch", () => {
    for (const e of [key("Tab"), key("Enter"), key(" "), key("s", { metaKey: true }), key("s", { ctrlKey: true })]) {
      expect(popoverKeyAction(e), e.key).toEqual({ close: false, refocus: false, stop: false, prevent: false });
    }
  });
  it("vom Aufrufer durchgelassene Tasten (z. B. Ansichts-Kürzel) gehen an die App", () => {
    const pass = (e: { key: string }) => e.key === "2";
    expect(popoverKeyAction(key("2"), pass).stop).toBe(false);
    expect(popoverKeyAction(key("3"), pass).stop).toBe(true);
    // Esc schließt immer
    expect(popoverKeyAction(key("Escape"), () => true).close).toBe(true);
  });
});
