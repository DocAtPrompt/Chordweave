<script lang="ts">
  // Fähnchen-Fenster („Tonart ab hier …“ und „Taktart ab hier …“): am Fähnchen bzw. an der Stelle der Wechsel-Zeile
  // über dem Akkord. Reiter Tonart (Grundton, Skala, neu deuten · transponieren) und Taktart (Taktart, Gruppierung),
  // Hinweise aus `keyDialogs`/`meterDialogs`, „Entfernen“ bei einem Wechsel am Akkord. Übernehmen setzt geänderte
  // Tonart und Taktart zusammen (ein Verlaufsschritt).
  import { tick } from "svelte";
  import { dynKey } from "../i18n/fmt";
  import { keyText } from "../i18n/format/key";
  import { lengthText, meterBaseText, meterText } from "../i18n/format/meter";
  import { fmt, t } from "../i18n/locale.svelte";
  import { METERS, groupingsFor } from "../meter";
  import { project } from "../store/project.svelte";
  import { barIndexAt, startBeats } from "../store/progression";
  import { SCALES, SCALE_GROUPS, normalizeKey, slotSymbol } from "../theory";
  import { keyChangeHint, sectionShift, signedSemis } from "./keyDialogs";
  import { TONICS, tonicLabel } from "./keys";
  import { groupsValue, meterBaseValue, meterChangeHint, parseMeterValue, withGroups } from "./meterDialogs";
  import { withCurrent } from "./options";
  import Icon from "./Icon.svelte";
  import Popover from "./Popover.svelte";
  import { flagChanges, type FlagTab, type FlagWindowState } from "./timelineMarks";
  import { showToast } from "./toast.svelte";
  import { ui } from "./uiState.svelte";

  interface Props {
    /** Fähnchen bzw. Stelle der Wechsel-Zeile, an der das Fenster steht. */
    anchor: HTMLElement | undefined;
    /** Schließen (refocus: Fokus zurück an die Stelle, von der das Fenster geöffnet wurde). */
    onclose: (refocus: boolean) => void;
  }
  let { anchor, onclose }: Props = $props();

  const dlg = $derived(ui.keyDialog?.kind === "flag" ? ui.keyDialog : null);
  const index = $derived(dlg ? project.items.findIndex((i) => i.id === dlg.itemId) : -1);
  const item = $derived(index >= 0 ? project.items[index] : null);
  const bar = $derived(index >= 0 ? barIndexAt(project.barMap, startBeats(project.items)[index]) + 1 : 1);
  const title = $derived(dlg?.tab === "meter" ? t("meters.dialog.title") : t("keyChanges.keyDialog.title"));

  // Tonart: bisher geltende am Akkord, Wahl, Hinweis.
  const currentKey = $derived(project.keyAtIndex(index));
  const chosenKey = $derived(dlg ? normalizeKey({ tonic: dlg.tonic, scale: dlg.scale }) : currentKey);
  const keyHint = $derived(keyChangeHint(currentKey, chosenKey, dlg?.mode ?? "reinterpret"));
  const shift = $derived(sectionShift(currentKey, chosenKey));
  const tonics = $derived(withCurrent(TONICS, dlg?.tonic));

  // Taktart: bisher geltende am Akkord, Wahl, Gruppierungen, Hinweis.
  const currentMeter = $derived(project.meterAtIndex(index));
  const chosenMeter = $derived(dlg ? dlg.meter : currentMeter);
  const groupings = $derived(groupingsFor(chosenMeter));
  const meterHint = $derived(index >= 0 ? meterChangeHint(project.items, project.meter, index, chosenMeter) : null);

  /** Wechsel am Akkord, den „Entfernen“ löscht (nur auf dem gewählten Reiter). */
  const hasChange = $derived(!!item && (dlg?.tab === "meter" ? !!item.meter : !!item.key));

  let form = $state<HTMLFormElement>();
  // Fokus beim Öffnen auf die erste Auswahl – nach dem Fokus des Bauteils aufs erste Element.
  let focusedFor: string | null = null;
  $effect(() => {
    const id = dlg ? `${dlg.itemId}` : null;
    if (!id || !form || focusedFor === id) {
      if (!id) focusedFor = null;
      return;
    }
    focusedFor = id;
    void tick().then(() => form?.querySelector<HTMLElement>("select")?.focus());
  });

  function setTab(tab: FlagTab) {
    if (dlg) dlg.tab = tab;
  }

  function setMeter(value: string) {
    const meter = parseMeterValue(value);
    if (dlg && meter) dlg.meter = meter;
  }

  function setGroups(value: string) {
    if (dlg) dlg.meter = withGroups(dlg.meter, value);
  }

  function locked(): boolean {
    if (!project.keyLocked) return false;
    showToast(t("common.notWhileRecording"), "error");
    return true;
  }

  function apply(e: SubmitEvent) {
    e.preventDefault();
    if (!dlg || !item || locked()) return;
    // beide Reiter: geänderte Tonart und Taktart zusammen in einem Verlaufsschritt
    project.setChangesAt(item.id, flagChanges($state.snapshot(dlg) as FlagWindowState, currentKey, currentMeter));
    onclose(true);
  }

  function remove() {
    if (!dlg || !item || locked()) return;
    if (dlg.tab === "meter") project.removeMeterChange(item.id);
    else project.removeKeyChange(item.id);
    onclose(true);
  }
</script>

<Popover open={!!dlg && !!anchor} {anchor} {onclose} label={title} align="start">
  {#if dlg}
    <form class="flagwin" bind:this={form} onsubmit={apply}>
      <div class="top">
        <div class="pills" role="group" aria-label={t("tl2c.window.kind")}>
          <button type="button" class="pill" aria-pressed={dlg.tab === "key"} onclick={() => setTab("key")}>{t("keyChanges.keyDialog.title")}</button>
          <button type="button" class="pill" aria-pressed={dlg.tab === "meter"} onclick={() => setTab("meter")}>{t("meters.dialog.title")}</button>
        </div>
        <button type="button" class="icon-btn sm ghost" onclick={() => onclose(true)} aria-label={t("common.close")} title={t("common.close")}><Icon name="x" size={14} /></button>
      </div>
      {#if dlg.tab === "key"}
        {#if item}
          <p class="at">{t("keyChanges.keyDialog.at", { chord: slotSymbol(item.chord), bar, key: keyText(fmt(), currentKey) })}</p>
        {/if}
        <div class="row">
          <label>{t("keyChanges.keyDialog.tonic")}
            <select value={dlg.tonic} onchange={(e) => (dlg.tonic = e.currentTarget.value)}>
              {#each tonics as tonic (tonic)}<option value={tonic}>{tonicLabel(tonic)}</option>{/each}
            </select>
          </label>
          <label>{t("keyChanges.keyDialog.scale")}
            <select value={dlg.scale} onchange={(e) => (dlg.scale = e.currentTarget.value)}>
              {#each SCALE_GROUPS as g (g)}
                <optgroup label={t(dynKey(`scaleGroups.${g}`))}>
                  {#each SCALES.filter((s) => s.group === g) as s (s.id)}<option value={s.id}>{t(dynKey(`scales.${s.id}`))}</option>{/each}
                </optgroup>
              {/each}
            </select>
          </label>
        </div>
        <div class="row mode">
          <span class="k" id="flagwin-mode">{t("keyChanges.keyDialog.mode")}</span>
          <div class="pills" role="group" aria-labelledby="flagwin-mode">
            <button type="button" class="pill" aria-pressed={dlg.mode === "reinterpret"} onclick={() => (dlg.mode = "reinterpret")}>{t("keyChanges.keyDialog.reinterpret")}</button>
            <button type="button" class="pill" aria-pressed={dlg.mode === "transpose"} onclick={() => (dlg.mode = "transpose")}>{t("keyChanges.keyDialog.transpose")}</button>
          </div>
        </div>
        <p class="hint" aria-live="polite">
          {#if keyHint === "unchanged"}
            {t("keyChanges.keyDialog.unchanged")}
          {:else if keyHint === "transpose"}
            {t("keyChanges.keyDialog.transposeHint", { count: Math.abs(shift), signed: signedSemis(shift) })}
          {:else if keyHint === "respell"}
            {t("keyChanges.keyDialog.respellHint", { key: keyText(fmt(), chosenKey) })}
          {:else}
            {t("keyChanges.keyDialog.reinterpretHint")}
          {/if}
        </p>
      {:else}
        {#if item}
          <p class="at">{t("meters.dialog.at", { chord: slotSymbol(item.chord), bar, meter: meterText(fmt(), currentMeter) })}</p>
        {/if}
        <div class="row">
          <label>{t("meters.header")}
            <select value={meterBaseValue(chosenMeter)} onchange={(e) => setMeter(e.currentTarget.value)}>
              {#each METERS as m (meterBaseValue(m))}<option value={meterBaseValue(m)}>{meterBaseText(fmt(), m)}</option>{/each}
            </select>
          </label>
          {#if groupings.length > 1}
            <label>{t("meters.dialog.grouping")}
              <select value={groupsValue(chosenMeter)} onchange={(e) => setGroups(e.currentTarget.value)}>
                {#each groupings as g (g.join("+"))}<option value={g.join("+")}>{g.join("+")}</option>{/each}
              </select>
            </label>
          {/if}
        </div>
        <p class="hint" aria-live="polite">
          {#if meterHint?.kind === "unchanged"}
            {t("meters.dialog.unchanged")}
          {:else if meterHint?.kind === "start"}
            {t("meters.dialog.start")}
          {:else if meterHint?.kind === "merge"}
            {t("meters.dialog.merge")}
          {:else if meterHint?.kind === "shortens"}
            {t("meters.dialog.shortens", { length: lengthText(fmt(), meterHint.shortBeats, meterHint.before) })}
          {:else if meterHint}
            {t("meters.dialog.newSection", { meter: meterText(fmt(), chosenMeter) })}
          {/if}
        </p>
      {/if}
      <div class="actions">
        {#if hasChange}
          <button type="button" class="ghost remove" onclick={remove} title={dlg.tab === "meter" ? t("meters.menu.removeMeter") : t("keyChanges.menu.remove")}>{t("tl2c.window.remove")}</button>
        {/if}
        <button type="submit" class="primary" disabled={!item}>{t("common.apply")}</button>
      </div>
    </form>
  {/if}
</Popover>

<style>
  .flagwin { display: flex; flex-direction: column; gap: var(--sp-2); width: min(360px, calc(100vw - 32px)); padding: var(--sp-1); }
  .top { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
  .at { margin: 0; font-size: var(--fs-sm); color: var(--muted); }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-3); }
  label { display: flex; gap: 6px; align-items: center; font-size: var(--fs-md); }
  .k { font-size: var(--fs-sm); color: var(--muted); }
  .hint { margin: 0; font-size: var(--fs-sm); color: var(--muted); min-height: 2.6em; }
  .actions { display: flex; justify-content: flex-end; gap: var(--sp-2); }
  .remove { margin-right: auto; }
</style>
