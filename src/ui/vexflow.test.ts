import { afterEach, describe, expect, it, vi } from "vitest";

// VexFlow selbst wird nicht gebraucht: nur das Nachladen samt Warten auf die Schriften.
vi.mock("vexflow/bravura", () => ({ marker: "vexflow" }));

const fonts = { load: vi.fn<(font: string) => Promise<unknown[]>>() };
(globalThis as Record<string, unknown>).document = { fonts };

afterEach(() => {
  vi.useRealTimers();
  vi.resetModules();
});

describe("loadVexFlow", () => {
  it("bricht nach dem Zeitlimit mit Fehler ab; der nächste Aufruf lädt neu", async () => {
    vi.useFakeTimers();
    const { loadVexFlow, LOAD_TIMEOUT_MS } = await import("./vexflow");
    fonts.load.mockReturnValue(new Promise(() => {})); // Schrift kommt nie
    const first = loadVexFlow();
    expect(loadVexFlow()).toBe(first); // derselbe Ladevorgang
    const failed = expect(first).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS);
    await failed;
    fonts.load.mockResolvedValue([{}]);
    const mod = await loadVexFlow();
    expect((mod as unknown as { marker: string }).marker).toBe("vexflow");
  });

  it("vor dem Zeitlimit geladen: kein Fehler danach", async () => {
    vi.useFakeTimers();
    const { loadVexFlow, loadedVexFlow, LOAD_TIMEOUT_MS } = await import("./vexflow");
    fonts.load.mockResolvedValue([{}]);
    const mod = await loadVexFlow();
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS * 2);
    expect(loadedVexFlow()).toBe(mod);
    await expect(loadVexFlow()).resolves.toBe(mod);
  });
});
