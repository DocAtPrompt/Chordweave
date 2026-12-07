<script lang="ts">
  import { clockState, clockText } from "../clockService.svelte";
  import { portConnected } from "../input/controller";
  import { t } from "../i18n/locale.svelte";
  import {
    connectMidi, hideBar, inputState, openControllerDialog, selectInput, setClockMode, setClockSource, setThru, showBar,
  } from "../inputService.svelte";
  import { isEchoPort } from "../midi/echo";
  import { isDesktop } from "../platform/detect";
  import { midiState, selectMidiPort, setMelodyChannel, setMidiChannel } from "../services.svelte";
  import { midiMute, setMidiMuted } from "./midiMute.svelte";

  // MIDI: Ausgang, Kanäle, stumm, Eingang, Thru samt Warnungen, Clock, Live-Eingabe und Controller-Belegung.
  let { close }: { close: () => void } = $props();

  const secure = typeof window === "undefined" || window.isSecureContext;
  const desktop = isDesktop();
  const CHANNELS = Array.from({ length: 16 }, (_, i) => i + 1);
  const ready = $derived(midiState.status === "ready");
  const recording = $derived(inputState.recording);
  const following = $derived(clockState.mode === "follow");
  const outName = $derived(midiState.ports.find((p) => p.id === midiState.portId)?.name ?? null);
  const statusHint = $derived(
    midiState.status === "unsupported" ? (desktop ? t("header.midiUnavailable") : secure ? t("header.midiUnsupported") : t("header.midiInsecure"))
      : midiState.status === "denied" ? t("header.midiDenied") : "",
  );
</script>

<div class="menu-col midi-menu">
  <fieldset class="menu-sec">
    <legend>{t("bar2c.output")}</legend>
    {#if midiState.status === "idle"}
      <!-- Desktop-App: verbindet beim Start selbst (keine Freigabe nötig). -->
      {#if !desktop}<button class="primary" onclick={connectMidi}>{t("header.connectMidi")}</button>{/if}
      <span class="menu-hint">{t("input.midiIdle")}</span>
    {:else if !ready}
      <span class="menu-hint warn" role="status">{statusHint}</span>
      {#if midiState.status === "unsupported"}<span class="menu-hint">{t(desktop ? "input.midiUnavailable" : "input.midiUnsupported")}</span>{/if}
    {:else}
      <label class="menu-field">
        <span>{t("header.midiOutput")}</span>
        <select value={midiState.portId} onchange={(e) => selectMidiPort(e.currentTarget.value)}>
          <option value="">{t("header.midiOff")}</option>
          {#each midiState.ports as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
        </select>
      </label>
      {#if midiState.ports.length === 0}<span class="menu-hint">{t("header.noPort")}</span>{/if}
      <div class="menu-pair">
        <label class="menu-field">
          <span>{t("bar2c.chordChannel")}</span>
          <select value={midiState.channel} onchange={(e) => setMidiChannel(+e.currentTarget.value)} aria-label={t("header.midiChannel")}>
            {#each CHANNELS as ch (ch)}<option value={ch}>{t("header.channel", { ch })}</option>{/each}
          </select>
        </label>
        <label class="menu-field">
          <span>{t("bar2c.melodyChannel")}</span>
          <select value={midiState.melodyChannel} onchange={(e) => setMelodyChannel(+e.currentTarget.value)} aria-label={t("melodyOut.channel")}>
            {#each CHANNELS as ch (ch)}<option value={ch}>{t("header.channel", { ch })}</option>{/each}
          </select>
        </label>
      </div>
      <label class="menu-check"><input type="checkbox" checked={midiMute.on} onchange={(e) => setMidiMuted(e.currentTarget.checked)} /> {t("header.midiMute")}</label>
    {/if}
  </fieldset>

  <fieldset class="menu-sec" disabled={!ready}>
    <legend>{t("bar2c.input")}</legend>
    <label class="menu-field">
      <span>{t("input.inputLabel")}</span>
      <select value={inputState.portId} onchange={(e) => selectInput(e.currentTarget.value)}>
        <option value="">{t("common.allInputs")}</option>
        {#each inputState.inputs as p (p.id)}
          <option value={p.id}>{isEchoPort(p.name, outName) ? t("input.echoPort", { name: p.name }) : p.name}</option>
        {/each}
      </select>
    </label>
    <label class="menu-check"><input type="checkbox" checked={inputState.thru} onchange={(e) => setThru(e.currentTarget.checked)} /> {t("input.thru")}</label>
    {#if ready && inputState.thru && inputState.echoInput}
      <span class="menu-hint warn" role="status" title={t("input.thruEchoTitle")}>{t("input.thruEcho")}</span>
    {:else if ready && inputState.thru && !midiState.portId}
      <span class="menu-hint warn" role="status">{t("input.thruNoOutput")}</span>
    {/if}
  </fieldset>

  <fieldset class="menu-sec">
    <legend>{t("input.clock")}</legend>
    <div class="pills" role="group" aria-label={t("input.clock")}>
      <button class="pill" class:on={!following} aria-pressed={!following} disabled={recording} onclick={() => setClockMode("off")}>{t("input.clockOff")}</button>
      <button class="pill" class:on={following} aria-pressed={following} disabled={recording} onclick={() => setClockMode("follow")} title={t("input.clockFollowTitle")}>{t("input.clockFollow")}</button>
    </div>
    {#if following}
      <label class="menu-field">
        <span>{t("input.clockSource")}</span>
        <select value={clockState.source} onchange={(e) => setClockSource(e.currentTarget.value)}>
          <option value="">{t("common.allInputs")}</option>
          {#each inputState.inputs as p (p.id)}<option value={p.name}>{p.name}</option>{/each}
          {#if clockState.source && !portConnected(clockState.source, inputState.inputs.map((p) => p.name))}
            <option value={clockState.source}>{t("common.notConnected", { name: clockState.source })}</option>
          {/if}
        </select>
      </label>
      <span class="menu-hint mono" class:warn={clockState.lost && !clockState.running} role="status">{clockText()}</span>
    {/if}
  </fieldset>

  <fieldset class="menu-sec">
    <legend>{t("bar2c.live")}</legend>
    <label class="menu-check" title={t("bar2c.liveShowTitle")}>
      <input type="checkbox" checked={inputState.visible} disabled={recording} onchange={(e) => (e.currentTarget.checked ? showBar() : hideBar())} />
      {t("bar2c.liveShow")}
    </label>
    <button onclick={() => { close(); openControllerDialog(); }} disabled={recording} title={t("input.controllerTitle")}>{t("bar2c.controller")}</button>
  </fieldset>
</div>

<style>
  .midi-menu { width: 300px; }
  .menu-pair { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-2); }
</style>
