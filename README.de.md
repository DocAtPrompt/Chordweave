# Chordweave

<img src="docs/images/chordweave-icon-128.png" alt="" width="96" align="right">

[English](README.md) · **Deutsch**

Chordweave hilft dir, Akkordfolgen zu bauen, die über I–IV–V hinausgehen: Tonart wählen, die leitereigenen Akkorde
und die, die sie färben, spielen, sehen, was jeder Akkord tut (Tonika, Subdominante, Dominante), sie in einer Timeline
anordnen, mit Rhythmus-Patterns loopen und alles per MIDI an deine DAW schicken. Dazu eine Melodie – und Chordweave
schlägt fünf verschiedene Harmonisierungen vor.

Läuft im Browser, als Mac-App und unter Windows. Kostenlos und quelloffen.

![Chordweave mit „Ode an die Freude“: Akkorde in der Farbe ihrer Funktion, über der Timeline ein Tonartwechsel nach A-Dur und ein Wechsel in den 3/4-Takt, die Melodie über den Akkorden, darunter der Inspektor](docs/images/de/overview-dark.png)

> **Vorabversion 0.9.** Chordweave ist voll benutzbar, die Windows-Fassung und das Zusammenspiel mit DAWs sind aber
> erst auf wenigen Systemen erprobt. Version 1.0 folgt nach weiteren Tests – deine [Rückmeldung](#fehler-und-ideen)
> hilft dabei.

## Im Browser ausprobieren

**[Chordweave im Browser öffnen](https://docatprompt.github.io/Chordweave/)** – nichts zu installieren, deine Arbeit
wird im Browser automatisch gesichert.

Am besten in **Chrome** oder **Edge**: Sie können Web MIDI, das du für MIDI-Keyboards, Controller und das Senden an
eine DAW brauchst. Safari hat kein Web MIDI – dort geht es nur mit den eingebauten Klängen.

## Herunterladen

Fertige Programme gibt es auf der **[Releases-Seite](https://github.com/DocAtPrompt/Chordweave/releases)** (als
Vorabversion gekennzeichnet):

- **macOS** (Apple Silicon und Intel): die `.dmg`-Datei – öffnen und Chordweave in „Programme“ ziehen.
- **Windows**: das `.exe`-Installationsprogramm.

Die Programme bringen eigenes MIDI mit (auf dem Mac mit virtuellen MIDI-Anschlüssen für die DAW), echte Menüs und
Dialoge sowie Projektdateien, die sich per Doppelklick öffnen.

### Erster Start

Chordweave ist nicht mit einem kostenpflichtigen Zertifikat von Apple bzw. Microsoft signiert, deshalb warnt dein
System beim ersten Start:

- **macOS** meldet, dass der Entwickler nicht verifiziert werden kann. Meldung schließen, **Systemeinstellungen ›
  Datenschutz & Sicherheit** öffnen, nach unten zum Hinweis auf Chordweave scrollen und **„Trotzdem öffnen“**
  klicken. Das ist nur einmal nötig.
- **Windows** zeigt eine SmartScreen-Warnung („Der Computer wurde durch Windows geschützt“). Auf **„Weitere
  Informationen“** und dann **„Trotzdem ausführen“** klicken.

## Was es kann

![Quintenzirkel mit Akkordfunktionen links, die Timeline in der Mitte und Vorschläge für den nächsten Akkord rechts](docs/images/de/palette-suggestions.png)

- **Akkorde mit ihrer Funktion.** Die Palette zeigt die Akkorde der Tonart – als Raster oder Quintenzirkel – mit
  Stufe und Funktion, dazu Zwischendominanten, entlehnte Akkorde und Substitute. In 28 Skalen und Modi.
- **Ideen, wenn es hakt.** Vorschläge für den nächsten Akkord (stark, weich, überraschend) mit kurzer Begründung,
  40 Vorlagen, ein Generator, Reharmonisierung eines gewählten Abschnitts und ein Modulations-Helfer, der einen Weg in
  eine andere Tonart findet.
- **Timeline.** Akkorde hineinziehen, Länge ändern, einen Abschnitt loopen, mit Rhythmus-Patterns spielen (oder
  eigene entwerfen). Tonart und Taktart (2/4 bis 7/4, 5/8 bis 12/8) können sich überall ändern.

![Der Reiter „Melodie“: dieselbe Melodie in fünf Stufen harmonisiert – Schlicht, Farbig, Rockig, Jazzig und Überraschend](docs/images/de/harmonize.png)

- **Melodie und Harmonisieren.** Eine Melodie mit dem MIDI-Keyboard einspielen oder Note für Note eingeben.
  Chordweave harmonisiert sie in fünf Stufen – Schlicht, Farbig, Rockig, Jazzig, Überraschend –, meidet Akkorde, die
  sich mit der Melodie reiben, merkt, wenn die Melodie nach einer anderen Tonart klingt, und bietet Alternativen für
  einen einzelnen Akkord an.

![Der Inspektor für A7/C♯: Funktion, Akkordtyp, Voicing, Bass und Spitzenton, Klaviatur und Gitarren-Griffbild](docs/images/de/inspector.png)

- **Stimmführung.** Die Akkorde gehen glatt ineinander über, im Stil Jazz/Pop oder Klassisch, mit eigener
  Bass-Stimme. Bass (Umkehrungen, Slash-Akkorde) oder Spitzenton lassen sich selbst wählen; Chordweave schlägt
  glattere Basslinien vor und kann die ganze Folge neu führen – mit Vergleichshören vorher/nachher.
- **Jeden Akkord sehen und hören.** Klaviatur, Noten und Griffbilder für Gitarre oder Ukulele; eingebaute
  Synthesizer und Sample-Instrumente (Flügel, Rhodes, Wurlitzer, Gitarren, Streicher, Orgel).
- **Live spielen.** Akkorde mit dem MIDI-Keyboard spielen (Chordweave erkennt sie), mit der Computer-Tastatur
  (Tasten 1–7) oder mit Pads und Reglern eines Controllers; im Takt aufnehmen.

![Druckbares Leadsheet mit Melodie, Akkordsymbolen, Stufen, Funktionen und Gitarren-Griffbildern](docs/images/de/leadsheet.png)

- **Export.** MIDI-Datei (Akkorde und Melodie auf eigenen Spuren), WAV, Text (Takte, Stufen, ChordPro) und ein
  druckbares Leadsheet – mit Melodie, Schrägstrichen oder ausnotierten Voicings, auf Wunsch mit Gitarren- oder
  Ukulele-Griffbildern. In der Mac-App ziehst du die Folge direkt als MIDI-Clip in die DAW.
- Deutsch und Englisch, helles und dunkles Theme.

![Dasselbe Projekt im hellen Theme, die Akkord-Palette als Raster](docs/images/de/overview-light.png)

## MIDI mit der DAW

**Mac-App:** Solange sie läuft, legt Chordweave zwei virtuelle MIDI-Anschlüsse an – **„Chordweave“** (in der DAW als
MIDI-Eingang einer Spur wählen) und **„Chordweave In“** (Ziel für MIDI-Clock). Sonst ist nichts einzurichten.

**Browser unter macOS:** einmal den IAC-Treiber einschalten (Audio-MIDI-Setup › Fenster › MIDI-Studio einblenden ›
IAC-Treiber › „Gerät ist online“), dann in Chordweave in der Kopfleiste **MIDI** öffnen, „MIDI verbinden“ klicken und
„IAC-Treiber Bus 1“ als Ausgang wählen. In der DAW eine MIDI-Spur mit Eingang IAC scharf schalten.

**Windows:** mit [loopMIDI](https://www.tobias-erichsen.de/software/loopmidi.html) einen virtuellen Anschluss
anlegen und ihn in Chordweave und in der DAW wählen.

Akkorde und Melodie gehen auf getrennten MIDI-Kanälen hinaus (Vorgabe 1 und 2).

### Der Clock der DAW folgen

Mit „Clock: folgen“ im MIDI-Popover startet, stoppt und springt Chordweave mit der DAW und übernimmt deren Tempo
(MIDI-Clock und Song Position). Die DAW muss dazu Clock an einen virtuellen Anschluss senden – in der Mac-App an
„Chordweave In“, sonst an einen IAC- bzw. loopMIDI-Anschluss.

Die folgenden Menüpfade sind **noch ungeprüft** – weichen sie in deiner Version ab, freuen wir uns über einen
[Hinweis](https://github.com/DocAtPrompt/Chordweave/issues):

- **Logic Pro:** Projekteinstellungen › Synchronisation › MIDI: „MIDI-Clock“ mit dem Anschluss als Ziel einschalten
  und einen Clock-Modus mit Song Position Pointer wählen.
- **Ableton Live:** Einstellungen › Link, Tempo & MIDI › MIDI-Ports: beim Ausgang des Anschlusses „Sync“ einschalten.
- **Bitwig Studio:** Einstellungen › Synchronisation: MIDI-Clock an den Anschluss senden (ältere Versionen: Controller
  „MIDI Clock Transmitter“ hinzufügen).
- **Reaper:** Einstellungen › Audio › MIDI-Geräte: den Ausgang des Anschlusses aktivieren und in seiner Konfiguration
  „Send clock/SPP“ einschalten.

## Bedienung

Ein ausführliches Handbuch folgt. Bis dahin das Wichtigste:

<details>
<summary><b>Arbeitsfläche und Grundlagen</b></summary>

- Das Fenster ordnet sich nach seiner Breite: ab etwa 1400 Pixeln drei Spalten (Palette · Timeline und Inspektor ·
  Vorschläge und mehr), darunter zwei bzw. eine Spalte mit Reitern. Die Trenner lassen sich ziehen; der Knopf
  **Ansicht** in der Kopfleiste (oder ⌘⌥1/2/3, unter Windows Strg+Umschalt+1/2/3) blendet Palette, rechte Spalte und
  Pattern-Editor ein und aus.
- **Palette:** Klick = vorhören, Doppelklick = anhängen, Ziehen = an einer Stelle einfügen. Oben zwischen Raster und
  Quintenzirkel umschalten (Rechtsklick im Zirkel: als Tonart setzen, dorthin modulieren, auf ein Pad legen).
- **Kopfleiste:** Projektname, Datei-Menü (nur im Browser – die Programme nutzen die Menüleiste), Vorlagen, Export,
  Rückgängig/Wiederholen, **Tonart ▾** und **Taktart ▾** (für den Abschnitt, in dem du arbeitest), Vierklänge an/aus,
  Popover **Klang**, **MIDI**, **Stimmführung**, **Ansicht** und **⚙ Einstellungen** (Sprache, Darstellung, Über).
- **Transportzeile:** ▶/❚❚ Play/Pause, ■ Stop, ⟲ Loop, ● Aufnahme mit dem Umschalter **Akkorde | Melodie**,
  ✎ Schritt-Eingabe, BPM und Position. „Akkorde M“ / „Melodie M“ schalten einen Teil stumm.
- **Timeline:** Akkord ziehen = verschieben, rechte Kante ziehen = Länge, auf dem Lineal ziehen = Loop. Jeder Akkord
  zeigt seine Funktion als farbigen Streifen (T/S/D) und seine Stufe. Umschalt+Klick wählt einen Bereich. Zoom mit
  − / +, „Einpassen“ oder ⌘/Strg + Mausrad und Pinch.
- **Tonart- und Taktartwechsel:** ein Fähnchen über dem Lineal (bzw. die leere Zeile über einem Akkord) anklicken, um
  ab dort eine Tonart oder Taktart zu setzen; Rechtsklick auf einen Akkord für „Tonart ab hier …“, „Auswahl
  transponieren …“ und mehr.
- **Tastatur:** Leertaste Play/Pause · Umschalt+Leertaste Stop · L Loop · ⌘/Strg+Z Rückgängig · Entf löscht ·
  ⌘/Strg+S Speichern. Akkorde spielen mit den Tasten 1–7 (Umschalt = Vierklang bzw. Dreiklang, Alt =
  Zwischendominante, Q/W/E = Bass, R = erkannten Akkord übernehmen).

</details>

<details>
<summary><b>Vorschläge, Vorlagen, Reharmonisieren, Modulieren</b></summary>

- **Vorschläge** (rechte Spalte): starke, weiche und überraschende nächste Akkorde mit Begründung. Klick = vorhören,
  Doppelklick = nach dem aktuellen Akkord einfügen.
- **Vorlagen** (Kopfleiste): 40 Folgen und ein Generator (Stil, Länge, Rhythmus, Komplexität). Oben die Einfügeart
  wählen (ans Ende, nach der Auswahl, Timeline ersetzen); ▶ spielt genau das Ergebnis.
- **Reharmonisieren:** einen Bereich wählen (Umschalt+Klick), Varianten anhören und eine übernehmen.
- **Modulieren:** Zieltonart wählen, Chordweave bietet Wege dorthin an; „Tonartwechsel setzen“ markiert die neue
  Tonart in der Timeline.

</details>

<details>
<summary><b>Stimmführung</b></summary>

- Der Bass ist eine eigene Stimme unter dem Akkord. Im Inspektor wählst du den Bass (Grundton, Terz, Quinte,
  Septime – als Slash-Akkord angezeigt, z. B. G/B), einen Slash-Bass, den Spitzenton und die Lage.
- Popover **Stimmführung:** **Jazz/Pop** (Leittöne gleiten, Vorgabe), **Klassisch** (Satzregeln der Harmonielehre;
  mit dem Voicing „Eng“ vierstimmiger Satz) oder **Aus** (Lagen bleiben, wie gesetzt). „automatisch nachführen“ passt
  nach jeder Änderung alle nicht festgenagelten Akkorde an; **Neu führen** vergleicht vorher/nachher zum Anhören.
- Bass, Spitzenton oder Lage wählen **nagelt** einen Akkord **fest** – die Automatik lässt ihn dann in Ruhe.
  Eingespielte Akkorde klingen genau wie gespielt.
- Ein **„!“** an einem Akkord schlägt eine glattere Basslinie vor (z. B. G/B zwischen C und Am): anhören, übernehmen
  oder ablehnen.

</details>

<details>
<summary><b>Melodie und Harmonisieren</b></summary>

- Die Melodiespur liegt zwischen Lineal und Akkorden. Jede Note gehört zu dem Akkord, in dem sie beginnt, und wandert
  mit ihm.
- **Aufnehmen:** den Umschalter neben ● auf „Melodie“ stellen und ● drücken – mit Vorzähler und Metronom, Raster
  16tel, Achtel oder Zählzeit. Mit einer Auswahl wird nur dieser Abschnitt ersetzt.
- **Schritt-Eingabe** (✎): jede MIDI-Taste setzt eine Note im gewählten Notenwert und rückt weiter; 0 = Pause,
  Backspace = zurück. Doppelklick in die Spur setzt eine Note; eine gewählte Note mit ↑/↓ (Tonhöhe), ←/→ (Länge),
  Alt+←/→ (verschieben), Entf bearbeiten.
- Noten, die sich mit dem Akkord reiben, sind markiert, der Akkord zeigt „≈“ mit Erklärung. **N.C.** (kein Akkord)
  ist ein leerer Platz für Melodie ohne Harmonie.
- Reiter **Melodie:** die ganze Melodie bzw. die Auswahl in fünf Stufen harmonisieren, Akkordwechsel je Takt,
  ½ Takt, Zählzeit oder frei; ⟳ würfelt eine andere Lösung, „Übernehmen“ ist ein Schritt für Rückgängig. Ist ein
  einzelner Akkord gewählt, zeigt der Reiter Alternativen genau für diese Stelle. „Melodie als Spitzenton“ legt den
  Melodieton oben in den Akkord.

</details>

<details>
<summary><b>Live spielen, Controller und Akkorde aufnehmen</b></summary>

- Mit MIDI-Eingang oder Computer-Tastatur erscheint in der Transportzeile die **Live-Gruppe**: der erkannte Akkord
  (während der Wiedergabe mit Ampel: passt genau / passt / reibt), „Übernehmen (R)“, Bass fürs Live-Spiel und der
  Pattern-Schalter.
- **Akkorde aufnehmen:** auf „Akkorde“ stellen und ● drücken – mit Vorzähler und Raster von Achteln bis ganzen
  Takten.
- **Controller-Belegung** (MIDI-Popover): eine **Akkord-Zone** auf einer Oktave des Keyboards für Akkorde mit einem
  Finger, **Pads** für Akkorde oder Aktionen (Play, Loop, Aufnahme, Rückgängig …), **Regler** für BPM, Lautstärke
  oder Pattern. Belegungen lassen sich als Datei exportieren und weitergeben.

</details>

<details>
<summary><b>Export und Leadsheet</b></summary>

- **MIDI** und **WAV** der ganzen Folge oder des Loops; **Text** als Takte, Takte mit Stufen, Liste oder ChordPro
  (auf Wunsch nur ASCII).
- **Leadsheet:** mit Melodie, Schrägstrichen oder ausnotierten Voicings, Stufen und Funktionen, Gitarren- oder
  Ukulele-Griffbildern; „Drucken / als PDF …“ öffnet den Druckdialog.
- Projekte werden als `.chordweave`-Dateien gespeichert. Die Browser-Fassung sichert zusätzlich automatisch; die
  Programme stellen beim nächsten Start den letzten Stand wieder her.

</details>

## Selbst bauen

Du brauchst [Node.js](https://nodejs.org) 22 (siehe `.nvmrc`) und für die Programme [Rust](https://rustup.rs)
(stable) – unter macOS zusätzlich die Xcode-Kommandozeilenwerkzeuge (`xcode-select --install`), unter Windows die
Visual-Studio-Build-Tools.

```bash
npm ci
npm run dev        # Web-Fassung unter http://localhost:5173 (in Chrome oder Edge öffnen)
npm run app:build  # Programm in release/
```

`npm test` startet die Tests, `npm run check` die Typprüfung.

## Fehler und Ideen

Fehlerberichte und Wünsche gern als **[Issue](https://github.com/DocAtPrompt/Chordweave/issues)** – auf Deutsch oder
Englisch. Bitte Fassung (Web, macOS, Windows), Version (⚙ › Über Chordweave) und bei MIDI-Problemen DAW und Controller
nennen. Pull Requests bitte erst nach Absprache in einem Issue – siehe [CONTRIBUTING.md](CONTRIBUTING.md).

## Lizenz und Dank

Copyright © 2026 DocAtPrompt. Chordweave ist freie Software unter der
[GNU General Public License v3.0 oder später](LICENSE).

- **Sample-Instrumente** werden beim ersten Gebrauch aus dem Internet geladen (nicht mit Chordweave verteilt): Flügel
  aus dem [Splendid Grand Piano](https://github.com/smpldsnds/sfzinstruments-splendid-grand-piano)
  (Akai-Steinway-Samples, gemeinfrei), Wurlitzer aus dem
  [Wurlitzer EP200 von Greg Sullivan](https://github.com/smpldsnds/sfzinstruments-greg-sullivan-e-pianos)
  (CC BY 3.0), Rhodes, Gitarren, Streicher und Orgel aus dem
  [Musyng-Kite-Soundfont](https://github.com/gleitz/midi-js-soundfonts) von Benjamin Gleitzman (CC BY-SA 3.0),
  gespielt mit [smplr](https://github.com/danigb/smplr). Die Synthesizer-Klänge brauchen keinen Download.
- **Schriften:** Inter, Source Serif 4 (eingebettet als „Chordweave Serif“), JetBrains Mono, Noto Music sowie Bravura
  und Academico für den Notensatz – alle unter der SIL Open Font License 1.1. **Symbole:** Lucide (ISC).
- Gebaut mit [Svelte](https://svelte.dev), [Tone.js](https://tonejs.github.io), [tonal](https://github.com/tonaljs/tonal),
  [VexFlow](https://www.vexflow.com) und [Tauri](https://tauri.app). Alle Lizenzen stehen in der App unter
  ⚙ › Über Chordweave und in [`public/licenses/`](public/licenses/).

## Unterstützen

Chordweave ist kostenlos. Wenn es dir hilft, freue ich mich über einen Kaffee:

[![Einen Kaffee auf ko-fi.com spendieren](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/docatprompt)
