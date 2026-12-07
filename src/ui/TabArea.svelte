<script lang="ts">
  import { t } from "../i18n/locale.svelte";
  import Inspector from "./Inspector.svelte";
  import Palette from "./Palette.svelte";
  import SideContent from "./SideContent.svelte";
  import { tabKeyTarget, type AreaTab } from "./layout";

  /**
   * Reiterbereich der Werkbank in „mittel“/„schmal“: Inspektor, die Reiter der Seitenleiste und in „schmal“ die
   * Palette. Mit nur einem Reiter ohne Reiterleiste.
   */
  let { tabs, selected, onselect }: { tabs: readonly AreaTab[]; selected: AreaTab; onselect: (tab: AreaTab) => void } = $props();

  let tablist = $state<HTMLDivElement>();

  /** Voller Name als Tooltip (die Reiter tragen Kurzformen wie „Reharm.“), wie in der Seitenleiste. */
  const fullName = (tab: AreaTab) =>
    tab === "palette" ? t("view.palette") : tab === "inspector" ? t("layout.tabs.inspector") : t(`side.tabs.${tab}`);

  function onTabKey(e: KeyboardEvent) {
    const next = tabKeyTarget(tabs, selected, e.key);
    if (!next) return;
    e.preventDefault();
    onselect(next);
    tablist?.querySelector<HTMLElement>(`#area-tab-${next}`)?.focus();
  }
</script>

{#snippet content(tab: AreaTab)}
  {#if tab === "palette"}
    <Palette />
  {:else if tab === "inspector"}
    <Inspector />
  {:else}
    <section class="panel"><SideContent {tab} /></section>
  {/if}
{/snippet}

{#if tabs.length > 1}
  <div class="area">
    <div class="tabbar" role="tablist" aria-label={t("layout.areaTabs")} tabindex="-1" bind:this={tablist} onkeydown={onTabKey}>
      {#each tabs as tab (tab)}
        <button
          id="area-tab-{tab}"
          class="tab"
          role="tab"
          aria-selected={selected === tab}
          aria-controls="area-panel"
          tabindex={selected === tab ? 0 : -1}
          title={fullName(tab)}
          aria-label={fullName(tab)}
          onclick={() => onselect(tab)}
        >{t(`layout.tabs.${tab}`)}</button>
      {/each}
    </div>
    <div id="area-panel" role="tabpanel" tabindex="0" aria-labelledby="area-tab-{selected}">
      {@render content(selected)}
    </div>
  </div>
{:else if tabs.length === 1}
  {@render content(tabs[0])}
{/if}

<style>
  .area { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
  .tabbar { display: flex; gap: var(--sp-1); }
</style>
