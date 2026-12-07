<script lang="ts">
  // „Auswahl transponieren …“: ± Halbtöne für die Auswahl bzw. den gewählten Bereich. Ein kleines Fenster des
  // gemeinsamen Bauteils am ersten gewählten Akkord.
  import { tick } from "svelte";
  import { keyText } from "../i18n/format/key";
  import { fmt, t } from "../i18n/locale.svelte";
  import { project } from "../store/project.svelte";
  import { transposeKey } from "../theory";
  import { MAX_SEMIS, MIN_SEMIS, clampSemitones, signedSemis } from "./keyDialogs";
  import { showToast } from "./toast.svelte";
  import { ui } from "./uiState.svelte";
  import Icon from "./Icon.svelte";
  import Popover from "./Popover.svelte";

  interface Props {
    /** Erster gewählter Akkord der Timeline. */
    anchor: HTMLElement | undefined;
    /** Schließen (refocus: Fokus zurück an den Akkord). */
    onclose: (refocus: boolean) => void;
  }
  let { anchor, onclose }: Props = $props();

  const dlg = $derived(ui.keyDialog?.kind === "transpose" ? ui.keyDialog : null);
  const count = $derived(project.selectionCount);
  const range = $derived(project.selectionRange);
  /** Tonart des neuen Abschnitts: die am ersten gewählten Akkord geltende, transponiert. */
  const target = $derived(range && dlg && dlg.semis !== 0 ? transposeKey(project.chordKeys[range.from], dlg.semis) : null);

  let form = $state<HTMLFormElement>();
  // Beim Öffnen die Zahl markieren (nach dem Fokus des Bauteils aufs erste Element).
  let wasOpen = false;
  $effect(() => {
    const open = !!dlg && !!form;
    if (open && !wasOpen) void tick().then(() => form?.querySelector<HTMLInputElement>("input")?.select());
    wasOpen = open;
  });

  function set(n: number) {
    if (dlg) dlg.semis = clampSemitones(n);
  }

  function apply(e: SubmitEvent) {
    e.preventDefault();
    if (!dlg || !count) return;
    if (project.keyLocked) {
      showToast(t("common.notWhileRecording"), "error");
      return;
    }
    if (dlg.semis !== 0) project.transposeSelection(dlg.semis);
    onclose(true);
  }
</script>

<Popover open={!!dlg && !!anchor} {anchor} {onclose} label={t("keyChanges.transposeDialog.title")} align="start">
  {#if dlg}
    <form class="transpose" bind:this={form} onsubmit={apply}>
      <div class="title">
        <strong>{t("keyChanges.transposeDialog.title")}</strong>
        <button type="button" class="icon-btn sm ghost" onclick={() => onclose(true)} aria-label={t("common.close")} title={t("common.close")}><Icon name="x" size={14} /></button>
      </div>
      <p class="what">{t("keyChanges.transposeDialog.what", { count })}</p>
      <div class="row">
        <label for="transpose-semis">{t("keyChanges.transposeDialog.semitones")}</label>
        <button type="button" class="icon-btn sm" onclick={() => set(dlg.semis - 1)} aria-disabled={dlg.semis <= MIN_SEMIS} aria-label={t("keyChanges.transposeDialog.down")} title={t("keyChanges.transposeDialog.down")}><Icon name="minus" size={14} /></button>
        <input
          id="transpose-semis" class="no-spin" type="number" min={MIN_SEMIS} max={MAX_SEMIS} step="1" value={dlg.semis}
          onchange={(e) => {
            set(e.currentTarget.valueAsNumber);
            e.currentTarget.value = String(dlg.semis);
          }}
        />
        <button type="button" class="icon-btn sm" onclick={() => set(dlg.semis + 1)} aria-disabled={dlg.semis >= MAX_SEMIS} aria-label={t("keyChanges.transposeDialog.up")} title={t("keyChanges.transposeDialog.up")}><Icon name="plus" size={14} /></button>
        <output for="transpose-semis">{signedSemis(dlg.semis)}</output>
      </div>
      {#if target}
        <p class="what" aria-live="polite">{t("keyChanges.transposeDialog.section", { key: keyText(fmt(), target) })}</p>
      {/if}
      <div class="actions">
        <button type="submit" class="primary" disabled={!count}>{t("common.apply")}</button>
      </div>
    </form>
  {/if}
</Popover>

<style>
  /* Fläche, Rand, Schatten: gemeinsames Fenster-Bauteil (Popover, .floating) */
  .transpose { display: flex; flex-direction: column; gap: var(--sp-2); width: min(320px, calc(100vw - 32px)); padding: var(--sp-1); }
  .title { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
  .title strong { font-size: var(--fs-md); }
  .actions { display: flex; justify-content: flex-end; }
  .what { margin: 0; font-size: var(--fs-sm); color: var(--muted); }
  .row { display: flex; align-items: center; gap: 6px; font-size: var(--fs-md); }
  .row label { margin-right: 6px; }
  input { width: 56px; font-variant-numeric: tabular-nums; }
  output { min-width: 2.5em; color: var(--muted); font-variant-numeric: tabular-nums; }
</style>
