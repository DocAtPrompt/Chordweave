import { describe, expect, it } from "vitest";
import { ECHO_WINDOW_MS, EchoGuard, isEchoPort } from "./echo";

describe("isEchoPort", () => {
  it("Eingang mit dem Namen des Ausgangs (IAC-Bus) ist ein Echo", () => {
    expect(isEchoPort("IAC-Treiber Bus 1", "IAC-Treiber Bus 1")).toBe(true);
    expect(isEchoPort(" IAC-Treiber Bus 1", "IAC-Treiber Bus 1 ")).toBe(true);
    expect(isEchoPort("KeyLab 61", "IAC-Treiber Bus 1")).toBe(false);
    expect(isEchoPort("IAC-Treiber Bus 1", null)).toBe(false);
    expect(isEchoPort(undefined, "x")).toBe(false);
    expect(isEchoPort("", "")).toBe(false);
  });

  it("virtuelle Anschlüsse der Desktop-App: „Chordweave In“ ist das Echo von „Chordweave“", () => {
    expect(isEchoPort("Chordweave In", "Chordweave")).toBe(true);
    expect(isEchoPort("Chordweave", "Chordweave In")).toBe(false);
    expect(isEchoPort("Chordweave In", "IAC-Treiber Bus 1")).toBe(false);
    expect(isEchoPort("MPK mini 3", "Chordweave")).toBe(false);
  });
});

describe("EchoGuard", () => {
  it("verwirft selbst gesendete Nachrichten innerhalb des Fensters, jede nur einmal", () => {
    expect(ECHO_WINDOW_MS).toBe(30);
    const g = new EchoGuard();
    g.record([0x90, 60, 100], 1000);
    expect(g.isEcho([0x90, 60, 100], 1010)).toBe(true);
    expect(g.isEcho([0x90, 60, 100], 1011)).toBe(false); // verbraucht
    g.record([0x90, 62, 100], 1000);
    expect(g.isEcho([0x90, 62, 100], 1031)).toBe(false); // zu spät
    expect(g.isEcho([0x90, 64, 100], 1000)).toBe(false); // nie gesendet
  });

  it("vorausgeplante Nachrichten zählen ab ihrer Auslieferungszeit", () => {
    const g = new EchoGuard();
    g.record([0x90, 60, 101], 1100, 1000);
    g.record([0x90, 62, 101], 1000, 1000);
    g.record([0x90, 64, 101], 1150, 1001); // späteres Planen verdrängt frühere, noch nicht zurückgekehrte Einträge nicht
    expect(g.isEcho([0x90, 62, 101], 1004)).toBe(true);
    expect(g.isEcho([0x90, 60, 101], 1000)).toBe(false);
    expect(g.isEcho([0x90, 60, 101], 1105)).toBe(true);
  });

  it("vergleicht Kanal und Notenwert; Velocity und Note-Off-Form sind egal", () => {
    const g = new EchoGuard();
    g.record([0x90, 60, 100], 0);
    expect(g.isEcho([0x91, 60, 100], 5)).toBe(false);
    expect(g.isEcho([0x90, 60, 64], 5)).toBe(true);
    g.record([0x80, 60, 0], 10);
    expect(g.isEcho([0x90, 60, 0], 12)).toBe(true);
    g.record([0xb0, 64, 127], 20);
    expect(g.isEcho([0xb0, 64, 0], 21)).toBe(false);
    expect(g.isEcho([0xb0, 64, 127], 21)).toBe(true);
  });

  it("ignoriert Unerwartetes ohne zu werfen", () => {
    const g = new EchoGuard();
    g.record([], 0);
    g.record([0xf8], 0);
    expect(g.isEcho([], 0)).toBe(false);
    expect(g.isEcho([0xf8], 0)).toBe(false);
  });
});

describe("EchoGuard.filter (Paarbildung je Port)", () => {
  it("Note-Off nur verworfen, wenn das zugehörige Note-On als Echo verworfen wurde", () => {
    const g = new EchoGuard();
    g.record([0x90, 60, 100], 1000);
    g.record([0x80, 60, 0], 1500, 1000);
    expect(g.filter([0x90, 60, 100], 1005, "iac")).toBe(true);
    expect(g.filter([0x80, 60, 0], 1505, "iac")).toBe(true);
  });

  it("Note-Off zu einem durchgelassenen Note-On geht durch, auch wenn es einem gesendeten gleicht (kein hängender Ton)", () => {
    const g = new EchoGuard();
    g.record([0x80, 60, 0], 1500, 1000);
    expect(g.filter([0x90, 60, 100], 1000, "iac")).toBe(false); // vom Nutzer
    expect(g.filter([0x80, 60, 0], 1500, "iac")).toBe(false);
  });

  it("Paare gelten je Port", () => {
    const g = new EchoGuard();
    g.record([0x90, 60, 100], 1000);
    g.record([0x80, 60, 0], 1500, 1000);
    expect(g.filter([0x90, 60, 100], 1000, "iac")).toBe(true);
    expect(g.filter([0x80, 60, 0], 1500, "andere")).toBe(false);
  });

  it("neues Note-On des Nutzers hebt ein offenes Echo-Paar derselben Note auf", () => {
    const g = new EchoGuard();
    g.record([0x90, 60, 100], 1000);
    g.record([0x80, 60, 0], 1100, 1000);
    expect(g.filter([0x90, 60, 100], 1000, "iac")).toBe(true);
    expect(g.filter([0x90, 60, 80], 1090, "iac")).toBe(false); // Nutzer
    expect(g.filter([0x80, 60, 0], 1100, "iac")).toBe(false);
  });

  it("Sustain-Pedal (CC 64) wie Noten gepaart: Loslassen hängt nie", () => {
    const g = new EchoGuard();
    g.record([0xb0, 64, 0], 1000);
    expect(g.filter([0xb0, 64, 127], 990, "iac")).toBe(false); // Nutzer tritt
    expect(g.filter([0xb0, 64, 0], 1000, "iac")).toBe(false); // gleicht dem gesendeten, geht aber durch
    g.record([0xb0, 64, 127], 2000);
    g.record([0xb0, 64, 0], 2100, 2000);
    expect(g.filter([0xb0, 64, 127], 2000, "iac")).toBe(true);
    expect(g.filter([0xb0, 64, 0], 2100, "iac")).toBe(true);
  });

  it("andere Controller", () => {
    const g = new EchoGuard();
    g.record([0xb0, 1, 50], 0);
    expect(g.filter([0xb0, 1, 50], 5, "iac")).toBe(true);
    expect(g.filter([0xb0, 1, 50], 6, "iac")).toBe(false);
  });
});
