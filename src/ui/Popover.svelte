<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import { placePopover, popoverKeyAction } from "./popover";
  import { countOpenPopover } from "./popoverCount.svelte";
  import { anyDialogOpen } from "./uiState.svelte";

  /**
   * Gemeinsames Fenster-Bauteil: an einem Anker ausgerichtet, bleibt im Fenster, Esc schließt (Fokus zurück zum Anker),
   * Klick daneben schließt, Fokus beim Öffnen hinein; App-Kürzel fängt es ab (Tab, Enter, Leertaste und ⌘/Strg+S gehen
   * durch). Es zählt in `ui.popovers` (Menüleiste der Desktop-App gesperrt), nicht in `anyDialogOpen` – sonst wäre die
   * App samt Popover inert.
   */
  interface Props {
    open: boolean;
    /** Element, an dem das Popover ausgerichtet wird und das beim Schließen den Fokus zurückbekommt. */
    anchor: HTMLElement | undefined;
    /** Schließen (refocus: Fokus zurück zum Anker – bei Esc bzw. einer Aktion, nicht bei Klick daneben). */
    onclose: (refocus: boolean) => void;
    label: string;
    role?: "dialog" | "menu";
    align?: "start" | "end";
    /** Tasten, die trotz Popover an die App gehen (z. B. die Ansichts-Kürzel). */
    passKey?: (e: KeyboardEvent) => boolean;
    children: Snippet;
  }

  let { open, anchor, onclose, label, role = "dialog", align = "end", passKey, children }: Props = $props();

  let el = $state<HTMLDivElement>();
  let pos = $state<{ left: number; top: number } | null>(null);

  // Offen zählen (sperrt die Menüleiste der Desktop-App wie Dialoge).
  countOpenPopover(() => open);

  // Geht ein Dialog auf (z. B. die Umstellungs-Rückfrage beim Öffnen per Finder), schließt das Popover – es läge sonst
  // unbedienbar über der Abdunkelung.
  $effect(() => {
    if (open && anyDialogOpen()) untrack(() => onclose(false));
  });

  function place() {
    if (!el || !anchor) return;
    const r = el.getBoundingClientRect();
    pos = placePopover(anchor.getBoundingClientRect(), r.width, r.height, window.innerWidth, window.innerHeight, align);
  }

  $effect(() => {
    if (!open || !el) {
      pos = null;
      return;
    }
    untrack(place);
    const onResize = () => place();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  });

  // Fokus hinein: erstes Bedienelement, sonst das Fenster selbst (vor dem Messen nur durchsichtig, nicht
  // `visibility: hidden` – sonst nähme es keinen Fokus an).
  $effect(() => {
    if (!open || !el) return;
    const first = el.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex='-1'])");
    (first ?? el).focus();
  });

  // Klick daneben schließt (der Anker schaltet selbst um).
  $effect(() => {
    if (!open) return;
    const down = (ev: PointerEvent) => {
      const target = ev.target instanceof Node ? ev.target : null;
      if (target && (el?.contains(target) || anchor?.contains(target))) return;
      onclose(false);
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  });

  function onKey(e: KeyboardEvent) {
    // Esc schließt (nicht bis zu App.svelte durchgereicht); App-Kürzel (Entf, 1–7, ⌘Z …) würden die Folge hinter dem
    // offenen Fenster ändern (`popoverKeyAction`).
    const act = popoverKeyAction(e, passKey);
    if (act.prevent) e.preventDefault();
    if (act.stop) e.stopPropagation();
    if (act.close) onclose(act.refocus);
  }

  function onFocusOut(e: FocusEvent) {
    // Tab bzw. Fokus nach draußen schließt; ohne Ziel (Klick auf Nicht-Fokussierbares, Safari) nicht.
    if (e.relatedTarget instanceof Node && !el?.contains(e.relatedTarget) && !anchor?.contains(e.relatedTarget)) onclose(false);
  }
</script>

{#if open}
  <div
    class="popover floating"
    {role}
    tabindex="-1"
    aria-label={label}
    bind:this={el}
    style:left="{pos?.left ?? 0}px"
    style:top="{pos?.top ?? 0}px"
    style:opacity={pos ? null : "0"}
    onkeydown={onKey}
    onfocusout={onFocusOut}
    oncontextmenu={(e) => e.preventDefault()}
  >
    {@render children()}
  </div>
{/if}

<style>
  .popover {
    position: fixed;
    z-index: 20;
    min-width: 180px;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 16px);
    overflow: auto;
    /* Fläche, Rand, Radius und Schatten: gemeinsame Klasse .floating (app.css) */
    padding: var(--sp-2);
    animation: pop-in var(--duration) ease-out;
  }
  .popover:focus { outline: none; }
  @keyframes pop-in {
    from { opacity: 0; transform: translateY(-4px); }
    to { opacity: 1; transform: none; }
  }
</style>
