<script lang="ts">
  import MelodyPanel from "./MelodyPanel.svelte";
  import ModulatePanel from "./ModulatePanel.svelte";
  import ReharmPanel from "./ReharmPanel.svelte";
  import Suggestions from "./Suggestions.svelte";
  import type { SideTab } from "./layout";

  // Inhalt eines Seitenleisten-Reiters (in „breit“ in der Seitenleiste, sonst im Reiterbereich der Werkbank).
  let { tab }: { tab: SideTab } = $props();
</script>

{#if tab === "suggest"}
  <Suggestions />
{:else if tab === "reharm"}
  <ReharmPanel />
{:else if tab === "melody"}
  <MelodyPanel />
{:else}
  <ModulatePanel />
{/if}
