<script lang="ts">
  import { untrack } from "svelte";
  import { t } from "../i18n/locale.svelte";
  import { project } from "../store/project.svelte";
  import ControllerHint from "./ControllerHint.svelte";
  import Inspector from "./Inspector.svelte";
  import Palette from "./Palette.svelte";
  import PatternEditor from "./PatternEditor.svelte";
  import SidePanel from "./SidePanel.svelte";
  import Splitter from "./Splitter.svelte";
  import TabArea from "./TabArea.svelte";
  import Timeline from "./Timeline.svelte";
  import TransportBar from "./TransportBar.svelte";
  import {
    COLUMN_DEFAULTS, LOWER_MIN, STACK_MIN, areaGroupOf, areaTabs, columnLimits, fitColumns, selectedAreaTab, showsColumn,
    timelineHeightFor, timelineLimits, widthTier, type AreaTab,
  } from "./layout";
  import { setAreaGroup, setViewSize, uiSettings } from "./uiSettings.svelte";
  import { ui } from "./uiState.svelte";
  import { watchWorkbench } from "./workbenchWatch.svelte";

  /**
   * Werkbank: Palette | Mitte (Transport mit Eingabe, Hinweisleiste des Controllers, Timeline, Inspektor bzw.
   * Reiterbereich, Pattern-Editor) | Seitenleiste, je nach Breitenstufe. Maße und Reiter merken die
   * Geräte-Einstellungen; die Logik steht rein in `layout.ts`.
   */

  let innerWidth = $state(typeof window === "undefined" ? 1440 : window.innerWidth);
  let benchWidth = $state(0);
  let stackHeight = $state(0);
  /** Maße während des Ziehens (gemerkt wird erst beim Loslassen). */
  let live = $state<{ palette?: number; side?: number; timeline?: number }>({});

  const view = $derived(uiSettings.view);
  const tier = $derived(widthTier(innerWidth));
  const cols = $derived(showsColumn(tier, view));
  const widths = $derived(
    fitColumns(
      benchWidth || innerWidth,
      cols.palette ? (live.palette ?? view.paletteWidth ?? COLUMN_DEFAULTS.palette) : null,
      cols.side ? (live.side ?? view.sideWidth ?? COLUMN_DEFAULTS.side) : null,
    ),
  );
  const paletteLimits = $derived(columnLimits(benchWidth || innerWidth, "palette", widths.side));
  const sideLimits = $derived(columnLimits(benchWidth || innerWidth, "side", widths.palette));
  const tlLimits = $derived(timelineLimits(stackHeight));
  const tlHeight = $derived(timelineHeightFor(stackHeight, live.timeline ?? view.timelineHeight));

  const tabs = $derived(areaTabs(tier, view));
  const group = $derived(tier === "wide" ? "inspector" : view.tabs[tier]);
  const selected = $derived(selectedAreaTab(tabs, group, ui.sideTab));

  function selectTab(tab: AreaTab) {
    if (tier === "wide") return;
    if (areaGroupOf(tab) === "side") ui.sideTab = tab as typeof ui.sideTab;
    setAreaGroup(tier, areaGroupOf(tab));
  }

  // Reiter-Regel bei neuer Auswahl, Merken des Seitenleisten-Reiters, „Seitenleiste zeigen“ (`workbenchWatch.svelte.ts`).
  watchWorkbench(() => project.selectionCount, () => tier);

  // Maße während des Ziehens gelten nur für die Stufe, in der gezogen wird.
  $effect(() => {
    void tier;
    untrack(() => (live = {}));
  });

  /*
   * Bekannte Grenze: beim Wechsel der Breitenstufe werden Palette, Inspektor und Seitenleiste in einem anderen Behälter
   * neu eingehängt – ein Fokus darin geht verloren und wird nicht wiederhergestellt. Sitzungszustand (Reiter, Würfe des
   * Reiters „Melodie“, Akkordwechsel) steht in `ui` und bleibt.
   */

  function commit(field: "paletteWidth" | "sideWidth" | "timelineHeight", value: number | null) {
    setViewSize(field, value);
    live = {};
  }
</script>

<svelte:window bind:innerWidth />

<div class="bench tier-{tier}" bind:clientWidth={benchWidth}>
  {#if cols.palette && widths.palette !== null}
    <div class="col" style:width="{widths.palette}px"><Palette /></div>
    <Splitter
      orientation="vertical"
      value={widths.palette}
      min={paletteLimits.min}
      max={paletteLimits.max}
      label={t("layout.splitPalette")}
      title={t("layout.splitHint")}
      onchange={(v) => (live = { ...live, palette: v })}
      oncancel={() => (live = { ...live, palette: undefined })}
      oncommit={(v) => commit("paletteWidth", v)}
      onreset={() => commit("paletteWidth", null)}
    />
  {/if}

  <div class="middle">
    <TransportBar />
    <!-- Lern-/Pick-Hinweise des Controllers über der Timeline -->
    <ControllerHint />
    <div class="stack" style:min-height="{STACK_MIN}px" bind:clientHeight={stackHeight}>
      <div class="timeline-box" style:height="{tlHeight}px"><Timeline height={tlHeight} /></div>
      <Splitter
        orientation="horizontal"
        value={tlHeight}
        min={tlLimits.min}
        max={tlLimits.max}
        label={t("layout.splitTimeline")}
        title={t("layout.splitHint")}
        onchange={(v) => (live = { ...live, timeline: v })}
        oncancel={() => (live = { ...live, timeline: undefined })}
        oncommit={(v) => commit("timelineHeight", v)}
        onreset={() => commit("timelineHeight", null)}
      />
      <div class="lower" style:min-height="{LOWER_MIN}px">
        {#if tier === "wide"}
          <Inspector />
        {:else if selected}
          <TabArea {tabs} {selected} onselect={selectTab} />
        {/if}
        {#if view.pattern}<PatternEditor />{/if}
      </div>
    </div>
  </div>

  {#if cols.side && widths.side !== null}
    <Splitter
      orientation="vertical"
      invert
      value={widths.side}
      min={sideLimits.min}
      max={sideLimits.max}
      label={t("layout.splitSide")}
      title={t("layout.splitHint")}
      onchange={(v) => (live = { ...live, side: v })}
      oncancel={() => (live = { ...live, side: undefined })}
      oncommit={(v) => commit("sideWidth", v)}
      onreset={() => commit("sideWidth", null)}
    />
    <div class="col" style:width="{widths.side}px"><SidePanel /></div>
  {/if}
</div>

<style>
  .bench { flex: 1; min-height: 0; display: flex; align-items: stretch; }
  .col { flex: none; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }
  /* Spalten füllen die Höhe (Panel bis unten, Inhalt scrollt in der Spalte). */
  .col > :global(.panel) { flex: 1 0 auto; }
  .middle { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
  /* Bei wenig Höhe gibt die Timeline bis zu ihrer Untergrenze nach (`timelineLimits`); reicht auch das nicht, hält
     der Stapel seine Mindesthöhe STACK_MIN (inline) und die Seite scrollt – nichts wird abgeschnitten. */
  .stack { flex: 1; overflow: hidden; display: flex; flex-direction: column; }
  .timeline-box { flex: none; min-height: 0; display: flex; flex-direction: column; }
  .timeline-box > :global(.panel) { flex: 1; min-height: 0; }
  /* Mindesthöhe = LOWER_MIN (inline, gleiche Konstante wie `timelineLimits`). */
  .lower { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: var(--sp-2); }
  .lower > :global(*) { flex: none; }
  /* Inspektor bzw. Reiterbereich füllt die Höhe (bei 2560 × 1440 sonst ≈ 200 px leer unter dem Pattern-Editor);
     der Pattern-Editor steht darunter. */
  .lower > :global(:first-child:not(:last-child)), .lower > :global(:only-child) { flex: 1 0 auto; }
</style>
