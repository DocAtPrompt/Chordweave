import { describe, expect, it } from "vitest";
import { allNotesOff, isRealtime, noteOff, noteOn, parseMessage } from "./messages";

describe("MIDI-Nachrichten", () => {
  it("baut Note-On mit Kanal und Velocity", () => {
    expect(noteOn(1, 60, 0.8)).toEqual([0x90, 60, 102]);
    expect(noteOn(16, 60, 1)).toEqual([0x9f, 60, 127]);
    expect(noteOn(1, 60, 0)).toEqual([0x90, 60, 1]);
  });
  it("baut Note-Off", () => {
    expect(noteOff(2, 64)).toEqual([0x81, 64, 0]);
  });
  it("baut All-Notes-Off", () => {
    expect(allNotesOff(3)).toEqual([0xb2, 123, 0]);
  });
  it("verwirft Noten außerhalb 0..127 statt sie umzubrechen", () => {
    expect(noteOn(1, 128, 0.8)).toBeNull();
    expect(noteOn(1, -1, 0.8)).toBeNull();
    expect(noteOff(1, 130)).toBeNull();
    expect(noteOff(1, -5)).toBeNull();
    expect(noteOn(1, 0, 0.8)).toEqual([0x90, 0, 102]);
    expect(noteOff(1, 127)).toEqual([0x80, 127, 0]);
  });
  it("begrenzt den Kanal", () => {
    expect(noteOff(0, 60)?.[0]).toBe(0x80);
    expect(noteOff(99, 60)?.[0]).toBe(0x8f);
  });
});

describe("parseMessage", () => {
  it("liest Note-On mit Kanal und Velocity", () => {
    expect(parseMessage([0x90, 60, 100])).toEqual({ type: "noteOn", channel: 1, note: 60, velocity: 100 });
    expect(parseMessage(new Uint8Array([0x9f, 0, 1]))).toEqual({ type: "noteOn", channel: 16, note: 0, velocity: 1 });
  });
  it("liest Note-Off und Note-On mit Velocity 0 als Note-Off", () => {
    expect(parseMessage([0x81, 64, 40])).toEqual({ type: "noteOff", channel: 2, note: 64, velocity: 40 });
    expect(parseMessage([0x93, 64, 0])).toEqual({ type: "noteOff", channel: 4, note: 64, velocity: 0 });
  });
  it("liest Controller, Program Change und Pitchbend", () => {
    expect(parseMessage([0xb0, 64, 127])).toEqual({ type: "cc", channel: 1, controller: 64, value: 127 });
    expect(parseMessage([0xc9, 5])).toEqual({ type: "programChange", channel: 10, program: 5 });
    expect(parseMessage([0xe0, 0, 64])).toEqual({ type: "pitchBend", channel: 1, value: 0 });
    expect(parseMessage([0xe1, 0, 0])).toEqual({ type: "pitchBend", channel: 2, value: -8192 });
    expect(parseMessage([0xe1, 127, 127])).toEqual({ type: "pitchBend", channel: 2, value: 8191 });
  });
  it("ignoriert unbekannte oder kaputte Bytes, ohne zu werfen", () => {
    expect(parseMessage([])).toBeNull();
    expect(parseMessage([0xf0, 1, 2, 0xf7])).toBeNull(); // SysEx
    expect(parseMessage([0xd0, 30])).toBeNull(); // Kanal-Aftertouch
    expect(parseMessage([0xa0, 60, 30])).toBeNull(); // polyphoner Aftertouch
    expect(parseMessage([0x90, 60])).toBeNull(); // zu kurz
    expect(parseMessage([0x90, 200, 10])).toBeNull(); // Datenbyte > 127
    expect(parseMessage([60, 64, 0])).toBeNull(); // kein Statusbyte
    expect(parseMessage([0x90, 1.5, 3])).toBeNull();
    expect(parseMessage(null as unknown as number[])).toBeNull();
  });
});

describe("parseMessage – Echtzeit und Song Position", () => {
  it("liest Clock, Start, Continue und Stop", () => {
    expect(parseMessage([0xf8])).toEqual({ type: "clock" });
    expect(parseMessage([0xfa])).toEqual({ type: "start" });
    expect(parseMessage([0xfb])).toEqual({ type: "continue" });
    expect(parseMessage([0xfc])).toEqual({ type: "stop" });
  });
  it("liest Song Position in 16teln (LSB zuerst)", () => {
    expect(parseMessage([0xf2, 0, 0])).toEqual({ type: "songPosition", sixteenths: 0 });
    expect(parseMessage([0xf2, 16, 0])).toEqual({ type: "songPosition", sixteenths: 16 });
    expect(parseMessage([0xf2, 0, 1])).toEqual({ type: "songPosition", sixteenths: 128 });
    expect(parseMessage([0xf2, 127, 127])).toEqual({ type: "songPosition", sixteenths: 16383 });
  });
  it("ignoriert übrige Systemnachrichten und kaputte Song Position", () => {
    expect(parseMessage([0xfe])).toBeNull(); // Active Sensing
    expect(parseMessage([0xff])).toBeNull(); // Reset
    expect(parseMessage([0xf1, 3])).toBeNull(); // MTC-Viertelframe
    expect(parseMessage([0xf9])).toBeNull(); // undefiniert
    expect(parseMessage([0xf2, 5])).toBeNull(); // zu kurz
    expect(parseMessage([0xf2, 128, 0])).toBeNull();
  });
  it("erkennt Echtzeit-Nachrichten", () => {
    expect(isRealtime({ type: "clock" })).toBe(true);
    expect(isRealtime({ type: "songPosition", sixteenths: 4 })).toBe(true);
    expect(isRealtime({ type: "noteOn", channel: 1, note: 60, velocity: 1 })).toBe(false);
  });
});
