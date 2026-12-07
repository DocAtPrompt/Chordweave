<script lang="ts">
  import { splitterKey } from "./layout";

  /**
   * Trenner der Werkbank: ziehbar (Pointer Events mit Capture), per Tastatur mit Pfeilen bzw. Home/End,
   * Doppelklick = Standard. Während des Ziehens meldet `onchange` jeden Wert, gemerkt wird erst beim Loslassen
   * (`oncommit`) bzw. je Tastendruck.
   */
  interface Props {
    /** vertical = senkrechte Linie zwischen Spalten (Breite), horizontal = waagrechte Linie (Höhe). */
    orientation: "vertical" | "horizontal";
    value: number;
    min: number;
    max: number;
    /** Der gesteuerte Bereich liegt rechts bzw. unterhalb? false: links/oben wächst mit →/↓. true: rechts (← verbreitert). */
    invert?: boolean;
    label: string;
    title?: string;
    onchange: (value: number) => void;
    oncommit: (value: number) => void;
    /** Zug ohne Änderung beendet (zurück zum Startwert): der Ziehwert gilt nicht mehr. */
    oncancel?: () => void;
    onreset: () => void;
  }

  let { orientation, value, min, max, invert = false, label, title, onchange, oncommit, oncancel, onreset }: Props = $props();

  let drag: { pointer: number; from: number; start: number; last: number } | null = null;
  let dragging = $state(false);

  const clamp = (v: number) => Math.round(Math.min(max, Math.max(min, v)));
  const coord = (e: PointerEvent) => (orientation === "vertical" ? e.clientX : e.clientY);

  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { pointer: e.pointerId, from: coord(e), start: value, last: value };
    dragging = true;
  }

  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const delta = (coord(e) - drag.from) * (invert ? -1 : 1);
    const next = clamp(drag.start + delta);
    if (next !== drag.last) {
      drag.last = next;
      onchange(next);
    }
  }

  function up(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const d = drag;
    drag = null;
    dragging = false;
    if (d.last !== d.start) oncommit(d.last);
    else oncancel?.();
  }

  function key(e: KeyboardEvent) {
    const next = splitterKey(e.key, e.shiftKey, value, { min, max }, orientation, invert);
    if (next === null) return;
    e.preventDefault();
    if (next !== value) {
      onchange(next);
      oncommit(next);
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="splitter {orientation}"
  class:dragging
  role="separator"
  tabindex="0"
  aria-orientation={orientation}
  aria-label={label}
  aria-valuenow={Math.round(value)}
  aria-valuemin={Math.round(min)}
  aria-valuemax={Math.round(max)}
  {title}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={up}
  onlostpointercapture={up}
  onkeydown={key}
  ondblclick={onreset}
></div>

<style>
  .splitter {
    flex: none;
    position: relative;
    touch-action: none;
    user-select: none;
    border-radius: var(--radius-sm);
    transition: background var(--duration);
  }
  .splitter.vertical { width: 8px; cursor: col-resize; align-self: stretch; }
  .splitter.horizontal { height: 8px; cursor: row-resize; }
  /* Sichtbare Linie in der Mitte des Griffs */
  .splitter::after {
    content: "";
    position: absolute;
    background: var(--border);
    border-radius: 1px;
  }
  .splitter.vertical::after { top: 0; bottom: 0; left: 3px; width: 2px; }
  .splitter.horizontal::after { left: 0; right: 0; top: 3px; height: 2px; }
  .splitter:hover::after, .splitter.dragging::after { background: var(--muted); }
  .splitter:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .splitter:focus-visible::after { background: var(--accent); }
</style>
