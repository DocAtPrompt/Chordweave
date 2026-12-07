<script lang="ts">
  import { dynKey } from "../i18n/fmt";
  import { analysisText } from "../i18n/format/analysis";
  import { keyText } from "../i18n/format/key";
  import { fmt, t } from "../i18n/locale.svelte";
  import { inputState, offerChord, padLabels } from "../inputService.svelte";
  import { project } from "../store/project.svelte";
  import {
    CIRCLE_RINGS, QUALITIES, buildCircle, chordSymbol, chroma, circleKey, isMajorLike, pretty,
    type Chord, type CircleField, type CircleRing,
  } from "../theory";
  import { categoryClass } from "./categories";
  import { CHORD_MIME } from "./dnd";
  import { pickChord, placeChord } from "./ncActions";
  import PadMenu from "./PadMenu.svelte";
  import { placeMenu } from "./keyDialogs";
  import { countOpenPopover } from "./popoverCount.svelte";
  import { showToast } from "./toast.svelte";
  import { revealSideTab, ui } from "./uiState.svelte";

  const SIZE = 360;
  const C = SIZE / 2;
  const RADII: Record<CircleRing, [number, number]> = { major: [128, 178], minor: [84, 128], dim: [40, 84] };
  const STEP = (2 * Math.PI) / 12;

  /** Tonart an der Bezugsstelle. */
  const key = $derived(project.keyAtReference);
  const fields = $derived(buildCircle(key, project.sevenths));
  const ref = $derived(project.reference.ref);

  let container = $state<HTMLDivElement>();
  let menu = $state<{ field: CircleField; x: number; y: number } | null>(null);
  // zählt als Popover wie die Menüs der Timeline (sperrt die Menüleiste der Desktop-App)
  countOpenPopover(() => !!menu);
  /** Zuletzt fokussiertes Feld (für den rovierenden tabindex). */
  let focusedId = $state<string | null>(null);

  const fieldId = (f: Pick<CircleField, "ring" | "index">) => `${f.ring}:${f.index}`;

  function angle(index: number, offset = 0): number {
    return (index + offset) * STEP - Math.PI / 2;
  }

  function point(r: number, a: number): string {
    return `${(C + r * Math.cos(a)).toFixed(2)} ${(C + r * Math.sin(a)).toFixed(2)}`;
  }

  function segment(f: CircleField): string {
    const [r0, r1] = RADII[f.ring];
    const a0 = angle(f.index, -0.5);
    const a1 = angle(f.index, 0.5);
    return `M${point(r1, a0)} A${r1} ${r1} 0 0 1 ${point(r1, a1)} L${point(r0, a1)} A${r0} ${r0} 0 0 0 ${point(r0, a0)}Z`;
  }

  /** Mittelpunkt des Feldes in Prozent der Kreisgröße. */
  function center(f: CircleField): { left: string; top: string } {
    const [r0, r1] = RADII[f.ring];
    const r = (r0 + r1) / 2;
    const a = angle(f.index);
    return { left: `${((C + r * Math.cos(a)) / SIZE) * 100}%`, top: `${((C + r * Math.sin(a)) / SIZE) * 100}%` };
  }

  /** Nur Kategorien mit Bezug zur Tonart werden eingefärbt; entfernte Akkorde bleiben neutral. */
  function tone(f: CircleField): string {
    const c = f.analysis.category;
    return c === "chromatic" || c === "neapolitan" ? "neutral" : categoryClass(c);
  }

  /** Kurzname für den inneren Ring (Bø statt Bm7♭5), sonst das normale Akkordsymbol. */
  function label(f: CircleField): string {
    if (f.chord.quality === "m7b5") return `${pretty(f.chord.root)}ø`;
    return chordSymbol(f.chord);
  }

  function ringOf(c: Chord): CircleRing {
    if (c.quality === "dim" || c.quality === "dim7" || c.quality === "m7b5") return "dim";
    return QUALITIES[c.quality].minorThird ? "minor" : "major";
  }

  const played = $derived(inputState.detection?.chord ?? null);

  /** Feld des gespielten Akkords (MIDI-In/Tastatur), unabhängig von Auswahl und Bezug. */
  function isPlayed(f: CircleField): boolean {
    return !!played && ringOf(played) === f.ring && chroma(played.root) === chroma(f.chord.root);
  }

  function isRef(f: CircleField): boolean {
    return !!ref && ringOf(ref) === f.ring && chroma(ref.root) === chroma(f.chord.root);
  }

  /** Einziges Feld mit tabindex 0: Bezugsfeld, sonst zuletzt fokussiertes, sonst Tonika. */
  const tabId = $derived.by(() => {
    const refField = fields.find(isRef);
    if (refField) return fieldId(refField);
    if (focusedId) return focusedId;
    const ring: CircleRing = isMajorLike(key) ? "major" : "minor";
    const tonic = fields.find((f) => f.ring === ring && chroma(f.chord.root) === chroma(key.tonic));
    return fieldId(tonic ?? fields[0]);
  });

  /** Mitte: „C Dur“/„A Moll“, bei anderen Skalen Grundton und Skalenname (ggf. zweizeilig). */
  const centerLines = $derived.by(() => {
    const f = fmt();
    if (key.scale === "major" || key.scale === "minor") return { main: keyText(f, key), sub: [] as string[] };
    const name = f.t(dynKey(`scales.${key.scale}`));
    const cut = name.indexOf(" ");
    return { main: pretty(key.tonic), sub: name.length > 11 && cut > 0 ? [name.slice(0, cut), name.slice(cut + 1)] : [name] };
  });

  function pick(e: MouseEvent, f: CircleField) {
    menu = null;
    // „Akkord wählen“ im Controller-Dialog: der Klick legt den Akkord auf das Pad.
    if (offerChord(f.chord)) return;
    // Beim Doppelklick nicht ein zweites Mal vorhören. Klang wie beim Einfügen (Vorschau = Ergebnis); ein gewähltes
    // N.C. bleibt gewählt (Doppelklick füllt es).
    pickChord(f.chord, e.detail);
  }

  function focusField(ring: CircleRing, index: number) {
    container?.querySelector<HTMLElement>(`[data-ring="${ring}"][data-index="${(index + 12) % 12}"]`)?.focus();
  }

  function onKey(e: KeyboardEvent, f: CircleField) {
    const ringIdx = CIRCLE_RINGS.indexOf(f.ring);
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      e.stopPropagation();
      const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
      openMenu(f, b.left + b.width / 2, b.bottom);
    } else if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      if (!offerChord(f.chord)) placeChord(f.chord);
    } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      focusField(f.ring, f.index + (e.key === "ArrowRight" ? 1 : -1));
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const next = ringIdx + (e.key === "ArrowUp" ? -1 : 1);
      if (next >= 0 && next < CIRCLE_RINGS.length) focusField(CIRCLE_RINGS[next], f.index);
    }
  }

  /**
   * Öffnet das Menü an einer Position in Fensterkoordinaten (Maus oder Schaltfläche); `position: fixed` und im Fenster
   * gehalten wie Palette und Timeline (absolut positioniert ragte es im Zirkel aus schmalen Spalten heraus).
   */
  function openMenu(f: CircleField, clientX: number, clientY: number) {
    menu = { field: f, x: clientX, y: clientY };
  }

  function onContextMenu(e: MouseEvent, f: CircleField) {
    e.preventDefault();
    // Schon per Tastatur geöffnet (Kontextmenü-Taste löst danach noch contextmenu aus).
    if (menu && fieldId(menu.field) === fieldId(f)) return;
    openMenu(f, e.clientX, e.clientY);
  }

  /** Schließt das Menü; mit refocus bekommt das Feld den Fokus zurück. */
  function closeMenu(refocus: boolean) {
    const f = menu?.field;
    menu = null;
    if (refocus && f) focusField(f.ring, f.index);
  }

  function onMenuKey(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = [...(menuEl?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
      const i = items.indexOf(e.currentTarget as HTMLElement);
      items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
      return;
    }
    if (e.key !== "Escape") return;
    // Nicht bis zu App.svelte durchreichen (würde die Timeline-Auswahl aufheben).
    e.preventDefault();
    e.stopPropagation();
    closeMenu(true);
  }

  function onMenuFocusOut(e: FocusEvent) {
    if (!(e.relatedTarget instanceof Node) || !menuEl?.contains(e.relatedTarget)) closeMenu(false);
  }

  function setKey() {
    const k = menu && circleKey(menu.field);
    closeMenu(true);
    if (!k) return;
    if (project.keyLocked) {
      showToast(t("common.notWhileRecording"), "error");
      return;
    }
    project.setSectionKey(k);
  }

  /** Öffnet den Modulations-Helfer mit der Tonart des Feldes als Ziel. */
  function modulate() {
    const k = menu && circleKey(menu.field);
    closeMenu(true);
    if (!k) return;
    ui.modulateTarget = { key: k, forKey: { ...key } };
    revealSideTab("modulate");
  }

  const functional = $derived(key.scale === "major" || key.scale === "minor");

  /** Feld-Tonart des Menüs ist (enharmonisch) die aktuelle Tonart → kein „Modulieren nach …“. */
  const menuIsCurrentKey = $derived.by(() => {
    const k = menu && circleKey(menu.field);
    return !!k && k.scale === key.scale && chroma(k.tonic) === chroma(key.tonic);
  });

  function dragStart(e: DragEvent, chord: Chord) {
    menu = null;
    if (!e.dataTransfer) return;
    e.dataTransfer.setData(CHORD_MIME, JSON.stringify(chord));
    e.dataTransfer.effectAllowed = "copy";
  }

  let menuEl = $state<HTMLDivElement>();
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
</script>

<div class="circle" bind:this={container}>
  <svg viewBox="0 0 {SIZE} {SIZE}" aria-hidden="true">
    {#each fields as f (f.ring + f.index)}
      <path d={segment(f)} class="seg {tone(f)}" class:ref={isRef(f)} class:played={isPlayed(f)} />
    {/each}
    {#if centerLines.sub.length}
      <text x={C} y={C - 4} text-anchor="middle" class="center">{centerLines.main}</text>
      {#each centerLines.sub as line, i (i)}
        <text x={C} y={C + 9 + i * 9} text-anchor="middle" class="center sub">{line}</text>
      {/each}
    {:else}
      <text x={C} y={C + 5} text-anchor="middle" class="center">{centerLines.main}</text>
    {/if}
  </svg>
  {#each fields as f (f.ring + f.index)}
    {@const pos = center(f)}
    <button
      class="field {tone(f)} {f.ring}"
      style:left={pos.left}
      style:top={pos.top}
      data-ring={f.ring}
      data-index={f.index}
      tabindex={fieldId(f) === tabId ? 0 : -1}
      draggable="true"
      title={analysisText(fmt(), f.analysis)}
      aria-label="{chordSymbol(f.chord)}, {f.analysis.roman}"
      onclick={(e) => pick(e, f)}
      ondblclick={() => {
        if (!offerChord(f.chord)) placeChord(f.chord);
      }}
      onkeydown={(e) => onKey(e, f)}
      onfocus={() => (focusedId = fieldId(f))}
      oncontextmenu={(e) => onContextMenu(e, f)}
      ondragstart={(e) => dragStart(e, f.chord)}
    >
      <span class="sym">{label(f)}</span>
      {#if f.func}<span class="fn fn-{f.func}" title={t(`functions.tooltip.${f.func}`)}>{f.func}</span>{/if}
      {#each padLabels(f.chord) as p (p)}<span class="padtag">{p}</span>{/each}
    </button>
  {/each}
  {#if menu}
    {@const fieldKey = circleKey(menu.field)}
    <div class="menu" role="menu" tabindex="-1" bind:this={menuEl} style:left="{menuPos?.left ?? menu.x}px" style:top="{menuPos?.top ?? menu.y}px" onfocusout={onMenuFocusOut} oncontextmenu={(e) => e.preventDefault()}>
      {#if fieldKey}
        <button role="menuitem" onclick={setKey} onkeydown={onMenuKey}>
          {t("circle.setKey", { key: keyText(fmt(), fieldKey) })}
          {#if !functional}<span class="hint">{t("circle.switchesScale", { scale: t(dynKey(`scalesInline.${key.scale}`)) })}</span>{/if}
        </button>
        {#if !menuIsCurrentKey}
          <button role="menuitem" onclick={modulate} onkeydown={onMenuKey}>
            {t("circle.modulateTo", { key: keyText(fmt(), fieldKey) })}
          </button>
        {/if}
      {/if}
      <PadMenu chord={menu.field.chord} close={closeMenu} onkeydown={onMenuKey} />
    </div>
  {/if}
</div>
<p class="legend">{t("circle.legend")}</p>

<style>
  .circle { position: relative; width: 100%; max-width: 400px; aspect-ratio: 1; margin: 0 auto; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .seg { fill: var(--panel-2); stroke: var(--border); stroke-width: 1; }
  .seg.cat-diatonic { fill: var(--cat-diatonic-bg); }
  .seg.cat-borrowed { fill: var(--cat-borrowed-bg); }
  .seg.cat-dominant { fill: var(--cat-dominant-bg); }
  .seg.cat-chromatic { fill: var(--cat-chromatic-bg); }
  .seg.ref { stroke: var(--accent); stroke-width: 3; }
  .seg.played { fill: color-mix(in srgb, var(--played-line) 40%, transparent); stroke: var(--played-line); stroke-width: 2; }
  .center { fill: var(--muted); font-family: var(--font-chord); font-size: 13px; font-weight: 600; }
  .center.sub { font-family: var(--font-ui); font-size: 8.5px; font-weight: 500; }
  .field {
    position: absolute;
    transform: translate(-50%, -50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    line-height: 1.1;
    padding: 2px 4px;
    min-width: 34px;
    background: transparent;
    border-color: transparent;
    font-size: 12px;
  }
  .field.neutral { color: var(--muted); }
  .field:hover, .field:focus-visible { border-color: var(--muted); background: var(--hover); }
  .field.dim { font-size: 11px; }
  .sym { font-family: var(--font-chord); font-size: 1.1em; font-weight: 600; white-space: nowrap; }
  .fn { font-size: 10px; font-weight: 600; opacity: 0.9; }
  .padtag { font-size: 9px; font-weight: 600; padding: 0 2px; border-radius: 3px; background: var(--accent-soft); color: var(--accent-ink); }
  /* Rechtsklick-Menü: Aussehen global über [role="menu"] (app.css) */
  .menu { position: fixed; z-index: 5; }
  .menu :global(button) { display: flex; flex-direction: column; align-items: flex-start; }
  .hint { font-size: 11px; color: var(--muted); }
  .legend { font-size: 11px; color: var(--muted); text-align: center; margin: 6px 0 0; }
</style>
