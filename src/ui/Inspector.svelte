<script lang="ts">
  import { analysisText } from "../i18n/format/analysis";
  import { keyText } from "../i18n/format/key";
  import { keyLineText, pivotText } from "../i18n/format/keyChange";
  import { lengthText } from "../i18n/format/meter";
  import { displayPatternName } from "../i18n/format/patternName";
  import { bassLineText, bassSuggestionText } from "../i18n/format/voicing";
  import { fmt, t } from "../i18n/locale.svelte";
  import { inputState } from "../inputService.svelte";
  import { isPreviewing, togglePlayItems } from "../services.svelte";
  import { startBeats } from "../store/progression";
  import { barPosition } from "../transport/barPosition";
  import { previewChord } from "./uiPreview";
  import Icon from "./Icon.svelte";
  import { project } from "../store/project.svelte";
  import {
    EXTENSION_ORDER, INVERTIBLE_VOICINGS, QUALITIES, QUALITY_ORDER, VOICINGS,
    analyze, chordSymbol, detectChord, displayChord, pivotAnalysis, pretty, voiceChord,
    type Chord, type Extension,
  } from "../theory";
  import InspectorDisplay from "./InspectorDisplay.svelte";
  import { inspectorArrangement } from "./inspectorLayout";
  import Keyboard from "./Keyboard.svelte";
  import { keyboardRange } from "./keyboardRange";
  import { withCurrent } from "./options";
  import { stopBassPreview } from "./voiceActions";
  import {
    bassChoicePatch, bassChoices, beforeThenAfter, bassPreviewId, chordLabel, pinReason, qualityPatch, showsPin, topOptions,
  } from "./voiceDialogs";

  const ROOTS = ["C", "C#", "Db", "D", "Eb", "E", "F", "F#", "Gb", "G", "Ab", "A", "Bb", "B"];
  /** Umkehrungen in der Reihenfolge von `Chord.inversion` (Anzeige über `inspector.inversions.*`). */
  const INVERSIONS = ["root", "first", "second", "third"] as const;
  /** Lage der Oberstimmen bzw. (alte Darstellung) des Akkords: Oktave 2 … 6. */
  const OCTAVE_MIN = 2;
  const OCTAVE_MAX = 6;

  /**
   * Angezeigter und bearbeiteter Akkord: der gewählte Timeline-Akkord bzw. der Entwurf so, wie „Hinzufügen“ ihn
   * einfügte (neue Darstellung: vom Vorgänger geführt; alte Darstellung: der Entwurf unverändert).
   */
  const chord = $derived(project.selected?.chord ?? project.draftVoiced);
  /** Gewähltes N.C.: „N.C.“ mit Länge, keine Akkord-Bedienung (Akkord wählen über Palette/Vorschläge). */
  const nc = $derived(project.selected && !project.selected.chord ? project.selected : null);
  const notes = $derived(voiceChord(chord));
  /** Bereich der Klaviatur: rückt bei tiefen Bässen (Jazz/Pop bis G1) nach unten, gleiche Breite. */
  const range = $derived(keyboardRange(notes));
  /** Neue Darstellung (Bass getrennt): Umkehrung = Bass für alle Voicings, Spitzenton, Festnageln. */
  const split = $derived(!project.legacyVoicing);
  /** Bass in eigener Farbe (neue Darstellung: der tiefste Ton ist die Bass-Stimme, auch bei eigenen Tönen). */
  const bassNote = $derived(split && notes.length > 1 ? Math.min(...notes) : null);
  /** Stil für die Spitzenton-Auswahl („Aus“: Anordnungen wie Jazz/Pop). */
  const topStyle = $derived(project.leadStyle ?? "jazzPop");
  const tops = $derived(split && !chord.customNotes?.length ? topOptions(chord, topStyle) : []);
  const detected = $derived(chord.customNotes?.length ? detectChord(chord.customNotes) : null);
  const shown = $derived(displayChord(chord));
  const rootOptions = $derived(withCurrent(ROOTS, chord.root));
  const bassOptions = $derived(withCurrent(ROOTS, chord.bass));
  /** Geltende Tonart: des gewählten Akkords bzw. des Entwurfs an der Bezugsstelle. */
  const index = $derived(project.selectedId ? project.items.findIndex((i) => i.id === project.selectedId) : -1);
  const item = $derived(index >= 0 ? project.items[index] : null);
  const tonality = $derived(index >= 0 ? project.keyAtIndex(index) : project.keyAtReference);
  /** Tonart vor dem Wechsel am gewählten Akkord (null ohne Wechsel). */
  const changedFrom = $derived(index > 0 && project.items[index].key ? project.keyAtIndex(index - 1) : null);
  const pivot = $derived(changedFrom ? pivotAnalysis(shown, changedFrom, tonality) : null);
  const analysis = $derived(analyze(shown, tonality));
  const inversionCount = $derived(QUALITIES[chord.quality].intervals.length);
  /** Grund des Festnagelns (nur aus den Feldern ableitbar, sonst ohne Grund). */
  const reason = $derived(pinReason(chord, project.leadStyle));
  /** Bass-Vorschlag am gewählten Akkord (wie das Rufzeichen der Timeline). */
  const suggestion = $derived(index >= 0 ? (project.bassSuggestions.find((s) => s.index === index) ?? null) : null);

  /** „Takt 3“ bzw. „Takt 3, Zählzeit 2“ – Beginn des gewählten Elements in der Takt-Abbildung. */
  const where = $derived.by(() => {
    if (index < 0) return null;
    const p = barPosition(project.barMap, startBeats(project.items)[index]);
    return p.beat > 1 ? t("insp2c.barBeat", p) : t("insp2c.bar", p);
  });
  /** Pattern des Akkords: das eigene bzw. der Standard der Folge (Entwurf: der Standard). */
  const patternLine = $derived.by(() => {
    const own = item ? project.pattern(item.patternId) : undefined;
    const p = own ?? project.defaultPattern;
    if (!p) return "";
    const name = displayPatternName(fmt(), p.name);
    return own ? t("insp2c.pattern", { name }) : t("insp2c.patternDefault", { name });
  });
  /** Tonart · Takt · Länge. */
  const placeLine = $derived(
    [keyText(fmt(), tonality), where, item ? lengthText(fmt(), item.beats, project.meterAtIndex(index)) : null]
      .filter((x) => x)
      .join(" · "),
  );

  /** Spalten nach der gemessenen Inhaltsbreite (nicht der Fensterbreite). */
  let width = $state(0);
  const arrangement = $derived(inspectorArrangement(width));

  function update(patch: Partial<Chord>) {
    const next = { ...$state.snapshot(chord), ...patch } as Chord;
    project.setCurrent(next);
    // Vorhören, wie es jetzt klingt (der Store führt ggf. neu bzw. legt den Bass in sein Register)
    void previewChord(project.selected?.chord ?? project.draftVoiced);
  }

  /** Spitzenton: am Timeline-Akkord festnageln und anordnen; am Entwurf nur als Vorgabe. */
  function setTop(value: string) {
    const top = value === "" ? null : Number(value);
    const sel = project.selected;
    if (sel) {
      project.setTop(sel.id, top);
      void previewChord(project.selected?.chord ?? chord);
    } else {
      const { top: _t, ...rest } = $state.snapshot(chord) as Chord;
      project.setCurrent(top === null ? rest : { ...rest, top });
      void previewChord(project.draftVoiced);
    }
  }

  function toggleExt(e: Extension) {
    const has = chord.extensions.includes(e);
    update({
      extensions: has ? chord.extensions.filter((x) => x !== e) : [...chord.extensions, e],
      customNotes: undefined,
    });
  }

  function toggleNote(m: number) {
    const set = new Set(notes);
    if (set.has(m)) set.delete(m);
    else set.add(m);
    update({ customNotes: set.size ? [...set].sort((a, b) => a - b) : undefined });
  }

  /** Lage − / + (Oktave der Oberstimmen; alte Darstellung: des Akkords). */
  function shiftOctave(step: number) {
    const octave = Math.max(OCTAVE_MIN, Math.min(OCTAVE_MAX, chord.octave + step));
    if (octave !== chord.octave) update({ octave, customNotes: undefined });
  }

  // Bass-Vorschlag (dieselben Aktionen wie das Rufzeichen-Fenster der Timeline) --------------------------------
  function listenBass() {
    const s = suggestion;
    if (!s) return;
    const before = project.bassSuggestionPreview(s.index, "before");
    const after = project.bassSuggestionPreview(s.index, "after");
    togglePlayItems(bassPreviewId(s), before && after ? beforeThenAfter(before, after) : null);
  }

  function acceptBass() {
    const s = suggestion;
    if (!s) return;
    stopBassPreview();
    project.acceptBassSuggestion(s.index);
  }

  function rejectBass() {
    const s = suggestion;
    if (!s) return;
    stopBassPreview();
    project.rejectBassSuggestion(s.index);
  }
</script>

{#snippet octaveControl(label: string, hint: string)}
  <div class="row">
    <span class="k" title={hint}>{label}</span>
    <div class="stepper" role="group" aria-label={hint}>
      <button class="icon-btn sm" onclick={() => shiftOctave(-1)} aria-disabled={chord.octave <= OCTAVE_MIN} aria-label={t("insp2c.registerDown")} title={t("insp2c.registerDown")}><Icon name="minus" size={13} /></button>
      <span class="value">{t("inspector.octave", { n: chord.octave })}</span>
      <button class="icon-btn sm" onclick={() => shiftOctave(1)} aria-disabled={chord.octave >= OCTAVE_MAX} aria-label={t("insp2c.registerUp")} title={t("insp2c.registerUp")}><Icon name="plus" size={13} /></button>
    </div>
  </div>
{/snippet}

<section class="panel inspector">
  {#if nc}
  <!-- N.C.: nur „Kein Akkord (N.C.)“, Länge und Hinweis. -->
  <div class="nc">
    <span class="name">{chordLabel(null)}</span>
    <p class="explain">{t("inspector.nc", { length: lengthText(fmt(), nc.beats, project.meterAtIndex(index)) })}</p>
    <p class="hint">{t("inspector.ncHint")}</p>
  </div>
  {:else}
  <div class="grid cols-{arrangement.columns}" bind:clientWidth={width}>
    <!-- Links: Was ist das? -->
    <section class="col what" aria-labelledby="insp-what">
      <h3 id="insp-what" class="col-title">{t("insp2c.what")}</h3>
      <div class="head">
        <span class="name">{chordLabel(chord)}</span>
        <button class="icon-btn listen" onclick={() => previewChord(chord)} aria-label={t("common.listen")} title={t("common.listen")}><Icon name="play" size={14} fill="currentColor" /></button>
      </div>
      <p class="degree">
        <span class="rn">{analysis.roman}</span>{#if analysis.func}{" · "}<span class="fn-{analysis.func}">{t(`functions.${analysis.func}`)}</span>{/if}
      </p>
      {#if analysis.kind !== "diatonic"}<p class="explain">{analysisText(fmt(), analysis)}</p>{/if}
      <p class="meta">{placeLine}</p>
      {#if changedFrom}
        <p class="meta">
          {keyLineText(fmt(), tonality, changedFrom)}{#if pivot}{" · "}<span class="pivot">{pivotText(fmt(), pivot, changedFrom, tonality)}</span>{/if}
        </p>
      {/if}
      {#if patternLine}<p class="meta">{patternLine}</p>{/if}
      {#if !project.selected}
        <button class="primary add" onclick={() => project.addDraft()}>{t("inspector.add")}</button>
      {:else}
        <p class="hint">{t("inspector.editsTimeline")}</p>
      {/if}
      {#if project.selectionCount > 1}<p class="multi">{t("inspector.multi", { count: project.selectionCount })}</p>{/if}
    </section>

    <!-- Mitte: Ändern -->
    <section class="col edit" aria-labelledby="insp-edit">
      <h3 id="insp-edit" class="col-title">{t("insp2c.edit")}</h3>
      <div class="group" role="group" aria-label={t("insp2c.chord")}>
        <div class="row">
          <span class="k">{t("inspector.root")}</span>
          <select value={chord.root} aria-label={t("inspector.root")} onchange={(e) => update({ root: e.currentTarget.value, customNotes: undefined })}>
            {#each rootOptions as r (r)}<option value={r}>{pretty(r)}</option>{/each}
          </select>
          {#if !split}
            <span class="k short">{t("inspector.bass")}</span>
            <select value={chord.bass ?? ""} aria-label={t("inspector.bass")} onchange={(e) => update({ bass: e.currentTarget.value || undefined, customNotes: undefined })}>
              <option value="">{t("inspector.sameAsChord")}</option>
              {#each bassOptions as r (r)}<option value={r}>{pretty(r)}</option>{/each}
            </select>
          {/if}
        </div>

        <div class="row">
          <span class="k">{t("inspector.quality")}</span>
          <div class="pills">
            {#each QUALITY_ORDER as q (q)}
              <button class="pill" class:on={chord.quality === q} aria-pressed={chord.quality === q} onclick={() => update(qualityPatch(chord, q, split))}>
                {QUALITIES[q].suffix || t("inspector.majorQuality")}
              </button>
            {/each}
          </div>
        </div>

        <div class="row">
          <span class="k">{t("inspector.extensions")}</span>
          <div class="pills">
            {#each EXTENSION_ORDER as e (e)}
              <button class="pill" class:on={chord.extensions.includes(e)} aria-pressed={chord.extensions.includes(e)} onclick={() => toggleExt(e)}>
                {e.replace("b", "♭").replace("#", "♯")}
              </button>
            {/each}
          </div>
        </div>

        <div class="row">
          <span class="k">{t("inspector.voicing")}</span>
          <div class="pills">
            {#each VOICINGS as v (v)}
              <button class="pill" class:on={chord.voicing === v} aria-pressed={chord.voicing === v} onclick={() => update({ voicing: v, customNotes: undefined })}>{t(`inspector.voicings.${v}`)}</button>
            {/each}
          </div>
        </div>
      </div>

      <div class="group leading" role="group" aria-labelledby="insp-leading">
        <h4 id="insp-leading" class="group-title">{t("insp2c.leading")}</h4>
        {#if split}
          <!-- Neue Darstellung: Bass = Akkordton (für alle Voicings, nagelt fest) bzw. Slash-Bass. -->
          <div class="row">
            <span class="k">{t("insp2c.bass")}</span>
            <div class="pills">
              {#each bassChoices(chord) as b (b.id)}
                {@const on = !chord.bass && chord.inversion === b.inversion}
                {@const label = t("insp2c.bassTone", { note: b.note, inversion: t(`insp2c.inversionNames.${b.id}`) })}
                <!-- Tonname groß, darunter die Umkehrung -->
                <button
                  class="pill tone" class:on aria-pressed={on} aria-label={label} title={label}
                  onclick={() => update(bassChoicePatch(b.inversion))}
                ><span class="tone-name">{b.note}</span><span class="tone-inv" aria-hidden="true">{t(`inspector.inversions.${b.id}`)}</span></button>
              {/each}
            </div>
          </div>
          <!-- Slash-Bass in eigener Zeile (bricht sonst mit den Bass-Knöpfen um) -->
          <div class="row">
            <span class="k" aria-hidden="true">{t("insp2c.slashLabel")}</span>
            <select class="slash" class:on={!!chord.bass} value={chord.bass ?? ""} aria-label={t("insp2c.slashBass")} title={t("insp2c.slashBass")} onchange={(e) => update({ bass: e.currentTarget.value || undefined, customNotes: undefined })}>
              <option value="">{t("insp2c.noSlash")}</option>
              {#each bassOptions as r (r)}<option value={r}>/{pretty(r)}</option>{/each}
            </select>
          </div>
          {#if tops.length}
            <div class="row">
              <span class="k">{t("inspector.top")}</span>
              <select value={chord.top === undefined ? "" : String(chord.top)} aria-label={t("inspector.top")} onchange={(e) => setTop(e.currentTarget.value)}>
                <option value="">{t("inspector.topAuto")}</option>
                {#each tops as o (o.rel)}<option value={String(o.rel)}>{pretty(o.name)}</option>{/each}
              </select>
            </div>
          {/if}
          {@render octaveControl(t("insp2c.register"), t("insp2c.registerHint"))}
          {#if project.selected && showsPin(chord)}
            <p class="pin" title={t("inspector.pinnedHint")}>
              <span class="pin-icon"><Icon name="pin" size={13} /></span>
              <span>{reason ? t(`insp2c.pinnedBecause.${reason}`) : t("inspector.pinned")}</span>
              <span aria-hidden="true">·</span>
              <button class="ghost unpin" onclick={() => project.selected && project.unpin(project.selected.id)}>{t("inspector.unpin")}</button>
            </p>
          {/if}
          {#if suggestion}
            {@const sc = project.items[suggestion.index]?.chord}
            <div class="suggestion" role="group" aria-labelledby="insp-suggestion">
              <strong id="insp-suggestion"><span class="mark" aria-hidden="true">!</span> {t("voicing.suggestion.title")}</strong>
              {#if sc}<p>{bassSuggestionText(fmt(), suggestion, sc)}</p>{/if}
              <div class="lines">
                <span class="k">{t("voicing.suggestion.before")}</span><span>{bassLineText(fmt(), suggestion.before)}</span>
                <span class="k">{t("voicing.suggestion.after")}</span><span class="new">{bassLineText(fmt(), suggestion.after)}</span>
              </div>
              <div class="actions">
                <button onclick={listenBass} title={t("voicing.suggestion.listenHint")} aria-pressed={isPreviewing(bassPreviewId(suggestion))}>
                  {isPreviewing(bassPreviewId(suggestion)) ? t("voicing.suggestion.stop") : t("voicing.suggestion.listen")}
                </button>
                <button onclick={acceptBass}>{t("voicing.suggestion.accept")}</button>
                <button onclick={rejectBass}>{t("voicing.suggestion.reject")}</button>
              </div>
            </div>
          {/if}
        {:else}
          <!-- Alte Darstellung: Umkehrung nur bei umkehrbaren Voicings, Lage des Akkords. -->
          {#if INVERTIBLE_VOICINGS.includes(chord.voicing)}
            <div class="row">
              <span class="k">{t("inspector.inversion")}</span>
              <div class="pills">
                {#each INVERSIONS.slice(0, inversionCount) as inv, i (inv)}
                  <button class="pill" class:on={chord.inversion === i} aria-pressed={chord.inversion === i} onclick={() => update({ inversion: i, customNotes: undefined })}>{t(`inspector.inversions.${inv}`)}</button>
                {/each}
              </div>
            </div>
          {/if}
          {@render octaveControl(t("inspector.register"), t("inspector.register"))}
        {/if}
      </div>
    </section>

    <!-- Rechts: Anschauen -->
    <section class="col view" aria-labelledby="insp-view">
      <h3 id="insp-view" class="col-title">{t("insp2c.view")}</h3>
      <div class="views" class:side={arrangement.sideBySide}>
        <div class="keys">
          <Keyboard {notes} low={range.low} high={range.high} bass={bassNote} onToggle={toggleNote} played={inputState.notes} clash={inputState.fit?.fit === "clash" ? inputState.fit.clashing : []} />
          {#if chord.customNotes?.length}
            <p class="custom">
              {t("inspector.customNotes")} <strong>{detected ? chordSymbol(detected) : "–"}</strong>
              <button onclick={() => update({ customNotes: undefined })}>{t("inspector.reset")}</button>
            </p>
          {/if}
        </div>
        <InspectorDisplay {chord} {notes} {tonality} />
      </div>
    </section>
  </div>
  {/if}
</section>

<style>
  /* Drei Spalten „Was ist das?“ · „Ändern“ · „Anschauen“ (Schwellen in inspectorLayout.ts, Test inspectorLayout.test.ts):
     zwei Spalten mit „Was ist das?“ über „Ändern“, darunter untereinander. Gleiche DOM-Reihenfolge in allen Fällen. */
  .grid { display: grid; column-gap: var(--sp-4); row-gap: var(--sp-3); align-items: start; grid-template-areas: "what" "edit" "view"; }
  .grid.cols-2 { grid-template-columns: minmax(290px, 1fr) minmax(330px, 420px); grid-template-areas: "what view" "edit view"; grid-template-rows: auto 1fr; }
  /* „Ändern“ höchstens ≈ 560 px, „Anschauen“ nimmt den Rest */
  .grid.cols-3 { grid-template-columns: minmax(190px, 260px) minmax(360px, 560px) minmax(330px, 1fr); grid-template-areas: "what edit view"; }
  .what { grid-area: what; }
  .edit { grid-area: edit; }
  .view { grid-area: view; }
  .col { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  /* in drei Spalten trennen feine Linien die Spalten */
  .cols-3 .edit, .cols-3 .view { border-left: 1px solid var(--border); padding-left: var(--sp-4); margin-left: calc(-1 * var(--sp-2)); }
  .cols-2 .view { border-left: 1px solid var(--border); padding-left: var(--sp-4); margin-left: calc(-1 * var(--sp-2)); align-self: stretch; }
  .col-title {
    font-size: var(--fs-xs); font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em;
    color: var(--muted); margin: 0 0 var(--sp-1);
  }
  .group-title { font-size: var(--fs-sm); font-weight: 600; color: var(--muted); margin: 0 0 var(--sp-1); }
  .group + .group { margin-top: var(--sp-2); padding-top: var(--sp-2); border-top: 1px solid var(--border); }

  .head { display: flex; align-items: center; gap: var(--sp-2); }
  /* Akkordsymbol groß in der Serifenschrift */
  .name { font-family: var(--font-chord); font-size: var(--fs-display); font-weight: 600; line-height: 1.15; letter-spacing: -0.01em; overflow-wrap: anywhere; }
  .listen { color: var(--accent); }
  .degree { margin: 0; font-size: var(--fs-lg); }
  .rn { font-family: var(--font-chord); }
  .explain { margin: 0; color: var(--cat-diatonic-fg); font-size: var(--fs-md); }
  .meta { margin: 0; color: var(--muted); font-size: var(--fs-sm); }
  .pivot { color: var(--text); }
  .hint { color: var(--muted); font-size: var(--fs-sm); margin: var(--sp-1) 0 0; }
  .add { align-self: flex-start; margin-top: var(--sp-2); }
  .multi { font-size: var(--fs-sm); color: var(--accent-ink); margin: var(--sp-1) 0 0; }

  .row { display: flex; align-items: center; gap: var(--sp-2); margin: 3px 0; flex-wrap: wrap; }
  .k { width: 72px; flex: none; font-size: var(--fs-sm); color: var(--muted); }
  .k.short { width: auto; margin-left: var(--sp-2); }
  /* Knopfreihen nicht strecken (bei 2560 px sonst 1270 px breit); bei wenig Platz umbrechen */
  .pills { flex: 0 1 auto; min-width: 0; }
  /* Bass-Knopf: Tonname groß (Serifenschrift), darunter klein die Umkehrung; Höhe moderat */
  .pill.tone { min-width: 40px; padding: 2px 8px 3px; display: inline-flex; flex-direction: column; align-items: center; line-height: 1.1; }
  .tone-name { font-family: var(--font-chord); font-size: var(--fs-md); font-weight: 600; }
  .tone-inv { font-size: var(--fs-xs); opacity: 0.75; }
  select.slash.on { border-color: var(--accent); }
  .stepper { display: inline-flex; align-items: center; gap: var(--sp-1); }
  .stepper .value { min-width: 64px; text-align: center; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }

  .pin { font-size: var(--fs-sm); color: var(--muted); display: flex; gap: 6px; align-items: center; margin: var(--sp-1) 0 0; flex-wrap: wrap; }
  .pin-icon { display: inline-flex; color: var(--accent); }
  .unpin { padding: 1px 8px; font-size: var(--fs-sm); }

  .suggestion {
    margin-top: var(--sp-2); padding: var(--sp-2); border: 1px solid var(--border); border-radius: var(--radius);
    background: var(--panel-2); font-size: var(--fs-sm); display: flex; flex-direction: column; gap: var(--sp-1);
  }
  .suggestion p { margin: 0; }
  /* „!“ in der Hinweisfarbe wie das Rufzeichen der Timeline */
  .suggestion .mark { color: var(--warn); font-weight: 700; }
  .suggestion .lines { display: grid; grid-template-columns: auto 1fr; column-gap: var(--sp-2); }
  .suggestion .lines .k { width: auto; }
  .suggestion .new { color: var(--bass); font-weight: 600; }
  .suggestion .actions { display: flex; gap: var(--sp-1); flex-wrap: wrap; }

  /* Klaviatur und zweite Darstellung: untereinander; einspaltig und breit genug nebeneinander. */
  .views { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; align-items: start; }
  .views.side { grid-template-columns: minmax(0, 1fr) minmax(150px, 200px); }
  .keys { min-width: 0; }
  .custom { font-size: var(--fs-md); color: var(--muted); display: flex; gap: var(--sp-2); align-items: center; flex-wrap: wrap; }

  .nc { display: flex; flex-direction: column; gap: var(--sp-1); }
  .nc .explain, .nc .hint { margin: 0; }
</style>
