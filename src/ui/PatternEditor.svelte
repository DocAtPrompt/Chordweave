<script lang="ts">
  import { ask } from "../platform/ask";
  import {
    BAR_OPTIONS, PATTERN_METERS, meterKey, MAX_HUMANIZE_MS, MAX_HUMANIZE_PCT, MAX_PATTERN_NAME, MAX_SWING, MAX_VOICES, PLAY_MODES,
    collapseVoiceGrid, expandVoiceGrid, gridCell, losesStepsOnMeterChange, losesStepsOnShrink, resizePattern, setPatternMeter,
    setStepVelocity, stepMarks, stepsPerBar, toggleGridCell, toggleStep, type GridRow, type Pattern, type PlayMode,
  } from "../pattern/model";
  import { PRESETS, presetIdOf } from "../pattern/presets";
  import { dynKey } from "../i18n/fmt";
  import { meterText } from "../i18n/format/meter";
  import { msText, percentText } from "../i18n/format/number";
  import { displayPatternName } from "../i18n/format/patternName";
  import { fmt, t } from "../i18n/locale.svelte";
  import { patternStepAt } from "../pattern/render";
  import { player, templatePreview } from "../services.svelte";
  import { project } from "../store/project.svelte";
  import { setPatternExpanded, uiSettings } from "./uiSettings.svelte";
  import Icon from "./Icon.svelte";

  const modeLabel = (m: PlayMode) => t(`pattern.modes.${m}`);
  const PRESET_PREFIX = "preset:";
  const PROJECT_PREFIX = "project:";

  const p = $derived(project.editingPattern);
  // Ein gewähltes N.C. spielt kein Pattern: der Editor zeigt dann wie ohne Auswahl.
  const item = $derived(project.selected?.chord ? project.selected : null);
  const pages = $derived(p.bars);
  /** Schritte je Takt der Pattern-Taktart und Zählzeit-Markierung je Schritt. */
  const per = $derived(stepsPerBar(p.meter));
  const marks = $derived(stepMarks(p.meter));
  // Seite wird beim Rendern begrenzt (weniger Takte, anderes Pattern, Undo), nicht erst in einem Effekt danach.
  let pageSel = $state(0);
  const page = $derived(Math.min(pageSel, pages - 1));
  const pageSteps = $derived(Array.from({ length: per }, (_, i) => page * per + i));

  /** Pattern, das ein Akkord tatsächlich nutzt (eigenes, sonst Standard). */
  const effectivePatternId = (patternId: string | undefined) =>
    (patternId && project.pattern(patternId) ? patternId : project.defaultPattern.id);

  // Playhead: aktueller Schritt nur, wenn der Akkord an der Abspielposition das angezeigte Pattern nutzt (Schritt über
  // die Takt-Abbildung, wie beim Abspielen) – nicht während einer Player-Vorschau (dort steht die Position in
  // Vorschau-Koordinaten; wie Timeline und Transportzeile).
  const playStep = $derived.by(() => {
    if (!player.playing || templatePreview.id) return -1;
    const pos = player.position;
    let start = 0;
    for (const it of project.items) {
      if (pos >= start && pos < start + it.beats) {
        return effectivePatternId(it.patternId) === p.id ? patternStepAt(pos, p, project.barMap) : -1;
      }
      start += it.beats;
    }
    return -1;
  });

  async function setMeter(key: string) {
    const m = PATTERN_METERS.find((x) => meterKey(x) === key);
    if (!m || meterKey(p.meter) === key) return;
    const id = p.id;
    if (losesStepsOnMeterChange(p, m) && !(await ask(t("confirm.shrinkPattern")))) return;
    // Während der Rückfrage kann ein anderes Pattern gewählt worden sein.
    if (p.id === id) change((x) => setPatternMeter(x, m));
  }

  function change(fn: (x: Pattern) => Pattern, record = true) {
    project.updatePattern(p.id, fn, record);
  }

  /** Legt vor der ersten echten Änderung einer Ziehbewegung genau einen Verlaufsschritt an. */
  function lazyCheckpoint() {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      project.checkpoint();
    };
  }

  function onDragEnd(end: () => void) {
    const stop = () => {
      end();
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  // Malen: Ziehen über mehrere Schritte setzt sie auf denselben Wert.
  let paint: ((i: number) => void) | null = null;
  function beginPaint(differs: (i: number) => boolean, apply: (i: number) => void, i: number) {
    const checkpoint = lazyCheckpoint();
    paint = (j) => {
      if (!differs(j)) return;
      checkpoint();
      apply(j);
    };
    paint(i);
    onDragEnd(() => (paint = null));
  }

  /** Beginnt das Malen nur mit der Haupttaste; gibt die Zeigererfassung frei, damit Touch-Ziehen andere Zellen erreicht. */
  function startDrag(e: PointerEvent): boolean {
    if (e.button !== 0) return false;
    e.preventDefault();
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    return true;
  }

  function stepDown(e: PointerEvent, i: number) {
    if (!startDrag(e)) return;
    const value = !p.steps[i]?.on;
    beginPaint((j) => !!p.steps[j] && p.steps[j].on !== value, (j) => change((x) => toggleStep(x, j, value), false), i);
  }

  function cellDown(e: PointerEvent, row: GridRow, i: number) {
    if (!startDrag(e)) return;
    const value = !gridCell(p, row, i);
    beginPaint((j) => gridCell(p, row, j) !== value, (j) => change((x) => toggleGridCell(x, row, j, value), false), i);
  }

  // Velocity: senkrechte Position im Balkenbereich; Ziehen über mehrere Spalten.
  let velArea = $state<HTMLDivElement>();
  let velDragging = false;
  let velCheckpoint = () => {};
  function velAt(e: PointerEvent) {
    if (!velArea) return;
    const r = velArea.getBoundingClientRect();
    const col = Math.floor(((e.clientX - r.left) / r.width) * per);
    if (col < 0 || col >= per) return;
    const i = page * per + col;
    const step = p.steps[i];
    if (!step?.on) return;
    const next = setStepVelocity(p, i, (r.bottom - e.clientY) / r.height).steps[i].velocity;
    if (next === step.velocity) return;
    velCheckpoint();
    change((x) => setStepVelocity(x, i, next), false);
  }
  function velDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    velCheckpoint = lazyCheckpoint();
    velDragging = true;
    velAt(e);
    onDragEnd(() => (velDragging = false));
  }

  function renamePattern(input: HTMLInputElement) {
    change((x) => ({ ...x, name: input.value.trim() || x.name }));
    input.value = displayPatternName(fmt(), project.editingPattern.name);
  }

  /** Beschriftung in der Pattern-Auswahl. */
  function patternLabel(x: Pattern): string {
    const name = displayPatternName(fmt(), x.name);
    if (x.id === project.defaultPatternId) return t("pattern.defaultSuffix", { name });
    return project.isPatternUsed(x.id) ? name : t("pattern.unusedSuffix", { name });
  }

  /** Name einer Vorlage in der Vorlagen-Auswahl (Sprache der Oberfläche). */
  const presetLabel = (x: Pattern) => t(dynKey(`presets.${presetIdOf(x)}`));

  async function setBars(bars: Pattern["bars"]) {
    const id = p.id;
    if (bars < p.bars && losesStepsOnShrink(p, bars) && !(await ask(t("confirm.shrinkPattern")))) return;
    // Während der Rückfrage kann ein anderes Pattern gewählt worden sein.
    if (p.id === id) change((x) => resizePattern(x, bars));
  }

  async function toggleGrid() {
    if (!p.voiceGrid) {
      change((x) => expandVoiceGrid(x));
      return;
    }
    const id = p.id;
    if ((await ask(t("confirm.discardVoiceGrid"))) && p.id === id && p.voiceGrid) change(collapseVoiceGrid);
  }

  function loadTemplate(value: string) {
    if (value.startsWith(PRESET_PREFIX)) {
      const src = PRESETS.find((x) => x.id === value.slice(PRESET_PREFIX.length));
      if (src) project.loadIntoPattern(p.id, src);
    } else if (value.startsWith(PROJECT_PREFIX)) {
      const src = project.pattern(value.slice(PROJECT_PREFIX.length));
      if (src) project.loadIntoPattern(p.id, src);
    }
  }

  const rows = $derived<GridRow[]>([...Array.from({ length: MAX_VOICES }, (_, k) => MAX_VOICES - 1 - k), "bass"]);
  const rowLabel = (r: GridRow) => (r === "bass" ? t("pattern.bass") : t("pattern.voice", { n: r + 1 }));
</script>

<section class="panel">
  <div class="head">
    <button class="collapse" onclick={() => setPatternExpanded(!uiSettings.view.patternExpanded)} aria-expanded={uiSettings.view.patternExpanded}>
      <Icon name={uiSettings.view.patternExpanded ? "chevron-down" : "chevron-right"} size={15} />{t("pattern.title")}
    </button>
    <input
      class="pname"
      value={displayPatternName(fmt(), p.name)}
      maxlength={MAX_PATTERN_NAME}
      aria-label={t("pattern.nameLabel")}
      onchange={(e) => renamePattern(e.currentTarget)}
    />
    <select
      value={p.id}
      aria-label={item ? t("pattern.chooseFor", { root: item.chord?.root ?? "" }) : t("pattern.displayed")}
      onchange={(e) => {
        project.choosePattern(e.currentTarget.value);
        e.currentTarget.value = project.editingPattern.id;
      }}
    >
      {#each project.patterns as x (x.id)}<option value={x.id}>{patternLabel(x)}</option>{/each}
    </select>
    {#if item}
      {#if project.editingOverride}
        <span class="hint">{t("pattern.ownFor", { root: item.chord?.root ?? "" })}</span>
        <button onclick={() => project.assignPattern(item.id, undefined)}>{t("pattern.useDefault")}</button>
      {:else}
        <span class="hint">{t("pattern.usesDefault", { root: item.chord?.root ?? "" })}</span>
        <button onclick={() => project.giveSelectedOwnPattern()} disabled={project.patternsFull}>{t("pattern.giveOwn")}</button>
      {/if}
    {:else if p.id === project.defaultPatternId}
      <span class="hint">{t("pattern.defaultOfProgression")}</span>
    {:else}
      <span class="hint">{project.isPatternUsed(p.id) ? t("pattern.inProject") : t("pattern.unused")}</span>
    {/if}
    <select
      value=""
      aria-label={t("pattern.loadPresetLabel")}
      onchange={(e) => {
        loadTemplate(e.currentTarget.value);
        e.currentTarget.value = "";
      }}
    >
      <option value="">{t("pattern.loadPreset")}</option>
      <optgroup label={t("pattern.presetsGroup")}>
        {#each PRESETS as x (x.id)}<option value={PRESET_PREFIX + x.id}>{presetLabel(x)}</option>{/each}
      </optgroup>
      <optgroup label={t("pattern.projectGroup")}>
        {#each project.patterns.filter((x) => x.id !== p.id) as x (x.id)}<option value={PROJECT_PREFIX + x.id}>{displayPatternName(fmt(), x.name)}</option>{/each}
      </optgroup>
    </select>
    <select
      class="meter"
      value={meterKey(p.meter)}
      aria-label={t("meters.header")}
      title={t("meterSound.patternMeterTitle")}
      onchange={(e) => {
        const select = e.currentTarget;
        void setMeter(select.value).then(() => (select.value = meterKey(project.editingPattern.meter)));
      }}
    >
      {#each PATTERN_METERS as m (meterKey(m))}<option value={meterKey(m)}>{meterText(fmt(), m)}</option>{/each}
    </select>
    <span class="bars">
      {#each BAR_OPTIONS as b (b)}
        <button class="pill" class:on={p.bars === b} aria-pressed={p.bars === b} onclick={() => setBars(b)}>{b}</button>
      {/each}
      {t("pattern.bars")}
    </span>
  </div>

  {#if uiSettings.view.patternExpanded}
    {#if !p.voiceGrid}
      <div class="grid" style:--cols={per}>
        <span class="lbl">{t("pattern.hits")}</span>
        {#each pageSteps as i (i)}
          <button
            class="cell"
            class:on={p.steps[i]?.on}
            class:beat={marks[i % per] === "pulse"}
            class:bar={marks[i % per] === "bar"}
            class:now={i === playStep}
            aria-label={t("pattern.step", { n: i + 1 })}
            aria-pressed={!!p.steps[i]?.on}
            onpointerdown={(e) => stepDown(e, i)}
            onpointerenter={() => paint?.(i)}
            onclick={(e) => e.detail === 0 && p.steps[i] && change((x) => toggleStep(x, i))}
          ></button>
        {/each}
      </div>
    {:else}
      <div class="grid" style:--cols={per}>
        {#each rows as r (r)}
          <span class="lbl">{rowLabel(r)}</span>
          {#each pageSteps as i (i)}
            <button
              class="cell"
              class:on={gridCell(p, r, i)}
              class:bass={r === "bass"}
              class:beat={marks[i % per] === "pulse"}
              class:bar={marks[i % per] === "bar"}
              class:now={i === playStep}
              aria-label={t("pattern.cell", { row: rowLabel(r), n: i + 1 })}
              aria-pressed={gridCell(p, r, i)}
              onpointerdown={(e) => cellDown(e, r, i)}
              onpointerenter={() => paint?.(i)}
              onclick={(e) => e.detail === 0 && change((x) => toggleGridCell(x, r, i))}
            ></button>
          {/each}
        {/each}
      </div>
    {/if}

    <div class="grid" style:--cols={per}>
      <span class="lbl">{t("pattern.velocity")}</span>
      <div
        class="vel"
        bind:this={velArea}
        role="presentation"
        onpointerdown={velDown}
        onpointermove={(e) => velDragging && velAt(e)}
      >
        {#each pageSteps as i (i)}
          <span class="vcol">
            {#if p.steps[i]?.on}<span class="vbar" style:height="{Math.round(p.steps[i].velocity * 100)}%"></span>{/if}
          </span>
        {/each}
      </div>
    </div>

    <div class="controls">
      {#if !p.voiceGrid}
        <span class="pills">
          {#each PLAY_MODES as m (m)}
            <button class="pill" class:on={p.mode === m} aria-pressed={p.mode === m} onclick={() => change((x) => ({ ...x, mode: m }))}>
              {modeLabel(m)}
            </button>
          {/each}
        </span>
      {/if}
      <label>
        {t("pattern.swing")}
        <input type="range" min="0" max={MAX_SWING} step="0.05" value={p.swing}
          onchange={(e) => change((x) => ({ ...x, swing: +e.currentTarget.value }))} />
        {percentText(fmt(), Math.round(p.swing * 100))}
      </label>
      <label>
        {t("pattern.humanize")}
        <input type="range" min="0" max={MAX_HUMANIZE_MS} step="1" value={p.humanize.timingMs} aria-label={t("pattern.humanizeTiming")}
          onchange={(e) => change((x) => ({ ...x, humanize: { ...x.humanize, timingMs: +e.currentTarget.value } }))} />
        {msText(fmt(), p.humanize.timingMs)}
        <input type="range" min="0" max={MAX_HUMANIZE_PCT} step="1" value={p.humanize.velocityPct} aria-label={t("pattern.humanizeVelocity")}
          onchange={(e) => change((x) => ({ ...x, humanize: { ...x.humanize, velocityPct: +e.currentTarget.value } }))} />
        {percentText(fmt(), p.humanize.velocityPct)}
      </label>
      <label title={t("pattern.anchorTitle")}>
        <input type="checkbox" checked={p.anchor} onchange={(e) => change((x) => ({ ...x, anchor: e.currentTarget.checked }))} />
        {t("pattern.anchor")}
      </label>
      <button class="pill" class:on={!!p.voiceGrid} aria-pressed={!!p.voiceGrid} onclick={toggleGrid}>
        <Icon name={p.voiceGrid ? "chevron-down" : "chevron-right"} size={13} />{t("pattern.voices")}
      </button>
      <span class="spacer"></span>
      <button onclick={() => project.duplicateEditing()} disabled={project.patternsFull}>{t("pattern.duplicate")}</button>
      {#if p.id !== project.defaultPatternId}
        <button onclick={() => project.setDefaultPattern(p.id)}>{t("pattern.setDefault")}</button>
        <button onclick={() => project.deletePattern(p.id)}>{t("pattern.delete")}</button>
      {/if}
      {#if pages > 1}
        <span class="pager">
          <button class="icon-btn sm" onclick={() => (pageSel = (page + pages - 1) % pages)} aria-label={t("pattern.prevBar")} title={t("pattern.prevBar")}><Icon name="chevron-left" size={15} /></button>
          {t("pattern.page", { page: page + 1, pages })}
          <button class="icon-btn sm" onclick={() => (pageSel = (page + 1) % pages)} aria-label={t("pattern.nextBar")} title={t("pattern.nextBar")}><Icon name="chevron-right" size={15} /></button>
        </span>
      {/if}
    </div>
  {/if}
</section>

<style>
  .head { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; margin-bottom: var(--sp-2); }
  .collapse { border: none; background: transparent; font-weight: 600; padding: 2px 6px 2px 2px; gap: var(--sp-1); }
  .pname { background: transparent; border: 1px solid transparent; border-radius: var(--radius); padding: 3px 6px; font-weight: 600; }
  .pname:hover, .pname:focus { border-color: var(--border); background: var(--field); }
  .hint { color: var(--muted); font-size: var(--fs-sm); }
  .bars { display: flex; gap: var(--sp-1); align-items: center; color: var(--muted); font-size: var(--fs-sm); margin-left: auto; }
  .grid { display: grid; grid-template-columns: 70px repeat(var(--cols, 16), minmax(0, 1fr)); gap: 3px; align-items: center; margin-bottom: 3px; }
  .lbl { font-size: var(--fs-xs); color: var(--muted); }
  /* Schrittraster: gesetzte Schritte im Akzent, Bass-Zeile in der Bass-Farbe */
  .cell { height: 20px; padding: 0; border-radius: 3px; background: var(--field); border: 1px solid var(--border); touch-action: none; transition: none; }
  .cell.beat { border-color: var(--border-strong); }
  .cell.bar { border-color: var(--muted); }
  .cell.on, .cell.on:hover:not(:disabled) { background: var(--accent); border-color: var(--accent-hover); }
  .cell.on.bass, .cell.on.bass:hover:not(:disabled) { background: var(--bass); border-color: var(--bass); }
  .cell.now { outline: 2px solid var(--playhead); outline-offset: -1px; }
  .vel { grid-column: 2 / -1; display: grid; grid-template-columns: repeat(var(--cols, 16), minmax(0, 1fr)); gap: 3px; height: 30px; cursor: ns-resize; touch-action: none; }
  .vcol { display: flex; align-items: flex-end; height: 100%; }
  .vbar { width: 100%; background: var(--accent); border-radius: 2px; opacity: 0.7; }
  .controls { display: flex; flex-wrap: wrap; gap: var(--sp-2) var(--sp-4); align-items: center; margin-top: 10px; font-size: var(--fs-sm); color: var(--muted); }
  .controls label { display: flex; gap: 6px; align-items: center; }
  .controls input[type="range"] { width: 90px; }
  .spacer { flex: 1; }
  .pager { display: flex; gap: 6px; align-items: center; }
</style>
