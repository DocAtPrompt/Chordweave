import { describe, expect, it, vi } from "vitest";
import { distinctSampleCount, okOnlyStorage, samplesAvailable, type CacheLike } from "./sampleLoading";

describe("samplesAvailable", () => {
  it("verlangt mindestens die Hälfte der Samples", () => {
    expect(samplesAvailable(5, 10)).toBe(true);
    expect(samplesAvailable(4, 10)).toBe(false);
    expect(samplesAvailable(10, 10)).toBe(true);
  });
  it("gilt ohne Samples als nicht verfügbar", () => {
    expect(samplesAvailable(0, 0)).toBe(false);
  });
});

describe("distinctSampleCount", () => {
  it("zählt jedes Sample nur einmal über alle Gruppen", () => {
    const preset = {
      groups: [
        { regions: [{ sample: "a" }, { sample: "b" }] },
        { regions: [{ sample: "b" }, { sample: "c" }] },
      ],
    };
    expect(distinctSampleCount(preset)).toBe(3);
    expect(distinctSampleCount({ groups: [] })).toBe(0);
  });
});

function fakeCache(): CacheLike & { store: Map<string, Response> } {
  const store = new Map<string, Response>();
  return {
    store,
    match: async (url) => store.get(url)?.clone(),
    put: async (url, r) => void store.set(url, r),
  };
}

describe("okOnlyStorage", () => {
  it("legt nur erfolgreiche Antworten im Cache ab", async () => {
    const cache = fakeCache();
    const fetchFn = vi.fn(async (url: string) =>
      url.endsWith("ok") ? new Response("daten", { status: 200 }) : new Response("fehlt", { status: 404 }),
    );
    const storage = okOnlyStorage(fetchFn, async () => cache);
    expect((await storage.fetch("x/ok")).status).toBe(200);
    expect((await storage.fetch("x/weg")).status).toBe(404);
    expect([...cache.store.keys()]).toEqual(["x/ok"]);
  });

  it("liefert Treffer aus dem Cache ohne Netz und fragt Fehler erneut an", async () => {
    const cache = fakeCache();
    const fetchFn = vi.fn(async () => new Response("fehlt", { status: 500 }));
    cache.store.set("x/ok", new Response("gecacht", { status: 200 }));
    const storage = okOnlyStorage(fetchFn, async () => cache);
    expect(await (await storage.fetch("x/ok")).text()).toBe("gecacht");
    expect(fetchFn).not.toHaveBeenCalled();
    await storage.fetch("x/weg");
    await storage.fetch("x/weg");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("lädt direkt, wenn kein Cache verfügbar ist oder er versagt", async () => {
    const fetchFn = vi.fn(async () => new Response("netz", { status: 200 }));
    expect(await (await okOnlyStorage(fetchFn, null).fetch("u")).text()).toBe("netz");
    const broken = okOnlyStorage(fetchFn, () => Promise.reject(new Error("kein Cache")));
    expect(await (await broken.fetch("u")).text()).toBe("netz");
  });
});
