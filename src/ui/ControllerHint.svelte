<script lang="ts">
  import { padNumber } from "../input/controller";
  import { t } from "../i18n/locale.svelte";
  import { cancelChordPick, cancelControllerLearn, controllerState } from "../inputService.svelte";
  import { ui } from "./uiState.svelte";

  /**
   * Lern- und Pick-Hinweise des Controllers als Leiste über der Timeline: „Auf Pad legen …“ (Lernen ohne offenen
   * Controller-Dialog) bzw. „Akkord wählen“ mit „Abbrechen“; bleibt sichtbar, während man in Timeline oder Palette
   * klickt. Esc bricht ab (App.svelte).
   */
  const assigning = $derived(!ui.controllerOpen && controllerState.learning?.kind === "assign");
  const picking = $derived(controllerState.picking);
</script>

{#if assigning || picking}
  <div class="controller-hint" role="status">
    <span class="text">
      {#if assigning}{t("input.assignHint")}{:else if picking}{t("input.pickHint", { pad: padNumber(picking.bank, picking.index) })}{/if}
    </span>
    <button onclick={() => (assigning ? cancelControllerLearn() : cancelChordPick())}>{t("common.cancel")}</button>
  </div>
{/if}

<style>
  .controller-hint {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-1) var(--sp-3);
    background: var(--accent-soft);
    border: 1px solid var(--accent-ring);
    border-radius: var(--radius);
  }
  .text { flex: 1; font-size: var(--fs-md); color: var(--accent-ink); }
</style>
