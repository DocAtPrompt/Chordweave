import { describe, expect, it } from "vitest";
import { VIEW_AREAS, viewShortcut } from "./view";
import { FIELD_KEY_MS, FieldKeyStamp, VIEW_TOGGLE_GUARD_MS, ViewToggleGuard } from "./viewGuard";

describe("Ansichts-Kürzel", () => {
  const ev = (code: string, m: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>>) => ({
    code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...m,
  });
  it("Mac: ⌘⌥1/2/3 → Palette, Seitenleiste, Pattern-Editor (über event.code)", () => {
    expect(viewShortcut(ev("Digit1", { metaKey: true, altKey: true }), true)).toBe("palette");
    expect(viewShortcut(ev("Digit2", { metaKey: true, altKey: true }), true)).toBe("side");
    expect(viewShortcut(ev("Digit3", { metaKey: true, altKey: true }), true)).toBe("pattern");
  });
  it("Windows/Linux: Strg+Umschalt+1/2/3", () => {
    expect(viewShortcut(ev("Digit1", { ctrlKey: true, shiftKey: true }), false)).toBe("palette");
    expect(viewShortcut(ev("Digit3", { ctrlKey: true, shiftKey: true }), false)).toBe("pattern");
  });
  it("andere Kombinationen nicht (⌥1 = Zwischendominante, ⌘1 = Browser, Strg+Alt = AltGr)", () => {
    expect(viewShortcut(ev("Digit1", { altKey: true }), true)).toBeNull();
    expect(viewShortcut(ev("Digit1", { metaKey: true }), true)).toBeNull();
    expect(viewShortcut(ev("Digit1", { metaKey: true, altKey: true, shiftKey: true }), true)).toBeNull();
    expect(viewShortcut(ev("Digit1", { ctrlKey: true, shiftKey: true }), true)).toBeNull();
    expect(viewShortcut(ev("Digit1", { ctrlKey: true, altKey: true }), false)).toBeNull();
    expect(viewShortcut(ev("Digit1", { metaKey: true, altKey: true }), false)).toBeNull();
    expect(viewShortcut(ev("Digit4", { metaKey: true, altKey: true }), true)).toBeNull();
    expect(viewShortcut(ev("Numpad1", { ctrlKey: true, shiftKey: true }), false)).toBeNull();
  });
});

describe("Bereiche der Ansicht", () => {
  it("Reihenfolge wie die Kürzel 1–3", () => {
    expect(VIEW_AREAS).toEqual(["palette", "side", "pattern"]);
  });
});

describe("Schutz gegen doppeltes Umschalten", () => {
  it("ein zweiter Aufruf desselben Bereichs innerhalb von 150 ms gilt nicht, ein anderer Bereich schon", () => {
    const guard = new ViewToggleGuard();
    expect(VIEW_TOGGLE_GUARD_MS).toBe(150);
    expect(guard.accept("palette", 1000)).toBe(true);
    expect(guard.accept("palette", 1100)).toBe(false);
    expect(guard.accept("side", 1100)).toBe(true);
    expect(guard.accept("palette", 1149)).toBe(false);
    // gemessen ab dem letzten angenommenen Aufruf
    expect(guard.accept("palette", 1150)).toBe(true);
    expect(guard.accept("palette", 1400)).toBe(true);
  });
});

describe("Menü „Darstellung“ nach einem Kürzel aus einem Feld", () => {
  // Das Menü unterscheidet Kürzel und Mausklick nicht. Die Seite sieht das Kürzel zuerst (WKWebView): kam es aus einem
  // Text-/Zahlenfeld bzw. einer Auswahlliste, merkt sie sich den Zeitpunkt, und das Menü lehnt kurz danach ab. Ein
  // Mausklick ins Menü bei fokussiertem Feld wirkt dagegen.
  it("eine Marke sperrt genau die nächste Menü-Aktion innerhalb einer Sekunde (auch unter Last)", () => {
    const stamp = new FieldKeyStamp();
    expect(FIELD_KEY_MS).toBe(1000);
    expect(stamp.consume(1000)).toBe(false);
    stamp.mark(1000);
    expect(stamp.consume(1999)).toBe(true);
    // verbraucht: ein Mausklick danach wirkt
    expect(stamp.consume(2000)).toBe(false);
    stamp.mark(3000);
    expect(stamp.consume(4000)).toBe(false);
  });
});
