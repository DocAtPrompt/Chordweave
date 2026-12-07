<script lang="ts">
  // Reiter „Melodie“. Ansicht A (Bereich oder nichts gewählt): Tonart-Hinweis mit „andere ▾“ und „gilt für“, Bereich,
  // Akkordwechsel, Festgenagelte behalten, Melodie als Spitzenton und die fünf Varianten-Karten mit ▶
  // (Vorschau = Ergebnis), ⟳ Neu würfeln und Übernehmen. Ansicht B (ein einzelnes Element gewählt): nur die
  // Alternativen an dieser Stelle und „Ganze Melodie harmonisieren …“ (hebt die Auswahl auf → Ansicht A über die ganze
  // Melodie).
  import { tick } from "svelte";
  import { keyText } from "../i18n/format/key";
  import { fmt, t } from "../i18n/locale.svelte";
  import { exportState, isPreviewing, stopTemplatePreview, togglePlayItems } from "../services.svelte";
  import { HARMONY_RHYTHMS, previewWindow, type KeyHintScope } from "../store/harmonize";
  import { project, type HarmonizePlan } from "../store/project.svelte";
  import { MIN_BEATS, barIndexAt, startBeats } from "../store/progression";
  import { chordKey, slotSymbol, type Chord, type HarmonyVariant, type Key } from "../theory";
  import { harmonizeView } from "./harmonizeView.svelte";
  import { keyHintScopeId, keyHintScopeOf, melodyPanelView, variantText } from "./melodyPanel";
  import { showToast } from "./toast.svelte";
  import { noHarmonizeSeeds, ui } from "./uiState.svelte";
  import Icon from "./Icon.svelte";
  import Popover from "./Popover.svelte";

  const locked = $derived(exportState.rendering || project.keyLocked);
  const range = $derived(project.harmonizeRange);
  const hasMelody = $derived(project.melodyNoteCount > 0);
  const panel = $derived(melodyPanelView({
    legacy: project.legacyVoicing, hasMelody, hasRange: !!range, selectionCount: project.selectionCount,
  }));

  /**
   * Neu würfeln je Stufe (zurückgesetzt, wenn sich Bereich oder Akkordwechsel ändern); im Sitzungszustand `ui`, damit
   * ein neues Einhängen des Reiters (Wechsel der Breitenstufe) sie behält.
   */
  const seeds = $derived(ui.harmonizeSeeds);
  $effect.pre(() => {
    const id = `${range?.from}-${range?.to}:${ui.harmonizeRhythm}:${ui.harmonizeKeepPinned}`;
    if (id !== ui.harmonizeSeedsFor) {
      ui.harmonizeSeedsFor = id;
      ui.harmonizeSeeds = noHarmonizeSeeds();
    }
  });

  /**
   * Die fünf Varianten in der Reihenfolge des Reiters (Store `harmonizeSteps`: jede verschieden von den vorigen, ein
   * Wurf ändert nur seine Stufe) und die Alternativen, entprellt, stufenweise gerechnet und zwischengespeichert
   * (`harmonizeView`). Solange eine Stufe auf die (Neu-)Berechnung wartet, ist sie als veraltet gekennzeichnet und
   * ▶/Übernehmen sind gesperrt; ebenso ▶/Ersetzen der Alternativen. In Ansicht B keine Varianten.
   */
  const view = harmonizeView(project, () => ({
    rhythm: ui.harmonizeRhythm, keepPinned: ui.harmonizeKeepPinned, seeds: { ...seeds }, variants: panel === "range",
  }));
  const shown = $derived(panel === "range" ? view.plans : []);

  /** „Takt 3–6“ der Elemente [from, to]. */
  function barsOf(from: number, to: number): string {
    const starts = startBeats(project.items);
    const first = barIndexAt(project.barMap, starts[from]) + 1;
    const last = barIndexAt(project.barMap, starts[to] + project.items[to].beats - MIN_BEATS) + 1;
    return first === last ? t("reharm.bar", { n: first }) : t("reharm.barRange", { first, last });
  }
  const barsLabel = $derived(range ? barsOf(range.from, range.to) : "");

  /** Akkordfolge als Text: der ganze Bereich nach dem Ersetzen samt festgenagelter Akkorde (`variantText`). */
  const chordsText = (plan: HarmonizePlan) => variantText(plan.items, plan.rangeFrom, plan.rangeTo, project.barMap);

  const previewId = (variant: HarmonyVariant, plan: HarmonizePlan) =>
    `harmonize:${variant}:${seeds[variant]}:${ui.harmonizeRhythm}:${plan.chords.map((c) => `${chordKey(c.chord)}@${c.start}`).join(" ")}`;

  /**
   * Vorschau = Ergebnis: der ganze Bereich nach dem Ersetzen (samt festgenagelter Akkorde am Rand) mit Melodie und
   * Stimmführung, wie ihn das Übernehmen setzt; eine hineinklingende Note klingt mit.
   */
  function listen(variant: HarmonyVariant, plan: HarmonizePlan) {
    // in der Taktlage der Timeline (stummer Vorlauf)
    togglePlayItems(previewId(variant, plan), previewWindow(plan.items, project.meter, plan.rangeFrom, plan.rangeTo));
  }

  function apply(plan: HarmonizePlan) {
    stopTemplatePreview();
    if (!project.applyHarmonize(plan)) showToast(t("harmonize.stale"), "error");
  }

  function reroll(variant: HarmonyVariant) {
    ui.harmonizeSeeds = { ...ui.harmonizeSeeds, [variant]: ui.harmonizeSeeds[variant] + 1 };
  }

  // Tonart-Hinweis ------------------------------------------------------------------------------------------------

  const keyHint = $derived(panel === "range" ? project.keyHint : null);
  /** Wahl „gilt für“ je Hinweis-Bereich (Vorgabe: Teilbereich → nur der Bereich, sonst der Abschnitt). */
  let scopeChoice = $state<{ id: string; scope: KeyHintScope } | null>(null);
  const scope = $derived(keyHint ? keyHintScopeOf(keyHint, scopeChoice) : "section");
  const hintBars = $derived(keyHint ? barsOf(keyHint.from, keyHint.to) : "");

  let othersOpen = $state(false);
  let othersButton = $state<HTMLButtonElement>();

  function acceptKey(key: Key) {
    if (!keyHint) return;
    othersOpen = false;
    project.acceptKeyHint({ ...keyHint, key }, scope);
  }

  // Alternativen an einer Stelle (Ansicht B) ----------------------------------------------------------------------

  const altIndex = $derived(project.alternativeIndex);
  /** Die gerechneten Alternativen, wenn sie zum gewählten Element gehören (sonst wird gerade neu gerechnet). */
  const alternatives = $derived(view.alternatives.index === altIndex ? view.alternatives.list : []);
  const altComputing = $derived(view.alternativesPending && view.alternatives.index !== altIndex);
  const altLabel = $derived(altIndex >= 0 ? slotSymbol(project.items[altIndex].chord) : "");

  const altId = (c: Chord) => `harmonize-alt:${altIndex}:${chordKey(c)}`;

  /** Vorschau: Element davor, die Stelle mit der Alternative, Element danach (wie nach dem Ersetzen). */
  function listenAlt(c: Chord) {
    const items = project.alternativePlan(altIndex, c);
    const from = Math.max(0, altIndex - 1);
    togglePlayItems(altId(c), previewWindow(items, project.meter, from, Math.min(items.length - 1, altIndex + 1)));
  }

  function replaceAlt(c: Chord) {
    stopTemplatePreview();
    project.replaceWithAlternative(altIndex, c);
  }

  let rangeLine = $state<HTMLElement>();
  /** „Ganze Melodie harmonisieren …“: Auswahl aufheben (Bereich = Melodie-Strecke, Ansicht A), Fokus auf die Bereichszeile. */
  async function harmonizeAll() {
    project.select(null);
    await tick();
    rangeLine?.focus();
  }
</script>

{#if panel === "legacy"}
  <p class="hint">{t("harmonize.legacy")}</p>
{:else if panel === "noMelody"}
  <p class="hint">{t("harmonize.noMelody")}</p>
{:else if panel === "single"}
  <section class="single">
    {#if altIndex < 0}
      <p class="hint">{t("mel2c.noMelodyHere")}</p>
    {:else}
      <h3>{t("harmonize.alternatives", { chord: altLabel })}</h3>
      {#if altComputing}
        <p class="hint">{t("harmonize.computing")}</p>
      {:else if alternatives.length === 0}
        <p class="hint">{t("harmonize.noAlternative")}</p>
      {:else}
        <ul class="alts">
          {#each alternatives as a (chordKey(a.chord))}
            {@const playing = isPreviewing(altId(a.chord))}
            {@const name = slotSymbol(a.chord)}
            <li>
              <span class="sym">{name}</span>
              <span class="tag">{t(`harmonize.variants.${a.variant}`)}</span>
              <span class="buttons">
                <button class="play icon-btn sm" onclick={() => listenAlt(a.chord)} disabled={locked || view.alternativesPending}
                  aria-label={playing ? t("harmonize.stopTo", { name }) : t("harmonize.listenTo", { name })} title={playing ? t("harmonize.stopTo", { name }) : t("harmonize.listenTo", { name })}>
                  <Icon name={playing ? "square" : "play"} size={12} fill="currentColor" />
                </button>
                <button onclick={() => replaceAlt(a.chord)} disabled={locked || view.alternativesPending} aria-label={t("harmonize.replaceWith", { chord: name })}>
                  {t("harmonize.replace")}
                </button>
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
    <button class="all" onclick={harmonizeAll} title={t("mel2c.harmonizeAllHint")}>{t("mel2c.harmonizeAll")}</button>
  </section>
{:else}
  {#if keyHint}
    <div class="keyhint" role="status">
      <p class="says">
        {t("mel2c.soundsLike")} <strong>{keyText(fmt(), keyHint.key)}</strong>
        <span class="sub">{t("mel2c.current", { key: keyText(fmt(), keyHint.current) })}</span>
      </p>
      <div class="buttons">
        <button class="primary" onclick={() => acceptKey(keyHint.key)} disabled={locked}>{t("mel2c.useKey", { key: keyText(fmt(), keyHint.key) })}</button>
        {#if keyHint.others.length}
          <button bind:this={othersButton} onclick={() => (othersOpen = !othersOpen)} disabled={locked}
            aria-haspopup="dialog" aria-expanded={othersOpen} title={t("mel2c.othersLabel")}>
            {t("mel2c.others")} <Icon name="chevron-down" size={12} />
          </button>
        {/if}
        <button class="ghost" onclick={() => project.dismissKeyHint()}>{t("harmonize.keyNo")}</button>
      </div>
      {#if keyHint.partial}
        <div class="scope">
          <span id="mel-scope">{t("mel2c.scope")}</span>
          <div class="pills" role="group" aria-labelledby="mel-scope">
            <button class="pill" class:on={scope === "section"} aria-pressed={scope === "section"} title={t("mel2c.scopeSectionHint")}
              onclick={() => (scopeChoice = { id: keyHintScopeId(keyHint), scope: "section" })}>{t("mel2c.scopeSection")}</button>
            <button class="pill" class:on={scope === "range"} aria-pressed={scope === "range"} title={t("mel2c.scopeRangeHint")}
              onclick={() => (scopeChoice = { id: keyHintScopeId(keyHint), scope: "range" })}>{t("mel2c.scopeRange", { bars: hintBars })}</button>
          </div>
        </div>
      {:else}
        <p class="sub scope-whole">{t("mel2c.scopeWhole", { bars: hintBars })}</p>
      {/if}
    </div>
    <Popover open={othersOpen} anchor={othersButton} label={t("mel2c.othersLabel")} align="start"
      onclose={(refocus) => {
        othersOpen = false;
        if (refocus) othersButton?.focus();
      }}>
      <div class="others">
        <span class="others-title">{t("mel2c.othersLabel")}</span>
        {#each keyHint.others as k (`${k.tonic}-${k.scale}`)}
          <button class="ghost" onclick={() => acceptKey(k)} disabled={locked}>{t("mel2c.useKey", { key: keyText(fmt(), k) })}</button>
        {/each}
      </div>
    </Popover>
  {/if}

  <p class="ref" tabindex="-1" bind:this={rangeLine}>
    {project.selectionRange ? t("mel2c.rangeSelection", { bars: barsLabel }) : t("mel2c.rangeWhole", { bars: barsLabel })}
  </p>

  <div class="opts">
    <div class="rhythm">
      <span id="mel-rhythm">{t("harmonize.rhythm")}</span>
      <div class="pills" role="group" aria-labelledby="mel-rhythm">
        {#each HARMONY_RHYTHMS as r (r)}
          <button class="pill" class:on={ui.harmonizeRhythm === r} aria-pressed={ui.harmonizeRhythm === r} title={t(`harmonize.rhythms.${r}`)}
            onclick={() => (ui.harmonizeRhythm = r)}>{t(`mel2c.rhythms.${r}`)}</button>
        {/each}
      </div>
    </div>
    <label><input type="checkbox" bind:checked={ui.harmonizeKeepPinned} /> {t("harmonize.keepPinned")}</label>
    <label>
      <input type="checkbox" checked={project.melodyAsTop} onchange={(e) => project.setMelodyAsTop(e.currentTarget.checked)} disabled={locked} />
      {t("harmonize.asTop")}
    </label>
  </div>

  <ul class="list" aria-busy={view.pending}>
    {#each shown as { variant, plan, pending } (variant)}
      {@const name = t(`harmonize.variants.${variant}`)}
      <li class="card" class:stale={pending}>
        <div class="line">
          <span class="head"><strong>{name}</strong><span class="desc">{t(`mel2c.variantDesc.${variant}`)}</span></span>
          {#if plan && plan.chords.length}
            {@const playing = isPreviewing(previewId(variant, plan))}
            <span class="buttons">
              <button class="play icon-btn sm" onclick={() => listen(variant, plan)} disabled={locked || pending}
                aria-label={playing ? t("harmonize.stopTo", { name }) : t("harmonize.listenTo", { name })} title={playing ? t("harmonize.stopTo", { name }) : t("harmonize.listenTo", { name })}>
                <Icon name={playing ? "square" : "play"} size={12} fill="currentColor" />
              </button>
              <button class="icon-btn sm" onclick={() => reroll(variant)} disabled={locked} title={t("harmonize.reroll")} aria-label={t("harmonize.rerollTo", { name })}><Icon name="dices" size={14} /></button>
              <button onclick={() => apply(plan)} disabled={locked || pending} aria-label={t("harmonize.applyTo", { name })}>{t("common.apply")}</button>
            </span>
          {/if}
        </div>
        {#if plan === undefined}
          <!-- noch nicht gerechnet: „wird berechnet …“ unter der Liste -->
        {:else if plan === null}
          <div class="why">{t("harmonize.tooLong")}</div>
        {:else if !plan.chords.length}
          <div class="why">{t("harmonize.onlyPinned")}</div>
        {:else}
          <div class="chords">{chordsText(plan)}</div>
          {#if plan.chords.some((c) => c.reason.frictions > 0)}<div class="why">{t("harmonize.friction")}</div>{/if}
        {/if}
      </li>
    {/each}
  </ul>
  {#if view.pending}<p class="hint">{t("harmonize.computing")}</p>{/if}
{/if}

<style>
  .ref { font-size: var(--fs-md); font-weight: 600; margin: 0 0 var(--sp-2); }
  .ref:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: var(--radius-sm); }
  .hint { color: var(--muted); font-size: var(--fs-sm); margin: 0; }
  h3 { font-size: var(--fs-sm); font-weight: 600; margin: 0 0 var(--sp-1); }
  .sub { color: var(--muted); }

  /* Tonart-Hinweis: Satz, Knöpfe, „gilt für“ */
  .keyhint {
    display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-sm); margin-bottom: var(--sp-3);
    padding: var(--sp-2) 10px; border: 1px solid var(--accent-ring); background: var(--accent-soft); border-radius: var(--radius);
  }
  .says { margin: 0; line-height: 1.4; }
  .says strong { font-size: var(--fs-md); }
  .scope { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); color: var(--muted); }
  .scope-whole { margin: 0; }
  .others { display: flex; flex-direction: column; gap: 2px; min-width: 180px; }
  .others-title { font-size: var(--fs-sm); color: var(--muted); font-weight: 600; padding: 0 var(--sp-1) var(--sp-1); }
  .others button { text-align: left; }

  .opts { display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-sm); margin: 0 0 var(--sp-3); }
  .opts label { display: flex; align-items: center; gap: 6px; }
  .rhythm { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
  .rhythm > span { color: var(--muted); }

  /* Ansicht B: Alternativen und „Ganze Melodie harmonisieren …“ */
  .single { display: flex; flex-direction: column; gap: var(--sp-2); align-items: flex-start; }
  .alts { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; align-self: stretch; }
  .alts li { display: flex; align-items: center; gap: 6px; font-size: var(--fs-md); }
  .alts .sym { min-width: 64px; font-family: var(--font-chord); font-size: var(--fs-lg); font-weight: 600; }
  .alts .tag { color: var(--muted); font-size: var(--fs-xs); flex: 1; }
  .all { font-size: var(--fs-sm); }

  /* Varianten-Karten: Name + Charakter, Akkordfolge in der Serifenschrift */
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
  .card { border: 1px solid var(--border); border-radius: var(--radius); padding: var(--sp-2) 10px; background: var(--panel-2); }
  /* Knöpfe in einer festen Spalte rechts, in allen Karten bündig */
  .line { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 6px; }
  .head { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  .head strong { font-size: var(--fs-md); }
  .desc { font-size: var(--fs-xs); color: var(--muted); }
  .buttons { display: flex; flex-wrap: nowrap; justify-content: flex-end; align-items: center; gap: var(--sp-1); }
  .buttons button { font-size: var(--fs-sm); padding: 2px 8px; }
  .buttons .icon-btn { padding: 0; }
  .play { color: var(--accent); }
  .chords { font-family: var(--font-chord); font-size: var(--fs-lg); margin-top: var(--sp-1); }
  .stale .chords { color: var(--muted); }
  .why { font-size: var(--fs-sm); color: var(--muted); margin-top: 2px; }
</style>
