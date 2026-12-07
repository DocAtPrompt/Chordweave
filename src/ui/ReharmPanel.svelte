<script lang="ts">
  import { dynKey } from "../i18n/fmt";
  import { reharmText } from "../i18n/format/reharm";
  import { fmt, t } from "../i18n/locale.svelte";
  import { exportState, isPreviewing, stopTemplatePreview, togglePreview } from "../services.svelte";
  import { MAX_ITEMS } from "../persistence/projectFile";
  import { project } from "../store/project.svelte";
  import { MIN_BEATS, barIndexAt, startBeats } from "../store/progression";
  import { reharmonizeSlots, slotSymbol, type ReharmSlotVariant } from "../theory";
  import { lastPulseLength } from "../transport/barPosition";
  import { rangePreview } from "./rangePreview";
  import { showToast } from "./toast.svelte";
  import Icon from "./Icon.svelte";

  const rendering = $derived(exportState.rendering);
  const range = $derived(project.selectionRange);
  const selection = $derived(range ? project.items.slice(range.from, range.to + 1) : []);
  // Jeder Akkord des Bereichs in seiner geltenden Tonart; Annäherungsakkorde in der letzten Zählzeit der dort geltenden
  // Taktart.
  const approach = $derived.by(() => {
    if (!range) return [];
    const starts = startBeats(project.items);
    return selection.map((item, k) => lastPulseLength(project.barMap, starts[range.from + k] + item.beats));
  });
  const variants = $derived(
    range
      ? reharmonizeSlots(
          {
            chords: selection.map((i) => i.chord),
            beats: selection.map((i) => i.beats),
            next: project.items[range.to + 1]?.chord ?? null,
            keys: project.chordKeys.slice(range.from, range.to + 1),
            approach,
          },
          project.chordKeys[range.from],
        )
      : [],
  );

  /** „Takt 1–3“ aus den Startzeiten des Bereichs. */
  const barsLabel = $derived.by(() => {
    if (!range) return "";
    const starts = startBeats(project.items);
    const bars = project.barMap;
    const first = barIndexAt(bars, starts[range.from]) + 1;
    const end = starts[range.to] + project.items[range.to].beats;
    // letzter berührter Takt: der mit dem letzten (halben) Schlag des Bereichs
    const last = barIndexAt(bars, end - MIN_BEATS) + 1;
    return first === last ? t("reharm.bar", { n: first }) : t("reharm.barRange", { first, last });
  });

  /** Vorschau-ID aus dem Inhalt: Regel, Bereich und Akkorde der Variante samt Längen. */
  function previewId(v: ReharmSlotVariant): string {
    if (!range) return "";
    return `reharm:${v.rule}:${range.from}-${range.to}:${v.chords.map(slotSymbol).join(" ")}:${v.beats.join(" ")}`;
  }

  /**
   * Vorhören: Akkord davor, Variante, Akkord danach. Akkord davor und danach klingen so, wie sie in der Timeline
   * liegen; die Variante wird wie beim Übernehmen vom Akkord davor aus geführt.
   */
  function listen(v: ReharmSlotVariant) {
    if (!range) return;
    // Taktartwechsel im Bereich gehen wie beim Übernehmen nach Startzeit auf die Variante über (Vorschau = Übernehmen).
    const p = rangePreview(project.items, project.meter, range.from, range.to, v.chords, v.beats);
    togglePreview(previewId(v), p.chords, p.beats, null, p.fixedTail, p.meter, p.meters, { at: range.from, remove: range.to - range.from + 1 });
  }

  function apply(v: ReharmSlotVariant) {
    if (!range) return;
    stopTemplatePreview();
    if (!project.replaceRange(range.from, range.to, v.chords, v.beats)) showToast(t("common.tooManyChords", { max: MAX_ITEMS }), "error");
  }
</script>

{#if !range}
  <p class="hint">{t("reharm.selectHint")}</p>
{:else}
  <p class="ref">{t("reharm.selection", { chords: selection.map((i) => slotSymbol(i.chord)).join(" – "), bars: barsLabel })}</p>
  {#if variants.length === 0}
    <p class="hint">{t("reharm.noVariant")}</p>
  {:else}
    <ul class="list">
      {#each variants as v (v.rule)}
        {@const playing = isPreviewing(previewId(v))}
        <li class="item">
          <div class="line">
            <strong>{t(dynKey(`reharm.rules.${v.rule}`))}</strong>
            <span class="buttons">
              <button class="play icon-btn sm" onclick={() => listen(v)} disabled={rendering} aria-label={playing ? t("common.stopListening") : t("common.listen")} title={playing ? t("common.stopListening") : t("common.listen")}>
                <Icon name={playing ? "square" : "play"} size={12} fill="currentColor" />
              </button>
              <button onclick={() => apply(v)} disabled={rendering}>{t("common.apply")}</button>
            </span>
          </div>
          <div class="chords">
            {#each v.chords as c, j (j)}{#if j > 0}<span class="sep">–</span>{/if}<span class:changed={v.changed[j]}>{slotSymbol(c)}</span>{/each}
          </div>
          <div class="why">{reharmText(fmt(), v)}</div>
        </li>
      {/each}
    </ul>
  {/if}
{/if}

<style>
  .ref { font-size: var(--fs-md); font-weight: 600; margin: 0 0 var(--sp-2); }
  .hint { color: var(--muted); font-size: var(--fs-sm); margin: 0; }
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .item { border: 1px solid var(--border); border-radius: var(--radius); padding: var(--sp-2) 10px; background: var(--panel-2); }
  .line { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
  .buttons { display: flex; align-items: center; gap: var(--sp-1); }
  .buttons button { font-size: var(--fs-sm); padding: 2px 8px; }
  .buttons .icon-btn { padding: 0; }
  .play { color: var(--accent); }
  /* Akkordfolge in der Serifenschrift, geänderte Akkorde im Akzent */
  .chords { font-family: var(--font-chord); font-size: var(--fs-lg); margin-top: var(--sp-1); }
  .changed { color: var(--accent-ink); font-weight: 600; }
  .sep { color: var(--muted); margin: 0 4px; }
  .why { font-size: var(--fs-sm); color: var(--muted); margin-top: 2px; }
</style>
