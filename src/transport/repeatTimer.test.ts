import { describe, expect, it } from "vitest";
import { RepeatTimer, type TimeoutClock } from "./repeatTimer";

/** Uhr wie der Tone-Kontext: fällige Timeouts laufen bei `run`, zurückgenommene nicht. */
class FakeClock implements TimeoutClock {
  now = 0;
  private next = 0;
  pending = new Map<number, { fn: () => void; at: number }>();
  setTimeout(fn: () => void, seconds: number): number {
    this.pending.set(++this.next, { fn, at: this.now + seconds });
    return this.next;
  }
  clearTimeout(id: number): void {
    this.pending.delete(id);
  }
  run(to: number): void {
    for (;;) {
      const due = [...this.pending].filter(([, e]) => e.at <= to).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.pending.delete(due[0]);
      this.now = due[1].at;
      due[1].fn();
    }
    this.now = to;
  }
}

describe("RepeatTimer", () => {
  it("ruft wiederholt auf, bis gestoppt", () => {
    const clock = new FakeClock();
    let n = 0;
    const t = new RepeatTimer(clock, () => n++, 0.02);
    t.start();
    t.start(); // kein zweites
    clock.run(0.1);
    expect(n).toBe(5);
    t.stop();
    clock.run(1);
    expect(n).toBe(5);
    expect(clock.pending.size).toBe(0);
  });
  it("lässt sich aus dem eigenen Callback heraus stoppen (kein ewiges Intervall)", () => {
    const clock = new FakeClock();
    let n = 0;
    const t = new RepeatTimer(clock, () => { if (++n === 3) t.stop(); }, 0.02);
    t.start();
    clock.run(1);
    expect(n).toBe(3);
    expect(t.running).toBe(false);
    expect(clock.pending.size).toBe(0);
  });
  it("Stopp und Neustart im Callback ergeben genau eine Kette", () => {
    const clock = new FakeClock();
    let n = 0;
    const t = new RepeatTimer(clock, () => { if (++n === 2) { t.stop(); t.start(); } }, 0.02);
    t.start();
    clock.run(0.2);
    expect(n).toBe(10);
    expect(clock.pending.size).toBe(1);
  });
  it("viele Start/Stopp-Zyklen hinterlassen keine Timeouts", () => {
    const clock = new FakeClock();
    let n = 0;
    const t = new RepeatTimer(clock, () => { n++; t.stop(); }, 0.02);
    for (let i = 0; i < 50; i++) { t.start(); clock.run(clock.now + 0.05); }
    expect(n).toBe(50);
    expect(clock.pending.size).toBe(0);
  });
});
