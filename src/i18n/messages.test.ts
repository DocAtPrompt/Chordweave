import { describe, expect, it } from "vitest";
import { de } from "./de";
import { en } from "./en";
import { placeholders } from "./translate";

type Tree = { [k: string]: string | Tree };

function leaves(t: Tree, prefix = ""): [string, string][] {
  return Object.entries(t).flatMap(([k, v]) =>
    typeof v === "string" ? [[prefix + k, v] as [string, string]] : leaves(v, `${prefix}${k}.`),
  );
}

describe("Texte DE/EN", () => {
  const d = new Map(leaves(de as unknown as Tree));
  const e = new Map(leaves(en as unknown as Tree));
  it("haben dieselben Schlüssel", () => {
    expect([...e.keys()].sort()).toEqual([...d.keys()].sort());
  });
  it("haben je Schlüssel dieselben Platzhalter", () => {
    const diff = [...d].filter(([k, v]) => {
      const a = [...new Set(placeholders(v))];
      const b = [...new Set(placeholders(e.get(k) ?? ""))];
      return a.join() !== b.join();
    });
    expect(diff.map(([k]) => k)).toEqual([]);
  });
  it("haben keine leeren Texte", () => {
    expect([...d, ...e].filter(([, v]) => !v.trim()).map(([k]) => k)).toEqual([]);
  });
});
