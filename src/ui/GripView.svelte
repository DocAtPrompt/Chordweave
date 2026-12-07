<script lang="ts">
  import { simplifiedText } from "../i18n/format/grip";
  import { fmt, t } from "../i18n/locale.svelte";
  import { INSTRUMENTS, chooseGrip, gripDiagram, gripId, type InstrumentId } from "../fretboard";
  import { MAX_GRIPS_PER_INSTRUMENT } from "../persistence/projectFile";
  import { previewGripNotes } from "./uiPreview";
  import { project } from "../store/project.svelte";
  import { chordSymbol, gripChord, type Chord } from "../theory";
  import GripDiagram from "./GripDiagram.svelte";
  import { strumOrder } from "./strumOrder";
  import { showToast } from "./toast.svelte";
  import { setLeftHanded, uiSettings } from "./uiSettings.svelte";
  import Icon from "./Icon.svelte";

  interface Props {
    chord: Chord;
    instrument: InstrumentId;
  }
  let { chord, instrument }: Props = $props();

  const inst = $derived(INSTRUMENTS[instrument]);
  /** Angezeigter Akkord: in der neuen Darstellung mit dem Bass der Umkehrung als Slash (Griff, Symbol, gemerkter Griff). */
  const shown = $derived(gripChord(chord));
  const symbol = $derived(chordSymbol(shown));
  /** Gemerkter Griff, sofern er (noch) passt (sonst Griff 1); ein passender gemerkter Griff außerhalb der Liste wird angehängt. */
  const choice = $derived(chooseGrip(shown, inst, project.gripFor(shown, instrument)));
  const grips = $derived(choice.grips);
  const index = $derived(choice.index);
  const grip = $derived(choice.grip);
  const diagram = $derived(grip ? gripDiagram(grip, uiSettings.leftHanded) : null);

  function choose(i: number) {
    const next = grips[i];
    if (next && !project.setGrip(shown, instrument, gripId(next))) {
      showToast(t("display.gripLimit", { max: MAX_GRIPS_PER_INSTRUMENT }), "error");
    }
  }

  function play() {
    if (grip) void previewGripNotes(strumOrder(grip, inst), true);
  }
</script>

<div class="grip">
  {#if diagram && grip}
    <GripDiagram
      {diagram} {symbol}
      label={t("display.gripLabel", { instrument: t(`display.views.${instrument}`), chord: symbol })}
    />
    <div class="nav">
      <button class="icon-btn sm" onclick={() => choose(index - 1)} disabled={index <= 0} aria-label={t("display.prevGrip")} title={t("display.prevGrip")}><Icon name="chevron-left" size={15} /></button>
      <span class="count">{t("display.gripCount", { n: index + 1, total: grips.length })}</span>
      <button class="icon-btn sm" onclick={() => choose(index + 1)} disabled={index >= grips.length - 1} aria-label={t("display.nextGrip")} title={t("display.nextGrip")}><Icon name="chevron-right" size={15} /></button>
      <button class="play icon-btn sm" onclick={play} aria-label={t("display.playGrip")} title={t("display.playGrip")}><Icon name="play" size={12} fill="currentColor" /></button>
    </div>
    {#if choice.omitted.length}<p class="hint">{simplifiedText(fmt(), choice.omitted)}</p>{/if}
    {#if choice.noBass}<p class="hint">{t("display.noBass")}</p>{/if}
  {:else}
    <p class="hint none">{t("display.noGrip")}</p>
  {/if}
  <label class="hand">
    <input type="checkbox" checked={uiSettings.leftHanded} onchange={(e) => setLeftHanded(e.currentTarget.checked)} />
    {t("display.leftHanded")}
  </label>
</div>

<style>
  .grip { color: var(--text); display: flex; flex-direction: column; align-items: center; gap: var(--sp-1); --grip-symbol-font: var(--font-chord); --grip-symbol-size: 17px; }
  .nav { display: flex; align-items: center; gap: var(--sp-1); }
  .play { color: var(--accent); margin-left: var(--sp-1); }
  .count { font-size: var(--fs-sm); color: var(--muted); min-width: 44px; text-align: center; font-variant-numeric: tabular-nums; }
  .hint { margin: 0; font-size: var(--fs-sm); color: var(--muted); text-align: center; }
  .none { margin: 24px 0; }
  .hand { font-size: var(--fs-sm); color: var(--muted); display: flex; gap: 6px; align-items: center; }
</style>
