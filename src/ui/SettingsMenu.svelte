<script lang="ts">
  import { t } from "../i18n/locale.svelte";
  import type { Locale } from "../i18n/types";
  import type { ThemeSetting } from "./uiSettings";
  import { setLocaleSetting, setThemeSetting, uiSettings } from "./uiSettings.svelte";
  import { ui } from "./uiState.svelte";

  // ⚙ Einstellungen: Sprache und Theme (Geräte-Einstellungen). Inspektor-Darstellung und Linkshänder bleiben im
  // Inspektor bzw. am Griffbild. Darunter „Über Chordweave …“ (schließt das Popover).
  let { close = () => {} }: { close?: () => void } = $props();

  function openAbout() {
    close();
    ui.aboutOpen = true;
  }
  const LOCALES: Locale[] = ["de", "en"];
  const THEMES: ThemeSetting[] = ["auto", "light", "dark"];
</script>

<div class="menu-col settings-menu">
  <strong class="menu-title">{t("bar2c.settings")}</strong>
  <span class="menu-label" id="settings-language">{t("settings.language")}</span>
  <div class="pills" role="group" aria-labelledby="settings-language">
    {#each LOCALES as l (l)}
      <button class="pill" class:on={uiSettings.locale === l} aria-pressed={uiSettings.locale === l} lang={l} onclick={() => setLocaleSetting(l)}>
        {t(`settings.languageNames.${l}`)}
      </button>
    {/each}
  </div>
  <span class="menu-label" id="settings-theme">{t("settings.theme")}</span>
  <div class="pills" role="group" aria-labelledby="settings-theme">
    {#each THEMES as th (th)}
      <button class="pill" class:on={uiSettings.theme === th} aria-pressed={uiSettings.theme === th} onclick={() => setThemeSetting(th)}>
        {t(`settings.themes.${th}`)}
      </button>
    {/each}
  </div>
  <div class="more">
    <button class="menu-row" onclick={openAbout}>{t("about.open")}</button>
  </div>
</div>

<style>
  .settings-menu { width: 240px; }
  .more { display: flex; flex-direction: column; padding-top: var(--sp-2); border-top: 1px solid var(--border); }
</style>
