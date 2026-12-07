<script lang="ts">
  import { t } from "../i18n/locale.svelte";

  interface Props {
    notes: number[];
    onToggle: (midi: number) => void;
    low?: number;
    high?: number;
    /** Gerade per MIDI-In bzw. Tastatur gespielte Töne (Markierung, unabhängig von der Auswahl). */
    played?: number[];
    /** Reibende Tonklassen (rote Ampel) unter den gespielten Tönen. */
    clash?: number[];
    /** Basston (neue Darstellung: eigene Stimme unter dem Voicing) – eigene Farbe `--bass`. */
    bass?: number | null;
  }
  // Standard C2–C7 (keyboardRange.ts: KEYBOARD_LOW/HIGH); der Inspektor rückt den Bereich bei tiefen Bässen nach unten
  let { notes, onToggle, low = 36, high = 96, played = [], clash = [], bass = null }: Props = $props();

  const isPlayed = (m: number) => played.includes(m);
  const isClash = (m: number) => played.includes(m) && clash.includes(m % 12);
  const isBass = (m: number) => bass === m && notes.includes(m);
  const keyLabel = (m: number) => (isBass(m) ? t("insp2c.bassKey", { n: m }) : t("keyboard.key", { n: m }));

  const W = 14;
  const BLACK = new Set([1, 3, 6, 8, 10]);

  const layout = $derived.by(() => {
    const whites: { m: number; x: number }[] = [];
    const blacks: { m: number; x: number }[] = [];
    let count = 0;
    for (let m = low; m <= high; m++) {
      if (BLACK.has(m % 12)) blacks.push({ m, x: count * W - 4.5 });
      else whites.push({ m, x: count++ * W });
    }
    return { whites, blacks, width: count * W };
  });

  function key(e: KeyboardEvent, m: number) {
    if (e.key === "Enter" || e.key === " ") onToggle(m);
  }
</script>

<svg viewBox="0 0 {layout.width} 72" role="group" aria-label={t("keyboard.label")}>
  {#each layout.whites as k (k.m)}
    <rect
      x={k.x} y="0" width={W} height="70" rx="2"
      class="white" class:on={notes.includes(k.m)} class:bass={isBass(k.m)} class:played={isPlayed(k.m)} class:clash={isClash(k.m)}
      role="button" tabindex="-1" aria-label={keyLabel(k.m)} aria-pressed={notes.includes(k.m)}
      onclick={() => onToggle(k.m)} onkeydown={(e) => key(e, k.m)}
    />
    {#if k.m % 12 === 0}<text x={k.x + W / 2} y="66">C{k.m / 12 - 1}</text>{/if}
  {/each}
  {#each layout.blacks as k (k.m)}
    <rect
      x={k.x} y="0" width="9" height="44" rx="1.5"
      class="black" class:on={notes.includes(k.m)} class:bass={isBass(k.m)} class:played={isPlayed(k.m)} class:clash={isClash(k.m)}
      role="button" tabindex="-1" aria-label={keyLabel(k.m)} aria-pressed={notes.includes(k.m)}
      onclick={() => onToggle(k.m)} onkeydown={(e) => key(e, k.m)}
    />
  {/each}
</svg>

<style>
  svg { width: 100%; height: auto; display: block; margin-top: 8px; }
  rect { cursor: pointer; stroke: var(--key-stroke); stroke-width: 0.6; }
  .white { fill: var(--key-white); }
  .black { fill: var(--key-black); }
  /* Töne des Akkords im Akzent, Bass in eigener Farbe, gespielte Töne (MIDI-In/Tastatur) in Cyan, Reibung rot */
  .white.on { fill: var(--key-on); }
  .black.on { fill: var(--key-on-black); }
  /* Bass als eigene Stimme (neue Darstellung): eigene Farbe */
  .white.bass { fill: var(--bass-key-white); }
  .black.bass { fill: var(--bass-key-black); }
  .played { stroke: var(--played-line); stroke-width: 2; }
  .white.played { fill: var(--key-played); }
  .black.played { fill: var(--key-played-line); }
  .white.clash { fill: var(--key-clash); }
  .black.clash { fill: var(--key-clash-line); }
  .clash { stroke: var(--key-clash-stroke); }
  text { font-family: var(--font-ui); font-size: 6px; fill: var(--key-label); text-anchor: middle; pointer-events: none; }
</style>
