<script lang="ts">
  import { t } from "../i18n/locale.svelte";
  import { isMacPlatform } from "../platform/detect";
  import Icon from "./Icon.svelte";
  import Popover from "./Popover.svelte";
  import { setViewVisible, uiSettings } from "./uiSettings.svelte";
  import { VIEW_AREAS, viewShortcut } from "./view";

  // Ansicht: Symbol in der Kopfleiste, Popover mit den Schaltern der Bereiche.
  const mac = isMacPlatform();
  let open = $state(false);
  let button = $state<HTMLButtonElement>();

  const shortcut = (n: number) => (mac ? t("view.shortcutMac", { n }) : t("view.shortcutOther", { n }));
</script>

<button
  class="icon-btn"
  bind:this={button}
  aria-label={t("view.title")}
  title={`${t("view.title")} – ${t("view.hint")}`}
  aria-haspopup="dialog"
  aria-expanded={open}
  onclick={() => (open = !open)}
><Icon name="panels-top-left" /></button>

<Popover
  {open}
  anchor={button}
  label={t("view.title")}
  onclose={(refocus) => {
    open = false;
    if (refocus) button?.focus();
  }}
  passKey={(e) => viewShortcut(e, mac) !== null}
>
  <div class="view">
    <strong class="title">{t("view.title")}</strong>
    {#each VIEW_AREAS as area, i (area)}
      <label class="row">
        <input type="checkbox" checked={uiSettings.view[area]} onchange={(e) => setViewVisible(area, e.currentTarget.checked)} />
        <span class="name">{t(`view.${area}`)}</span>
        <kbd>{shortcut(i + 1)}</kbd>
      </label>
    {/each}
  </div>
</Popover>

<style>
  .view { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 220px; }
  .title { font-size: var(--fs-sm); color: var(--muted); font-weight: 600; padding: 0 var(--sp-1) var(--sp-1); }
  .row {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    padding: var(--sp-1);
    border-radius: var(--radius-sm);
    font-size: var(--fs-md);
    color: var(--text);
    cursor: pointer;
  }
  .row:hover { background: var(--hover); }
  .name { flex: 1; }
  kbd { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--muted); }
</style>
