<script lang="ts" module>
  import type { Meter } from "../meter";
  import type { TimelineItem } from "../store/progression";
  import type { Key } from "../theory";
  import type { LeadsheetSettings } from "./uiSettings";

  /** Stand des Projekts beim Öffnen (die Druckseite folgt späteren Änderungen nicht). */
  export interface LeadsheetData {
    /** Titel: Projektname bzw. Ersatzname (leadsheetTitle). */
    title: string;
    /** Anfangstonart des Bereichs (Tonartwechsel stehen an den Akkorden, `items[i].key`). */
    key: Key;
    bpm: number;
    /** Taktart am Bereichsanfang (Taktartwechsel stehen an den Akkorden, `items[i].meter`). */
    meter: Meter;
    items: TimelineItem[];
    settings: LeadsheetSettings;
    leftHanded: boolean;
    /** Gemerkte Griffe der vorkommenden Akkorde fürs gewählte Instrument (Akkordschlüssel → Griff-Text). */
    grips: ReadonlyMap<string, string>;
  }
</script>

<script lang="ts">
  import { onMount, tick } from "svelte";
  import { keyChangeMark } from "../i18n/format/keyChange";
  import { leadsheetLabelText, leadsheetMeta } from "../i18n/format/leadsheet";
  import { fmt, t } from "../i18n/locale.svelte";
  import { INSTRUMENTS, chooseGrip, gripDiagram } from "../fretboard";
  import {
    leadsheetHeadTime, leadsheetLabels, leadsheetLayout, melodyLeadsheetLayout, staffChord, symbolStrip, type StaffChord,
  } from "../notation";
  import { soundingMelody } from "../store/melody";
  import { chordSymbol, voiceChord, slotSymbol } from "../theory";
  import GripDiagram from "./GripDiagram.svelte";
  import Icon from "./Icon.svelte";
  import type { VexFlowModule } from "./vexflow";
  import { BARS_PER_LINE, drawLeadsheetLine } from "./vexflowLeadsheet";

  interface Props {
    vf: VexFlowModule;
    data: LeadsheetData;
    /** Vorschau auf dem Bildschirm (Entwicklung): mit Schließen-Knopf. */
    preview?: boolean;
    onReady: () => void;
    onError: (err: unknown) => void;
    onClose?: () => void;
  }
  let { vf, data, preview = false, onReady, onError, onClose }: Props = $props();

  const title = $derived(data.title);
  /** „mit Melodie“: Melodie je Takt; die Takte und Zeilen sind dieselben wie bei den anderen Arten. */
  const melodyLayout = $derived(
    data.settings.notation === "melody"
      ? melodyLeadsheetLayout(data.items, soundingMelody(data.items), data.meter, { barsPerLine: BARS_PER_LINE, key: data.key })
      : null,
  );
  const layout = $derived(melodyLayout ?? leadsheetLayout(data.items, data.meter, { barsPerLine: BARS_PER_LINE, key: data.key }));
  /**
   * Kopf: Anfangstaktart des Layouts (ein Wechsel am ersten Akkord gilt als Anfangstaktart; ein verkürzter erster Takt
   * mit seiner eigenen Angabe wie am Anfang des Systems), Hinweis bei Wechseln.
   */
  const headTime = $derived(leadsheetHeadTime(layout));
  const meta = $derived(
    leadsheetMeta(fmt(), data.key, data.bpm, headTime.meter, layout.keyMarks.some((k) => k), headTime.changes),
  );

  /** Griffbild-Leiste: jedes Akkordsymbol einmal mit dem gemerkten (passenden) bzw. Standardgriff. */
  const strip = $derived.by(() => {
    const instrument = data.settings.grips;
    if (instrument === "none") return [];
    const inst = INSTRUMENTS[instrument];
    return symbolStrip(data.items).map((entry) => {
      const grip = chooseGrip(entry.chord, inst, data.grips.get(entry.key) ?? null).grip;
      return {
        key: entry.key,
        symbol: chordSymbol(entry.chord),
        diagram: grip ? gripDiagram(grip, data.leftHanded) : null,
        instrument,
      };
    });
  });

  let hosts = $state<HTMLDivElement[]>([]);

  function draw() {
    const symbols = data.items.map((i) => slotSymbol(i.chord));
    const voicings = data.settings.notation === "voicings";
    // Klaviersystem je Akkord in der Schreibweise der notierten Tonart des Takts (je Akkord und Tonart einmal)
    const cache = new Map<string, StaffChord>();
    const staffs = voicings
      ? (i: number, key: Key) => {
          const id = `${i}|${key.tonic}|${key.scale}`;
          let s = cache.get(id);
          const chord = data.items[i].chord;
          // N.C. hat keine Töne (das Leadsheet setzt dort Pausen)
          if (!s) cache.set(id, (s = chord ? staffChord(voiceChord(chord), key, chord) : { treble: [], bass: [] }));
          return s;
        }
      : null;
    const labels = data.settings.analysis
      ? leadsheetLabels(data.items, data.key).map((l) => leadsheetLabelText(fmt(), l))
      : null;
    const keyMarks = layout.keyMarks.map((k) => (k ? keyChangeMark(fmt(), k) : null));
    layout.lines.forEach((line, i) => {
      const host = hosts[i];
      if (!host) return;
      drawLeadsheetLine(vf, host, {
        line, notation: data.settings.notation,
        symbols, staffs, labels, keyMarks,
        melody: melodyLayout?.melody ?? null,
        clef8vb: melodyLayout?.clef === "treble8vb",
      });
    });
  }

  onMount(() => {
    void (async () => {
      try {
        await tick();
        draw();
        onReady();
      } catch (err) {
        onError(err);
      }
    })();
  });
</script>

<article class="leadsheet" aria-label={t("leadsheet.label", { name: title })}>
  {#if preview}
    <button class="close" onclick={() => onClose?.()} aria-label={t("leadsheet.closePreview")} title={t("leadsheet.closePreview")}><Icon name="x" size={16} /></button>
  {/if}
  <header>
    <div>
      <h1>{title}</h1>
      <p class="meta">{meta}</p>
    </div>
    <span class="brand">Chordweave</span>
  </header>

  {#if strip.length}
    <section class="strip">
      {#each strip as s (s.key)}
        <div class="cell">
          {#if s.diagram}
            <GripDiagram
              diagram={s.diagram} symbol={s.symbol}
              label={t("display.gripLabel", { instrument: t(`display.views.${s.instrument}`), chord: s.symbol })}
            />
          {:else}
            <span class="symbol">{s.symbol}</span>
            <span class="nogrip">{t("display.noGrip")}</span>
          {/if}
        </div>
      {/each}
    </section>
  {/if}

  <section class="lines">
    {#each layout.lines as _, i (i)}
      <div class="line" bind:this={hosts[i]}></div>
    {/each}
  </section>
</article>

<style>
  /* Papier: weiß/schwarz unabhängig vom Theme (Druck und Vorschau). */
  .leadsheet {
    --paper: #fff;
    --ink: #000;
    --ink-muted: #444;
    --grip-paper: var(--paper);
    --grip-muted: var(--ink-muted);
    --grip-max-width: 110px;
    --grip-symbol-size: 15px;
    position: relative;
    box-sizing: border-box;
    background: var(--paper);
    color: var(--ink);
    /* Textschrift auch für eigene Texte im SVG (VexFlow setzt dort font-family="Bravura,Academico"). */
    --ls-text-font: system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif;
    font-family: var(--ls-text-font);
    /* Grundgröße wie vor dem Stil „Studio“ (die App nutzt 13 px/1,45): das Leadsheet bleibt unverändert. */
    font-size: 14px;
    line-height: 1.4;
    width: 100%;
  }
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 14px; }
  h1 { margin: 0; font-size: 22px; font-weight: 600; }
  .meta { margin: 4px 0 0; font-size: 13px; color: var(--ink-muted); }
  .brand { font-size: 10px; color: var(--ink-muted); letter-spacing: 0.04em; }
  .strip { display: flex; flex-wrap: wrap; gap: 8px 12px; margin-bottom: 14px; break-inside: avoid; }
  .cell { width: 110px; display: flex; flex-direction: column; align-items: center; }
  .symbol { font-size: 15px; font-weight: 600; }
  .nogrip { font-size: 9px; color: var(--ink-muted); text-align: center; margin-top: 4px; }
  .line { break-inside: avoid; page-break-inside: avoid; margin: 0 0 4px; }
  .line :global(svg) { display: block; width: 100%; height: auto; overflow: visible; }
  .line :global(svg [fill]:not([fill="none"])) { fill: var(--ink); }
  .line :global(svg [stroke]:not([stroke="none"])) { stroke: var(--ink); }
  .line :global(.ls-roman) { font-size: 10px; font-weight: 600; fill: var(--ink); font-family: var(--ls-text-font); }
  .line :global(.ls-tag) { font-size: 8.5px; fill: var(--ink-muted); font-family: var(--ls-text-font); }
  .line :global(.ls-key) { font-size: 12px; font-weight: 600; font-style: italic; fill: var(--ink); font-family: var(--ls-text-font); }
  .close {
    position: absolute; top: 8px; right: 8px; border: 1px solid #999; background: var(--paper); color: var(--ink);
    border-radius: 4px; padding: 4px; cursor: pointer;
  }
  /* Papier bleibt hell (Vorschau): nicht die Hover-Fläche der App. */
  .close:hover:not(:disabled) { background: var(--paper); border-color: var(--ink); }

  /* Container außerhalb des App-Baums (leadsheetPrint.ts). Bildschirm: außerhalb des Sichtbereichs, aber gelayoutet;
     Vorschau (Entwicklung): Overlay. Druck: nur die Druckseite, Papier weiß. */
  :global(#print-root) { position: fixed; left: -10000px; top: 0; width: 680px; }
  :global(#print-root.preview) {
    position: fixed; inset: 0; width: auto; z-index: 1000; overflow: auto; padding: 24px 16px; background: rgb(0 0 0 / 0.6);
  }
  :global(#print-root.preview) .leadsheet { max-width: 760px; margin: 0 auto; padding: 32px 40px; box-shadow: 0 4px 24px rgb(0 0 0 / 0.5); }
  @media print {
    .close { display: none; }
    :global(html.leadsheet-open body > :not(#print-root)) { display: none !important; }
    :global(html.leadsheet-open), :global(html.leadsheet-open body) { background: #fff !important; color: #000 !important; }
    :global(#print-root), :global(#print-root.preview) {
      position: static; left: auto; width: auto; overflow: visible; padding: 0; background: none; inset: auto;
    }
    :global(#print-root.preview) .leadsheet { max-width: none; padding: 0; box-shadow: none; }
  }
</style>
