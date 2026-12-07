<script lang="ts">
  import { fretText } from "../i18n/format/grip";
  import { fmt } from "../i18n/locale.svelte";
  import { DIAGRAM, type GripDiagram } from "../fretboard";

  interface Props {
    diagram: GripDiagram;
    /** Akkordsymbol über dem Griffbild. */
    symbol: string;
    label: string;
  }
  let { diagram, symbol, label }: Props = $props();
</script>

<figure class="grip-diagram" role="img" aria-label={label}>
  <figcaption class="symbol" aria-hidden="true">{symbol}</figcaption>
  <svg viewBox="0 0 {diagram.width} {diagram.height}" width={diagram.width} height={diagram.height} aria-hidden="true">
    {#each diagram.frets as y, i (i)}
      <line x1={diagram.left} x2={diagram.right} y1={y} y2={y} class="fret" class:nut={i === 0 && diagram.nut} />
    {/each}
    {#each diagram.strings as x, s (s)}
      <line x1={x} x2={x} y1={diagram.frets[0]} y2={diagram.frets[diagram.frets.length - 1]} class="string" />
    {/each}
    {#if !diagram.nut}
      <text x={diagram.labelX} y={diagram.labelY} class="label">{fretText(fmt(), diagram.baseFret)}</text>
    {/if}
    {#each diagram.markers as m, i (i)}
      {#if m.kind === "open"}
        <circle cx={m.x} cy={m.y} r="3.5" class="open" />
      {:else}
        <path d="M{m.x - 3.5} {m.y - 3.5} L{m.x + 3.5} {m.y + 3.5} M{m.x + 3.5} {m.y - 3.5} L{m.x - 3.5} {m.y + 3.5}" class="mute" />
      {/if}
    {/each}
    {#if diagram.barre}
      {@const b = diagram.barre}
      <rect x={b.x1 - DIAGRAM.dot} y={b.y - DIAGRAM.dot} width={b.x2 - b.x1 + 2 * DIAGRAM.dot} height={2 * DIAGRAM.dot} rx={DIAGRAM.dot} class="dot" />
      <text x={(b.x1 + b.x2) / 2} y={b.y + 3} class="finger">{b.finger}</text>
    {/if}
    {#each diagram.dots as d, i (i)}
      <circle cx={d.x} cy={d.y} r={DIAGRAM.dot} class="dot" />
      {#if d.finger !== null}<text x={d.x} y={d.y + 3} class="finger">{d.finger}</text>{/if}
    {/each}
  </svg>
</figure>

<style>
  /* Farben über currentColor; die Fingernummer in der Hintergrundfarbe (--grip-paper, Standard: Panel). */
  .grip-diagram { margin: 0; display: flex; flex-direction: column; align-items: center; gap: 2px; width: 100%; }
  .symbol { font-family: var(--grip-symbol-font, inherit); font-weight: 600; font-size: var(--grip-symbol-size, 15px); line-height: 1.2; white-space: nowrap; }
  svg { display: block; width: 100%; max-width: var(--grip-max-width, 150px); height: auto; overflow: visible; }
  line { stroke: currentColor; }
  .fret { stroke-width: 1; }
  .fret.nut { stroke-width: 4; }
  .string { stroke-width: 1; }
  .label { fill: var(--grip-muted, var(--muted)); font-size: 8px; text-anchor: start; }
  .open { fill: none; stroke: currentColor; stroke-width: 1.2; }
  .mute { stroke: currentColor; stroke-width: 1.4; fill: none; }
  .dot { fill: currentColor; }
  .finger { fill: var(--grip-paper, var(--panel)); font-size: 8px; font-weight: 600; text-anchor: middle; }
</style>
