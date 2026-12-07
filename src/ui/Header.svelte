<script lang="ts">
  import { clockState } from "../clockService.svelte";
  import { keyText } from "../i18n/format/key";
  import { meterText } from "../i18n/format/meter";
  import { fmt, t } from "../i18n/locale.svelte";
  import { inputState } from "../inputService.svelte";
  import { MAX_PROJECT_NAME } from "../persistence/projectFile";
  import { isDesktop } from "../platform/detect";
  import { fileState, midiState, redo, sound, undo } from "../services.svelte";
  import { project } from "../store/project.svelte";
  import BarMenu from "./BarMenu.svelte";
  import { midiIndicator } from "./barStatus";
  import FileMenu from "./FileMenu.svelte";
  import Icon from "./Icon.svelte";
  import KeyMenu from "./KeyMenu.svelte";
  import MeterMenu from "./MeterMenu.svelte";
  import MidiMenu from "./MidiMenu.svelte";
  import { midiMute } from "./midiMute.svelte";
  import SettingsMenu from "./SettingsMenu.svelte";
  import SoundMenu from "./SoundMenu.svelte";
  import { ui } from "./uiState.svelte";
  import ViewMenu from "./ViewMenu.svelte";
  import VoiceMenu from "./VoiceMenu.svelte";

  /**
   * Kopfleiste in einer Zeile: links Projekt, Datei ▾ (nur Browser), Vorlagen, Export, ↶ ↷; Mitte Tonart, Taktart,
   * Vierklänge; rechts Popover Klang, MIDI, Stimmführung, Ansicht, Einstellungen. In der Stufe „schmal“ schrumpfen
   * Beschriftungen zu Symbolen (`.lbl`, app.css), nichts verschwindet.
   */
  const desktop = isDesktop();
  const recording = $derived(inputState.recording);

  const midi = $derived(
    midiIndicator({
      status: midiState.status,
      portId: midiState.portId,
      muted: midiMute.on,
      thru: inputState.thru,
      echoInput: inputState.echoInput,
      clockMode: clockState.mode,
      clockRunning: clockState.running,
      clockLost: clockState.lost,
    }),
  );
  const midiWarnText = $derived(
    midi.warn === "thruEcho" ? t("input.thruEcho")
      : midi.warn === "thruNoOutput" ? t("input.thruNoOutput")
        : midi.warn === "denied" ? t("header.midiDenied")
          : midi.warn === "clockLost" ? t("transport.clock.lost") : "",
  );
  /** Zugänglicher Name des MIDI-Knopfs samt Zustand („MIDI: verbunden · stumm · Clock aktiv · Thru: …“). */
  const midiLabel = $derived(
    [
      t("bar2c.midiTitle", { state: t(`bar2c.midiStates.${midi.state}`) }),
      midi.muted ? t("bar2c.midiMutedState") : "",
      midi.clock !== "off" ? t(`bar2c.midiClock.${midi.clock}`) : "",
      midiWarnText,
    ].filter(Boolean).join(" · "),
  );
  const keyLabel = $derived(keyText(fmt(), project.keyAtReference));
  const meterLabel = $derived(meterText(fmt(), project.meterAtReference));
  const voiceLabel = $derived(
    project.legacyVoicing ? t("header.legacyVoicing") : t(`header.voiceLeadingStyles.${project.voiceLeading}`),
  );
  const soundLoading = $derived(sound.loading !== null);
</script>

<header class="head">
  <div class="group left">
    <input
      class="name"
      value={project.name}
      maxlength={MAX_PROJECT_NAME}
      aria-label={t("header.projectName")}
      title={project.name}
      onchange={(e) => {
        project.setName(e.currentTarget.value);
        e.currentTarget.value = project.name;
      }}
    />
    {#if fileState.dirty}<span class="dirty" title={t("header.unsaved")} role="img" aria-label={t("header.unsaved")}>●</span>{/if}
    {#if !desktop}
      <BarMenu label={t("bar2c.file")} title={t("bar2c.fileTitle")} class="ghost">
        {#snippet face()}<Icon name="file" /><span class="lbl">{t("bar2c.file")}</span><Icon name="chevron-down" size={12} />{/snippet}
        {#snippet children(close)}<FileMenu {close} />{/snippet}
      </BarMenu>
    {/if}
    <!-- Dialoge während der Aufnahme nicht öffnen (Leertaste soll die Aufnahme stoppen; Vorhören ist gesperrt). -->
    <button class="ghost" onclick={() => (ui.libraryOpen = true)} disabled={recording} aria-label={t("header.library")} title={t("bar2c.libraryTitle")}>
      <Icon name="library-big" /><span class="lbl">{t("header.library")}</span>
    </button>
    <button class="ghost" onclick={() => (ui.exportOpen = true)} disabled={recording} aria-label={t("header.export")} title={t("bar2c.exportTitle")}>
      <Icon name="share" /><span class="lbl">{t("header.export")}</span>
    </button>
    <span class="sep" aria-hidden="true"></span>
    <button class="icon-btn ghost" onclick={undo} disabled={recording} aria-label={t("common.undo")} title={t("common.undo")}><Icon name="undo-2" /></button>
    <button class="icon-btn ghost" onclick={redo} disabled={recording} aria-label={t("common.redo")} title={t("common.redo")}><Icon name="redo-2" /></button>
  </div>

  <div class="group mid">
    <BarMenu label={`${t("bar2c.keyLabel")}: ${keyLabel}`} title={t("bar2c.keyTitle", { key: keyLabel })} disabled={recording} class="field key">
      {#snippet face()}<span class="value">{keyLabel}</span><Icon name="chevron-down" size={12} />{/snippet}
      {#snippet children()}<KeyMenu />{/snippet}
    </BarMenu>
    <BarMenu label={`${t("bar2c.meterLabel")}: ${meterLabel}`} title={t("bar2c.meterTitle", { meter: meterLabel })} disabled={recording} class="field meter">
      {#snippet face()}<span class="value">{meterLabel}</span><Icon name="chevron-down" size={12} />{/snippet}
      {#snippet children()}<MeterMenu />{/snippet}
    </BarMenu>
    <button
      class="pill sevenths" aria-pressed={project.sevenths} onclick={() => (project.sevenths = !project.sevenths)}
      aria-label={t("header.sevenths")} title={`${t("header.sevenths")} – ${t("bar2c.seventhsTitle")}`}
    ><span class="lbl">{t("header.sevenths")}</span><span class="short" aria-hidden="true">{t("bar2c.seventhsShort")}</span></button>
  </div>

  <div class="group right">
    <BarMenu label={sound.muted ? t("bar2c.soundMuted") : t("bar2c.sound")} title={t("bar2c.soundTitle")} align="end" class="ghost sound">
      {#snippet face()}
        <Icon name={sound.muted ? "volume-x" : "volume-2"} /><span class="lbl">{t("bar2c.sound")}</span>
        {#if soundLoading}<span class="busy" aria-hidden="true"></span>{/if}
      {/snippet}
      {#snippet children()}<SoundMenu />{/snippet}
    </BarMenu>
    <BarMenu label={midiLabel} align="end" class="ghost midi state-{midi.state}">
      {#snippet face()}
        <span class="midi-icon" class:muted={midi.muted}><Icon name="cable" /></span><span class="lbl">{t("bar2c.midi")}</span>
        {#if midi.clock !== "off"}<span class="clock-dot" class:running={midi.clock === "running"} aria-hidden="true"></span>{/if}
        {#if midi.warn}<span class="warn-dot" aria-hidden="true"></span>{/if}
      {/snippet}
      {#snippet children(close)}<MidiMenu {close} />{/snippet}
    </BarMenu>
    <BarMenu label={`${t("header.voiceLeading")}: ${voiceLabel}`} align="end" class="ghost voice">
      {#snippet face()}<Icon name="spline" /><span class="lbl">{voiceLabel}</span>{/snippet}
      {#snippet children(close)}<VoiceMenu {close} />{/snippet}
    </BarMenu>
    <ViewMenu />
    <BarMenu label={t("bar2c.settings")} title={t("bar2c.settingsTitle")} align="end" class="icon-btn ghost">
      {#snippet face()}<Icon name="settings" />{/snippet}
      {#snippet children(close)}<SettingsMenu {close} />{/snippet}
    </BarMenu>
  </div>
</header>

<style>
  .head {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2) var(--sp-3);
    align-items: center;
    padding: var(--sp-1) var(--sp-3);
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: inset 0 1px 0 var(--edge);
  }
  .group { display: flex; gap: var(--sp-1); align-items: center; flex-wrap: nowrap; min-width: 0; }
  .left { flex: 1 1 auto; }
  .right { margin-left: auto; }
  .sep { width: 1px; height: 20px; background: var(--border); margin: 0 var(--sp-1); }
  /* Projekttitel in der Serifenschrift der Akkordsymbole; gibt bei wenig Platz zuerst nach */
  .name {
    font-family: var(--font-chord);
    font-size: var(--fs-xl);
    font-weight: 600;
    letter-spacing: -0.005em;
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius);
    padding: 1px 8px;
    flex: 0 1 16em;
    min-width: 6em;
    width: 16em;
    text-overflow: ellipsis;
  }
  .name:hover, .name:focus { border-color: var(--border); background: var(--field); }
  .dirty { color: var(--accent); font-size: var(--fs-sm); margin-left: -2px; }
  .sevenths .short { display: none; }
  /* MIDI-Knopf: Zustand (verbunden, stumm, Warnung, Clock) */
  :global(.bar-menu.midi.state-output) .midi-icon { color: var(--ok); }
  .midi-icon { position: relative; display: inline-flex; }
  .midi-icon.muted::after {
    content: "";
    position: absolute;
    left: -2px;
    right: -2px;
    top: 50%;
    border-top: 2px solid var(--danger);
    transform: rotate(-35deg);
  }
  .warn-dot, .clock-dot, .busy { width: 7px; height: 7px; border-radius: 50%; display: inline-block; flex: none; }
  .warn-dot { background: var(--warn); }
  .clock-dot { border: 1.5px solid var(--key-change); }
  .clock-dot.running { background: var(--key-change); }
  .busy { background: var(--accent); animation: pulse 1s ease-in-out infinite alternate; }
  @keyframes pulse { from { opacity: 0.3; } to { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .busy { animation: none; } }
  /* Ab Stufe „mittel“ (≥ 1000) immer einzeilig: der Projektname gibt nach (Ellipse), rechts nur Symbole (Name in
     aria-label/title); unter 1200 auch links und bei den Vierklängen die Kurzform. */
  @media (min-width: 1000px) {
    .head { flex-wrap: nowrap; }
    .left { flex: 1 1 0; }
    .group.mid, .group.right { flex: none; }
    .name { min-width: 4em; }
  }
  @media (min-width: 1000px) and (max-width: 1399.98px) {
    .right .lbl { display: none; }
  }
  @media (min-width: 1000px) and (max-width: 1199.98px) {
    .left .lbl { display: none; }
    .sevenths .lbl { display: none; }
    .sevenths .short { display: inline; }
  }
  /* Stufe „schmal“ (Fensterbreite < 1000, wie `widthTier`): Beschriftungen werden zu Symbolen */
  @media (max-width: 999.98px) {
    .sevenths .lbl { display: none; }
    .sevenths .short { display: inline; }
    .name { width: 10em; }
  }
</style>
