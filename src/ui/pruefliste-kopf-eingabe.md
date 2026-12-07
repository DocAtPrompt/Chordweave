# Prüfliste: Kopfleiste und Eingabe-Leiste → neuer Ort

Jedes Bedienelement der früheren Kopfleiste und Eingabe-Leiste hat einen neuen Ort. Jede Zeile nennt ein
Bedienelement der früheren Dateien `Header.svelte` bzw. `InputBar.svelte`, eine **Kennung** (Textschlüssel oder
Aufruf, an dem es im Quelltext erkennbar ist) und den **neuen Ort** (Datei unter `src/ui/`). Der Test
`src/ui/pruefliste.test.ts` liest diese Tabelle: jede Kennung muss in jeder genannten Datei vorkommen, und jedes Element
der früheren Leisten (im Test fest aufgezählt) muss hier eine Zeile haben. `InputBar.svelte` gibt es nicht mehr.
Zeilen mit „⚙“ nennen später hinzugekommene Einträge des ⚙-Popovers; der Test prüft auch sie.

| Heute | Element | Kennung | Neuer Ort |
|---|---|---|---|
| Kopfleiste | Projektname (Serifenschrift) | `"header.projectName"` | Header.svelte |
| Kopfleiste | ● ungesichert | `"header.unsaved"` | Header.svelte |
| Kopfleiste | Neu | `newProject` | FileMenu.svelte |
| Kopfleiste | Öffnen | `openProject` | FileMenu.svelte |
| Kopfleiste | Speichern (Cmd+S) | `"header.save"` | FileMenu.svelte |
| Kopfleiste | Speichern unter | `"header.saveAs"` | FileMenu.svelte |
| Kopfleiste | Export | `"header.export"` | Header.svelte |
| Kopfleiste | Vorlagen | `"header.library"` | Header.svelte |
| Kopfleiste | Grundton | `"header.tonic"` | KeyMenu.svelte |
| Kopfleiste | Skala | `"header.scale"` | KeyMenu.svelte |
| Kopfleiste | Taktart (mit Gruppierung) | `setSectionMeter` | MeterMenu.svelte |
| Kopfleiste | Vierklänge | `"header.sevenths"` | Header.svelte |
| Kopfleiste | Akkordklang | `"header.sound"` | SoundMenu.svelte |
| Kopfleiste | Ladefortschritt des Klangs | `"header.soundLoading"` | SoundMenu.svelte |
| Kopfleiste | Ton aus | `"header.mute"` | SoundMenu.svelte |
| Kopfleiste | Melodieklang (+ Ladefortschritt) | `"melodyOut.sound"` | SoundMenu.svelte |
| Kopfleiste | Melodie-Lautstärke | `"melodyOut.volume"` | SoundMenu.svelte |
| Kopfleiste | Melodie stumm | `"melodyOut.mute"` | SoundMenu.svelte, TransportBar.svelte |
| Kopfleiste | Akkorde stumm | `"melodyOut.chordsMute"` | SoundMenu.svelte, TransportBar.svelte |
| Kopfleiste | MIDI verbinden | `"header.connectMidi"` | MidiMenu.svelte |
| Kopfleiste | Hinweis MIDI nur in Chrome/Edge/Firefox | `"header.midiUnsupported"` | MidiMenu.svelte |
| Kopfleiste | Hinweis MIDI braucht HTTPS | `"header.midiInsecure"` | MidiMenu.svelte |
| Kopfleiste | Hinweis MIDI verweigert | `"header.midiDenied"` | MidiMenu.svelte, Header.svelte |
| Kopfleiste | Hinweis MIDI nicht verfügbar (Desktop) | `"header.midiUnavailable"` | MidiMenu.svelte |
| Kopfleiste | MIDI-Ausgang | `"header.midiOutput"` | MidiMenu.svelte |
| Kopfleiste | MIDI-Kanal (Akkorde) | `"header.midiChannel"` | MidiMenu.svelte |
| Kopfleiste | MIDI-Kanal der Melodie | `"melodyOut.channel"` | MidiMenu.svelte |
| Kopfleiste | Hinweis kein Port | `"header.noPort"` | MidiMenu.svelte |
| Kopfleiste | MIDI stumm | `"header.midiMute"` | MidiMenu.svelte |
| Kopfleiste | „Eingabe“ (Leiste zeigen) | `showBar` | MidiMenu.svelte |
| Kopfleiste | Stimmführung: Stil mit Kurzbeschreibung | `header.voiceLeadingHints` | VoiceMenu.svelte |
| Kopfleiste | automatisch nachführen | `"header.autoRevoice"` | VoiceMenu.svelte |
| Kopfleiste | Neu führen | `openRevoice` | VoiceMenu.svelte |
| Kopfleiste | altes Projekt: Auto-Stimmführung (alter Schalter) | `"header.autoVoiceLead"` | VoiceMenu.svelte |
| Kopfleiste | altes Projekt: Kennzeichen „alte Stimmführung“ | `"header.legacyVoicing"` | VoiceMenu.svelte, Header.svelte |
| Kopfleiste | altes Projekt: Auf neue Stimmführung umstellen … | `openMigration` | VoiceMenu.svelte |
| Kopfleiste | Rückgängig | `"common.undo"` | Header.svelte |
| Kopfleiste | Wiederholen | `"common.redo"` | Header.svelte |
| Kopfleiste | Sprache | `"settings.language"` | SettingsMenu.svelte |
| Kopfleiste | Theme | `"settings.theme"` | SettingsMenu.svelte |
| ⚙ | Über Chordweave … | `"about.open"` | SettingsMenu.svelte |
| Kopfleiste | Ansicht | `<ViewMenu` | Header.svelte |
| Eingabe-Leiste | erkannter Akkord (Symbol) | `detectionText` | LiveGroup.svelte, DetectionMenu.svelte |
| Eingabe-Leiste | Stufe und Funktion | `analysis.roman` | DetectionMenu.svelte |
| Eingabe-Leiste | Erkennungs-Alternativen | `"input.alternatives"` | DetectionMenu.svelte |
| Eingabe-Leiste | zuletzt erkannt | `"input.lastDetectedTitle"` | DetectionMenu.svelte |
| Eingabe-Leiste | Spielhinweis (Keyboard oder 1–7) | `"input.playHint"` | DetectionMenu.svelte |
| Eingabe-Leiste | Ampel mit Grund | `fitText` | LiveGroup.svelte, DetectionMenu.svelte |
| Eingabe-Leiste | Hinweis (z. B. Stufe ohne Akkord) | `inputState.hint` | LiveGroup.svelte |
| Eingabe-Leiste | Übernehmen (R) | `"input.take"` | LiveGroup.svelte |
| Eingabe-Leiste | Hinweis „Pad anschlagen …“ | `"input.assignHint"` | ControllerHint.svelte |
| Eingabe-Leiste | Hinweis „Akkord für Pad wählen“ | `"input.pickHint"` | ControllerHint.svelte |
| Eingabe-Leiste | Abbrechen (Lernen) | `cancelControllerLearn` | ControllerHint.svelte |
| Eingabe-Leiste | Abbrechen (Akkord wählen) | `cancelChordPick` | ControllerHint.svelte |
| Eingabe-Leiste | Controller … | `openControllerDialog` | MidiMenu.svelte |
| Eingabe-Leiste | Pattern-Schalter | `"input.pattern"` | LiveGroup.svelte |
| Eingabe-Leiste | ● Aufnahme (Akkorde) | `toggleRecordOf` | TransportBar.svelte |
| Eingabe-Leiste | ■ Stop der Aufnahme | `stopRecording` | TransportBar.svelte |
| Eingabe-Leiste | Anzeige Akkord-Aufnahme (wartet, Vorzähler, Position) | `"input.recPosition"` | TransportBar.svelte |
| Eingabe-Leiste | Raster der Akkord-Aufnahme | `setGrid` | RecordSettings.svelte |
| Eingabe-Leiste | ● Melodie aufnehmen | `toggleRecordOf` | TransportBar.svelte |
| Eingabe-Leiste | Anzeige Melodie-Aufnahme | `"melodyInput.recPosition"` | TransportBar.svelte |
| Eingabe-Leiste | Raster der Melodie-Aufnahme | `setMelodyGrid` | RecordSettings.svelte |
| Eingabe-Leiste | Schritt-Eingabe an/aus | `setStepEntry` | TransportBar.svelte, StepEntryBar.svelte |
| Eingabe-Leiste | Notenwert | `setStepLength` | StepEntryBar.svelte |
| Eingabe-Leiste | punktiert | `setStepDotted` | StepEntryBar.svelte |
| Eingabe-Leiste | Pause | `stepRest` | StepEntryBar.svelte |
| Eingabe-Leiste | Rückschritt | `stepBack` | StepEntryBar.svelte |
| Eingabe-Leiste | Mithören | `setMonitor` | RecordSettings.svelte, StepEntryBar.svelte |
| Eingabe-Leiste | MIDI-Eingang | `selectInput` | MidiMenu.svelte |
| Eingabe-Leiste | Thru | `setThru` | MidiMenu.svelte |
| Eingabe-Leiste | Hinweis MIDI nicht verbunden | `"input.midiIdle"` | MidiMenu.svelte |
| Eingabe-Leiste | Hinweis kein Web MIDI – Tastatur-Spiel geht | `"input.midiUnsupported"` | MidiMenu.svelte |
| Eingabe-Leiste | Thru-Warnung Rückkopplung | `"input.thruEcho"` | MidiMenu.svelte, Header.svelte |
| Eingabe-Leiste | Thru-Warnung kein Ausgang | `"input.thruNoOutput"` | MidiMenu.svelte, Header.svelte |
| Eingabe-Leiste | Clock aus/folgen | `setClockMode` | MidiMenu.svelte |
| Eingabe-Leiste | Clock-Quelle | `setClockSource` | MidiMenu.svelte |
| Eingabe-Leiste | Clock-Zustand | `clockText` | MidiMenu.svelte, TransportBar.svelte |
| Eingabe-Leiste | Umkehrung der Tastatur-Akkorde (Auto, Q, W, E) | `"input.inversionKeyTitle"` | LiveGroup.svelte |
| Eingabe-Leiste | × Eingabe-Leiste ausblenden | `hideBar` | MidiMenu.svelte |
| Eingabe-Leiste | Aufnahme-Status für Bildschirmleser | `input.recStatus` | TransportBar.svelte |

**Neu dazugekommen** (keine neue Funktion): Gesamtlautstärke im Klang-Popover (`setMasterLevel`, wie der
Lautstärke-Regler am Controller, nicht gespeichert), Umschalter Akkorde | Melodie am ●-Knopf (gemerkt in `:ui`
`recordKind`), Akkorde M / Melodie M in der Transportzeile (dieselben Schalter wie im Klang-Popover), „Fertig“ und Anzeige
der Marke in der Leiste der Schritt-Eingabe (Esc beendet sie), Zustand am MIDI-Knopf (`barStatus.ts` `midiIndicator`).
