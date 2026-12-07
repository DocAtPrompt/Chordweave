import { describe, expect, it } from "vitest";

// Melodie-Eingabe im Eingabe-Dienst. Die Logik prüfen die reinen Module (input/melodyRecorder, input/stepEntry,
// input/melodyRoute); hier nur der Ablauf im Dienst (Quelltext, der Dienst braucht Audio und MIDI).
const src = Object.values(
  import.meta.glob<string>("/src/inputService.svelte.ts", { query: "?raw", import: "default", eager: true }),
)[0];
const services = Object.values(
  import.meta.glob<string>("/src/services.svelte.ts", { query: "?raw", import: "default", eager: true }),
)[0];
const clock = Object.values(
  import.meta.glob<string>("/src/clockService.svelte.ts", { query: "?raw", import: "default", eager: true }),
)[0];
const body = (from: string, to: string, text = src) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from) + from.length));

describe("MIDI-Weg während der Melodie-Eingabe", () => {
  it("Thru über routeMidi (Melodie-Kanal), Melodie-Töne erreichen die Akkord-Erkennung nicht", () => {
    const msg = body("function onMidiMessage", "function onInputPortsChanged");
    const controller = msg.indexOf("if (onControllerEvent(ev)) return;");
    const route = msg.indexOf("routeMidi(msg.type");
    const melody = msg.indexOf('if (route.notes === "melody")');
    const tracker = msg.indexOf('held.press("midi"');
    // Zone und Pads (Controller) zuerst – sie bleiben Live-Auslöser; dann Thru, dann Melodie vor dem Tracker
    expect(controller).toBeGreaterThan(0);
    expect(route).toBeGreaterThan(controller);
    expect(msg).toContain("melodyChannel: midiState.melodyChannel");
    expect(melody).toBeGreaterThan(route);
    expect(tracker).toBeGreaterThan(melody);
    expect(msg.slice(melody, tracker)).toContain("return;");
    expect(msg).not.toContain("thruBytes(msg, midiOut.channel)");
  });

  it("Melodie-Kanal neben dem Akkord-Kanal (Vorgabe 2)", () => {
    expect(services).toMatch(/channel: 1,\n {2}melodyChannel: 2,/);
  });

  it("Akkord-Aufnahme nimmt während der Melodie-Aufnahme nichts auf", () => {
    expect(body("function applyChange", "function resetTracker")).toContain('inputState.recKind === "chords"');
  });
});

describe("Ablauf der Melodie-Aufnahme", () => {
  it("die Folge spielt nach dem Vorzähler ohne Loop mit, ohne Auswahl bis zum Folgenende", () => {
    const start = body("export async function startMelodyRecording", "function beginMelodyTake");
    expect(start).toContain("const beat0 = startRecClock((ms, bpm) => new BarClock(ms, bpm, melodyRecBars, punch.from));");
    expect(start).toContain("playUnderMelody(punch.from, punch.end ?? project.length, { at: beat0 });");
    expect(services).toMatch(/export function playUnderMelody[\s\S]*?loop: false,/);
  });

  it("Vorzähler, Metronom und Raster am echten Takt der beim Start festgehaltenen Takt-Abbildung", () => {
    expect(body("function beginMelodyTake", "function beginClockMelody")).toContain("melodyRecBars = $state.snapshot(project.barMap) as Bar[];");
    expect(body("function stopMelodyRecording", "export function toggleMelodyRecording")).toContain(
      "finishMelody(melodyTake.notes(stopBeat), stopBeat, { choice: inputState.melodyGrid, bars: melodyRecBars }, melodyRecPunch)",
    );
    // die Akkord-Aufnahme bleibt beim Takt ab dem Anfügeort (unverändert)
    expect(body("export async function startRecording", "function startRecClock")).toContain(
      "startRecClock((ms, bpm) => new RecClock(ms, bpm, project.workMeter));",
    );
  });

  it("mit Clock: Einsatz an der Song Position (Hook gibt sie weiter), Anzeige am echten Takt", () => {
    expect(src).toContain("dawStart: (position) => beginClockRecording(position),");
    const begin = body("function beginClockMelody", "function refreshLive");
    expect(begin).toContain("melodyPunch(melodySelection, position)");
    expect(begin).toContain("return barPosition(bars, punch.from, this.beatAt(ms));");
  });

  it("Clock + Auswahl: verpasste Auswahl endet mit Hinweis, Live-Anzeige erst ab dem Auswahlanfang", () => {
    const begin = body("function beginClockMelody", "/** Anzeige der laufenden Aufnahme");
    expect(begin).toContain("if (punchMissed(punch))");
    expect(begin).toContain('showToast(t("melodyInput.punchMissed"))');
    // verpasst: vor dem Mitschnitt und der Begleitung zurück
    expect(begin.indexOf("if (punchMissed(punch))")).toBeLessThan(begin.indexOf("beginMelodyTake(punch, bpm)"));
    // verpasst: der Start ist nicht übernommen – die App folgt der DAW danach normal
    const missed = begin.slice(begin.indexOf("if (punchMissed(punch))"), begin.indexOf("const bpm"));
    expect(missed).toContain("return false;");
    expect(missed).not.toContain("return true;");
    expect(body("function writeLive", "function cancelLive")).toContain("punchStart(melodyRecPunch)");
  });

  it("mit Clock: Begleitung synchron zur DAW und nachgeregelt, die Akkord-Aufnahme bleibt ohne", () => {
    expect(body("function beginClockMelody", "function refreshLive")).toContain("startMelodyAccompaniment(punch.from, punch.end ?? project.length);");
    expect(body("function unlockRecording", "export function stopRecording")).toContain("stopMelodyAccompaniment();");
    // Startversatz aus der Clock-Position zur Startzeit des Laufs (wie startPlayback), Ziel = Beat der Noten
    const play = body("function playMelodyAccompaniment", "export function stopMelodyAccompaniment", clock);
    expect(play).toContain("offset: (startAt) => {");
    expect(play).toContain("melodyClockTarget(r, elapsedAhead(perfAt(startAt)))");
    const sync = body("function sync(position: number)", "function exec", clock);
    expect(sync).toContain("if (exportState.rendering || templatePreview.id) return;");
    expect(sync).toContain("if (inputLock.recording) {\n    if (melodyRange) syncMelody(melodyRange);\n    return;\n  }");
    const melody = body("function syncMelody", "function exec", clock);
    expect(melody).toContain("regulator.regulate(p, m.position");
    expect(melody).toContain("else playMelodyAccompaniment();");
    expect(services).toContain("export function playUnderMelody(from: number, end: number, opts: { at?: number; bpm?: number; offset?: PlayOptions[\"offset\"] } = {}): void {");
  });

  it("mit Clock: Töne beim Warten auf den DAW-Start werden gemerkt und beim Start übernommen", () => {
    const on = body("function melodyNoteOn", "function melodyNoteOff");
    expect(on).toContain('if (inputState.rec === "waitClock") waitingNotes.on(pitch, velocity, ms);');
    const off = body("function melodyNoteOff", "// Schritt-Eingabe");
    expect(off).toContain('if (inputState.recKind === "melody" && inputState.rec === "waitClock") {\n    waitingNotes.off(pitch, ms);');
    const begin = body("function beginClockMelody", "/** Anzeige der laufenden Aufnahme");
    expect(begin.indexOf("waitingNotes.replay(take, clockElapsedOf);")).toBeGreaterThan(begin.indexOf("recTime = {"));
    expect(begin).toContain("followMonitor(take.sounding, ");
    expect(body("function unlockRecording", "export function stopRecording")).toContain("waitingNotes.clear();");
    expect(body("export async function startMelodyRecording", "function beginMelodyTake")).toContain("waitingNotes.clear();");
    expect(body("export function clockElapsedOf", "\n}\n", clock)).toContain("follower.elapsedAt(ms)");
    // die Akkord-Aufnahme bleibt unverändert
    expect(body("function beginClockRecording", "function unlockRecording")).not.toContain("waitingNotes");
  });

  it("Zeitstempel der MIDI-Nachricht für die Melodie-Eingabe; Tracker und Akkord-Aufnahme bleiben bei der Verarbeitungszeit", () => {
    const msg = body("function onMidiMessage", "function onInputPortsChanged");
    expect(msg).toContain("function onMidiMessage(msg: MidiMessage, _portId: string, portName: string, timeStamp: number): void {");
    expect(msg).toContain("if (msg.type === \"noteOn\") melodyNoteOn(msg.note, msg.velocity, timeStamp);");
    expect(msg).toContain("else if (msg.type === \"noteOff\") melodyNoteOff(msg.note, timeStamp);");
    const on = body("function melodyNoteOn", "function melodyNoteOff");
    expect(on).toContain("melodyTake.noteOn(recTime.beatAt(ms), pitch, velocity);");
    expect(on).toContain("queueStep(pitch, velocity, ms);");
    expect(body("function melodyNoteOff", "// Schritt-Eingabe")).toContain("melodyTake.noteOff(recTime.beatAt(ms), pitch);");
    // bekannte Grenze: Erkennung/Akkord-Aufnahme nehmen weiter performance.now()
    expect(src).toContain("const change = tracker.update(held.notes(), performance.now());");
    expect(src).toContain("export function simulateMidiIn(bytes: number[], portId?: string, timeStamp?: number): void {\n  midiIn.receive(bytes, portId ?? (inputState.portId || \"sim\"), timeStamp);");
  });

  it("Anzeige der Aufnahme gedrosselt: höchstens alle 50 ms, der letzte Stand erscheint (Zeitgeber)", () => {
    const live = body("function refreshLive", "function melodyTick");
    expect(live).toContain("if (liveTimer) return;");
    expect(live).toContain("const wait = liveThrottle.delay(performance.now());");
    expect(live).toContain("liveTimer = setTimeout(");
    expect(live).toContain("liveThrottle.mark(now);");
    expect(src).toContain("const liveThrottle = new Throttle(LIVE_MS);");
    expect(body("function unlockRecording", "export function stopRecording")).toContain("cancelLive();");
  });

  it("Grenzen: Mitschnitt gekürzt statt verworfen, Meldung mit der Ursache", () => {
    const stop = body("function stopMelodyRecording", "export function toggleMelodyRecording");
    expect(stop).toContain("const r = project.replaceMelodyClamped(result.start, result.end, result.notes);");
    expect(stop).toContain("if (r.cut) {\n    limitToast(r.cut, r.applied, r.notes);\n    return;\n  }");
    expect(stop).not.toContain("project.replaceMelody(");
    const toast = body("function limitToast", "/**");
    expect(toast).toContain("melodyInput.cutNotes");
    expect(toast).toContain("melodyInput.tooManyNotes");
    expect(toast).toContain("melodyInput.cutItems");
    expect(toast).toContain("melodyInput.tooManyItems");
  });

  it("Stop: Begleitung endet vor dem Verlaufsschritt (kein Neustart der Wiedergabe), ein replaceMelodyClamped", () => {
    const stop = body("function stopMelodyRecording", "export function toggleMelodyRecording");
    const unlock = stop.lastIndexOf("unlockRecording();");
    expect(unlock).toBeGreaterThan(0);
    expect(stop.indexOf("project.replaceMelodyClamped(result.start, result.end, result.notes)")).toBeGreaterThan(unlock);
    expect(body("function unlockRecording", "export function stopRecording")).toContain("player.stop();");
  });

  it("■ Stop und Leertaste beenden auch die Melodie-Aufnahme", () => {
    expect(body("export function stopRecording", "export function toggleRecording")).toContain(
      'if (inputState.recKind === "melody") {\n    stopMelodyRecording();',
    );
  });

  it("Akkord-Aufnahme beendet die Schritt-Eingabe, die Schritt-Eingabe startet nicht während einer Aufnahme", () => {
    expect(body("export async function startRecording", "function startRecClock")).toContain("if (inputState.stepOn) setStepEntry(false);");
    expect(body("export function setStepEntry", "export function setStepCursor")).toContain("if (on && inputState.recording)");
  });
});

describe("Schritt-Eingabe", () => {
  it("Rückschritt nimmt den eigenen Schritt per Rückgängig zurück, solange die Verlaufsrevision passt", () => {
    const back = body("export function stepBack", "export function setMonitor");
    expect(back).toContain("const r = back(stepStateNow(), project.historyRevision);");
    expect(back).toContain("if (r.undo) project.undo();");
    expect(back).not.toContain("removeNote");
    expect(back).toContain("stepRevision = project.historyRevision;");
  });

  it("jeder Schritt merkt die Revision vor und nach dem Schreiben; Grenzen mit Meldung", () => {
    const write = body("function writeStepAt", "export function stepRest");
    expect(write).toContain("const before = project.historyRevision;");
    expect(write).toContain("project.replaceMelodyClamped(start, start + beats, note ? [{ start, beats, ...note }] : [])");
    expect(write).toContain("advance(stepStateNow(), beats, !note, before, project.historyRevision)");
    expect(write).toContain("limitToast(r.cut, r.applied, r.notes);");
  });

  it("der gesetzte Ton klingt: mit Mithören gehalten bis zum Loslassen, sonst als kurzes Vorhören", () => {
    const flush = body("function flushStep", "function writeStepAt");
    expect(flush).toContain("if (top && inputState.stepOn && writeStepAt(top)) soundStep(top);");
    const sound = body("function soundStep", "function writeStepAt");
    expect(sound).toContain("if (inputState.monitor && stepHeld.has(note.pitch)) monitorMelodyOn(note.pitch, note.velocity);");
    expect(sound).toContain("else previewMelodyNote(note.pitch);");
  });

  it("Zeitstempel: fast gleichzeitig gegriffene Tasten nach ihrem Zeitstempel gruppiert", () => {
    const q = body("function queueStep", "function flushStep");
    expect(q).toContain("if (stepPending.length && ms - stepPendingAt > STEP_CHORD_MS) flushStep();");
  });
});

describe("Mithören", () => {
  it("Aufnahme: der Melodieklang folgt dem klingenden Ton des Mitschnitts (einstimmig), nicht MIDI-Out", () => {
    expect(body("function melodyNoteOn", "function melodyNoteOff")).toContain("followMonitor(melodyTake.sounding, velocity);");
    expect(body("function melodyNoteOff", "// Schritt-Eingabe")).toContain("followMonitor(melodyTake.sounding, 0);");
    const follow = body("function followMonitor", "/** Melodie-Ton an");
    expect(follow).toContain("if (!inputState.monitor) return;");
    expect(follow).toContain("if (pitch === null) monitorMelodyOff();");
    const mon = body("export function monitorMelodyOn", "export function monitorMelodyOff", services);
    expect(mon).toContain("melodyRouter.noteOn(pitch, velocity / 127, t);");
    expect(mon).not.toContain("midiOut");
  });

  it("kein hängender Ton: Ende der Melodie-Eingabe, Export/Druck/Beenden (beforeRender), Schalter aus, Eingang weg", () => {
    expect(body("function leaveMelodyMode", "function newTake")).toContain("monitorMelodyOff();");
    expect(body("setBeforeRenderHook(() => {", "});")).toContain("monitorMelodyOff();");
    expect(body("export function setMonitor", "// Vor dem WAV-Export")).toContain("if (!on) monitorMelodyOff();");
    expect(body("function onInputPortsChanged", "const midiIn")).toContain("monitorMelodyOff();");
    // der Stopp bzw. Neustart der Begleitung (allOff) schlägt einen gehaltenen Ton neu an
    expect(body("afterAllOff: () => {", "},", services)).toContain("restrikeMonitor();");
  });

  it("Ende der Melodie-Aufnahme: Mithören endet vor dem Stopp der Begleitung – kein Neu-Anschlag", () => {
    const unlock = body("function unlockRecording", "export function stopRecording");
    const off = unlock.indexOf("monitorMelodyOff();");
    expect(off).toBeGreaterThan(0);
    expect(unlock.indexOf("player.stop();")).toBeGreaterThan(off);
  });

  it("Schalter gespeichert wie die anderen Eingabe-Einstellungen", () => {
    expect(body("function saveSettings", "// Noch nicht")).toContain("monitor: inputState.monitor,");
  });
});
