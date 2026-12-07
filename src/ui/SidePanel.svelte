<script lang="ts">
  import { t } from "../i18n/locale.svelte";
  import SideContent from "./SideContent.svelte";
  import { SIDE_TABS, tabKeyTarget, type SideTab } from "./layout";
  import { ui } from "./uiState.svelte";

  // Seitenleiste in „breit“. Die Reiter-Regel bei neuer Auswahl liegt in der Werkbank, damit sie auch in
  // „mittel“/„schmal“ gilt.
  let tablist = $state<HTMLDivElement>();

  function select(tab: SideTab) {
    ui.sideTab = tab;
  }

  function onTabKey(e: KeyboardEvent) {
    const next = tabKeyTarget(SIDE_TABS, ui.sideTab, e.key);
    if (!next) return;
    e.preventDefault();
    select(next);
    tablist?.querySelector<HTMLElement>(`#side-tab-${next}`)?.focus();
  }
</script>

<section class="panel side">
  <div class="tabbar" role="tablist" aria-label={t("side.tabsLabel")} tabindex="-1" bind:this={tablist} onkeydown={onTabKey}>
    {#each SIDE_TABS as tab (tab)}
      <button
        id="side-tab-{tab}"
        class="tab"
        role="tab"
        aria-selected={ui.sideTab === tab}
        aria-controls="side-panel"
        tabindex={ui.sideTab === tab ? 0 : -1}
        title={t(`side.tabs.${tab}`)}
        aria-label={t(`side.tabs.${tab}`)}
        onclick={() => select(tab)}
      >{t(`layout.tabs.${tab}`)}</button>
    {/each}
  </div>
  <div id="side-panel" role="tabpanel" tabindex="0" aria-labelledby="side-tab-{ui.sideTab}">
    <SideContent tab={ui.sideTab} />
  </div>
</section>

<style>
  .tabbar { margin-bottom: var(--sp-3); }
</style>
