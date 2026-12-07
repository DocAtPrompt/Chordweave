import { untrack } from "svelte";
import { sideTabAfterSelection, type WidthTier } from "./layout";
import { setAreaGroup, setSideTabSetting, uiSettings } from "./uiSettings.svelte";
import { ui } from "./uiState.svelte";

/**
 * Effekte der Werkbank (aus `Workbench.svelte` gezogen, damit sie im Projekt „client“ laufen). Innerhalb einer
 * Komponente bzw. eines `$effect.root` aufrufen.
 *
 * - Reiter-Regel: ein neu gewählter Bereich (≥ 2 Elemente) wechselt von jedem anderen Seitenleisten-Reiter auf
 *   „Reharmonisieren“, nicht von „Melodie“. Der Reiterbereich bleibt dabei, wo er ist (Inspektor bzw. Palette).
 * - Der Reiter der Seitenleiste wird in den Geräte-Einstellungen gemerkt.
 * - Ein gezielt geöffneter Seitenleisten-Reiter (`revealSideTab`, z. B. „Modulieren nach …“) zeigt in „mittel“/„schmal“
 *   den Reiterbereich der Seitenleiste.
 *
 * `selectionCount`: Anzahl gewählter Elemente (Store), `tier`: aktuelle Breitenstufe.
 */
export function watchWorkbench(selectionCount: () => number, tier: () => WidthTier): void {
  let wasRange = false;
  $effect(() => {
    const isRange = selectionCount() >= 2;
    untrack(() => {
      const next = sideTabAfterSelection(wasRange, isRange, ui.sideTab);
      if (next !== ui.sideTab) ui.sideTab = next;
    });
    wasRange = isRange;
  });

  $effect(() => {
    setSideTabSetting(ui.sideTab);
  });

  let reveal = ui.sideReveal;
  $effect(() => {
    const n = ui.sideReveal;
    if (n === reveal) return;
    reveal = n;
    untrack(() => {
      const now = tier();
      if (now !== "wide" && uiSettings.view.side) setAreaGroup(now, "side");
    });
  });
}
