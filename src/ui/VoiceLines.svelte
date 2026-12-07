<script lang="ts">
  import { voiceChord } from "../theory";
  import type { TimelineItem } from "../store/progression";

  interface Props {
    items: TimelineItem[];
    starts: number[];
    ppb: number;
  }
  let { items, starts, ppb }: Props = $props();

  const H = 56;

  const lines = $derived.by(() => {
    const voiced = items.map((i) => (i.chord ? [...voiceChord(i.chord)] : []).sort((a, b) => b - a));
    const all = voiced.flat();
    if (!all.length) return [];
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    const y = (m: number) => (hi === lo ? H / 2 : 4 + ((hi - m) / (hi - lo)) * (H - 8));
    const maxVoices = Math.max(...voiced.map((v) => v.length));
    return Array.from({ length: maxVoices }, (_, v) =>
      voiced
        .map((notes, idx) => {
          if (notes[v] === undefined) return "";
          const x0 = starts[idx] * ppb + 4;
          const x1 = (starts[idx] + items[idx].beats) * ppb - 6;
          return `${x0},${y(notes[v])} ${x1},${y(notes[v])}`;
        })
        .filter(Boolean)
        .join(" "),
    );
  });
</script>

<svg height={H} width="100%" aria-hidden="true">
  {#each lines as points, v (v)}
    <polyline {points} class:top={v === 0} />
  {/each}
</svg>

<style>
  svg { display: block; }
  /* Stimmverläufe: Mittelstimmen dezent, Spitzenstimme im Akzent */
  polyline { fill: none; stroke: var(--muted); stroke-width: 1.2; opacity: 0.55; }
  polyline.top { stroke: var(--accent); stroke-width: 1.8; opacity: 1; }
</style>
