import { describe, expect, it } from "vitest";
import { History } from "./history";

describe("History", () => {
  it("macht rückgängig und wiederholt", () => {
    const h = new History<number>();
    h.push(1);
    h.push(2);
    expect(h.undo(3)).toBe(2);
    expect(h.undo(2)).toBe(1);
    expect(h.undo(1)).toBeNull();
    expect(h.redo(1)).toBe(2);
    expect(h.redo(2)).toBe(3);
    expect(h.redo(3)).toBeNull();
  });
  it("verwirft Redo nach neuer Aktion", () => {
    const h = new History<number>();
    h.push(1);
    h.undo(2);
    h.push(5);
    expect(h.canRedo).toBe(false);
  });
  it("begrenzt die Tiefe", () => {
    const h = new History<number>(2);
    h.push(1);
    h.push(2);
    h.push(3);
    expect(h.undo(4)).toBe(3);
    expect(h.undo(3)).toBe(2);
    expect(h.undo(2)).toBeNull();
  });
});
