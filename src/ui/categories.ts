import type { Category } from "../theory";

const CLASS: Record<Category, string> = {
  diatonic: "cat-diatonic",
  borrowed: "cat-borrowed",
  secondary: "cat-dominant",
  tritoneSub: "cat-dominant",
  passingDim: "cat-dominant",
  neapolitan: "cat-chromatic",
  chromatic: "cat-chromatic",
};

export function categoryClass(c: Category): string {
  return CLASS[c];
}
