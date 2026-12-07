<script lang="ts">
  import { t } from "../i18n/locale.svelte";
  import { inputState } from "../inputService.svelte";
  import { newProject, openProject, saveProject } from "../services.svelte";

  // Datei ▾ (nur im Browser – in der Desktop-App ist die Menüleiste zuständig).
  let { close }: { close: () => void } = $props();
  const recording = $derived(inputState.recording);

  function run(action: () => unknown) {
    close();
    void action();
  }
</script>

<div class="menu-col">
  <button class="menu-row" onclick={() => run(newProject)} disabled={recording}>{t("header.new")}</button>
  <button class="menu-row" onclick={() => run(() => openProject())} disabled={recording}>{t("header.open")}</button>
  <button class="menu-row" onclick={() => run(() => saveProject())}>
    <span>{t("header.save")}</span><kbd>{t("header.saveShortcut")}</kbd>
  </button>
  <button class="menu-row" onclick={() => run(() => saveProject(true))}>
    <span>{t("header.saveAs")}</span><kbd>{t("header.saveAsShortcut")}</kbd>
  </button>
</div>
