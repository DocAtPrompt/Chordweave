<script lang="ts">
  import { tick, untrack } from "svelte";
  import { analysisText } from "../i18n/format/analysis";
  import { keyText } from "../i18n/format/key";
  import { lengthNumber, lengthText, meterMarkHint, meterText, shortBarText, timelineTitle } from "../i18n/format/meter";
  import { displayPatternName } from "../i18n/format/patternName";
  import { fmt, t } from "../i18n/locale.svelte";
  import { inputState, offerChord, setStepDotted, setStepEntry, setStepLength } from "../inputService.svelte";
  import { STEP_LENGTHS, type StepLength } from "../input/stepEntry";
  import { bassLineText, bassSuggestionText } from "../i18n/format/voicing";
  import { melodyFrictionsText } from "../i18n/format/melodyFit";
  import { isPreviewing, player, templatePreview, togglePlayItems } from "../services.svelte";
  import { project } from "../store/project.svelte";
  import { barIndexAt, itemMeters, startBeats, type TimelineItem } from "../store/progression";
  import { snapBeats } from "../meter";
  import { analyze, displayChord, type Chord } from "../theory";
  import { categoryClass } from "./categories";
  import { CHORD_MIME, ITEM_MIME, NC_MIME } from "./dnd";
  import MelodyLane from "./MelodyLane.svelte";
  import type { NoteMark } from "./melodyLane";
  import { melodySel } from "./melodySelection.svelte";
  import { addNoteInEmptyLane } from "./melodyActions";
  import { DEFAULT_SEMIS, MENU_TEXT, menuKeyPassesThrough, placeMenu, timelineMenuEntries, type TimelineMenuEntry } from "./keyDialogs";
  import FlagWindow from "./FlagWindow.svelte";
  import StepEntryBar from "./StepEntryBar.svelte";
  import TransposeDialog from "./TransposeDialog.svelte";
  import { placePopover } from "./popover";
  import { countOpenPopover } from "./popoverCount.svelte";
  import { closeOnSequenceChange } from "./timelineWindows.svelte";
  import { focusOnOpen } from "./dialogFocus";
  import {
    BADGE_PX, BLOCK_PAD, badgeMode, flagEntries, flagWindowFor, fnTone, laneCollapsed, showLength, type FlagTab,
  } from "./timelineMarks";
  import { loopCell, rulerBars } from "./meterDialogs";
  import { TIMELINE_BASE, timelineRows } from "./layout";
  import { showToast } from "./toast.svelte";
  import { ui } from "./uiState.svelte";
  import { isMacPlatform } from "../platform/detect";
  import { GestureZoom, WheelZoom, canZoom, fitPpb, isZoomWheel, scrollForZoom, wheelPixels, zoomStep } from "./timelineZoom";
  import { setTimelineZoom, setTimelineZoomFit, uiSettings } from "./uiSettings.svelte";
  import { previewOnSelect } from "./uiPreview";
  import VoiceLines from "./VoiceLines.svelte";
  import { stopBassPreview } from "./voiceActions";
  import Icon from "./Icon.svelte";
  import { beforeThenAfter, bassPreviewId, chordLabel, openSuggestion, suggestionsByIndex, type SuggestionRef } from "./voiceDialogs";

  /** Pinch auf dem Trackpad in WebKit (nicht in den DOM-Typen; nur Safari bzw. WKWebView). */
  interface WebKitGestureEvent extends UIEvent {
    readonly scale: number;
    readonly clientX: number;
    readonly clientY: number;
  }

  /** Notenwerte für den Doppelklick: die der Schritt-Eingabe, punktiert außer der 16tel (nicht im 16tel-Raster). */
  const NOTE_VALUES = STEP_LENGTHS.flatMap((length) =>
    (length === "sixteenth" ? [false] : [false, true]).map((dotted) => ({ id: `${length}${dotted ? "." : ""}`, length, dotted })),
  );
  const noteValue = $derived(`${inputState.stepLength}${inputState.stepDotted && inputState.stepLength !== "sixteenth" ? "." : ""}`);
  function chooseNoteValue(id: string) {
    const v = NOTE_VALUES.find((x) => x.id === id);
    if (!v) return;
    setStepLength(v.length as StepLength);
    setStepDotted(v.dotted);
  }

  /** Höhe der Timeline in der Werkbank; ohne Angabe Grundmaß. Mit Platz wachsen Melodiespur und Akkorde. */
  let { height }: { height?: number } = $props();
  // ungemessen (Komponententest, erster Durchlauf): Grundmaß
  const rows = $derived(timelineRows(height || TIMELINE_BASE));

  const MIN_BARS = 4;

  let inner: HTMLDivElement;
  let section = $state<HTMLElement>();
  let scroller = $state<HTMLDivElement>();
  /** Sichtbare Breite der Timeline (für „Einpassen“). */
  let viewW = $state(0);
  let dropIndex = $state<number | null>(null);
  let resizing = false;
  // Nach einer Längenänderung soll der folgende Klick nicht auswählen/vorhören.
  let suppressClick = false;

  const starts = $derived(startBeats(project.items));
  /** Lineal aus der Takt-Abbildung: Taktnummern, Zählzeiten, verkürzte Takte; dahinter ein leerer Takt. */
  const ruler = $derived(rulerBars(project.barMap, MIN_BARS));
  /** Länge des Lineals in Beats (Folge samt leerem Takt dahinter). */
  const rulerBeats = $derived(ruler[ruler.length - 1].start + ruler[ruler.length - 1].length);

  // Zoom: feste Stufe bzw. „Einpassen“ (ganze Folge in der sichtbaren Breite), je Gerät gemerkt.
  const mac = isMacPlatform();
  const fit = $derived(uiSettings.view.zoomFit);
  /** px je Viertel-Beat; Schwellen in px (Abzeichen, Länge) gelten weiter in px. */
  const ppb = $derived(fit && viewW > 0 ? fitPpb(viewW, rulerBeats) : uiSettings.view.zoom);
  const width = $derived(rulerBeats * ppb);
  const wheelHint = $derived(mac ? t("tl2c.wheelMac") : t("tl2c.wheelOther"));

  /**
   * Abspielkopf der Timeline: nur bei ihrer eigenen Wiedergabe – während einer Player-Vorschau (`templatePreview.id`)
   * stünde er in Vorschau-Koordinaten.
   */
  const playhead = $derived(player.playing && !templatePreview.id ? player.position : null);

  /** Anker der Knöpfe: Abspielkopf, sonst Anfang der Auswahl. */
  function zoomAnchor(): number | null {
    if (playhead !== null) return playhead;
    const r = project.selectionRange;
    return r ? (starts[r.from] ?? null) : null;
  }

  /** Neuer Zoom (`apply` setzt ihn), danach scrollen, damit Zeiger bzw. Anker an ihrer Stelle bleiben. */
  async function rezoom(apply: () => void, pointerX?: number) {
    const el = scroller;
    const before = ppb;
    const scrollLeft = el?.scrollLeft ?? 0;
    const viewWidth = el?.clientWidth ?? 0;
    apply();
    await tick();
    if (!el || ppb === before) return;
    el.scrollLeft = scrollForZoom({ scrollLeft, viewWidth, oldPpb: before, newPpb: ppb, pointerX, anchorBeat: pointerX === undefined ? zoomAnchor() : undefined });
  }

  /** − / + bzw. Mausrad: eine Stufe (beendet „Einpassen“). */
  function zoomBy(dir: 1 | -1, pointerX?: number) {
    const next = zoomStep(ppb, dir);
    rezoom(() => setTimelineZoom(next), pointerX);
  }

  function toggleFit() {
    rezoom(() => setTimelineZoomFit(!fit));
  }

  const wheel = new WheelZoom();
  const pinch = new GestureZoom();
  /** Zeiger bzw. Finger im sichtbaren Ausschnitt (Anker des Zooms). */
  function pointerX(clientX: number): number | undefined {
    const r = scroller?.getBoundingClientRect();
    return r ? Math.min(Math.max(clientX - r.left, 0), r.width) : undefined;
  }
  // ⌘ (Mac) bzw. Strg + Mausrad über der Timeline zoomt; ohne Modifier normales Scrollen. Pinch auf dem Trackpad: in
  // Chrome ein Rad mit Strg, in WebKit (Safari, Mac-App) eine Geste mit `scale`. Nicht passiv, sonst ginge
  // `preventDefault` (Seiten-Zoom des Browsers bzw. Pinch) nicht.
  $effect(() => {
    const el = section;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!isZoomWheel(e, mac)) return;
      if (pinch.active) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      const dir = wheel.push(wheelPixels(e.deltaY, e.deltaMode), performance.now());
      if (!dir) return;
      zoomBy(dir, pointerX(e.clientX));
    };
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      pinch.start();
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as WebKitGestureEvent;
      const dir = pinch.push(g.scale, performance.now());
      if (!dir) return;
      zoomBy(dir, pointerX(g.clientX));
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      pinch.end();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGestureStart, { passive: false });
    el.addEventListener("gesturechange", onGestureChange, { passive: false });
    el.addEventListener("gestureend", onGestureEnd, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
      el.removeEventListener("gestureend", onGestureEnd);
      pinch.end();
    };
  });
  const loop = $derived(project.loopRange);
  /** Geltende Tonart je Akkord (Stufen und Funktionen je Abschnitt). */
  const itemKeys = $derived(project.chordKeys);
  /** Geltende Taktart je Akkord (Längen-Raster und -Anzeige in der Zählzeit-Einheit). */
  const itemMeterList = $derived(itemMeters(project.items, project.meter));
  /** Fähnchen der Wechsel-Zeile über dem Lineal. */
  const flags = $derived(flagEntries(project.items, starts));
  function onEmptyLaneDouble(e: MouseEvent) {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    addNoteInEmptyLane((e.clientX - r.left) / ppb, e.clientY - r.top, r.height);
  }

  /** Melodiespur ohne Melodie: eine Zeile mit „+ Melodie“. */
  const collapsed = $derived(laneCollapsed(project.melody.length, inputState.melodyLive.length, inputState.melodyMode));

  function beatAt(clientX: number): number {
    return (clientX - inner.getBoundingClientRect().left) / ppb;
  }

  /** Element unter dem Zeiger (Index) bzw. -1. */
  function itemIndexUnder(clientX: number): number {
    const beat = beatAt(clientX);
    return project.items.findIndex((item, i) => beat >= starts[i] && beat < starts[i] + item.beats);
  }

  /** Markierung „Reibung“ je klingender Note (Index wie `project.melody`). */
  const melodyMarks: readonly NoteMark[] = $derived(project.melodyFrictions.byNote.map((l) => (l.length ? "friction" : null)));

  function indexAt(clientX: number): number {
    const beat = beatAt(clientX);
    const idx = project.items.findIndex((item, i) => beat < starts[i] + item.beats / 2);
    return idx < 0 ? project.items.length : idx;
  }

  function onDragOver(e: DragEvent) {
    e.preventDefault();
    dropIndex = indexAt(e.clientX);
    if (e.dataTransfer) e.dataTransfer.dropEffect = e.dataTransfer.types.includes(ITEM_MIME) ? "move" : "copy";
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    const idx = indexAt(e.clientX);
    dropIndex = null;
    const id = e.dataTransfer?.getData(ITEM_MIME);
    if (id) {
      project.move(id, idx);
      return;
    }
    // Eintrag „N.C.“ der Palette: leerer Platz an der Einfügestelle.
    if (e.dataTransfer?.types.includes(NC_MIME)) {
      project.insertNc(idx);
      return;
    }
    const raw = e.dataTransfer?.getData(CHORD_MIME);
    if (!raw) return;
    // Auf ein N.C. gezogen: füllt es (Länge, Wechsel, Melodie bleiben), sonst einfügen.
    const under = project.items[itemIndexUnder(e.clientX)];
    if (under && under.chord === null) project.fillNc(under.id, JSON.parse(raw) as Chord);
    else project.insertAt(idx, JSON.parse(raw) as Chord);
  }

  function onItemDragStart(e: DragEvent, item: TimelineItem) {
    if (resizing || !e.dataTransfer) {
      e.preventDefault();
      return;
    }
    // Ziehen nur für Einzelakkorde: ein Bereich wird auf den gezogenen Akkord zusammengefaltet (statt das Ziehen
    // zu verhindern – sonst wirkt der Block bei gewähltem Bereich „festgeklebt“).
    if (project.selectionCount > 1) project.select(item.id);
    e.dataTransfer.setData(ITEM_MIME, item.id);
    e.dataTransfer.effectAllowed = "move";
  }

  function selectItem(item: TimelineItem, extend = false) {
    if (suppressClick) return;
    // Eine ausgewählte Melodienote gibt die Pfeiltasten wieder frei.
    melodySel.start = null;
    if (extend) {
      project.extendSelection(item.id);
      return;
    }
    // „Akkord wählen“ im Controller-Dialog: der Klick legt den Akkord auf das Pad (ein N.C. klingt nicht).
    if (item.chord && offerChord(item.chord)) return;
    project.select(item.id);
    if (item.chord) previewOnSelect(item.chord);
  }

  const range = $derived(project.selectionRange);
  const inRange = (i: number) => !!range && i >= range.from && i <= range.to;

  function onBlockKey(e: KeyboardEvent, item: TimelineItem, i: number) {
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.stopPropagation();
      openMenu(e, item, i);
      return;
    }
    if (e.key === "Enter") selectItem(item);
    else if (e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      // Fokussierter Block außerhalb der Auswahl: der Bereich beginnt bei ihm.
      if (!inRange(i)) project.select(item.id);
      project.extendSelectionBy(e.key === "ArrowRight" ? 1 : -1);
      inner?.querySelector<HTMLElement>(`[data-id="${project.selectedId}"]`)?.focus();
    }
  }

  function startResize(e: PointerEvent, item: TimelineItem) {
    e.stopPropagation();
    e.preventDefault();
    resizing = true;
    suppressClick = true;
    let changed = false;
    const x0 = e.clientX;
    const beats0 = item.beats;
    const move = (ev: PointerEvent) => {
      // Verlaufsschritt erst bei der ersten echten Änderung.
      // Raster: Zählzeit-Einheit der Taktart am Akkord (x/4 Viertel, x/8 Achtel).
      const meter = project.meterAtIndex(project.items.findIndex((i) => i.id === item.id));
      if (project.resize(item.id, snapBeats(beats0 + (ev.clientX - x0) / ppb, meter), !changed)) changed = true;
    };
    const up = () => {
      resizing = false;
      setTimeout(() => (suppressClick = false), 0);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  // Rechtsklick-Menü eines Akkords --------------------------------------------------------------------------------

  let menu = $state<{ item: TimelineItem; x: number; y: number; from: HTMLElement } | null>(null);
  let menuEl = $state<HTMLDivElement>();
  /** Lage des Menüs im Fenster (nach dem ersten Zeichnen gemessen, ggf. nach oben/links verschoben). */
  let menuPos = $state<{ left: number; top: number } | null>(null);

  /** Öffnet das Menü (Rechtsklick, Kontextmenü-Taste, Shift+F10); ein Akkord außerhalb der Auswahl wird gewählt. */
  function openMenu(e: MouseEvent | KeyboardEvent, item: TimelineItem, i: number) {
    e.preventDefault();
    // Schon per Tastatur geöffnet (die Kontextmenü-Taste löst danach noch contextmenu aus).
    if (e.type === "contextmenu" && menu?.item.id === item.id) return;
    if (!inRange(i)) project.select(item.id);
    const el = e.currentTarget as HTMLElement;
    if (e instanceof MouseEvent && e.type === "contextmenu" && (e.clientX || e.clientY)) {
      menu = { item, x: e.clientX, y: e.clientY, from: el };
    } else {
      const b = el.getBoundingClientRect();
      menu = { item, x: b.left + b.width / 2, y: b.bottom, from: el };
    }
  }

  function closeMenu(refocus: boolean) {
    const from = menu?.from;
    menu = null;
    if (refocus && from?.isConnected) from.focus();
  }

  function onMenuKey(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = [...(menuEl?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
      const i = items.indexOf(e.currentTarget as HTMLElement);
      items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
    } else if (e.key === "Escape") {
      // Nicht bis zu App.svelte durchreichen (würde die Timeline-Auswahl aufheben).
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
    } else if (!menuKeyPassesThrough(e.key, { meta: e.metaKey, ctrl: e.ctrlKey })) {
      // App-Kürzel (Entf, 1–7, ⌘Z …) würden die Folge hinter dem offenen Menü ändern.
      e.stopPropagation();
    }
  }

  // Ändert sich die Folge (z. B. per Controller oder MIDI-Aufnahme), passt das Menü nicht mehr zum Akkord.
  closeOnSequenceChange(() => project.items, () => !!menu, () => closeMenu(false));
  // Fenster des gemeinsamen Bauteils sperren die Menüleiste der Desktop-App.
  countOpenPopover(() => !!menu);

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

  function runEntry(entry: TimelineMenuEntry) {
    const item = menu?.item;
    closeMenu(true);
    if (!item) return;
    if (inputState.recording || project.keyLocked) {
      showToast(t("common.notWhileRecording"), "error");
      return;
    }
    if (entry === "clearChord") {
      project.clearChord(item.id);
    } else if (entry === "remove") {
      project.removeKeyChange(item.id);
    } else if (entry === "removeMeter") {
      project.removeMeterChange(item.id);
    } else if (entry === "meterFromHere") {
      openFlag(item, "meter", false);
    } else if (entry === "transpose") {
      openTranspose();
    } else {
      openFlag(item, "key", false);
    }
  }

  // Fähnchen-Fenster und „Auswahl transponieren …“: Fenster des gemeinsamen Bauteils an der Timeline --------------

  /** Anker des offenen Fensters und Akkord, der danach den Fokus bekommt (bzw. das Fähnchen, das es öffnete). */
  let win = $state.raw<{ anchor: HTMLElement; back: HTMLElement | null; itemId: string | null } | null>(null);

  const blockEl = (id: string | null | undefined) => (id ? (inner?.querySelector<HTMLElement>(`[data-id="${id}"]`) ?? null) : null);

  /** Fähnchen des Reiters am Akkord, sonst die Stelle der Wechsel-Zeile über ihm. */
  function flagAnchor(id: string, tab: FlagTab): HTMLElement | null {
    return inner?.querySelector<HTMLElement>(`[data-flag="${tab}:${id}"]`) ?? inner?.querySelector<HTMLElement>(`[data-slot="${id}"]`) ?? null;
  }

  function lockedForChanges(): boolean {
    if (!inputState.recording && !project.keyLocked) return false;
    showToast(t("common.notWhileRecording"), "error");
    return true;
  }

  /**
   * Öffnet das Fähnchen-Fenster am Akkord (Reiter Tonart bzw. Taktart). `toggle`: ein zweiter Klick auf dasselbe
   * Fähnchen („tab“) bzw. dieselbe Stelle der Wechsel-Zeile („item“, gleich welcher Reiter) schließt. `from`:
   * angeklicktes Fähnchen (der Fokus kehrt dorthin zurück); sonst bekommt danach der Akkord den Fokus.
   */
  function openFlag(item: TimelineItem, tab: FlagTab, toggle: "tab" | "item" | false, from: HTMLElement | null = null) {
    const dlg = ui.keyDialog?.kind === "flag" && win ? ui.keyDialog : null;
    const open = !!dlg && dlg.itemId === item.id && (toggle === "item" || dlg.tab === tab);
    if (toggle && open) {
      closeWin(true);
      return;
    }
    if (lockedForChanges()) return;
    const index = project.items.findIndex((x) => x.id === item.id);
    const anchor = flagAnchor(item.id, tab);
    if (index < 0 || !anchor) return;
    // Erst ins Bild holen, dann ausrichten: sonst stünde das Fenster an der alten Stelle eines verdeckten Fähnchens.
    anchor.scrollIntoView({ block: "nearest", inline: "nearest" });
    ui.keyDialog = flagWindowFor(item.id, project.keyAtIndex(index), project.meterAtIndex(index), tab);
    win = { anchor, back: from, itemId: item.id };
  }

  /** „Auswahl transponieren …“ am ersten gewählten Akkord. */
  function openTranspose() {
    if (lockedForChanges()) return;
    const first = project.items[project.selectionRange?.from ?? -1]?.id;
    const anchor = blockEl(first);
    if (!anchor) return;
    anchor.scrollIntoView({ block: "nearest", inline: "nearest" });
    ui.keyDialog = { kind: "transpose", semis: DEFAULT_SEMIS };
    win = { anchor, back: null, itemId: first ?? null };
  }

  function closeWin(refocus: boolean) {
    const w = win;
    ui.keyDialog = null;
    win = null;
    if (!refocus || !w) return;
    const target = w.back?.isConnected ? w.back : blockEl(w.itemId);
    target?.focus();
  }

  // Ändert sich die Folge, passt das Fenster nicht mehr zum Akkord (Übernehmen schließt vorher selbst).
  closeOnSequenceChange(() => project.items, () => !!ui.keyDialog || !!win, () => closeWin(false));

  // Bass-Vorschläge: Rufzeichen am Akkord, Klick → kleines Fenster unter dem Akkord -------------------------------

  /** Rufzeichen je Akkord-Index (leer in der alten Darstellung und bei „Aus“). */
  const marks = $derived(suggestionsByIndex(project.bassSuggestions));
  let bassPop = $state<{ ref: SuggestionRef; from: HTMLElement } | null>(null);
  let bassPopEl = $state<HTMLDivElement>();
  let bassPopPos = $state<{ left: number; top: number } | null>(null);
  /** Vorschlag des offenen Fensters; null, sobald er nicht mehr gilt (Folge geändert, übernommen, abgelehnt). */
  const popSuggestion = $derived(openSuggestion(project.bassSuggestions, bassPop?.ref ?? null));

  function openBassPop(e: MouseEvent, index: number) {
    e.stopPropagation();
    const s = marks.get(index);
    if (!s) return;
    if (bassPop?.ref.index === index) {
      closeBassPop(true);
      return;
    }
    // Fokus danach zurück ans Rufzeichen (auch, wenn das Fenster aus den Abzeichen beim Darüberfahren geöffnet wurde).
    const from = inner?.querySelector<HTMLElement>(`[data-bass="${index}"]`) ?? (e.currentTarget as HTMLElement);
    hover = null;
    bassPop = { ref: { index, key: s.key }, from };
  }

  function closeBassPop(refocus: boolean) {
    const from = bassPop?.from;
    stopBassPreview();
    bassPop = null;
    if (refocus && from?.isConnected) from.focus();
  }

  // Ändert sich die Folge, passt das Fenster nicht mehr zum Akkord (wie das Rechtsklick-Menü).
  closeOnSequenceChange(() => project.items, () => !!bassPop, () => closeBassPop(false));
  countOpenPopover(() => !!bassPop);
  $effect(() => {
    if (bassPop && !popSuggestion) untrack(() => closeBassPop(false));
  });

  $effect(() => {
    if (!bassPop || !bassPopEl) {
      bassPopPos = null;
      return;
    }
    const block = inner?.querySelector<HTMLElement>(`[data-id="${project.items[bassPop.ref.index]?.id}"]`);
    const b = (block ?? bassPop.from).getBoundingClientRect();
    const r = bassPopEl.getBoundingClientRect();
    bassPopPos = placeMenu(b.left, b.bottom + 4, r.width, r.height, window.innerWidth, window.innerHeight);
  });

  // Fokus beim Einhängen auf die erste Aktion (vor dem Platzieren nur durchsichtig – `visibility: hidden` nähme keinen
  // Fokus an); Esc schließt mit Fokus-Rückgabe ans „!“ (`onBassPopKey`).
  const focusFirstAction = focusOnOpen("button");

  $effect(() => {
    if (!bassPop) return;
    const close = (ev: PointerEvent) => {
      if (!(ev.target instanceof Element) || !ev.target.closest(".bass-pop, .bass-mark")) closeBassPop(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  });

  function onBassPopKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeBassPop(true);
    } else if (!menuKeyPassesThrough(e.key, { meta: e.metaKey, ctrl: e.ctrlKey })) {
      // App-Kürzel (Entf, 1–7, ⌘Z …) würden die Folge hinter dem offenen Fenster ändern.
      e.stopPropagation();
    }
  }

  function listenBass() {
    const s = popSuggestion;
    if (!s) return;
    const before = project.bassSuggestionPreview(s.index, "before");
    const after = project.bassSuggestionPreview(s.index, "after");
    togglePlayItems(bassPreviewId(s), before && after ? beforeThenAfter(before, after) : null);
  }

  function acceptBass() {
    const s = popSuggestion;
    if (!s) return;
    const block = project.items[s.index]?.id;
    closeBassPop(false);
    project.acceptBassSuggestion(s.index);
    inner?.querySelector<HTMLElement>(`[data-id="${block}"]`)?.focus();
  }

  function rejectBass() {
    const s = popSuggestion;
    if (!s) return;
    const block = project.items[s.index]?.id;
    closeBassPop(false);
    project.rejectBassSuggestion(s.index);
    inner?.querySelector<HTMLElement>(`[data-id="${block}"]`)?.focus();
  }

  // Abzeichen schmaler Akkorde: nur ein Punkt, die Abzeichen beim Darüberfahren in einem Fenster am Akkord --------

  let hover = $state<{ index: number; el: HTMLElement } | null>(null);
  let hoverEl = $state<HTMLDivElement>();
  let hoverPos = $state<{ left: number; top: number } | null>(null);
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;

  function hoverIn(index: number) {
    clearTimeout(hoverTimer);
    const el = blockEl(project.items[index]?.id);
    if (el && hover?.index !== index) hover = { index, el };
  }

  function hoverOut() {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => (hover = null), 160);
  }

  closeOnSequenceChange(() => project.items, () => !!hover, () => (hover = null));

  $effect(() => {
    if (!hover || !hoverEl) {
      hoverPos = null;
      return;
    }
    const r = hoverEl.getBoundingClientRect();
    hoverPos = placePopover(hover.el.getBoundingClientRect(), r.width, r.height, window.innerWidth, window.innerHeight, "start");
  });

  $effect(() => () => clearTimeout(hoverTimer));

  function startLoop(e: PointerEvent) {
    // Raster: Zählzeit-Einheit des Takts unter dem Zeiger (x/4 Viertel, x/8 Achtel ab Taktanfang).
    const anchor = loopCell(ruler, beatAt(e.clientX));
    const set = (clientX: number) => {
      const cur = loopCell(ruler, beatAt(clientX));
      project.loop = { enabled: true, start: Math.min(anchor.start, cur.start), end: Math.max(anchor.end, cur.end) };
    };
    set(e.clientX);
    const move = (ev: PointerEvent) => set(ev.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }
</script>

<section class="panel timeline" bind:this={section} style:height={height ? `${height}px` : undefined} style:--block-h="{rows.block}px">
  <div class="head">
    <h2>{timelineTitle(fmt(), project.length)}<span aria-live="polite">{project.selectionCount > 1 ? ` · ${t("timeline.selected", { count: project.selectionCount })}` : ""}</span></h2>
    <!-- Notenwert für den Doppelklick in die Melodiespur (auch ohne Eingabe-Leiste) -->
    <label class="notevalue" title={t("melodyInput.lane.lengthTitle")}>
      {t("melodyInput.lane.lengthLabel")}
      <select value={noteValue} onchange={(e) => chooseNoteValue((e.currentTarget as HTMLSelectElement).value)}>
        {#each NOTE_VALUES as v (v.id)}
          <option value={v.id}>{t(`melodyInput.lengths.${v.length}`)}{v.dotted ? ` ${t("melodyInput.dotted")}` : ""}</option>
        {/each}
      </select>
    </label>
    <!-- Zoom: − / + in Stufen, „Einpassen“ als Schalter; ⌘ bzw. Strg + Mausrad über der Timeline -->
    <div class="zoom" role="group" aria-label={t("tl2c.zoom")}>
      <button class="icon-btn sm ghost" aria-label={t("tl2c.zoomOut")} title={t("tl2c.zoomOutTitle", { wheel: wheelHint })} aria-disabled={!canZoom(ppb, -1)} onclick={() => canZoom(ppb, -1) && zoomBy(-1)}><Icon name="zoom-out" size={15} /></button>
      <button class="icon-btn sm ghost" aria-label={t("tl2c.zoomIn")} title={t("tl2c.zoomInTitle", { wheel: wheelHint })} aria-disabled={!canZoom(ppb, 1)} onclick={() => canZoom(ppb, 1) && zoomBy(1)}><Icon name="zoom-in" size={15} /></button>
      <button class="icon-btn sm ghost fit" aria-pressed={fit} aria-label={t("tl2c.zoomFit")} title={t("tl2c.zoomFitTitle", { wheel: wheelHint })} onclick={toggleFit}><Icon name="fold-horizontal" size={15} /></button>
    </div>
  </div>
  <div class="scroller" bind:this={scroller} bind:clientWidth={viewW}>
    <div class="inner" bind:this={inner} style:width="{width}px">
      <!-- Wechsel-Zeile: Fähnchen am Wechselakkord; ein Klick in die leere Zeile über einem Akkord setzt dort einen
           neuen Wechsel. Per Tastatur über das Akkord-Menü (Kontextmenü-Taste, Umschalt+F10). -->
      <div class="changes" role="group" aria-label={t("tl2c.changes")}>
        {#each project.items as item, i (item.id)}
          <button
            class="slot"
            tabindex="-1"
            data-slot={item.id}
            style:left="{starts[i] * ppb}px"
            style:width="{item.beats * ppb - 3}px"
            aria-label={t("tl2c.addChange", { chord: chordLabel(item.chord) })}
            title={t("tl2c.addChange", { chord: chordLabel(item.chord) })}
            onclick={() => openFlag(item, "key", "item")}
          ><Icon name="plus" size={11} /></button>
        {/each}
        {#each flags as f (f.id)}
          {@const item = project.items[f.index]}
          <span class="flags-at" style:left="{f.at * ppb}px" style:max-width={Number.isFinite(f.room) ? `${f.room * ppb - 2}px` : undefined}>
            {#if f.key}
              <button
                class="flag"
                data-flag="key:{f.id}"
                aria-haspopup="dialog"
                aria-expanded={ui.keyDialog?.kind === "flag" && ui.keyDialog.itemId === f.id && ui.keyDialog.tab === "key"}
                aria-label={t("tl2c.keyFlag", { key: keyText(fmt(), f.key) })}
                title={`${t("keyChanges.markHint", { key: keyText(fmt(), f.key) })} – ${t("tl2c.flagHint")}`}
                onclick={(e) => openFlag(item, "key", "tab", e.currentTarget)}
              >{keyText(fmt(), f.key)}</button>
            {/if}
            {#if f.meter}
              <button
                class="flag meter"
                data-flag="meter:{f.id}"
                aria-haspopup="dialog"
                aria-expanded={ui.keyDialog?.kind === "flag" && ui.keyDialog.itemId === f.id && ui.keyDialog.tab === "meter"}
                aria-label={t("tl2c.meterFlag", { meter: meterText(fmt(), f.meter) })}
                title={`${meterMarkHint(fmt(), f.meter)} – ${t("tl2c.flagHint")}`}
                onclick={(e) => openFlag(item, "meter", "tab", e.currentTarget)}
              >{meterText(fmt(), f.meter)}</button>
            {/if}
          </span>
        {/each}
      </div>
      <div class="ruler" role="presentation" title={t("timeline.rulerHint")} onpointerdown={startLoop} ondblclick={() => project.clearLoop()}>
        {#each ruler as bar, b (b)}
          <span
            class="bar"
            class:short={bar.short}
            style:left="{bar.start * ppb}px"
            style:width="{bar.length * ppb}px"
            title={bar.short ? shortBarText(fmt(), b + 1, bar) : undefined}
          >{b + 1}</span>
          {#each bar.pulses.slice(1) as p (p)}<span class="pulse" style:left="{p * ppb}px"></span>{/each}
        {/each}
        {#if project.loop.enabled && loop.end > loop.start}
          <div class="loop" style:left="{loop.start * ppb}px" style:width="{(loop.end - loop.start) * ppb}px"></div>
        {/if}
      </div>

      <!-- Leiste der Schritt-Eingabe: direkt über der Melodiespur, bleibt beim waagrechten Scrollen stehen. -->
      <div class="step-bar"><StepEntryBar /></div>

      {#if collapsed}
        <!-- Ohne Melodie: eine Zeile; „+ Melodie“ schaltet die Schritt-Eingabe ein. -->
        <!-- Doppelklick in die Zeile setzt wie in einer Spur mit Melodie eine Note im Notenwert. -->
        <div class="lane-empty" role="presentation" style:width="{width}px" ondblclick={onEmptyLaneDouble}>
          {#if project.items.length}<button class="add-melody ghost" title={t("tl2c.addMelodyTitle")} ondblclick={(e) => e.stopPropagation()} onclick={() => setStepEntry(true)}><Icon name="plus" size={12} />{t("tl2c.addMelody")}</button>{/if}
        </div>
      {:else}
        <MelodyLane
          {ppb}
          {width}
          notes={project.melody}
          bars={ruler}
          marks={melodyMarks}
          selected={melodySel.start}
          cursor={inputState.stepOn ? inputState.stepCursor : null}
          live={inputState.melodyLive}
          punch={inputState.melodyPunch}
          {playhead}
          end={project.length}
          height={rows.lane}
        />
      {/if}

      <div
        class="track"
        role="region"
        aria-label={t("timeline.track")}
        ondragover={onDragOver}
        ondrop={onDrop}
        ondragleave={() => (dropIndex = null)}
      >
        <!-- Leerzustand mittig in der Akkordspur -->
        {#if project.items.length === 0}<p class="empty">{t("timeline.empty")}</p>{/if}
        {#each project.items as item, i (item.id)}
          {@const shown = item.chord ? displayChord(item.chord) : null}
          {@const a = shown ? analyze(shown, itemKeys[i] ?? project.key) : null}
          {@const own = project.pattern(item.patternId)}
          {@const meter = itemMeterList[i] ?? project.meter}
          {@const frictions = item.chord ? (project.melodyFrictions.byItem[i] ?? []) : []}
          {@const frictionText = frictions.length && item.chord ? melodyFrictionsText(fmt(), frictions, chordLabel(item.chord), itemKeys[i] ?? project.key) : ""}
          {@const pinned = !!item.chord?.pinned}
          {@const px = item.beats * ppb - 3}
          {@const count = (marks.has(i) ? 1 : 0) + (frictions.length ? 1 : 0) + (pinned ? 1 : 0)}
          {@const mode = badgeMode(px, count)}
          <div
            class="block {a ? categoryClass(a.category) : 'nc'} fn-{fnTone(a?.func)}"
            class:selected={item.id === project.selectedId}
            class:inrange={!!range && range.to > range.from && inRange(i)}
            data-id={item.id}
            data-badges={mode}
            style:left="{starts[i] * ppb}px"
            style:width="{px}px"
            draggable="true"
            role="button"
            tabindex="0"
            aria-pressed={inRange(i)}
            title={`${a ? analysisText(fmt(), a) : t("timeline.nc")} · ${t("meters.length", { length: lengthText(fmt(), item.beats, meter) })}`}
            ondragstart={(e) => onItemDragStart(e, item)}
            onclick={(e) => selectItem(item, e.shiftKey)}
            onkeydown={(e) => onBlockKey(e, item, i)}
            oncontextmenu={(e) => openMenu(e, item, i)}
            onpointerenter={mode === "dot" ? () => hoverIn(i) : undefined}
            onpointerleave={mode === "dot" ? hoverOut : undefined}
          >
            <span class="sym">{chordLabel(item.chord)}</span>
            <span class="rn">
              <span class="rn-text">{#if a}{a.roman}{#if a.func}<span class="sep">{" · "}</span><span class="fn fn-{a.func}">{a.func}</span>{/if}{/if}{#if own}<span class="pat" title={t("timeline.ownPattern")}>◆ {displayPatternName(fmt(), own.name)}</span>{/if}</span>
              {#if showLength(px, mode === "inline" ? count : 0)}<span class="len" aria-hidden="true">{lengthNumber(fmt(), item.beats, meter)}</span>{/if}
              {#if mode === "inline"}
                <span class="badges">
                  {#if frictions.length}<span class="badge friction" role="img" aria-label={frictionText} title={frictionText}>≈</span>{/if}
                  {#if pinned}<span class="badge pinned" role="img" aria-label={t("voicing.pinnedMark")} title={t("voicing.pinnedMark")}><Icon name="pin" size={11} /></span>{/if}
                  <!-- Platz für das Rufzeichen (eigener Knopf neben dem Block, per Tab erreichbar) -->
                  {#if marks.has(i)}<span class="badge-slot" aria-hidden="true"></span>{/if}
                </span>
              {/if}
            </span>
            {#if mode === "dot"}
              {#if !marks.has(i)}<span class="dot" aria-hidden="true"></span>{/if}
              {#if frictionText}<span class="sr-only">{frictionText}</span>{/if}
              {#if pinned}<span class="sr-only">{t("voicing.pinnedMark")}</span>{/if}
            {/if}
            {#if item.chord === null}<span class="sr-only">{t("timeline.nc")}</span>{/if}
            <div class="handle" role="presentation" onpointerdown={(e) => startResize(e, item)}></div>
          </div>
        {/each}
        {#each project.items as item, i (item.id)}
          {#if marks.has(i)}
            {@const px = item.beats * ppb - 3}
            {@const count = 1 + (item.chord && project.melodyFrictions.byItem[i]?.length ? 1 : 0) + (item.chord?.pinned ? 1 : 0)}
            {@const dot = badgeMode(px, count) === "dot"}
            <!-- Rufzeichen „!“ unten rechts am Akkord: eigener Knopf neben dem Block (per Tab erreichbar,
                 nach allen Akkorden); bei schmalen Akkorden als Punkt oben rechts. -->
            <button
              class="bass-mark"
              class:dot
              data-bass={i}
              style:left={dot ? `${starts[i] * ppb + px - 14}px` : `${starts[i] * ppb + px - BLOCK_PAD - 1 - BADGE_PX}px`}
              aria-label={t("tl2c.bassMarkAt", { chord: chordLabel(item.chord), bar: barIndexAt(project.barMap, starts[i]) + 1 })}
              title={t("tl2c.bassMarkAt", { chord: chordLabel(item.chord), bar: barIndexAt(project.barMap, starts[i]) + 1 })}
              aria-haspopup="dialog"
              aria-expanded={bassPop?.ref.index === i}
              onclick={(e) => openBassPop(e, i)}
              onpointerenter={dot ? () => hoverIn(i) : undefined}
              onpointerleave={dot ? hoverOut : undefined}
            >{dot ? "" : "!"}</button>
          {/if}
        {/each}
        {#if dropIndex !== null}
          <div class="drop" style:left="{(starts[dropIndex] ?? project.length) * ppb - 2}px"></div>
        {/if}
        {#if playhead !== null}
          <div class="playhead" style:left="{playhead * ppb}px"></div>
        {/if}
      </div>

      <VoiceLines items={project.items} {starts} {ppb} />
    </div>
  </div>
  {#if hover}
    {@const hi = hover.index}
    {@const hItem = project.items[hi]}
    {#if hItem}
      {@const hFrictions = hItem.chord ? (project.melodyFrictions.byItem[hi] ?? []) : []}
      <!-- Abzeichen eines schmalen Akkords beim Darüberfahren; per Tastatur: Rufzeichen-Knopf und Inspektor. -->
      <div
        class="badge-card floating"
        role="group"
        aria-label={t("tl2c.badges")}
        bind:this={hoverEl}
        style:left="{hoverPos?.left ?? 0}px"
        style:top="{hoverPos?.top ?? 0}px"
        style:opacity={hoverPos ? null : "0"}
        onpointerenter={() => hoverIn(hi)}
        onpointerleave={hoverOut}
      >
        {#if marks.has(hi)}
          <button class="card-row bass-mark-link" tabindex="-1" onclick={(e) => openBassPop(e, hi)}><span class="bass-mark inline" aria-hidden="true">!</span>{t("voicing.suggestion.mark")}</button>
        {/if}
        {#if hFrictions.length && hItem.chord}
          <span class="card-row"><span class="badge friction" aria-hidden="true">≈</span>{melodyFrictionsText(fmt(), hFrictions, chordLabel(hItem.chord), itemKeys[hi] ?? project.key)}</span>
        {/if}
        {#if hItem.chord?.pinned}
          <span class="card-row"><span class="badge pinned" aria-hidden="true"><Icon name="pin" size={11} /></span>{t("voicing.pinnedMark")}</span>
        {/if}
      </div>
    {/if}
  {/if}
  {#if bassPop && popSuggestion}
    {@const s = popSuggestion}
    {@const sc = project.items[s.index]?.chord}
    <div
      class="bass-pop floating" use:focusFirstAction role="dialog" tabindex="-1" aria-labelledby="bass-pop-title" bind:this={bassPopEl}
      style:left="{bassPopPos?.left ?? 0}px" style:top="{bassPopPos?.top ?? 0}px" style:opacity={bassPopPos ? null : "0"}
      onkeydown={onBassPopKey}
      oncontextmenu={(e) => e.preventDefault()}
    >
      <strong id="bass-pop-title">{t("voicing.suggestion.title")}</strong>
      {#if sc}<p>{bassSuggestionText(fmt(), s, sc)}</p>{/if}
      <div class="lines">
        <span class="k">{t("voicing.suggestion.before")}</span><span>{bassLineText(fmt(), s.before)}</span>
        <span class="k">{t("voicing.suggestion.after")}</span><span class="new">{bassLineText(fmt(), s.after)}</span>
      </div>
      <div class="pop-actions">
        <button onclick={listenBass} title={t("voicing.suggestion.listenHint")} aria-pressed={isPreviewing(bassPreviewId(s))}>
          {isPreviewing(bassPreviewId(s)) ? t("voicing.suggestion.stop") : t("voicing.suggestion.listen")}
        </button>
        <button onclick={acceptBass}>{t("voicing.suggestion.accept")}</button>
        <button onclick={rejectBass}>{t("voicing.suggestion.reject")}</button>
      </div>
    </div>
  {/if}
  {#if menu}
    <div
      class="menu" role="menu" tabindex="-1" aria-label={t("keyChanges.menu.label")} bind:this={menuEl}
      style:left="{menuPos?.left ?? menu.x}px" style:top="{menuPos?.top ?? menu.y}px"
      onfocusout={(e) => {
        if (!(e.relatedTarget instanceof Node) || !menuEl?.contains(e.relatedTarget)) closeMenu(false);
      }}
      oncontextmenu={(e) => e.preventDefault()}
    >
      {#each timelineMenuEntries(!!menu.item.key, !!menu.item.meter, !!menu.item.chord) as entry (entry)}
        <button role="menuitem" onkeydown={onMenuKey} onclick={() => runEntry(entry)}>{t(MENU_TEXT[entry])}</button>
      {/each}
    </div>
  {/if}
  <FlagWindow anchor={ui.keyDialog?.kind === "flag" ? win?.anchor : undefined} onclose={closeWin} />
  <TransposeDialog anchor={ui.keyDialog?.kind === "transpose" ? win?.anchor : undefined} onclose={closeWin} />
</section>

<style>
  .head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-3); }
  .notevalue { font-size: var(--fs-sm); color: var(--muted); display: flex; gap: 6px; align-items: center; }
  .zoom { display: flex; align-items: center; gap: 2px; align-self: center; }
  .zoom .fit[aria-pressed="true"], .zoom .fit[aria-pressed="true"]:hover:not(:disabled) { background: var(--accent-soft); border-color: var(--accent-ring); color: var(--accent-ink); }
  /* Container für die Breite der mitlaufenden Leisten (Schritt-Eingabe, „+ Melodie“) */
  .scroller { overflow-x: auto; container-type: inline-size; }
  .inner { position: relative; }
  .timeline { overflow-y: auto; }

  /* Wechsel-Zeile über dem Lineal */
  .changes { position: relative; height: 18px; margin-bottom: 2px; }
  .slot {
    position: absolute;
    top: 0;
    height: 18px;
    padding: 0 4px;
    display: flex;
    align-items: center;
    border: 1px dashed transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    opacity: 0;
    transition: opacity var(--duration);
  }
  .slot:hover:not(:disabled), .slot:focus-visible { opacity: 1; border-color: var(--border-strong); background: transparent; }
  .flags-at { position: absolute; top: 0; z-index: 1; display: flex; gap: 2px; min-width: 0; overflow: hidden; }
  /* Fähnchen: Tonart blau, Taktart orange (Bedeutungsfarben); Knopf öffnet das Fähnchen-Fenster */
  .flag {
    min-width: 0;
    height: 18px;
    font-size: var(--fs-xs);
    font-weight: 600;
    line-height: 16px;
    padding: 0 5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--key-change);
    border: none;
    border-left: 2px solid var(--key-change);
    background: color-mix(in srgb, var(--key-change) 10%, transparent);
    border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  }
  /* Hover 12 % (Kontrast ≥ 4,5), dazu ein Rand in der eigenen Farbe */
  .flag:hover:not(:disabled), .flag[aria-expanded="true"] { background: color-mix(in srgb, var(--key-change) 12%, transparent); color: var(--key-change); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--key-change) 45%, transparent); }
  .flag.meter { color: var(--meter-change); border-left-color: var(--meter-change); background: color-mix(in srgb, var(--meter-change) 10%, transparent); }
  .flag.meter:hover:not(:disabled), .flag.meter[aria-expanded="true"] { background: color-mix(in srgb, var(--meter-change) 12%, transparent); color: var(--meter-change); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--meter-change) 45%, transparent); }

  .ruler {
    position: relative;
    height: 22px;
    border-bottom: 1px solid var(--border);
    cursor: crosshair;
    user-select: none;
  }
  .bar {
    position: absolute;
    top: 0;
    bottom: 0;
    box-sizing: border-box;
    padding: 3px 0 0 4px;
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    font-variant-numeric: tabular-nums;
    color: var(--muted);
    border-left: 1px solid var(--border-strong);
    overflow: hidden;
    white-space: nowrap;
  }
  /* Verkürzter Takt vor einem Taktartwechsel: dezent schraffiert (Hinweis im title). */
  .bar.short {
    background: repeating-linear-gradient(135deg, color-mix(in srgb, var(--meter-change) 16%, transparent) 0 3px, transparent 3px 7px);
  }
  .pulse { position: absolute; bottom: 0; height: 5px; border-left: 1px solid var(--border); pointer-events: none; }
  .loop { position: absolute; bottom: 0; height: 5px; background: var(--accent); border-radius: 3px; opacity: 0.85; }

  /* Mitlaufende Leisten: bleiben beim waagrechten Scrollen links stehen, höchstens so breit wie der sichtbare Teil. */
  .step-bar { position: sticky; left: 0; max-width: 100cqw; }
  .step-bar:empty { display: none; }
  .lane-empty {
    margin-top: 4px;
    height: 24px;
    display: flex;
    align-items: center;
    border: 1px dashed var(--border);
    border-radius: var(--radius-sm);
    box-sizing: border-box;
  }
  .add-melody { position: sticky; left: 4px; display: inline-flex; align-items: center; gap: 4px; height: 20px; padding: 0 8px; font-size: var(--fs-sm); }

  .track { position: relative; height: calc(var(--block-h, 52px) + 6px); margin-top: 6px; }
  .block {
    position: absolute;
    top: 0;
    height: var(--block-h, 52px);
    box-sizing: border-box;
    border: 1px solid;
    border-radius: var(--radius);
    /* oben Platz für den Funktionsstreifen (und den Punkt schmaler Akkorde) */
    padding: 9px 8px 5px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
    cursor: grab;
    user-select: none;
    transition: box-shadow var(--duration), outline-color var(--duration);
  }
  /* Funktionsstreifen oben: T grün, S bernstein, D rot, ohne Funktion grau */
  .block::before { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 4px; background: var(--fn-none); pointer-events: none; }
  .block.fn-t::before { background: var(--fn-t); }
  .block.fn-s::before { background: var(--fn-s); }
  .block.fn-d::before { background: var(--fn-d); }
  .block.selected { outline: 2px solid var(--accent); outline-offset: 1px; }
  /* N.C.: leerer Platz, schraffiert, ohne Funktionsstreifen */
  .block.nc {
    border-style: dashed;
    border-color: var(--border-strong);
    background: repeating-linear-gradient(135deg, color-mix(in srgb, var(--muted) 10%, transparent) 0 4px, transparent 4px 9px), var(--panel-2);
    color: var(--muted);
  }
  .block.nc::before { display: none; }
  .block.inrange { box-shadow: inset 0 -3px 0 var(--accent); }
  /* Akkordsymbol in der Serifenschrift; nie überdeckt: eigene Zeile, an der Inhaltskante abgeschnitten */
  .sym { font-family: var(--font-chord); font-size: var(--fs-lg); font-weight: 600; line-height: 1.2; white-space: nowrap; overflow: hidden; }
  .rn { font-size: var(--fs-xs); white-space: nowrap; display: flex; align-items: center; gap: var(--sp-1); min-height: 15px; }
  .rn-text { overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 1; opacity: 0.9; }
  .sep { opacity: 0.7; }
  .fn { font-weight: 700; }
  .len { flex: none; opacity: 0.8; font-variant-numeric: tabular-nums; }
  .pat { opacity: 0.9; margin-left: 4px; }
  /* Abzeichen unten rechts: Reibung, festgenagelt, Platz für das Rufzeichen */
  .badges { flex: none; display: inline-flex; align-items: center; gap: 3px; }
  .badge, .badge-slot { width: 15px; height: 15px; display: inline-flex; align-items: center; justify-content: center; flex: none; }
  .badge.friction { color: var(--friction); font-family: var(--font-ui); font-weight: 700; font-size: var(--fs-md); cursor: help; }
  .badge.pinned { opacity: 0.9; }
  /* Schmaler Akkord: Punkt oben rechts im Streifen-Bereich (überdeckt das Symbol nicht) */
  .dot { position: absolute; top: 3px; right: 4px; width: 6px; height: 6px; border-radius: 50%; background: currentColor; box-shadow: 0 0 0 1px var(--panel); }
  .handle { position: absolute; right: 0; top: 0; bottom: 0; width: 8px; cursor: ew-resize; }
  .drop { position: absolute; top: -4px; bottom: -4px; width: 3px; background: var(--accent); border-radius: 2px; }
  .playhead { position: absolute; top: -30px; bottom: -4px; width: 2px; background: var(--playhead); pointer-events: none; box-shadow: 0 0 6px var(--shadow); }
  .empty {
    position: absolute; inset: 0; margin: 0; display: flex; align-items: center; justify-content: center;
    color: var(--muted); font-size: var(--fs-md); border: 1px dashed var(--border); border-radius: var(--radius);
    pointer-events: none;
  }
  /* Rechtsklick-Menü: Aussehen global über [role="menu"] (app.css) */
  .menu { position: fixed; z-index: 5; display: flex; flex-direction: column; }
  /* Rufzeichen eines Bass-Vorschlags: unten rechts am Block (Warnfarbe aus den Themes). */
  .bass-mark {
    position: absolute;
    top: calc(var(--block-h, 52px) - 21px);
    z-index: 2;
    width: 15px;
    height: 15px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--warn);
    color: var(--panel);
    font-size: var(--fs-xs);
    font-weight: 700;
    line-height: 15px;
    text-align: center;
  }
  .bass-mark:hover:not(:disabled) { background: var(--warn); filter: brightness(1.08); }
  /* Fokus: Lücke in Panel-Farbe am Warnkreis und Ring in Textfarbe – beide ≥ 3 : 1 gegen ihre Umgebung (der
     Akzent-Ring hob sich vom Warnkreis kaum ab). */
  .bass-mark:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--panel), 0 0 0 4px var(--text); }
  /* Als Punkt (schmaler Akkord): kleiner Kreis oben rechts, Trefferfläche etwas größer */
  .bass-mark.dot { top: 0; width: 13px; height: 12px; border-radius: 0; background: transparent; }
  .bass-mark.dot::after { content: ""; position: absolute; top: 3px; right: 4px; width: 7px; height: 7px; border-radius: 50%; background: var(--warn); box-shadow: 0 0 0 1px var(--panel); }
  .bass-mark.dot:hover:not(:disabled) { background: transparent; }
  .bass-mark.dot:focus-visible { border-radius: 50%; }
  .bass-mark.inline { position: static; display: inline-block; flex: none; }
  /* Abzeichen eines schmalen Akkords beim Darüberfahren */
  .badge-card {
    position: fixed;
    z-index: 6;
    max-width: min(320px, calc(100vw - 16px));
    padding: var(--sp-2);
    display: flex;
    flex-direction: column;
    gap: var(--sp-1);
    font-size: var(--fs-sm);
  }
  .card-row { display: flex; align-items: center; gap: var(--sp-2); text-align: left; }
  button.card-row { padding: 2px 4px; border-color: transparent; background: transparent; color: var(--text); }
  .bass-pop {
    position: fixed;
    z-index: 5;
    width: min(320px, calc(100vw - 16px));
    /* Fläche, Rand, Radius und Schatten: gemeinsame Klasse .floating (app.css) */
    padding: var(--sp-3);
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    font-size: var(--fs-md);
  }
  .bass-pop:focus { outline: none; }
  .bass-pop p { margin: 0; color: var(--muted); font-size: var(--fs-sm); }
  .lines { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; font-family: var(--font-chord); }
  .lines .k { color: var(--muted); font-family: var(--font-ui); font-size: var(--fs-sm); }
  .lines .new { font-weight: 600; }
  .pop-actions { display: flex; gap: 6px; flex-wrap: wrap; }
</style>
