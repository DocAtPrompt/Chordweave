import { afterEach, describe, expect, it, vi } from "vitest";
import { KOFI_URL } from "../links";

const h = vi.hoisted(() => ({ desktop: false, opened: [] as string[] }));
vi.mock("../platform/detect", () => ({ isDesktop: () => h.desktop }));
vi.mock("../platform/desktop/files", () => ({
  openExternal: async (url: string) => {
    h.opened.push(url);
  },
}));

const { openExternal } = await import("./externalLink");

afterEach(() => {
  vi.unstubAllGlobals();
  h.opened = [];
});

describe("Externe Links", () => {
  it("Desktop öffnet über das System", async () => {
    h.desktop = true;
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    await openExternal(KOFI_URL);
    expect(h.opened).toEqual([KOFI_URL]);
    expect(open).not.toHaveBeenCalled();
  });

  it("Browser öffnet neuen Tab ohne Opener", async () => {
    h.desktop = false;
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    await openExternal(KOFI_URL);
    expect(open).toHaveBeenCalledWith(KOFI_URL, "_blank", "noopener");
    expect(h.opened).toEqual([]);
  });
});
