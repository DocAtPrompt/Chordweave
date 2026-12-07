<script lang="ts">
  import { t } from "../i18n/locale.svelte";
  import type { Chord, Key } from "../theory";
  import GripView from "./GripView.svelte";
  import StaffView from "./StaffView.svelte";
  import { INSPECTOR_VIEWS } from "./uiSettings";
  import { setInspectorView, uiSettings } from "./uiSettings.svelte";

  interface Props {
    chord: Chord;
    notes: number[];
    tonality: Key;
  }
  let { chord, notes, tonality }: Props = $props();
</script>

<div class="display">
  <div class="switch pills" role="group" aria-label={t("display.label")}>
    {#each INSPECTOR_VIEWS as v (v)}
      <button class="pill" class:on={uiSettings.inspectorView === v} aria-pressed={uiSettings.inspectorView === v} onclick={() => setInspectorView(v)}>
        {t(`display.views.${v}`)}
      </button>
    {/each}
  </div>
  {#if uiSettings.inspectorView === "staff"}
    <StaffView {chord} {notes} {tonality} />
  {:else}
    <GripView {chord} instrument={uiSettings.inspectorView} />
  {/if}
</div>

<style>
  /* Kompakt und zentriert – auch wenn sie im schmalen Inspektor unter der Klaviatur steht. */
  .display { display: flex; flex-direction: column; align-items: stretch; gap: 8px; min-width: 0; width: 100%; max-width: 220px; justify-self: center; margin-inline: auto; }
  .switch { align-self: center; justify-content: center; }
</style>
