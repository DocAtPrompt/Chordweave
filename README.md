# Chordweave

<img src="docs/images/chordweave-icon-128.png" alt="" width="96" align="right">

**English** · [Deutsch](README.de.md)

Chordweave helps you build chord progressions that go beyond I–IV–V: pick a key, play the chords that belong to it
and the ones that colour it, see what each chord does (tonic, subdominant, dominant), arrange them on a timeline,
loop them with rhythm patterns and send everything to your DAW via MIDI. Add a melody and let Chordweave suggest
five different harmonizations for it.

Runs in the browser, as a Mac app and on Windows. Free and open source.

![Chordweave with “Ode to Joy”: chords coloured by function, a key change to A major and a change to 3/4 above the timeline, the melody above the chords and the inspector below](docs/images/en/overview-dark.png)

> **Pre-release 0.9.** Chordweave is fully usable, but the Windows version and the DAW integration have only been
> tested on a few setups so far. Version 1.0 follows after more testing – your [feedback](#bugs-and-ideas) helps.

## Try it in your browser

**[Open Chordweave in the browser](https://docatprompt.github.io/Chordweave/)** – nothing to install, your work is
saved in the browser automatically.

Use **Chrome** or **Edge**: they support Web MIDI, which you need for MIDI keyboards, controllers and sending to a
DAW. Safari has no Web MIDI – there you can work with the built-in sounds only.

## Download

Ready-made apps are on the **[Releases page](https://github.com/DocAtPrompt/Chordweave/releases)** (marked as
pre-release):

- **macOS** (Apple Silicon and Intel): the `.dmg` file – open it and drag Chordweave into “Applications”.
- **Windows**: the `.exe` installer.

The apps bring their own MIDI handling (on the Mac with virtual MIDI ports for your DAW), native menus and dialogs,
and project files you can open with a double-click.

### First start

Chordweave is not signed with a paid Apple or Microsoft certificate, so your system warns you the first time:

- **macOS** says the developer cannot be verified. Close the message, open **System Settings › Privacy & Security**,
  scroll down to the note about Chordweave and click **“Open Anyway”**. You only need to do this once.
- **Windows** shows a SmartScreen warning (“Windows protected your PC”). Click **“More info”**, then **“Run
  anyway”**.

## What it can do

![Circle of fifths with chord functions on the left, the timeline in the middle and suggestions for the next chord on the right](docs/images/en/palette-suggestions.png)

- **Chords with their function.** The palette shows the chords of the key – as a grid or a circle of fifths – with
  Roman numerals and their function, plus secondary dominants, borrowed chords and substitutions. Works in 28 scales
  and modes.
- **Ideas when you are stuck.** Suggestions for the next chord (strong, soft, surprising) with a short reason,
  40 progression templates, a generator, reharmonization of a selected passage and a modulation helper that finds a
  route into another key.
- **Timeline.** Drag chords in, change their length, loop a passage, play it with rhythm patterns (or design your
  own). Key changes and time signatures (2/4 to 7/4, 5/8 to 12/8) can change anywhere.

![The Melody tab: the same melody harmonized in five styles – Simple, Colorful, Rock, Jazzy and Surprising](docs/images/en/harmonize.png)

- **Melody and harmonization.** Record a melody with a MIDI keyboard or enter it note by note. Chordweave
  harmonizes it in five styles – Simple, Colorful, Rock, Jazzy, Surprising – avoids chords that clash with the
  melody, notices if the melody sounds like another key and offers alternatives for a single chord.

![The inspector for A7/C♯: function, chord type, voicing, bass and top note, keyboard and guitar chord diagram](docs/images/en/inspector.png)

- **Voice leading.** Chords move smoothly from one to the next, in a Jazz/Pop or a Classical style, with a separate
  bass voice. Choose the bass note (inversions, slash chords) or the top note yourself; Chordweave suggests smoother
  bass lines and can re-voice the whole progression with a before/after comparison.
- **See and hear every chord.** Keyboard, staff notation and guitar or ukulele chord diagrams; built-in synths and
  sampled instruments (grand piano, Rhodes, Wurlitzer, guitars, strings, organ).
- **Play live.** Play chords with a MIDI keyboard (Chordweave recognizes them), with the computer keyboard (keys 1–7)
  or with the pads and knobs of a controller; record them in time.

![Printable lead sheet with melody, chord symbols, Roman numerals, functions and guitar chord diagrams](docs/images/en/leadsheet.png)

- **Export.** MIDI file (chords and melody on separate tracks), WAV, text (bars, Roman numerals, ChordPro) and a
  printable lead sheet – with the melody, slashes or written-out voicings, optionally with guitar or ukulele
  diagrams. In the Mac app you can drag the progression straight into your DAW as a MIDI clip.
- English and German, light and dark theme.

![The same project in the light theme with the chord palette as a grid](docs/images/en/overview-light.png)

## MIDI with your DAW

**Mac app:** Chordweave creates two virtual MIDI ports while it runs – **“Chordweave”** (choose it as the MIDI input
of a track in your DAW) and **“Chordweave In”** (send MIDI clock there). Nothing else to set up.

**Browser on macOS:** enable the IAC driver once (Audio MIDI Setup › Window › Show MIDI Studio › IAC Driver › “Device
is online”), then in Chordweave open **MIDI** in the header, click “Connect MIDI” and choose “IAC Driver Bus 1” as
output. Arm a MIDI track with IAC as input in your DAW.

**Windows:** create a virtual port with [loopMIDI](https://www.tobias-erichsen.de/software/loopmidi.html) and choose
it in Chordweave and in your DAW.

Chords and melody go out on separate MIDI channels (1 and 2 by default).

### Following the DAW’s clock

With “Clock: follow” in the MIDI popover, Chordweave starts, stops and jumps with your DAW and takes over its tempo
(MIDI clock and Song Position). Your DAW needs to send clock to a virtual port – in the Mac app “Chordweave In”,
otherwise an IAC or loopMIDI port.

The menu paths below are **not yet verified** – if they differ in your version, please
[let us know](https://github.com/DocAtPrompt/Chordweave/issues):

- **Logic Pro:** Project Settings › Synchronization › MIDI: turn on “MIDI Clock” with the port as destination and
  choose a clock mode with Song Position Pointer.
- **Ableton Live:** Settings › Link, Tempo & MIDI › MIDI Ports: turn on “Sync” for the output of the port.
- **Bitwig Studio:** Settings › Synchronization: send MIDI clock to the port (older versions: add the controller
  “MIDI Clock Transmitter”).
- **Reaper:** Preferences › Audio › MIDI Devices: enable the output of the port and turn on “Send clock/SPP” in its
  configuration.

## Using Chordweave

A full manual will follow. Until then, the essentials:

<details>
<summary><b>Workspace and basics</b></summary>

- The window arranges itself by width: three columns from about 1400 pixels (palette · timeline and inspector ·
  suggestions and more), two or one column with tabs below that. Drag the dividers to resize; the **View** button in
  the header (or ⌘⌥1/2/3, on Windows Ctrl+Shift+1/2/3) shows and hides palette, side column and pattern editor.
- **Palette:** click = listen, double-click = append, drag = insert at a position. Switch between grid and circle of
  fifths at the top (right-click in the circle: set as key, modulate there, assign to a pad).
- **Header:** project name, file menu (browser only – the apps use the menu bar), templates, export, undo/redo,
  **Key ▾** and **Time signature ▾** (for the section you are working in), 7th chords on/off, popovers for **Sound**,
  **MIDI**, **Voice leading**, **View** and **⚙ Settings** (language, theme, About).
- **Transport:** ▶/❚❚ play/pause, ■ stop, ⟲ loop, ● record with the switch **Chords | Melody**, ✎ step entry, BPM
  and position. Chords M / Melody M mute either part.
- **Timeline:** drag a chord to move it, drag its right edge to change its length, drag on the ruler to set the loop.
  Each chord shows its function as a coloured stripe (T/S/D) and its Roman numeral. Shift+click selects a range.
  Zoom with − / +, “Fit”, or ⌘/Ctrl + mouse wheel and pinch.
- **Key and time signature changes:** click a flag above the ruler (or the empty row above a chord) to set a key or
  time signature from there; right-click a chord for “Key from here …”, “Transpose selection …” and more.
- **Keyboard:** Space play/pause · Shift+Space stop · L loop · ⌘/Ctrl+Z undo · Delete removes · ⌘/Ctrl+S save.
  Play chords with keys 1–7 (Shift = 7th chord or triad, Alt = secondary dominant, Q/W/E = bass, R = add the recognized chord).

</details>

<details>
<summary><b>Suggestions, templates, reharmonization, modulation</b></summary>

- **Suggestions** (side column): strong, soft and surprising next chords with a reason. Click to listen,
  double-click to insert after the current chord.
- **Templates** (header): 40 progressions and a generator (style, length, rhythm, complexity). Choose where to insert
  (at the end, after the selection, replace the timeline); ▶ plays exactly the result.
- **Reharmonize:** select a range (Shift+click), then listen to the variants and apply one.
- **Modulate:** choose a target key and Chordweave offers routes there; “Set key change” marks the new key on the
  timeline.

</details>

<details>
<summary><b>Voice leading</b></summary>

- The bass is a voice of its own under the chord. In the inspector choose the bass (root, 3rd, 5th, 7th – shown as a
  slash chord, e.g. G/B), a slash bass, the top note and the register.
- **Voice leading** popover: **Jazz/Pop** (guide tones move smoothly, default), **Classical** (part-writing rules of
  harmony; with the “Close” voicing a four-part texture) or **Off** (voicings stay as set). “Re-voice automatically”
  adjusts all chords that are not pinned after every change; **Re-voice** compares before/after and lets you listen
  to both.
- Choosing a bass, top note or register **pins** a chord – the automatic voice leading leaves it alone. Chords you
  play in via MIDI sound exactly as played.
- A **“!”** on a chord suggests a smoother bass line (for example G/B between C and Am): listen, apply or dismiss.

</details>

<details>
<summary><b>Melody and harmonizing</b></summary>

- The melody lane sits between the ruler and the chords. Each note belongs to the chord in which it starts and moves
  with it.
- **Record:** set the switch next to ● to “Melody” and press ● – with count-in and metronome, quantized to 16ths,
  8ths or beats. With a selection only that passage is replaced.
- **Step entry** (✎): every MIDI key sets a note of the chosen length and moves on; 0 = rest, Backspace = step back.
  Double-click in the lane to add a note; select a note and use ↑/↓ (pitch), ←/→ (length), Alt+←/→ (move), Delete.
- Notes that clash with the chord are highlighted, the chord shows “≈” with an explanation. **N.C.** (no chord) is an
  empty slot for melody without harmony.
- **Melody** tab: harmonize the whole melody or the selection in five styles, with chord changes per bar, half bar,
  beat or free; ⟳ rolls another solution, “Apply” is one undo step. With a single chord selected the tab shows
  alternatives for just that spot. “Melody as top note” puts the melody note on top of the chord.

</details>

<details>
<summary><b>Live playing, controllers and recording chords</b></summary>

- With MIDI input or the computer keyboard a **live group** appears in the transport bar: the recognized chord
  (while playing back with a traffic light: fits exactly / fits / clashes), “Add (R)”, bass for live playing
  and the pattern switch.
- **Record chords:** switch to “Chords” and press ● – with count-in and a grid from eighths to whole bars.
- **Controller mapping** (MIDI popover): a one-finger **chord zone** on one octave of your keyboard, **pads** for
  chords or actions (play, loop, record, undo …), **knobs** for BPM, volume or pattern. Mappings can be exported and
  shared as a file.

</details>

<details>
<summary><b>Export and lead sheet</b></summary>

- **MIDI** and **WAV** of the whole progression or the loop; **text** as bars, bars with Roman numerals, list or
  ChordPro (optionally ASCII only).
- **Lead sheet:** with melody, slashes or written-out voicings, Roman numerals and functions, guitar or ukulele
  diagrams; “Print / save as PDF …” opens the print dialog.
- Projects are saved as `.chordweave` files. The browser version also saves automatically; the apps restore the last
  state on the next start.

</details>

## Build it yourself

You need [Node.js](https://nodejs.org) 22 (see `.nvmrc`) and, for the desktop apps, [Rust](https://rustup.rs)
(stable) – on macOS also the Xcode command line tools (`xcode-select --install`), on Windows the Visual Studio Build
Tools.

```bash
npm ci
npm run dev        # web version at http://localhost:5173 (open it in Chrome or Edge)
npm run app:build  # desktop app in release/
```

`npm test` runs the tests, `npm run check` the type check.

## Bugs and ideas

Bug reports and feature requests are welcome as an
**[issue](https://github.com/DocAtPrompt/Chordweave/issues)** – in English or German. Please mention the edition
(web, macOS, Windows), the version (⚙ › About Chordweave) and, for MIDI problems, your DAW and controller. Pull
requests only after talking about them in an issue first – see [CONTRIBUTING.md](CONTRIBUTING.md).

## License and credits

Copyright © 2026 DocAtPrompt. Chordweave is free software under the
[GNU General Public License v3.0 or later](LICENSE).

- **Sampled instruments** are loaded from the internet the first time you use them (not shipped with Chordweave):
  grand piano from the [Splendid Grand Piano](https://github.com/smpldsnds/sfzinstruments-splendid-grand-piano)
  (Akai Steinway samples, public domain), Wurlitzer from the
  [Wurlitzer EP200 by Greg Sullivan](https://github.com/smpldsnds/sfzinstruments-greg-sullivan-e-pianos)
  (CC BY 3.0), Rhodes, guitars, strings and organ from the
  [Musyng Kite soundfont](https://github.com/gleitz/midi-js-soundfonts) by Benjamin Gleitzman (CC BY-SA 3.0),
  played with [smplr](https://github.com/danigb/smplr). The synth sounds need no download.
- **Fonts:** Inter, Source Serif 4 (embedded as “Chordweave Serif”), JetBrains Mono, Noto Music, and Bravura and
  Academico for music notation – all under the SIL Open Font License 1.1. **Icons:** Lucide (ISC).
- Built with [Svelte](https://svelte.dev), [Tone.js](https://tonejs.github.io), [tonal](https://github.com/tonaljs/tonal),
  [VexFlow](https://www.vexflow.com) and [Tauri](https://tauri.app). All licenses are listed in the app under
  ⚙ › About Chordweave and in [`public/licenses/`](public/licenses/).

## Support

Chordweave is free. If it helps you, I’d be glad about a coffee:

[![Buy me a coffee at ko-fi.com](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/docatprompt)
