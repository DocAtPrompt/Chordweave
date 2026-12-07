import { describe, expect, it } from "vitest";
import { ICONS } from "./icons";

// Wächter: `icons.ts` enthält nur Symbole, die eine Komponente per `<Icon name=…>` benutzt.
const sources = import.meta.glob<string>(["/src/**/*.svelte"], { query: "?raw", import: "default", eager: true });

/** Namen aus `<Icon name="x">` bzw. aus den Zeichenketten in `<Icon name={… ? "a" : "b"}>`. */
function usedIcons(): Set<string> {
  const used = new Set<string>();
  for (const text of Object.values(sources)) {
    for (const m of text.matchAll(/<Icon\b[^>]*?\bname=(?:"([^"]+)"|\{([^}]*)\})/g)) {
      if (m[1]) used.add(m[1]);
      for (const s of (m[2] ?? "").matchAll(/"([^"]+)"/g)) used.add(s[1]);
    }
  }
  return used;
}

describe("Symbole (Lucide)", () => {
  it("jedes Symbol in ICONS wird irgendwo benutzt", () => {
    const used = usedIcons();
    const unused = Object.keys(ICONS).filter((n) => !used.has(n));
    expect(unused).toEqual([]);
  });
  it("jedes benutzte Symbol steht in ICONS", () => {
    const missing = [...usedIcons()].filter((n) => !(n in ICONS));
    expect(missing).toEqual([]);
  });
});
