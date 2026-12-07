<script lang="ts">
  import { untrack } from "svelte";
  import { resolveTemplate, matchesQuery, type ResolvedTemplate } from "../library/library";
  import { CATEGORY_ORDER, TEMPLATES, type Template, type TemplateCategory } from "../library/templates";
  import { dynKey } from "../i18n/fmt";
  import { keyText } from "../i18n/format/key";
  import { fmt, t } from "../i18n/locale.svelte";
  import { MAX_ITEMS } from "../persistence/projectFile";
  import { exportState, isPreviewing, stopTemplatePreview, togglePlayItems } from "../services.svelte";
  import { project, type InsertMode } from "../store/project.svelte";
  import { INSERT_MODES, defaultInsertMode, insertModeLabel, insertModePossible, resolveInsertMode, type InsertSituation } from "./insertMode";
  import { chordSymbol, pretty } from "../theory";
  import GeneratorPanel from "./GeneratorPanel.svelte";
  import { barShares } from "../meter";
  import { showToast } from "./toast.svelte";
  import { ui } from "./uiState.svelte";
  import Icon from "./Icon.svelte";

  let category = $state<TemplateCategory | "all">("all");
  let query = $state("");
  const rendering = $derived(exportState.rendering);

  interface Row {
    tpl: Template;
    r: ResolvedTemplate;
    otherKey: boolean;
  }

  /** Vorlagen stehen in der Tonart an der Bezugsstelle. */
  const key = $derived(project.keyAtReference);
  /**
   * Längen als Taktanteile in der Taktart an der Bezugsstelle; eingefügt wird in dieser Taktart (Taktartwechsel am
   * ersten Akkord, wo nötig) – Vorschau = Ergebnis.
   */
  const meter = $derived(project.meterAtReference);
  const rows = $derived(
    TEMPLATES.filter((tpl) => (category === "all" || tpl.category === category) && matchesQuery(tpl, query, templateName(tpl)))
      .map((tpl) => ({ tpl, r: resolveTemplate(tpl, key) }))
      .filter((x): x is { tpl: Template; r: ResolvedTemplate } => x.r !== null)
      .map(({ tpl, r }) => ({ tpl, r: { ...r, beats: barShares(r.beats, meter) } }))
      .map(({ tpl, r }) => ({ tpl, r, otherKey: r.key.scale !== key.scale || r.key.tonic !== key.tonic })) as Row[],
  );

  const templateName = (tpl: Template) => t(dynKey(`templates.${tpl.id}.name`));
  const scaleName = (id: string) => t(dynKey(`scales.${id}`));

  let dialog = $state<HTMLDivElement>();
  $effect(() => {
    dialog?.querySelector<HTMLElement>("input")?.focus();
  });

  function close() {
    stopTemplatePreview();
    ui.libraryOpen = false;
  }

  /**
   * Einfügeart, gemeinsam für Vorlagen und Generator: beim Öffnen die Vorgabe nach Lage, dann die Wahl, solange der
   * Dialog offen ist (wird sie unmöglich, gilt die Vorgabe).
   */
  const situation: InsertSituation = $derived.by(() => {
    const r = project.selectionRange;
    return { hasSelection: !!r, selectionStartsNc: !!r && project.items[r.from]?.chord === null };
  });
  let chosen = $state<InsertMode | null>(null);
  $effect.pre(() => {
    if (!ui.libraryOpen) chosen = null;
    else if (chosen === null) chosen = untrack(() => defaultInsertMode(situation));
  });
  const mode = $derived(resolveInsertMode(chosen, situation));

  /** ▶ spielt genau das Ergebnis der gewählten Art (Element davor, die Vorlage, Element danach; Vorschau = Ergebnis). */
  const previewId = (row: Row) => `library:${row.tpl.id}:${mode}`;
  function listen(row: Row) {
    const id = previewId(row);
    if (isPreviewing(id)) return stopTemplatePreview();
    const preview = project.insertPreview(row.r.chords, row.r.beats, mode, key, meter);
    if (!preview) showToast(t("common.tooManyChords", { max: MAX_ITEMS }), "error");
    else togglePlayItems(id, preview);
  }

  function apply(row: Row) {
    stopTemplatePreview();
    if (!project.insertMany(row.r.chords, row.r.beats, mode, undefined, key, meter)) {
      showToast(t("common.tooManyChords", { max: MAX_ITEMS }), "error");
      return;
    }
    showToast(t("library.applied", { name: templateName(row.tpl) }));
  }
</script>

{#if ui.libraryOpen}
  <div class="backdrop" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && close()}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="library-title" tabindex="-1" bind:this={dialog}>
      <div class="title">
        <h2 id="library-title">{t("library.title", { tonic: pretty(key.tonic), scale: scaleName(key.scale) })}</h2>
        <button class="icon-btn ghost" onclick={close} aria-label={t("common.close")} title={t("common.close")}><Icon name="x" size={17} /></button>
      </div>
      <div class="mode">
        <span class="mode-label" id="library-mode">{t("lib2c.mode")}</span>
        <div class="pills" role="group" aria-labelledby="library-mode">
          {#each INSERT_MODES as m (m)}
            {@const possible = insertModePossible(m, situation)}
            <button class="pill" class:on={mode === m} aria-pressed={mode === m} disabled={!possible} onclick={() => (chosen = m)}
              title={possible ? t(`lib2c.modeHints.${insertModeLabel(m, situation)}`) : t("lib2c.needsSelection")}>{t(`lib2c.modes.${insertModeLabel(m, situation)}`)}</button>
          {/each}
        </div>
      </div>
      <div class="tabs" role="group" aria-label={t("library.view")}>
        <button class="pill" class:on={ui.libraryTab === "templates"} aria-pressed={ui.libraryTab === "templates"} onclick={() => (ui.libraryTab = "templates")}>{t("library.templatesTab")}</button>
        <button class="pill" class:on={ui.libraryTab === "generator"} aria-pressed={ui.libraryTab === "generator"} onclick={() => (ui.libraryTab = "generator")}>{t("library.generatorTab")}</button>
      </div>
      {#if ui.libraryTab === "generator"}
        <GeneratorPanel {mode} />
      {:else}
        <div class="body">
          <nav aria-label={t("library.categories")}>
            <input type="search" placeholder={t("library.searchPlaceholder")} aria-label={t("library.searchLabel")} bind:value={query} />
            <button class="cat" class:on={category === "all"} aria-pressed={category === "all"} onclick={() => (category = "all")}>{t("library.all")}</button>
            {#each CATEGORY_ORDER as c (c)}
              <button class="cat" class:on={category === c} aria-pressed={category === c} onclick={() => (category = c)}>{t(dynKey(`templateCategories.${c}`))}</button>
            {/each}
          </nav>
          <ul class="list">
            {#each rows as row (row.tpl.id)}
              {@const name = templateName(row.tpl)}
              {@const playing = isPreviewing(previewId(row))}
              <li class="item">
                <div class="line">
                  <button class="play icon-btn sm" onclick={() => listen(row)} disabled={rendering}
                    aria-label={playing ? t("lib2c.stopTo", { name }) : t("lib2c.listenTo", { name })} title={playing ? t("common.stopListening") : t(`lib2c.listenHints.${insertModeLabel(mode, situation)}`)}>
                    <Icon name={playing ? "square" : "play"} size={12} fill="currentColor" />
                  </button>
                  <strong>{name}</strong>
                  {#if row.otherKey}<span class="hint">{t("library.inKey", { key: keyText(fmt(), row.r.key) })}</span>{/if}
                  <button class="insert" onclick={() => apply(row)} disabled={rendering} aria-label={t("lib2c.insertTo", { name })}>{t("lib2c.insert")}</button>
                </div>
                <div class="romans">{row.tpl.steps.map((s) => s.roman).join(" – ")}</div>
                <div class="chords">{row.r.chords.map(chordSymbol).join(" – ")}</div>
                <div class="desc">{t(dynKey(`templates.${row.tpl.id}.description`))}</div>
              </li>
            {:else}
              <li class="hint">{t("library.empty")}</li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>
  </div>
{/if}

<style>
  /* Rahmen und Titel: gemeinsame Dialog-Stile in app.css */
  .dialog { width: min(820px, calc(100vw - 32px)); height: min(640px, calc(100vh - 32px)); overflow: hidden; gap: 0; }
  .title { margin-bottom: var(--sp-2); }
  /* Einfügeart oben im Dialog (gilt für Vorlagen und Generator) */
  .mode { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-2); }
  .mode-label { font-size: var(--fs-sm); color: var(--muted); }
  .tabs { margin-bottom: var(--sp-3); }
  .body { display: grid; grid-template-columns: 190px minmax(0, 1fr); gap: 14px; min-height: 0; flex: 1; }
  nav { display: flex; flex-direction: column; gap: 2px; }
  nav input { margin-bottom: 6px; padding: 5px 8px; }
  .cat { text-align: left; border-color: transparent; background: transparent; color: var(--muted); }
  .cat:hover:not(:disabled) { background: var(--hover); border-color: transparent; color: var(--text); }
  .cat.on, .cat.on:hover:not(:disabled) { background: var(--accent-soft); border-color: transparent; color: var(--accent-ink); }
  .list { list-style: none; margin: 0; padding: 0 4px 0 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--sp-2); }
  .item { border: 1px solid var(--border); border-radius: var(--radius); padding: var(--sp-2) 10px; background: var(--panel-2); }
  .line { display: flex; align-items: center; gap: var(--sp-2); }
  .line .insert { margin-left: auto; font-size: var(--fs-sm); padding: 3px 10px; }
  .play { color: var(--accent); }
  .romans { font-size: var(--fs-sm); color: var(--muted); margin-top: var(--sp-1); }
  .chords { font-family: var(--font-chord); font-size: var(--fs-lg); font-weight: 600; margin-top: 2px; }
  .desc { font-size: var(--fs-sm); color: var(--muted); margin-top: 2px; }
  .hint { color: var(--muted); font-size: var(--fs-sm); }
  @media (max-width: 640px) { .body { grid-template-columns: minmax(0, 1fr); } nav { flex-direction: row; flex-wrap: wrap; } }
</style>
