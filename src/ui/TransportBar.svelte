<script lang="ts">
  import { clockState, clockText } from "../clockService.svelte";
  import { inputState, setStepEntry, toggleRecordOf } from "../inputService.svelte";
  import {
    exportState, player, setChordsMuted, setMelodyMuted, stopPlayback, templatePreview, togglePlay, transportState,
  } from "../services.svelte";
  import { MAX_BPM, MIN_BPM, project } from "../store/project.svelte";
  import { fmt, t } from "../i18n/locale.svelte";
  import { displayPosition } from "../transport/pause";
  import { transportPosition } from "./transportPosition.svelte";
  import { isDesktop } from "../platform/detect";
  import { midiExport } from "../services.svelte";
  import { showToast } from "./toast.svelte";
  import BarMenu from "./BarMenu.svelte";
  import Icon from "./Icon.svelte";
  import LiveGroup from "./LiveGroup.svelte";
  import RecordSettings from "./RecordSettings.svelte";
  import type { RecordKind } from "./uiSettings";
  import { RECORD_KINDS } from "./uiSettings";
  import { setRecordKind, uiSettings } from "./uiSettings.svelte";

  /**
   * Transportzeile mit Eingabe: ▶/❚❚ · ■ · Loop · ● Aufnahme mit Umschalter Akkorde | Melodie · Aufnahme-Einstellungen
   * · ✎ Schritt · BPM · Position · Live-Gruppe · Akkorde M · Melodie M · ⠿ MIDI (nur Desktop).
   */
  /** Ziehgriff „⠿ MIDI“ nur in der Desktop-App (natives Ziehen; im Browser unzuverlässig). */
  const desktop = isDesktop();

  async function dragMidi(e: PointerEvent) {
    if (e.button !== 0 || project.items.length === 0) return;
    e.preventDefault();
    const { bytes, fileName } = midiExport("pattern", project.loop.enabled ? "loop" : "all");
    try {
      const { dragFile } = await import("../platform/desktop/drag");
      await dragFile(fileName, bytes);
    } catch (err) {
      console.error(err);
      showToast(t("transport.dragFailed"), "error");
    }
  }

  const recording = $derived(inputState.recording);
  const rendering = $derived(exportState.rendering);
  /** Clock „folgen“: Play/Pause/Stop, Loop und BPM steuert die DAW. */
  const following = $derived(clockState.mode === "follow");
  const lockTitle = $derived(t("transport.locked"));
  /** Die Timeline läuft (nicht eine Vorschau von Vorlagen, Generator, Reharmonisierung oder Modulation). */
  const playing = $derived(player.playing && !templatePreview.id);
  const paused = $derived(!player.playing && transportState.paused !== null);
  /**
   * „Takt x · y“ über die Takt-Abbildung, in 6/8, 9/8, 12/8 zusätzlich ♩. – beim Folgen der Clock aus deren Tempo (ohne
   * Tempo kein ♩.).
   */
  const view = transportPosition(
    project,
    () => displayPosition({ playing, position: player.position, paused: transportState.paused, range: project.playRange }),
    () => (following ? clockState.bpm : project.bpm),
  );
  const position = $derived(view.text(fmt()));
  const dotted = $derived(view.dotted(fmt()));

  /** Umschalter Akkorde | Melodie: zeigt während einer Aufnahme deren Art (gesperrt), sonst die gemerkte Stellung. */
  const kind = $derived<RecordKind>(recording ? inputState.recKind : uiSettings.recordKind);
  /** Langform (title der Anzeige): mit ● und Art der Aufnahme. */
  const recTitle = $derived(
    inputState.rec === "waitClock" ? t(kind === "melody" ? "melodyInput.recWaiting" : "input.recWaiting")
      : inputState.rec === "countIn" ? t(kind === "melody" ? "melodyInput.recCountIn" : "input.recCountIn", { beat: inputState.recBeat })
        : t(kind === "melody" ? "melodyInput.recPosition" : "input.recPosition", { bar: inputState.recBar, beat: inputState.recBeat }),
  );
  /**
   * Kurzform in der Anzeige: passt in den reservierten Platz der Position, damit die Zeile bei Vorzähler und Aufnahme
   * nicht wächst – ● leuchtet, die Art zeigt der Umschalter (Test `transportLayout.test.ts`).
   */
  const recText = $derived(
    t(`bar2c.recShort.${inputState.rec === "waitClock" ? "waitClock" : inputState.rec === "countIn" ? "countIn" : "recording"}`, {
      bar: inputState.recBar, beat: inputState.recBeat,
    }),
  );
  const recStatus = $derived(
    inputState.rec === "waitClock" || inputState.rec === "countIn" || inputState.rec === "recording"
      ? t(`input.recStatus.${inputState.rec}`) : "",
  );
  const recordTitle = $derived(
    recording ? t("bar2c.stopRecording")
      : following ? t(kind === "melody" ? "melodyInput.recordWaitTitle" : "input.recordWaitTitle")
        : t(kind === "melody" ? "melodyInput.recordTitle" : "bar2c.recordChordsTitle"),
  );

  function record() {
    // Ein Knopf für beide Arten je nach Umschalter Akkorde bzw. Melodie; gemeinsam mit der Controller-Aktion
    // „Aufnahme“.
    toggleRecordOf(uiSettings.recordKind);
  }
</script>

<div class="transport" class:rec={recording} role="toolbar" aria-label={t("transport.toolbar")}>
  <button
    class="play icon-btn lg"
    class:on={playing}
    onclick={togglePlay}
    disabled={recording || following}
    title={following ? lockTitle : playing ? t("transport.pauseTitle") : t("transport.playTitle")}
    aria-label={playing ? t("transport.pause") : t("transport.play")}
  ><Icon name={playing ? "pause" : "play"} size={18} fill="currentColor" /></button>
  <button
    class="icon-btn"
    onclick={stopPlayback}
    disabled={recording || following}
    title={following ? lockTitle : t("transport.stopTitle")}
    aria-label={t("transport.stop")}
  ><Icon name="square" size={14} fill="currentColor" /></button>
  <button
    class="loop"
    class:on={project.loop.enabled}
    aria-pressed={project.loop.enabled}
    onclick={() => (project.loop.enabled = !project.loop.enabled)}
    disabled={recording || following}
    title={following ? lockTitle : t("transport.loopTitle")}
    aria-label={t("transport.loop")}
  ><Icon name="repeat" size={15} /><span class="lbl">{t("transport.loop")}</span></button>

  <span class="sep" aria-hidden="true"></span>

  <!-- ● Aufnahme: ein Knopf für beide Arten, mit Umschalter Akkorde | Melodie. -->
  <div class="rec-group" role="group" aria-label={t("bar2c.record")}>
    <button
      class="recbtn icon-btn"
      class:on={recording}
      aria-pressed={recording}
      onclick={record}
      disabled={rendering}
      aria-label={recording ? t("bar2c.stopRecording") : t(`bar2c.recordLabels.${kind}`)}
      title={recordTitle}
    ><Icon name={recording ? "square" : "circle"} size={recording ? 12 : 14} fill="currentColor" stroke={recording ? 2 : 0} /></button>
    <div class="pills kind" role="group" aria-label={t("bar2c.recordKind")}>
      {#each RECORD_KINDS as k (k)}
        <button
          class="pill" class:on={kind === k} aria-pressed={kind === k} disabled={recording}
          title={recording ? t("bar2c.recordKindLocked") : t(`bar2c.recordLabels.${k}`)}
          aria-label={t(`bar2c.recordKinds.${k}`)}
          onclick={() => setRecordKind(k)}
        ><span class="lbl">{t(`bar2c.recordKinds.${k}`)}</span><span class="short" aria-hidden="true">{#if k === "melody"}<Icon name="eighth-note" size={14} />{:else}<Icon name="piano" size={14} />{/if}</span></button>
      {/each}
    </div>
    <BarMenu label={t("bar2c.recSettings")} title={t("bar2c.recSettingsTitle")} class="icon-btn ghost rec-settings">
      {#snippet face()}<Icon name="settings-2" size={15} /><Icon name="chevron-down" size={11} />{/snippet}
      {#snippet children()}<RecordSettings />{/snippet}
    </BarMenu>
    <button
      class="pill step" class:on={inputState.stepOn} aria-pressed={inputState.stepOn} disabled={recording}
      onclick={() => setStepEntry(!inputState.stepOn)} aria-label={t("melodyInput.step")} title={t("melodyInput.stepTitle")}
    ><Icon name="pencil" size={13} /><span class="lbl">{t("bar2c.step")}</span></button>
  </div>

  <span class="sep" aria-hidden="true"></span>

  <label class="bpm" title={following ? t("transport.lockedTempo", { locked: lockTitle, bpm: project.bpm }) : undefined}>
    <span class="k">{t("transport.bpm")}</span>
    <input
      aria-label={t("transport.bpm")}
      type="number" min={MIN_BPM} max={MAX_BPM} value={project.bpm} disabled={following}
      onchange={(e) => {
        project.setBpm(e.currentTarget.valueAsNumber);
        e.currentTarget.value = String(project.bpm);
      }}
    />
  </label>
  {#if dotted}<span class="dotted" title={t("meterSound.dottedTempoTitle")}>{dotted}</span>{/if}
  <!-- Keine Live-Region: die Position ändert sich während der Wiedergabe laufend. Aufnahme: Vorzähler/Position groß. -->
  <!-- Fester Platz in ch: Vorzähler und Aufnahme groß im inneren Feld, Überlauf mit Ellipse, Langform im title. -->
  {#if recording}
    <span class="pos recpos" title={recTitle}><span class="rectext">{recText}</span></span>
  {:else if following}
    <span class="pos" class:warn={clockState.lost && !clockState.running} title={clockText()}>{clockText()}</span>
  {:else}
    <span class="pos" title={`${t("transport.positionLabel")}${position}${paused ? ` · ${t("transport.paused")}` : ""}`}><span class="sr">{t("transport.positionLabel")}</span>{position}{#if paused}<span class="state">{" · "}{t("transport.paused")}</span>{/if}</span>
  {/if}

  <!-- Live-Gruppe und Stumm-Knöpfe rechts; reicht die Breite nicht, stehen beide gemeinsam in einer zweiten Zeile
       (geplant, nie mitten in einer Gruppe). -->
  <div class="tail" class:live={inputState.visible}>
  {#if inputState.visible}<LiveGroup />{/if}

  <div class="mutes" role="group" aria-label={t("bar2c.mutes")}>
    <button
      class="pill mute" class:on={project.chordsMuted} aria-pressed={project.chordsMuted}
      onclick={() => setChordsMuted(!project.chordsMuted)} aria-label={t("melodyOut.chordsMute")} title={t("melodyOut.chordsMute")}
    ><span class="lbl">{t("bar2c.chords")}</span><span class="short" aria-hidden="true"><Icon name="volume-x" size={13} /><span class="abbr">{t("bar2c.chordsShort")}</span><span class="sym"><Icon name="piano" size={13} /></span></span><b>{t("bar2c.muteLetter")}</b></button>
    <button
      class="pill mute" class:on={project.melodyMuted} aria-pressed={project.melodyMuted}
      onclick={() => setMelodyMuted(!project.melodyMuted)} aria-label={t("melodyOut.mute")} title={t("melodyOut.mute")}
    ><span class="lbl">{t("bar2c.melody")}</span><span class="short" aria-hidden="true"><Icon name="volume-x" size={13} /><span class="abbr">{t("bar2c.melodyShort")}</span><span class="sym"><Icon name="eighth-note" size={13} /></span></span><b>{t("bar2c.muteLetter")}</b></button>
  </div>
  </div>

  {#if desktop}
    <span
      class="drag"
      class:off={project.items.length === 0}
      role="button"
      tabindex="-1"
      aria-disabled={project.items.length === 0}
      title={t("transport.dragTitle")}
      onpointerdown={dragMidi}
    ><Icon name="grip-vertical" size={14} /> {t("transport.drag")}</span>
  {/if}
  <!-- Nur Statuswechsel ansagen, nicht jeden Schlag des Taktzählers. -->
  <span class="sr-only" role="status">{recStatus}</span>
</div>

<style>
  .transport {
    /* Kompakt nach der eigenen Breite (nicht der Fensterbreite): in „breit“ ist die Mitte schmaler als das Fenster. */
    container-type: inline-size;
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
    align-items: center;
    padding: var(--sp-2) var(--sp-3);
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: inset 0 1px 0 var(--edge);
    transition: border-color var(--duration), box-shadow var(--duration);
  }
  .transport.rec { border-color: var(--rec); box-shadow: 0 0 0 1px color-mix(in srgb, var(--rec) 35%, transparent), inset 0 1px 0 var(--edge); }
  .sep { width: 1px; align-self: stretch; background: var(--border); }
  /* rechts: Live-Gruppe und Stumm-Knöpfe; Gruppen brechen nie in sich um */
  .tail { margin-inline-start: auto; display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; justify-content: flex-end; min-width: 0; }
  .tail > :global(*) { flex: none; }
  /* ▶ im Akzent; läuft die Wiedergabe, ist der Knopf gefüllt (❚❚) */
  .play { color: var(--accent); border-color: var(--accent-ring); }
  .play:hover:not(:disabled) { color: var(--accent); border-color: var(--accent); }
  .play.on, .play.on:hover:not(:disabled) { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  .loop { gap: 6px; }
  .loop.on, .loop.on:hover:not(:disabled) { background: var(--accent-soft); border-color: var(--accent-ring); color: var(--accent-ink); }
  .rec-group { display: flex; align-items: center; gap: var(--sp-1); }
  /* Aufnahme: roter Punkt; läuft sie, ist der Knopf rot gefüllt (■ beendet) */
  .recbtn { color: var(--rec); }
  .recbtn:hover:not(:disabled) { color: var(--rec); border-color: var(--rec); }
  .recbtn.on, .recbtn.on:hover:not(:disabled) { background: var(--rec); border-color: var(--rec); color: var(--accent-text); }
  .step { display: inline-flex; align-items: center; gap: 4px; }
  label { display: flex; gap: var(--sp-1); align-items: center; color: var(--muted); font-size: var(--fs-md); }
  /* Tempo und Position als Anzeige: Monospace, gleich breite Ziffern */
  .bpm input { font-family: var(--font-mono); font-size: var(--fs-md); font-variant-numeric: tabular-nums; width: 4.6em; }
  .dotted { color: var(--muted); font-family: var(--font-mono); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
  /* Fester Platz für den längsten Text: „Takt 123 · 4 · Pause“ bzw. „waiting for DAW start“ in 21ch; die Breite
     hängt an der Schrift der Anzeige, die größere Schrift der Aufnahme sitzt im inneren Feld. */
  .pos {
    box-sizing: content-box;
    inline-size: 21ch;
    font-family: var(--font-mono);
    font-size: var(--fs-md);
    font-variant-numeric: tabular-nums;
    color: var(--text);
    padding: 4px 10px;
    background: var(--field);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .recpos { color: var(--rec); border-color: var(--rec); font-weight: 600; padding-block: 2px; }
  .recpos .rectext { font-size: var(--fs-lg); }
  .state { color: var(--muted); }
  .warn { color: var(--cat-dominant-fg); }
  .mutes { display: flex; gap: var(--sp-1); margin-inline-start: auto; flex-wrap: nowrap; }
  .mute .sym { display: none; }
  .mute { display: inline-flex; align-items: center; gap: 5px; }
  .mute b { font-family: var(--font-mono); font-weight: 700; font-size: var(--fs-xs); border: 1px solid currentColor; border-radius: 3px; padding: 0 3px; line-height: 1.3; }
  .mute .short, .kind .short { display: none; }
  /* Stumm an: Warnfarbe wie ein gedrückter Mute-Knopf am Mischpult */
  .mute.on, .mute.on:hover:not(:disabled) { background: color-mix(in srgb, var(--warn) 14%, var(--field)); border-color: var(--warn); color: var(--warn); box-shadow: none; }
  .drag {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: grab;
    color: var(--muted);
    font-size: var(--fs-md);
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius);
    padding: 4px 10px;
    user-select: none;
    -webkit-user-select: none;
  }
  .drag:hover { color: var(--text); }
  .drag.off { opacity: 0.45; cursor: default; }
  /* Reicht die Breite nicht für eine Zeile mit Beschriftungen, schrumpfen sie zu Symbolen bzw. Kurzformen (der Name
     steht weiter in aria-label und title). */
  @container (max-width: 1120px) {
    .lbl { display: none; }
    .mute .lbl { display: none; }
    .mute .short { display: inline; }
    /* Art der Aufnahme als Symbol (Klavier, Achtelnote), Stumm-Knöpfe mit „Akk.“/„Mel.“ – keine doppelte Kurzform */
    .kind .short { display: inline-flex; }
    /* Kurzform der Stumm-Knöpfe: Symbol „stumm“ + „Akk.“/„Mel.“ wie der Umschalter der Aufnahme-Art (statt „M“) */
    .mute .short { display: inline-flex; align-items: center; gap: 3px; }
    .mute b { display: none; }
    .bpm .k { display: none; }
  }
  /* Mit Live-Gruppe reicht die Zeile unter ≈ 1120 px nicht: Live-Gruppe und Stumm-Knöpfe gemeinsam in Zeile 2 */
  @container (max-width: 1120px) {
    .tail.live { flex-basis: 100%; }
  }
  /* Live-Gruppe und Stumm-Knöpfe nie untereinander: genau eine zweite Zeile; reicht sie
     nicht, gibt das Symbol des erkannten Akkords nach (LiveGroup). */
  .tail.live { flex-wrap: nowrap; }
  .tail > :global(.live) { flex: 0 1 auto; min-width: 0; }
  /* Mit Live-Gruppe unter 760 px: Stumm-Knöpfe nur als Symbole (Name in aria-label/title) */
  @container (max-width: 760px) {
    .tail.live .mute .abbr { display: none; }
    .tail.live .mute .sym { display: inline-flex; }
    .tail.live .mute { padding: 2px 5px; gap: 2px; }
    .tail.live { gap: var(--sp-1); }
  }
  /* Mittlere Breitenstufe (Mitte ≈ 650–760 px): enger, damit die Zeile einzeilig bleibt */
  @container (max-width: 780px) {
    /* (die Zeile selbst ist der Container und kann ihren Abstand nicht abfragen: Trenner weg, Gruppen enger) */
    .sep { display: none; }
    .rec-group, .mutes { gap: 2px; }
    /* schmal: Platz für die Kurzformen der Aufnahme („Takt 999 · 9“) in der Schrift der Position */
    .pos { inline-size: 12ch; padding: 4px 6px; }
    .recpos { padding-block: 4px; }
    .recpos .rectext { font-size: inherit; }
    .bpm input { width: 3.8em; }
    :global(.bar-menu.rec-settings) :global(.icon:last-child) { display: none; }
  }
  /* Sehr schmal (Fenster 1000 × 640: innen ≈ 584 px): Stumm-Knöpfe nur als Symbole (Name in aria-label/title) */
  @container (max-width: 640px) {
    .mute .abbr { display: none; }
    .mute .sym { display: inline-flex; }
    .mute { padding: 2px 5px; gap: 2px; }
    .pos { padding: 3px 5px; }
  }
</style>
