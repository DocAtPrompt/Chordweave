import { describe, expect, it } from "vitest";

// ■ Stop der Aufnahme (inputService.svelte.ts): die Akkorde wurden in der beim Sperren festgehaltenen Arbeitstonart
// erkannt. Gilt am Ende inzwischen eine andere Tonart (letzter Abschnitt während der Aufnahme gelöscht), müssen sie mit
// dieser Tonart angehängt werden (Wechsel) – also workKey vor dem Entsperren merken. Das Verhalten des Stores prüft
// store/projectKeys.test.ts; hier nur der Ablauf im Dienst (Quelltext, der Dienst braucht Audio und MIDI).
const src = Object.values(
  import.meta.glob<string>("/src/inputService.svelte.ts", { query: "?raw", import: "default", eager: true }),
)[0];

describe("Aufnahme anhängen", () => {
  it("stopRecording merkt die Arbeitstonart vor dem Entsperren und übergibt sie an insertMany", () => {
    const body = src.slice(src.indexOf("export function stopRecording"), src.indexOf("export function toggleRecording"));
    const keyAt = body.indexOf("const key = project.workKey;");
    expect(keyAt).toBeGreaterThan(0);
    const unlocks = [...body.matchAll(/unlockRecording\(\);/g)].map((m) => m.index!);
    // Das letzte Entsperren (nach finishRecording) kommt nach dem Merken.
    expect(Math.max(...unlocks)).toBeGreaterThan(keyAt);
    // mit den gespielten Tönen je Akkord (Bass und Lage wie gespielt)
    expect(body).toContain('project.insertMany(chords, beats, "append", false, key, meter, played)');
  });

  it("Übernehmen und Aufnahme geben die gespielten Töne weiter", () => {
    const take = src.slice(src.indexOf("export function take"), src.indexOf("// Akkord-Trigger"));
    expect(take).toContain("project.insertAfterReference(structuredClone(chord), undefined, false, tracker.lastNotes)");
    expect(src).toContain("chord: structuredClone(change.detection.chord), notes: [...detectedNotes] }");
    expect(src).toContain("initialNotes: recInitialNotes");
  });

  it("stopRecording merkt die Taktart des Aufnahme-Rasters vor dem Entsperren und übergibt sie an insertMany", () => {
    const body = src.slice(src.indexOf("export function stopRecording"), src.indexOf("export function toggleRecording"));
    const meterAt = body.indexOf("const meter = recTime.meter;");
    expect(meterAt).toBeGreaterThan(0);
    const unlocks = [...body.matchAll(/unlockRecording\(\);/g)].map((m) => m.index!);
    expect(Math.max(...unlocks)).toBeGreaterThan(meterAt);
  });
});

// Controller-Aktion „Aufnahme“: bewusst so, dass sie dem Umschalter Akkorde | Melodie folgt wie ● in der Transportzeile
// – derselbe Weg mit denselben Sperren; die Aufnahme-Einstellungen zeigen die tatsächlich laufende Art.
const ui = import.meta.glob<string>(["/src/ui/TransportBar.svelte", "/src/ui/RecordSettings.svelte"], {
  query: "?raw", import: "default", eager: true,
});
describe("Aufnahme der gewählten Art (● und Controller)", () => {
  it("ein gemeinsamer Weg toggleRecordOf: laufende Aufnahme stoppen, sonst die gewählte Art starten", () => {
    const fn = src.slice(src.indexOf("export function toggleRecordOf"), src.indexOf("\n}\n", src.indexOf("export function toggleRecordOf")));
    expect(fn).toContain("recordAction(kind, inputState.recording)");
    expect(fn).toContain("stopRecording()");
    expect(fn).toContain("void startRecording()");
    expect(fn).toContain("void startMelodyRecording()");
  });
  it("Controller-Aktion und ● nutzen ihn mit der gemerkten Art", () => {
    const action = src.slice(src.indexOf('case "record":'), src.indexOf('case "undo":'));
    expect(action).toContain("toggleRecordOf(uiSettings.recordKind)");
    expect(ui["/src/ui/TransportBar.svelte"]).toContain("toggleRecordOf(uiSettings.recordKind)");
  });
  it("Aufnahme-Einstellungen: während der Aufnahme deren Art", () => {
    expect(ui["/src/ui/RecordSettings.svelte"]).toContain("inputState.recording ? inputState.recKind : uiSettings.recordKind");
  });
});
