import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTOSAVE_BACKUP_KEY, AUTOSAVE_DIRTY_KEY, AUTOSAVE_KEY, Autosave, type KeyValueStore } from "./autosave";

function memory(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

describe("Autosave", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("speichert gebündelt nach der Pause", () => {
    const store = memory();
    const a = new Autosave(store, () => {}, 1000);
    a.schedule("1");
    vi.advanceTimersByTime(500);
    a.schedule("2");
    vi.advanceTimersByTime(999);
    expect(store.data.size).toBe(0);
    vi.advanceTimersByTime(1);
    expect(store.data.get(AUTOSAVE_KEY)).toBe("2");
    expect(a.load()).toBe("2");
  });
  it("pausiert nach einem Speicherfehler und meldet ihn einmal", () => {
    const onError = vi.fn();
    const a = new Autosave({ getItem: () => null, setItem: () => { throw new Error("Quota"); } }, onError, 10);
    a.schedule("x");
    vi.advanceTimersByTime(10);
    a.schedule("y");
    vi.advanceTimersByTime(10);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(a.paused).toBe(true);
  });
  it("arbeitet ohne Speicher still", () => {
    const a = new Autosave(null, () => {});
    a.schedule("x");
    expect(a.load()).toBeNull();
  });
  it("sichert einen nicht lesbaren Stand unter eigenem Schlüssel", () => {
    const store = memory();
    const a = new Autosave(store, () => {});
    expect(a.backup("kaputt")).toBe(true);
    expect(store.data.get(AUTOSAVE_BACKUP_KEY)).toBe("kaputt");
    expect(AUTOSAVE_BACKUP_KEY).toBe("chord-progressions:autosave-backup");
    const full = new Autosave({ getItem: () => null, setItem: () => { throw new Error("voll"); } }, () => {});
    expect(full.backup("x")).toBe(false);
    expect(new Autosave(null, () => {}).backup("x")).toBe(false);
  });
  it("schreibt einen ausstehenden Stand bei flush sofort", () => {
    const store = memory();
    const a = new Autosave(store, () => {}, 1000);
    a.flush();
    expect(store.data.size).toBe(0);
    a.schedule("offen");
    a.flush();
    expect(store.data.get(AUTOSAVE_KEY)).toBe("offen");
    store.data.clear();
    vi.advanceTimersByTime(1000);
    expect(store.data.size).toBe(0);
    a.flush();
    expect(store.data.size).toBe(0);
  });

  it("merkt mit dem Stand, ob er ungesichert war („1“ bzw. kein Eintrag)", () => {
    const store = { ...memory(), removeItem(k: string) { this.data.delete(k); } };
    const a = new Autosave(store, () => {}, 1000);
    a.schedule("A", true);
    expect(store.data.has(AUTOSAVE_DIRTY_KEY)).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(store.data.get(AUTOSAVE_KEY)).toBe("A");
    expect(store.data.get(AUTOSAVE_DIRTY_KEY)).toBe("1");
    expect(a.loadDirty()).toBe(true);
    a.schedule("B", false);
    a.flush();
    expect(store.data.has(AUTOSAVE_DIRTY_KEY)).toBe(false);
    expect(a.loadDirty()).toBe(false);
    expect(AUTOSAVE_DIRTY_KEY).toBe("chord-progressions:autosave-dirty");
  });
  it("setDirty ändert den ausstehenden Merker bzw. schreibt ihn sofort, wenn nichts aussteht", () => {
    const store = { ...memory(), removeItem(k: string) { this.data.delete(k); } };
    const a = new Autosave(store, () => {}, 1000);
    a.schedule("A", true);
    a.setDirty(false);
    a.flush();
    expect(store.data.has(AUTOSAVE_DIRTY_KEY)).toBe(false);
    // Gespeichert (nichts steht aus): der gespeicherte Stand ist der aktuelle → Merker sofort.
    a.setDirty(true);
    expect(store.data.get(AUTOSAVE_DIRTY_KEY)).toBe("1");
    a.setDirty(false);
    expect(store.data.has(AUTOSAVE_DIRTY_KEY)).toBe(false);
  });
  it("ohne removeItem wird der Merker auf „0“ gesetzt", () => {
    const store = memory();
    const a = new Autosave(store, () => {}, 1000);
    a.schedule("A", true);
    a.flush();
    a.setDirty(false);
    expect(store.data.get(AUTOSAVE_DIRTY_KEY)).toBe("0");
    expect(a.loadDirty()).toBe(false);
  });
  it("saveNow schreibt den Stand sofort und verwirft einen ausstehenden älteren", () => {
    const store = memory();
    const a = new Autosave(store, () => {}, 1000);
    a.schedule("alt", true);
    a.saveNow("neu", false);
    expect(store.data.get(AUTOSAVE_KEY)).toBe("neu");
    expect(store.data.get(AUTOSAVE_DIRTY_KEY)).toBe("0");
    vi.advanceTimersByTime(2000);
    expect(store.data.get(AUTOSAVE_KEY)).toBe("neu");
    a.saveNow("x", true);
    expect(store.data.get(AUTOSAVE_DIRTY_KEY)).toBe("1");
  });
  it("saveNow schreibt nach einem Speicherfehler nicht mehr", () => {
    const store = memory();
    let fail = true;
    const a = new Autosave({ ...store, setItem: (k, v) => { if (fail) throw new Error("Quota"); store.setItem(k, v); } }, () => {}, 10);
    a.saveNow("x", false);
    fail = false;
    a.saveNow("y", false);
    expect(store.data.size).toBe(0);
  });
});
