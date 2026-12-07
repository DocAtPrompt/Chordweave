<script lang="ts">
  import type { Snippet } from "svelte";
  import Popover from "./Popover.svelte";

  /**
   * Knopf mit Popover für Kopfleiste und Transportzeile (Muster `ViewMenu.svelte`): der Knopf trägt `aria-label`,
   * `title`, `aria-haspopup` und `aria-expanded`; der Inhalt bekommt `close` (Aktion ausgeführt → Fokus zurück zum
   * Knopf).
   */
  interface Props {
    /** Zugänglicher Name des Knopfs und des Fensters. */
    label: string;
    title?: string;
    disabled?: boolean;
    align?: "start" | "end";
    /** Zusätzliche Klassen des Knopfs (z. B. `icon-btn`, `field`). */
    class?: string;
    face: Snippet;
    children: Snippet<[close: () => void]>;
  }

  let { label, title, disabled = false, align = "start", class: cls = "", face, children }: Props = $props();

  let open = $state(false);
  let button = $state<HTMLButtonElement>();

  function close(refocus = true) {
    open = false;
    if (refocus) button?.focus();
  }

  // Wird der Knopf gesperrt (Aufnahme beginnt), schließt ein offenes Fenster.
  $effect(() => {
    if (disabled && open) open = false;
  });
</script>

<button
  class="bar-menu {cls}"
  bind:this={button}
  aria-label={label}
  title={title ?? label}
  aria-haspopup="dialog"
  aria-expanded={open}
  {disabled}
  onclick={() => (open = !open)}
>{@render face()}</button>

<Popover {open} anchor={button} {label} {align} onclose={(refocus) => close(refocus)}>
  {@render children(() => close(true))}
</Popover>
