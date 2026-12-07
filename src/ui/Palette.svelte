<script lang="ts">
  import { dynKey } from "../i18n/fmt";
  import { analysisText } from "../i18n/format/analysis";
  import { fmt, t } from "../i18n/locale.svelte";
  import { inputState, offerChord, padLabels } from "../inputService.svelte";
  import { project } from "../store/project.svelte";
  import { buildPalette, chordSymbol, pretty, type Chord } from "../theory";
  import { categoryClass } from "./categories";
  import CircleView from "./CircleView.svelte";
  import { CHORD_MIME, NC_MIME } from "./dnd";
  import { appendNc, pickChord, placeChord } from "./ncActions";
  import PadMenu from "./PadMenu.svelte";
  import { placeMenu } from "./keyDialogs";
  import { countOpenPopover } from "./popoverCount.svelte";
  import { playedMatches } from "./played";
  import { ui } from "./uiState.svelte";

  /** Tonart an der Bezugsstelle. */
  const key = $derived(project.keyAtReference);
  const rows = $derived(buildPalette(key, project.sevenths));
  /** Gespielter Akkord (MIDI-In/Tastatur) als „Zeile:Index“, unabhängig von der Auswahl. */
  const played = $derived.by(() => {
    const flat = rows.flatMap((r) =>
      r.entries.map((e, i) => ({ id: `${r.id}:${i}`, chord: e.chord, diatonic: e.analysis.category === "diatonic" })),
    );
    const hits = playedMatches(flat.map((x) => x.chord), inputState.detection?.chord ?? null, (i) => flat[i].diatonic);
    return new Set([...hits].map((i) => flat[i].id));
  });

  function pick(e: MouseEvent, chord: Chord) {
    menu = null;
    // „Akkord wählen“ im Controller-Dialog: der Klick legt den Akkord auf das Pad.
    if (offerChord(chord)) return;
    // Beim Doppelklick nicht ein zweites Mal vorhören. Klang wie beim Einfügen (Vorschau = Ergebnis); ein gewähltes
    // N.C. bleibt gewählt (Doppelklick füllt es).
    pickChord(chord, e.detail);
  }

  function dragNc(e: DragEvent) {
    menu = null;
    if (!e.dataTransfer) return;
    e.dataTransfer.setData(NC_MIME, "1");
    e.dataTransfer.effectAllowed = "copy";
  }

  /** Kontextmenü (Rechtsklick, Kontextmenü-Taste, Shift+F10) in Fensterkoordinaten. */
  let menu = $state<{ chord: Chord; x: number; y: number; from: HTMLElement } | null>(null);
  let menuEl = $state<HTMLDivElement>();
  // zählt als Popover wie die Menüs der Timeline (sperrt die Menüleiste der Desktop-App)
  countOpenPopover(() => !!menu);

  function openMenu(e: MouseEvent | KeyboardEvent, chord: Chord) {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    if (e instanceof MouseEvent && e.type === "contextmenu" && (e.clientX || e.clientY)) {
      menu = { chord, x: e.clientX, y: e.clientY, from: el };
    } else {
      const b = el.getBoundingClientRect();
      menu = { chord, x: b.left + b.width / 2, y: b.bottom, from: el };
    }
  }

  function closeMenu(refocus: boolean) {
    const from = menu?.from;
    menu = null;
    if (refocus) from?.focus();
  }

  function onMenuKey(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = [...(menuEl?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
      const i = items.indexOf(e.currentTarget as HTMLElement);
      items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
    }
  }

  /** Im Fenster gehalten (wie Timeline und Quintenzirkel). */
  let menuPos = $state<{ left: number; top: number } | null>(null);
  $effect(() => {
    if (!menu || !menuEl) {
      menuPos = null;
      return;
    }
    const r = menuEl.getBoundingClientRect();
    menuPos = placeMenu(menu.x, menu.y, r.width, r.height, window.innerWidth, window.innerHeight);
  });

  $effect(() => {
    menuEl?.querySelector<HTMLElement>("button")?.focus();
  });

  $effect(() => {
    if (!menu) return;
    const close = (ev: PointerEvent) => {
      if (!(ev.target instanceof Element) || !ev.target.closest(".menu")) menu = null;
    };
    // Das Menü steht fest im Fenster (`position: fixed`): scrollt ein Bereich darunter, schließt es.
    const shut = () => (menu = null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("scroll", shut, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("scroll", shut, true);
    };
  });

  function dragStart(e: DragEvent, chord: Chord) {
    menu = null;
    if (!e.dataTransfer) return;
    e.dataTransfer.setData(CHORD_MIME, JSON.stringify(chord));
    e.dataTransfer.effectAllowed = "copy";
  }
</script>

<section class="panel">
  <div class="top">
    <h2>Palette · {pretty(key.tonic)} {t(dynKey(`scales.${key.scale}`))}</h2>
    <div class="views pills" role="group" aria-label={t("palette.view")}>
      <button class="pill" class:on={ui.paletteView === "grid"} aria-pressed={ui.paletteView === "grid"} onclick={() => (ui.paletteView = "grid")}>{t("palette.grid")}</button>
      <button class="pill" class:on={ui.paletteView === "circle"} aria-pressed={ui.paletteView === "circle"} onclick={() => (ui.paletteView = "circle")}>{t("palette.circle")}</button>
    </div>
  </div>
  {#if ui.paletteView === "circle"}
    <CircleView />
  {:else}
    {#each rows as row (row.id)}
      <div class="row">
        <div class="label">{t(dynKey(`palette.rows.${row.id}`))}</div>
        <div class="chips">
          {#each row.entries as e, i (chordSymbol(e.chord))}
            <button
              class="chip {categoryClass(e.analysis.category)}"
              class:played={played.has(`${row.id}:${i}`)}
              draggable="true"
              title={analysisText(fmt(), e.analysis)}
              onclick={(ev) => pick(ev, e.chord)}
              ondblclick={() => {
                if (!offerChord(e.chord)) placeChord(e.chord);
              }}
              onkeydown={(ev) => {
                if (ev.key === "ContextMenu" || (ev.shiftKey && ev.key === "F10")) {
                  ev.stopPropagation();
                  openMenu(ev, e.chord);
                  return;
                }
                if (ev.key !== "Enter") return;
                ev.preventDefault();
                ev.stopPropagation();
                if (!offerChord(e.chord)) placeChord(e.chord);
              }}
              oncontextmenu={(ev) => openMenu(ev, e.chord)}
              ondragstart={(ev) => dragStart(ev, e.chord)}
            >
              <span class="sym">{chordSymbol(e.chord)}</span>
              <span class="rn">{e.analysis.roman}{#each padLabels(e.chord) as p (p)}<span class="padtag">{p}</span>{/each}</span>
            </button>
          {/each}
        </div>
      </div>
    {/each}
    <!-- N.C.: leerer Platz für die Melodie, einfügen wie ein Akkord (Doppelklick, Enter, Ziehen). -->
    <div class="row">
      <div class="chips">
        <button
          class="chip nc"
          draggable="true"
          title={t("melodyInput.ncTitle")}
          ondblclick={appendNc}
          onkeydown={(ev) => {
            if (ev.key !== "Enter") return;
            ev.preventDefault();
            ev.stopPropagation();
            appendNc();
          }}
          ondragstart={dragNc}
        ><span class="sym">{t("melodyInput.nc")}</span><span class="rn">&nbsp;</span></button>
      </div>
    </div>
  {/if}
  {#if menu}
    <div
      class="menu" role="menu" tabindex="-1" bind:this={menuEl} style:left="{menuPos?.left ?? menu.x}px" style:top="{menuPos?.top ?? menu.y}px"
      onfocusout={(e) => {
        if (!(e.relatedTarget instanceof Node) || !menuEl?.contains(e.relatedTarget)) closeMenu(false);
      }}
      oncontextmenu={(e) => e.preventDefault()}
    >
      <PadMenu chord={menu.chord} close={closeMenu} onkeydown={onMenuKey} />
    </div>
  {/if}
</section>

<style>
  .top { display: flex; justify-content: space-between; align-items: center; gap: var(--sp-2); flex-wrap: wrap; margin-bottom: var(--sp-3); }
  .top h2 { margin: 0; }
  .row { margin-bottom: var(--sp-3); }
  .label { font-size: var(--fs-xs); color: var(--muted); margin-bottom: var(--sp-1); }
  .chips { display: flex; flex-wrap: wrap; gap: var(--sp-1); }
  .chip {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 64px;
    padding: 4px 9px 3px;
    border-width: 1px;
    line-height: 1.25;
  }
  .chip.nc { border-style: dashed; color: var(--muted); }
  /* Gerade gespielt (MIDI-In/Tastatur): Cyan wie in der Klaviatur */
  .chip.played { outline: 2px solid var(--played-line); outline-offset: 1px; box-shadow: 0 0 10px color-mix(in srgb, var(--played-line) 50%, transparent); }
  /* Akkordsymbol in der Serifenschrift */
  .sym { font-family: var(--font-chord); font-weight: 600; font-size: var(--fs-lg); }
  .rn { font-size: var(--fs-xs); opacity: 0.85; }
  .padtag { margin-left: 4px; font-size: 10px; font-weight: 600; padding: 0 3px; border-radius: 3px; background: var(--accent-soft); color: var(--accent-ink); }
  /* Rechtsklick-Menü: Aussehen global über [role="menu"] (app.css) */
  .menu { position: fixed; z-index: 5; display: flex; flex-direction: column; }
</style>
