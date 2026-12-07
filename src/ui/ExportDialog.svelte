<script lang="ts">
  import type { BitDepth } from "../export/wavEncode";
  import { setMidiDragData } from "../export/dragToDaw";
  import { isDesktop } from "../platform/detect";
  import { WavExportError } from "../export/wavDuration";
  import { progressionText } from "../export/text";
  import { keyChangeMark } from "../i18n/format/keyChange";
  import { wavErrorText } from "../i18n/format/validation";
  import { fmt, t } from "../i18n/locale.svelte";
  import {
    downloadMidi, downloadText, downloadWav, exportItems, exportKey, exportMeter, exportState, inputLock, midiExport, recordingBusy,
    type ExportRange,
  } from "../services.svelte";
  import { project } from "../store/project.svelte";
  import { openLeadsheet } from "./leadsheetPrint";
  import { showToast } from "./toast.svelte";
  import { hasMelody } from "../notation/melodyLayout";
  import {
    LEADSHEET_GRIPS, TEXT_EXPORT_FORMATS, leadsheetNotation, leadsheetNotations,
    type LeadsheetGrips, type LeadsheetNotation, type TextExportFormat,
  } from "./uiSettings";
  import { setLeadsheetSettings, setTextExportSettings, uiSettings } from "./uiSettings.svelte";
  import { ui } from "./uiState.svelte";
  import Icon from "./Icon.svelte";

  const MAX_REPEATS = 8;
  const MAX_TAIL = 8;

  let range = $state<ExportRange>("all");
  let midiMode = $state<"pattern" | "block">("pattern");
  let repeats = $state(1);
  let tail = $state(2);
  let bitDepth = $state<BitDepth>(24);
  const rendering = $derived(exportState.rendering);

  const recording = $derived(inputLock.recording);

  const empty = $derived(project.items.length === 0);

  /** Text-Export: Vorschau live aus Bereich, Format und ASCII-Schalter. */
  const textItems = $derived(exportItems(range));
  /** Keine Akkorde im Bereich (ChordPro hätte trotzdem Kopfzeilen): Kopieren/Speichern gesperrt. */
  const textEmpty = $derived(textItems.length === 0);
  // Takte ab dem Bereichsanfang in der dort geltenden Taktart; Taktartwechsel stehen an den Akkorden.
  const text = $derived(
    progressionText(textItems, exportKey(range), exportMeter(range), uiSettings.textExport.format, {
      ascii: uiSettings.textExport.ascii,
      chordpro: { title: project.name.trim(), tempo: project.bpm },
      keyChange: (key) => keyChangeMark(fmt(), key),
    }),
  );
  let textArea = $state<HTMLTextAreaElement>();
  /** Leadsheet-Art: „mit Melodie“ wählbar und Vorgabe, sobald der Bereich eine Melodie enthält. */
  const rangeMelody = $derived(hasMelody(textItems));
  const notation = $derived(leadsheetNotation(uiSettings.leadsheet, rangeMelody));
  function setNotation(n: LeadsheetNotation) {
    setLeadsheetSettings(rangeMelody ? { melodyNotation: n } : { notation: n });
  }
  const textRows = $derived(Math.min(8, Math.max(2, text.split("\n").length)));

  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      showToast(t("export.text.copied"));
    } catch {
      // Zwischenablage nicht verfügbar bzw. verweigert: Text markieren, Nutzer kopiert selbst.
      textArea?.focus();
      textArea?.select();
      showToast(isMac ? t("export.text.copyHintMac") : t("export.text.copyHint"));
    }
  }

  let preparing = $state(false);

  async function printLeadsheet() {
    if (preparing || rendering || recordingBusy()) return;
    preparing = true;
    try {
      await openLeadsheet(range);
    } catch (err) {
      console.error("Leadsheet fehlgeschlagen", err);
      showToast(t("export.leadsheet.failed"), "error");
    } finally {
      preparing = false;
    }
  }

  // Beim Öffnen den Fokus in den Dialog legen: erstes Bedienelement des Inhalts, sonst den Dialog selbst.
  let dialog = $state<HTMLDivElement>();
  $effect(() => {
    if (!dialog) return;
    const first = dialog.querySelector<HTMLElement>("fieldset input, fieldset select, fieldset button");
    (first ?? dialog).focus();
  });

  function close() {
    if (rendering) return;
    ui.exportOpen = false;
  }

  function dragStart(e: DragEvent) {
    if (desktop) return;
    const { bytes, fileName } = midiExport(midiMode, range);
    setMidiDragData(e, bytes, fileName);
  }

  /** Desktop-App: natives Ziehen (echte Datei) statt „DownloadURL“. */
  const desktop = isDesktop();
  async function dragDesktop(e: PointerEvent) {
    if (!desktop || e.button !== 0) return;
    e.preventDefault();
    const { bytes, fileName } = midiExport(midiMode, range);
    try {
      const { dragFile } = await import("../platform/desktop/drag");
      await dragFile(fileName, bytes);
    } catch (err) {
      console.error(err);
      showToast(t("transport.dragFailed"), "error");
    }
  }

  async function renderWav() {
    try {
      await downloadWav({ range, repeats, tailSeconds: tail, bitDepth });
    } catch (err) {
      console.error(err);
      showToast(err instanceof WavExportError ? wavErrorText(fmt(), err) : t("export.failed"), "error");
    }
  }
</script>

{#if ui.exportOpen}
  <div class="backdrop" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && close()}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="export-title" tabindex="-1" bind:this={dialog}>
      <div class="title">
        <h2 id="export-title">{t("export.title")}</h2>
        <button class="icon-btn ghost" onclick={close} aria-label={t("common.close")} title={t("common.close")} disabled={rendering}><Icon name="x" size={17} /></button>
      </div>

      {#if empty}
        <p class="hint">{t("export.emptyHint")}</p>
      {:else}
        <fieldset>
          <legend>{t("export.range")}</legend>
          <label><input type="radio" bind:group={range} value="all" /> {t("export.rangeAll")}</label>
          <label><input type="radio" bind:group={range} value="loop" /> {t("export.rangeLoop")}</label>
        </fieldset>

        <fieldset>
          <legend>MIDI</legend>
          <label><input type="radio" bind:group={midiMode} value="pattern" /> {t("export.withPattern")}</label>
          <label><input type="radio" bind:group={midiMode} value="block" /> {t("export.blockChords")}</label>
          <div class="row">
            <button onclick={() => downloadMidi(midiMode, range)}>{t("export.downloadMidi")}</button>
            <span class="drag" draggable={!desktop} role="button" tabindex="-1" ondragstart={dragStart} onpointerdown={dragDesktop} title={desktop ? t("export.dragTitleDesktop") : t("export.dragTitle")}>
              <Icon name="grip-vertical" size={14} /> {t("export.dragToDaw")}
            </span>
          </div>
        </fieldset>

        <fieldset>
          <legend>WAV</legend>
          <label>
            {t("export.repeats")}
            <select bind:value={repeats}>
              {#each Array.from({ length: MAX_REPEATS }, (_, i) => i + 1) as r (r)}<option value={r}>{r}</option>{/each}
            </select>
          </label>
          <label>{t("export.tail")} <input type="number" min="0" max={MAX_TAIL} step="0.5" bind:value={tail} /> {t("units.secondsUnit")}</label>
          <label>
            {t("export.bitDepth")}
            <select bind:value={bitDepth}>
              <option value={16}>{t("export.bits", { bits: 16 })}</option>
              <option value={24}>{t("export.bits", { bits: 24 })}</option>
            </select>
          </label>
          <div class="row">
            <button onclick={renderWav} aria-busy={rendering} disabled={rendering}>{rendering ? t("export.rendering") : t("export.render")}</button>
            <span class="hint">{t("export.wavInfo", { rate: fmt().num(44.1, 1) })}</span>
          </div>
        </fieldset>

        <fieldset>
          <legend>{t("export.leadsheet.legend")}</legend>
          <label>
            {t("export.leadsheet.notation")}
            <select value={notation} onchange={(e) => setNotation(e.currentTarget.value as LeadsheetNotation)}>
              {#each leadsheetNotations(rangeMelody) as n (n)}<option value={n} selected={n === notation}>{t(`export.leadsheet.notations.${n}`)}</option>{/each}
            </select>
          </label>
          <label>
            <input
              type="checkbox" checked={uiSettings.leadsheet.analysis}
              onchange={(e) => setLeadsheetSettings({ analysis: e.currentTarget.checked })}
            />
            {t("export.leadsheet.analysis")}
          </label>
          <label>
            {t("export.leadsheet.grips")}
            <select
              value={uiSettings.leadsheet.grips}
              onchange={(e) => setLeadsheetSettings({ grips: e.currentTarget.value as LeadsheetGrips })}
            >
              {#each LEADSHEET_GRIPS as g (g)}<option value={g}>{t(`export.leadsheet.gripsOptions.${g}`)}</option>{/each}
            </select>
          </label>
          <div class="row">
            <button onclick={printLeadsheet} aria-busy={preparing} disabled={preparing || rendering || recording}>
              {preparing ? t("export.leadsheet.preparing") : t("export.leadsheet.print")}
            </button>
          </div>
        </fieldset>

        <fieldset>
          <legend>{t("export.text.legend")}</legend>
          <label>
            {t("export.text.format")}
            <select
              value={uiSettings.textExport.format}
              onchange={(e) => setTextExportSettings({ format: e.currentTarget.value as TextExportFormat })}
            >
              {#each TEXT_EXPORT_FORMATS as f (f)}<option value={f}>{t(`export.text.formats.${f}`)}</option>{/each}
            </select>
          </label>
          <label>
            <input
              type="checkbox" checked={uiSettings.textExport.ascii}
              onchange={(e) => setTextExportSettings({ ascii: e.currentTarget.checked })}
            />
            {t("export.text.ascii")}
          </label>
          <textarea
            class="text-preview" readonly wrap="off" spellcheck="false" rows={textRows} value={text}
            aria-label={t("export.text.preview")} bind:this={textArea}
          ></textarea>
          <div class="row">
            <button onclick={copyText} disabled={textEmpty}>{t("export.text.copy")}</button>
            <button onclick={() => downloadText(text)} disabled={textEmpty}>{t("export.text.save")}</button>
            {#if textEmpty}<span class="hint">{t("export.nothing")}</span>{/if}
          </div>
        </fieldset>
      {/if}
    </div>
  </div>
{/if}

<style>
  /* Rahmen, Titel und Fußzeile: gemeinsame Dialog-Stile in app.css */
  .dialog { width: min(540px, calc(100vw - 32px)); }
  fieldset { display: flex; flex-wrap: wrap; gap: var(--sp-2) var(--sp-4); }
  label { display: flex; gap: 6px; align-items: center; font-size: var(--fs-md); }
  input[type="number"] { width: 4em; }
  .row { flex-basis: 100%; display: flex; gap: var(--sp-3); align-items: center; }
  .drag { display: inline-flex; align-items: center; gap: 6px; cursor: grab; color: var(--muted); font-size: var(--fs-md); border: 1px dashed var(--border-strong); border-radius: var(--radius); padding: 4px 10px; }
  .drag:hover { color: var(--text); }
  .hint { color: var(--muted); font-size: var(--fs-sm); margin: 0; }
  .text-preview {
    flex-basis: 100%; min-width: 0; resize: vertical; font: var(--fs-sm) / 1.45 var(--font-mono);
    background: var(--field); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius-sm);
    padding: 6px 8px; white-space: pre; overflow: auto;
  }
</style>
