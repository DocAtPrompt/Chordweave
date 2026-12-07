import { afterEach, describe, expect, it, vi } from "vitest";
import { requestMidiAccess } from "./access";

describe("requestMidiAccess", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("NotSupportedError → nicht verfügbar, andere Fehler → verweigert", async () => {
    vi.stubGlobal("navigator", { requestMIDIAccess: () => Promise.reject(new DOMException("kein CoreMIDI", "NotSupportedError")) });
    expect((await requestMidiAccess()).status).toBe("unsupported");
    vi.stubGlobal("navigator", { requestMIDIAccess: () => Promise.reject(new DOMException("nein", "SecurityError")) });
    expect((await requestMidiAccess()).status).toBe("denied");
  });

  it("ohne requestMIDIAccess → nicht verfügbar", async () => {
    vi.stubGlobal("navigator", {});
    expect((await requestMidiAccess()).status).toBe("unsupported");
  });
});
