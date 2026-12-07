import { describe, expect, it } from "vitest";
import { DeferredOpen } from "./deferredOpen";

function setup() {
  let busy = false;
  const opened: string[] = [];
  const q = new DeferredOpen(() => busy, (path) => opened.push(path));
  return { q, opened, setBusy: (v: boolean) => (busy = v) };
}

describe("DeferredOpen (Finder-Datei während eines Dateivorgangs)", () => {
  it("ohne laufenden Dateivorgang sofort öffnen", () => {
    const { q, opened } = setup();
    q.offer("/x/A.chordweave");
    expect(opened).toEqual(["/x/A.chordweave"]);
  });

  it("während eines Dateivorgangs zurückstellen und nach dessen Ende öffnen", () => {
    const { q, opened, setBusy } = setup();
    setBusy(true);
    q.offer("/x/A.chordweave");
    q.release();
    expect(opened).toEqual([]);
    setBusy(false);
    q.release();
    expect(opened).toEqual(["/x/A.chordweave"]);
    q.release();
    expect(opened).toEqual(["/x/A.chordweave"]);
  });

  it("mehrere zurückgestellte Dateien: die zuletzt übergebene gewinnt (ein Projekt zur Zeit)", () => {
    const { q, opened, setBusy } = setup();
    setBusy(true);
    q.offer("/x/A.chordweave");
    q.offer("/x/B.chordweave");
    setBusy(false);
    q.release();
    expect(opened).toEqual(["/x/B.chordweave"]);
  });
});
