import { untrack } from "svelte";
import { ui } from "./uiState.svelte";

/**
 * Zählt ein offenes Popover in `ui.popovers` (sperrt die Menüleiste der Desktop-App wie Dialoge): +1 beim Öffnen, −1
 * beim Schließen bzw. beim Zerstören der Komponente. In einer Komponente bzw. einem `$effect.root` aufrufen.
 */
export function countOpenPopover(isOpen: () => boolean): void {
  $effect(() => {
    if (!isOpen()) return;
    untrack(() => ui.popovers++);
    return () => untrack(() => ui.popovers--);
  });
}
