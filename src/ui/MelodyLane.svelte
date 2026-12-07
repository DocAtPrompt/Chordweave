<script lang="ts">
  import { fmt, t } from "../i18n/locale.svelte";
  import { punchStart, type MelodyPunch } from "../input/melodyRecorder";
  import type { AbsNote } from "../store/melody";
  import { midiToName, pretty } from "../theory";
  import { addNoteAt, clickLane, selectNote, setNoteLength } from "./melodyActions";
  import { LANE_HEIGHT, dragLength, dragLimit, pitchAtY, pitchRange, rowHeight, yOfPitch, type NoteMark } from "./melodyLane";

  interface Props {
    /** Pixel je Beat (wie die Akkordspur). */
    ppb: number;
    width: number;
    /** Klingende Melodie (absolut). */
    notes: readonly AbsNote[];
    /** Takte (Anfang, Länge in Beats) aus der Takt-Abbildung: Taktlinien. */
    bars: readonly { start: number; length: number }[];
    /** Kennzeichen je Note (Index wie notes; Reibung), fehlend = keins. */
    marks?: readonly NoteMark[];
    /** Beginn der ausgewählten Note; null = keine. */
    selected: number | null;
    /** Einfügemarke der Schritt-Eingabe; null = Schritt-Eingabe aus. */
    cursor: number | null;
    /** Laufende Melodie-Aufnahme: bisher gespielte Töne und Einsatz/Ende. */
    live?: readonly AbsNote[];
    punch?: MelodyPunch | null;
    /** Wiedergabeposition (Beats) bzw. null. */
    playhead?: number | null;
    /** Ende der Folge (Beats): Ziehen am Ende reicht höchstens bis dorthin bzw. zur nächsten Note. */
    end: number;
    /** Höhe der Spur in Pixeln (Werkbank: wächst mit der Timeline; Vorgabe LANE_HEIGHT). */
    height?: number;
  }

  let { ppb, width, notes, bars, marks = [], selected, cursor, live = [], punch = null, playhead = null, end, height = LANE_HEIGHT }: Props = $props();

  let lane = $state<HTMLDivElement>();
  /** Ende am Rand ziehen: Länge während des Ziehens (ein Verlaufsschritt beim Loslassen). */
  let drag = $state<{ start: number; beats: number } | null>(null);

  const range = $derived(pitchRange([...notes, ...live]));
  const row = $derived(Math.max(3, rowHeight(range, height)));

  function beatAt(clientX: number): number {
    return lane ? (clientX - lane.getBoundingClientRect().left) / ppb : 0;
  }

  function yAt(clientY: number): number {
    return lane ? clientY - lane.getBoundingClientRect().top : 0;
  }

  function onLanePointer(e: PointerEvent) {
    if (e.button !== 0 || e.target !== lane) return;
    clickLane(beatAt(e.clientX));
  }

  function onLaneDouble(e: MouseEvent) {
    if (e.target !== lane) return;
    addNoteAt(beatAt(e.clientX), pitchAtY(yAt(e.clientY), range, height));
  }

  function startResize(e: PointerEvent, note: AbsNote, index: number) {
    e.stopPropagation();
    e.preventDefault();
    const x0 = e.clientX;
    // höchstens bis zur nächsten Note bzw. zum Ende der Folge (Bearbeiten löscht keine andere Note)
    const limit = dragLimit(notes, index, end);
    drag = { start: note.start, beats: note.beats };
    const move = (ev: PointerEvent) => {
      drag = { start: note.start, beats: dragLength(note.beats + (ev.clientX - x0) / ppb, limit) };
    };
    const up = () => {
      const d = drag;
      drag = null;
      if (d && d.beats !== note.beats) setNoteLength(note.start, d.beats);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  const lengthOf = (n: AbsNote) => (drag && drag.start === n.start ? drag.beats : n.beats);
  /** Länge ohne überflüssige Nachkommastellen (1 · 1,5 · 0,25). */
  const beatsText = (b: number) => fmt().num(b, Number.isInteger(b) ? 0 : Number.isInteger(b * 2) ? 1 : 2);
</script>

<div
  class="lane"
  bind:this={lane}
  role="presentation"
  aria-label={t("melodyInput.lane.label")}
  title={t("melodyInput.lane.hint")}
  style:width="{width}px"
  style:height="{height}px"
  onpointerdown={onLanePointer}
  ondblclick={onLaneDouble}
>
  {#each bars as bar, b (b)}<span class="barline" style:left="{bar.start * ppb}px"></span>{/each}
  {#if punch}
    <!-- ersetzt wird ab punchStart (nach einem Vorlauf mit Clock der Auswahlanfang) -->
    <span class="punch" style:left="{punchStart(punch) * ppb}px" style:width={punch.end !== null ? `${Math.max(0, punch.end - punchStart(punch)) * ppb}px` : undefined} class:open={punch.end === null}></span>
  {/if}
  {#each notes as n, i (n.start)}
    {@const mark = marks[i] ?? null}
    <button
      class="note"
      class:selected={selected !== null && Math.abs(selected - n.start) < 1e-9}
      class:friction={mark === "friction"}
      data-mark={mark ?? "none"}
      data-start={n.start}
      tabindex="-1"
      style:left="{n.start * ppb}px"
      style:width="{Math.max(3, lengthOf(n) * ppb - 1)}px"
      style:top="{yOfPitch(n.pitch, range, height)}px"
      style:height="{row}px"
      title={t("melodyInput.lane.note", { note: pretty(midiToName(n.pitch)), beats: beatsText(lengthOf(n)) })}
      onpointerdown={(e) => e.stopPropagation()}
      onclick={(e) => {
        e.stopPropagation();
        selectNote(n);
      }}
      ondblclick={(e) => e.stopPropagation()}
    ><span class="end" role="presentation" onpointerdown={(e) => startResize(e, n, i)}></span></button>
  {/each}
  {#each live as n, i (i)}
    <span class="note live" style:left="{n.start * ppb}px" style:width="{Math.max(3, n.beats * ppb - 1)}px" style:top="{yOfPitch(n.pitch, range, height)}px" style:height="{row}px"></span>
  {/each}
  {#if cursor !== null}
    <span class="cursor" style:left="{cursor * ppb}px" title={t("melodyInput.lane.cursor")}></span>
  {/if}
  {#if playhead !== null}
    <span class="playhead" style:left="{playhead * ppb}px"></span>
  {/if}
</div>

<style>
  /* Melodiespur: schmales Band zwischen Lineal und Akkorden. */
  .lane {
    position: relative;
    margin-top: 4px;
    background: var(--field);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    overflow: hidden;
    cursor: copy;
  }
  .barline { position: absolute; top: 0; bottom: 0; border-left: 1px solid var(--border-strong); pointer-events: none; }
  .punch { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--rec) 14%, transparent); pointer-events: none; }
  .punch.open { right: 0; }
  .note {
    position: absolute;
    box-sizing: border-box;
    min-height: 3px;
    padding: 0;
    border: none;
    border-radius: 2px;
    background: var(--accent);
    cursor: pointer;
  }
  .note:hover:not(:disabled) { background: var(--accent-hover); }
  .note.selected { outline: 2px solid var(--text); outline-offset: 0; z-index: 1; }
  /* Reibung */
  .note.friction, .note.friction:hover:not(:disabled) { background: var(--friction); }
  /* Gerade aufgenommen: helleres Aufnahme-Rot mit Rand, unterscheidbar von der Reibung. */
  .note.live { background: var(--rec-soft); box-shadow: inset 0 0 0 1px var(--rec); pointer-events: none; }
  .end { position: absolute; top: 0; right: 0; bottom: 0; width: 5px; cursor: ew-resize; }
  /* Marke der Schritt-Eingabe: Warnfarbe auf dem Feld (≥ 3 : 1), über Noten mit einer Kante in Feldfarbe abgesetzt. */
  .cursor { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--warn); box-shadow: 0 0 0 1px var(--field); z-index: 2; pointer-events: none; }
  .playhead { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--playhead); pointer-events: none; }
</style>
