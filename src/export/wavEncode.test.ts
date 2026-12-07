import { describe, expect, it } from "vitest";
import { encodeWav } from "./wavEncode";

const text = (v: DataView, o: number, n: number) => String.fromCharCode(...Array.from({ length: n }, (_, i) => v.getUint8(o + i)));

describe("encodeWav", () => {
  const l = new Float32Array([0, 1, -1, 0.5]);
  const r = new Float32Array([0, -0.5, 2, -2]);

  it("schreibt einen gültigen 16-Bit-Header und Daten", () => {
    const v = new DataView(encodeWav([l, r], 44100, 16));
    expect(text(v, 0, 4)).toBe("RIFF");
    expect(text(v, 8, 4)).toBe("WAVE");
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(44100);
    expect(v.getUint32(28, true)).toBe(44100 * 4);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(4 * 4);
    expect(v.byteLength).toBe(44 + 16);
    expect(v.getInt16(44 + 4, true)).toBe(32767);
    expect(v.getInt16(44 + 6, true)).toBe(-16383);
  });
  it("begrenzt Werte außerhalb von -1..1", () => {
    const v = new DataView(encodeWav([l, r], 44100, 16));
    expect(v.getInt16(44 + 10, true)).toBe(32767);
    expect(v.getInt16(44 + 14, true)).toBe(-32767);
  });
  it("schreibt 24 Bit little-endian", () => {
    const v = new DataView(encodeWav([new Float32Array([1, -1])], 48000, 24));
    expect(v.getUint16(34, true)).toBe(24);
    expect(v.getUint16(32, true)).toBe(3);
    expect(v.byteLength).toBe(44 + 6);
    const s24 = (o: number) => (v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getInt8(o + 2) << 16));
    expect(s24(44)).toBe(0x7fffff);
    expect(s24(47)).toBe(-0x7fffff);
  });
});
