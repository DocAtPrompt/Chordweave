import { describe, expect, it } from "vitest";
import { allowsNativeContextMenu } from "./contextMenu";

const el = (tagName: string, extra: { type?: string; isContentEditable?: boolean } = {}) => ({ tagName, ...extra });

describe("allowsNativeContextMenu", () => {
  it("Text- und Zahlenfelder behalten das Browser-Menü", () => {
    for (const type of ["text", "number", "search", "email", "url", "password", "tel", "TEXT"]) {
      expect(allowsNativeContextMenu(el("INPUT", { type })), type).toBe(true);
    }
    // Ohne type-Attribut ist ein input ein Textfeld.
    expect(allowsNativeContextMenu(el("input"))).toBe(true);
  });

  it("Textbereiche und bearbeitbare Inhalte behalten das Browser-Menü", () => {
    expect(allowsNativeContextMenu(el("TEXTAREA"))).toBe(true);
    expect(allowsNativeContextMenu(el("DIV", { isContentEditable: true }))).toBe(true);
    expect(allowsNativeContextMenu(el("SPAN", { isContentEditable: true }))).toBe(true);
  });

  it("überall sonst wird es unterdrückt", () => {
    expect(allowsNativeContextMenu(null)).toBe(false);
    for (const tag of ["DIV", "BUTTON", "SELECT", "SVG", "path", "LABEL", "BODY"]) {
      expect(allowsNativeContextMenu(el(tag)), tag).toBe(false);
    }
    for (const type of ["checkbox", "radio", "range", "color", "button", "submit", "file"]) {
      expect(allowsNativeContextMenu(el("INPUT", { type })), type).toBe(false);
    }
  });
});
