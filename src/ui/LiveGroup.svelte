<script lang="ts">
  import { detectionText } from "../i18n/format/detect";
  import { fitText } from "../i18n/format/fit";
  import { fmt, t } from "../i18n/locale.svelte";
  import type { InversionChoice } from "../input/keys";
  import { inputState, setPattern, take } from "../inputService.svelte";
  import { exportState } from "../services.svelte";
  import { detectionLabel } from "../theory";
  import BarMenu from "./BarMenu.svelte";
  import DetectionMenu from "./DetectionMenu.svelte";

  /**
   * Live-Gruppe der Transportzeile: erkannter Akkord mit Ampel (Klick → Details), „Übernehmen“, Bass fürs Live-Spiel
   * (auto · Q · W · E), Pattern-Schalter. Nur sichtbar, solange die Live-Eingabe aktiv ist (MIDI-In verbunden bzw.
   * Tastatur-Spiel benutzt, nicht ausgeblendet – `inputState.visible`).
   */
  const INVERSIONS: { value: InversionChoice; id: "auto" | "root" | "first" | "second"; key: string }[] = [
    { value: "auto", id: "auto", key: "" },
    { value: 0, id: "root", key: "Q" },
    { value: 1, id: "first", key: "W" },
    { value: 2, id: "second", key: "E" },
  ];

  const detection = $derived(inputState.detection);
  const fit = $derived(inputState.fit);
  const recording = $derived(inputState.recording);
  const symbol = $derived(
    detection?.label ? detectionText(fmt(), detection.label) : inputState.lastChord ? detectionLabel(inputState.lastChord) : null,
  );
  const current = $derived(!!detection?.label);
  const label = $derived(
    [symbol ? t("bar2c.detected", { chord: symbol }) : t("bar2c.detectedNone"), fit ? fitText(fmt(), fit.reason) : ""]
      .filter(Boolean).join(" · "),
  );
</script>

<div class="live" role="group" aria-label={t("bar2c.live")}>
  <BarMenu {label} title={`${label} – ${t("bar2c.detectedDetails")}`} align="end" class="detect">
    {#snippet face()}
      <span class="fit-dot {fit?.fit ?? 'none'}" aria-hidden="true"></span>
      <span class="sym" class:last={!current}>{symbol ?? "–"}</span>
    {/snippet}
    {#snippet children()}<DetectionMenu />{/snippet}
  </BarMenu>
  {#if inputState.hint}<span class="hint warn" role="status">{inputState.hint}</span>{/if}
  <button onclick={take} disabled={recording || exportState.rendering} title={t("input.takeTitle")}>{t("input.take")}</button>
  <div class="pills" role="group" aria-label={t("bar2c.bassLabel")}>
    {#each INVERSIONS as v (v.value)}
      <button
        class="pill" class:on={inputState.inversion === v.value} aria-pressed={inputState.inversion === v.value}
        aria-label={t(`bar2c.bassAria.${v.id}`)}
        title={v.key ? t("input.inversionKeyTitle", { key: v.key }) : t("input.autoInversionTitle")}
        onclick={() => (inputState.inversion = v.value)}
      >{v.key || t("bar2c.bassAuto")}</button>
    {/each}
  </div>
  <button
    class="pill" class:on={inputState.pattern} aria-pressed={inputState.pattern}
    onclick={() => setPattern(!inputState.pattern)} title={t("input.patternTitle")}
  >{t("input.pattern")}</button>
</div>

<style>
  /* Bezug des schwebenden Hinweises; nichts bricht in der Gruppe um */
  .live { position: relative; display: flex; align-items: center; gap: var(--sp-1); flex-wrap: nowrap; min-width: 0; }
  .live > :global(*) { flex: none; }
  /* Reicht die Zeile nicht, gibt das Symbol des erkannten Akkords nach (Name im aria-label) */
  .live > :global(.detect) { flex: 0 1 auto; min-width: 0; overflow: hidden; }
  .sym {
    font-family: var(--font-chord); font-size: var(--fs-lg); font-weight: 600; min-width: 2.5em; text-align: left; white-space: nowrap;
    overflow: hidden; text-overflow: ellipsis;
  }
  .sym.last { color: var(--muted); }
  /* Hinweis (z. B. „Clock: folgen – …“) schwebt unter der Gruppe, ohne die Zeile zu verändern */
  .hint {
    position: absolute;
    inset-block-start: calc(100% + var(--sp-1));
    inset-inline-end: 0;
    z-index: 5;
    pointer-events: none;
    max-width: 28em;
    padding: 3px var(--sp-2);
    font-size: var(--fs-sm);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    background: var(--panel);
    border: 1px solid var(--warn);
    border-radius: var(--radius-sm);
    box-shadow: 0 10px 30px var(--shadow);
  }
  .warn { color: var(--warn); }
</style>
