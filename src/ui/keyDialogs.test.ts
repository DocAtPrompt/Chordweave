import { describe, expect, it } from "vitest";
import type { Key } from "../theory";
import {
  DEFAULT_SEMIS, clampSemitones, keyChangeHint, menuKeyPassesThrough, placeMenu, sectionShift, signedSemis, timelineMenuEntries,
  MENU_TEXT,
} from "./keyDialogs";
import { MESSAGES } from "../i18n/fmt";
import { translate } from "../i18n/translate";

const k = (tonic: string, scale = "major"): Key => ({ tonic, scale });

describe("Auswahl transponieren – Halbtöne", () => {
  it("rundet und begrenzt auf −11 … +11, ungültig → Standard +2", () => {
    expect(DEFAULT_SEMIS).toBe(2);
    expect(clampSemitones(3)).toBe(3);
    expect(clampSemitones(2.6)).toBe(3);
    expect(clampSemitones(-14)).toBe(-11);
    expect(clampSemitones(30)).toBe(11);
    expect(clampSemitones(Number.NaN)).toBe(2);
  });
  it("Anzeige mit Vorzeichen (typografisches Minus)", () => {
    expect(signedSemis(2)).toBe("+2");
    expect(signedSemis(-5)).toBe("−5");
    expect(signedSemis(0)).toBe("0");
  });
});

describe("Tonart ab hier – Verschiebung beim Transponieren", () => {
  it("kürzester Weg alte → neue Tonika (wie transposeSection)", () => {
    expect(sectionShift(k("C"), k("D"))).toBe(2);
    expect(sectionShift(k("C"), k("G"))).toBe(-5);
    expect(sectionShift(k("A", "minor"), k("C", "minor"))).toBe(3);
    expect(sectionShift(k("C#"), k("Db"))).toBe(0);
    expect(sectionShift(k("C"), k("F#"))).toBe(6);
  });
});

describe("Rechtsklick-Menü eines Timeline-Akkords", () => {
  it("„Tonartwechsel entfernen“ nur bei Wechsel am Akkord", () => {
    expect(timelineMenuEntries(false)).toEqual(["keyFromHere", "meterFromHere", "transpose"]);
    expect(timelineMenuEntries(true)).toEqual(["keyFromHere", "remove", "meterFromHere", "transpose"]);
  });
  it("„Taktartwechsel entfernen“ nur bei Taktartwechsel am Akkord (unabhängig vom Tonartwechsel)", () => {
    expect(timelineMenuEntries(false, true)).toEqual(["keyFromHere", "meterFromHere", "removeMeter", "transpose"]);
    expect(timelineMenuEntries(true, true)).toEqual(["keyFromHere", "remove", "meterFromHere", "removeMeter", "transpose"]);
  });
  it("„Akkord entfernen, Melodie behalten“ nur an einem Akkord, nicht an einem N.C.", () => {
    expect(timelineMenuEntries(false, false, true)).toEqual(["keyFromHere", "meterFromHere", "transpose", "clearChord"]);
    expect(timelineMenuEntries(false, false, false)).not.toContain("clearChord");
  });
  it("jeder Eintrag hat einen Text in beiden Sprachen", () => {
    for (const locale of ["de", "en"] as const) {
      for (const entry of timelineMenuEntries(true, true, true)) {
        const text = translate(MESSAGES[locale], locale, MENU_TEXT[entry]);
        expect(text).not.toBe(MENU_TEXT[entry]);
        expect(text.length).toBeGreaterThan(3);
      }
    }
  });
});

describe("Hinweis im Dialog „Tonart ab hier …“", () => {
  it("gleiche Tonart → unverändert; neu deuten → Deutung; transponieren → Verschiebung", () => {
    expect(keyChangeHint(k("C"), k("C"), "transpose")).toBe("unchanged");
    expect(keyChangeHint(k("D#"), k("Eb"), "transpose")).toBe("unchanged");
    expect(keyChangeHint(k("C"), k("D"), "reinterpret")).toBe("reinterpret");
    expect(keyChangeHint(k("C"), k("D"), "transpose")).toBe("transpose");
  });
  it("enharmonisch gleiche Tonika beim Transponieren → nur Schreibweise; gleicher Grundton, andere Skala → wie neu deuten", () => {
    expect(keyChangeHint(k("C#"), k("Db"), "transpose")).toBe("respell");
    expect(keyChangeHint(k("C#"), k("Db"), "reinterpret")).toBe("reinterpret");
    expect(keyChangeHint(k("C"), k("C", "minor"), "transpose")).toBe("reinterpret");
  });
});

describe("Rechtsklick-Menü der Timeline", () => {
  it("nur Tab, Enter und Leertaste gehen an die App weiter (keine Kürzel wie Entf, 1–7, ⌘Z bei offenem Menü)", () => {
    for (const key of ["Tab", "Enter", " "]) expect(menuKeyPassesThrough(key)).toBe(true);
    for (const key of ["Delete", "Backspace", "1", "7", "z", "q", "l", "Escape", "ArrowDown"]) expect(menuKeyPassesThrough(key)).toBe(false);
  });

  it("⌘S/Strg+S (auch mit Umschalt) gehen an die App (Speichern ändert die Folge nicht; sonst Browser-Dialog)", () => {
    expect(menuKeyPassesThrough("s", { meta: true })).toBe(true);
    expect(menuKeyPassesThrough("s", { ctrl: true })).toBe(true);
    expect(menuKeyPassesThrough("S", { meta: true })).toBe(true);
    expect(menuKeyPassesThrough("s")).toBe(false);
    for (const key of ["z", "Z", "y", "1", "Delete"]) {
      expect(menuKeyPassesThrough(key, { meta: true })).toBe(false);
      expect(menuKeyPassesThrough(key, { ctrl: true })).toBe(false);
    }
  });

  it("Lage: am Mauspunkt, sonst nach oben bzw. links ins Fenster geschoben", () => {
    // Platz genug
    expect(placeMenu(100, 100, 180, 90, 1000, 800)).toEqual({ left: 100, top: 100 });
    // unten zu wenig Platz → nach oben öffnen (Unterkante am Mauspunkt)
    expect(placeMenu(100, 780, 180, 90, 1000, 800)).toEqual({ left: 100, top: 690 });
    // rechts zu wenig Platz → nach links geschoben (Rand 4 px)
    expect(placeMenu(950, 100, 180, 90, 1000, 800)).toEqual({ left: 816, top: 100 });
    // Fenster niedriger als das Menü → oben am Rand
    expect(placeMenu(100, 50, 180, 90, 1000, 60)).toEqual({ left: 100, top: 4 });
  });
});
