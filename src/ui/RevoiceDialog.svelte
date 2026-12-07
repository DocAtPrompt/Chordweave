<script lang="ts">
  // „Neu führen“ mit Vergleich: Kennzahlen bisher/neu, Anhören, Festgenagelte mitführen, Übernehmen (ein
  // Verlaufsschritt). Bereich: Auswahl ab zwei Akkorden, sonst die ganze Folge (`project.revoicePlan`).
  import { movementText, violationsText } from "../i18n/format/voicing";
  import { fmt, t } from "../i18n/locale.svelte";
  import { isPreviewing, togglePlayItems } from "../services.svelte";
  import { project } from "../store/project.svelte";
  import { showToast } from "./toast.svelte";
  import { revoiceShown, ui } from "./uiState.svelte";
  import { closeRevoice, stopRevoicePreview } from "./voiceActions";
  import { REVOICE_PREVIEW, metricRows } from "./voiceDialogs";
  import Icon from "./Icon.svelte";

  let includePinned = $state(false);
  // Beim Öffnen: Häkchen aus (Standard)
  $effect(() => {
    if (ui.revoiceOpen) includePinned = false;
  });

  const plan = $derived(revoiceShown() ? project.revoicePlan(includePinned) : null);
  // Ohne Plan (Folge leer, Stil „Aus“ – z. B. per Controller-Aktion) schließt der Dialog.
  $effect(() => {
    if (ui.revoiceOpen && !revoiceShown()) closeRevoice();
  });
  const rows = $derived(plan ? metricRows(plan.metrics) : []);
  const whole = $derived(!!plan && plan.from === 0 && plan.to === project.items.length - 1);

  /**
   * Fokus beim Öffnen auf „▶ Bisher“ (Enter übernimmt nicht versehentlich), nur einmal: nicht bei jeder Neuberechnung
   * des Plans (Häkchen „Festgenagelte …“).
   */
  function focusOnOpen(node: HTMLElement) {
    node.querySelector<HTMLElement>("button.listen")?.focus();
  }

  function listen(which: "before" | "after") {
    if (!plan) return;
    togglePlayItems(REVOICE_PREVIEW[which], project.revoicePreview(plan, which));
  }

  function setIncludePinned(on: boolean) {
    // Die Vorschau gehört zum alten Plan.
    stopRevoicePreview();
    includePinned = on;
  }

  function apply() {
    if (!plan) return;
    stopRevoicePreview();
    if (!project.applyRevoice(plan)) showToast(t("voicing.revoice.stale"), "error");
    closeRevoice();
  }

  function cell(id: string, n: number): string {
    return id === "movement" ? movementText(fmt(), n) : String(n);
  }
</script>

{#if ui.revoiceOpen && plan}
  <div class="backdrop" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && closeRevoice()}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="revoice-title" tabindex="-1" use:focusOnOpen>
      <div class="title">
        <h2 id="revoice-title">{t("voicing.revoice.title", { style: t(`header.voiceLeadingStyles.${plan.style}`) })}</h2>
        <button type="button" class="icon-btn ghost" onclick={closeRevoice} aria-label={t("common.close")} title={t("common.close")}><Icon name="x" size={17} /></button>
      </div>
      <p class="scope">
        {t(whole ? "voicing.revoice.scopeAll" : "voicing.revoice.scopeSelection", { count: plan.total, pinned: plan.pinned })}
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col"><span class="sr">{t("voicing.revoice.metric")}</span></th>
            <th scope="col">{t("voicing.revoice.before")}</th>
            <th scope="col">{t("voicing.revoice.after")}</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as r (r.id)}
            <tr>
              <th scope="row">{t(`voicing.revoice.${r.id}`)}</th>
              <td>{cell(r.id, r.before)}</td>
              <td class={r.trend} title={t(`voicing.revoice.${r.trend}`)}>
                {cell(r.id, r.after)}{#if r.trend !== "same"}<span aria-hidden="true">{r.trend === "better" ? " ↓" : " ↑"}</span><span class="sr"> ({t(`voicing.revoice.${r.trend}`)})</span>{/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if plan.metrics.before.violations.length || plan.metrics.after.violations.length}
        <p class="detail">
          {#if plan.metrics.before.violations.length}<span>{t("voicing.revoice.before")}: {violationsText(fmt(), plan.metrics.before.violations)}</span>{/if}
          {#if plan.metrics.after.violations.length}<span>{t("voicing.revoice.after")}: {violationsText(fmt(), plan.metrics.after.violations)}</span>{/if}
        </p>
      {/if}
      <div class="listen-row">
        <button type="button" class="listen" onclick={() => listen("before")} aria-label={t("voicing.revoice.listenBeforeLabel")} aria-pressed={isPreviewing(REVOICE_PREVIEW.before)}>
          <Icon name={isPreviewing(REVOICE_PREVIEW.before) ? "square" : "play"} size={12} fill="currentColor" />
          {isPreviewing(REVOICE_PREVIEW.before) ? t("voicing.revoice.stop") : t("voicing.revoice.listenBefore")}
        </button>
        <button type="button" class="listen" onclick={() => listen("after")} aria-label={t("voicing.revoice.listenAfterLabel")} aria-pressed={isPreviewing(REVOICE_PREVIEW.after)}>
          <Icon name={isPreviewing(REVOICE_PREVIEW.after) ? "square" : "play"} size={12} fill="currentColor" />
          {isPreviewing(REVOICE_PREVIEW.after) ? t("voicing.revoice.stop") : t("voicing.revoice.listenAfter")}
        </button>
      </div>
      <label class="pinned">
        <input type="checkbox" checked={includePinned} onchange={(e) => setIncludePinned(e.currentTarget.checked)} />
        {t("voicing.revoice.includePinned")}
      </label>
      {#if !plan.changed}<p class="hint" aria-live="polite">{t("voicing.revoice.unchanged")}</p>{/if}
      <div class="actions">
        <button type="button" onclick={closeRevoice}>{t("common.cancel")}</button>
        <button type="button" class="primary" onclick={apply} disabled={!plan.changed}>{t("common.apply")}</button>
      </div>
    </div>
  </div>
{/if}

<style>
  /* Rahmen, Titel und Fußzeile: gemeinsame Dialog-Stile in app.css */
  .dialog { width: min(460px, calc(100vw - 32px)); }
  .scope { margin: 0; font-size: var(--fs-sm); color: var(--muted); }
  table { border-collapse: collapse; font-size: var(--fs-md); width: 100%; }
  th, td { padding: 4px 6px; border-bottom: 1px solid var(--border); text-align: right; font-variant-numeric: tabular-nums; }
  th[scope="row"], thead th:first-child { text-align: left; font-weight: normal; color: var(--muted); }
  thead th { font-size: var(--fs-sm); color: var(--muted); font-weight: 600; }
  td.better { color: var(--ok); }
  td.worse { color: var(--danger-soft); }
  .detail { margin: 0; font-size: var(--fs-sm); color: var(--muted); display: flex; flex-direction: column; gap: 2px; }
  .listen-row { display: flex; gap: var(--sp-2); }
  .listen :global(.icon) { color: var(--accent); }
  .pinned { display: flex; gap: 6px; align-items: center; font-size: var(--fs-md); }
  .hint { margin: 0; font-size: var(--fs-sm); color: var(--muted); }
</style>
