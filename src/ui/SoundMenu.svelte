<script lang="ts">
  import { INSTRUMENTS, INSTRUMENT_GROUPS } from "../audio/instruments";
  import { dynKey } from "../i18n/fmt";
  import { percentText } from "../i18n/format/number";
  import { fmt, t } from "../i18n/locale.svelte";
  import {
    melodySound, selectMelodySound, selectSound, setAudioMuted, setChordsMuted, setMasterLevel, setMelodyMuted, setMelodyVolume,
    sound,
  } from "../services.svelte";
  import { project } from "../store/project.svelte";

  // Klang: Akkordklang + Stumm, Melodieklang + Stumm + Lautstärke, Gesamtlautstärke (wie der Regler am Controller,
  // nicht gespeichert) und „Ton aus“ (eigener Klang; MIDI-Out bleibt).
  function soundLabel(id: string, kind: string): string {
    const label = t(dynKey(`instruments.${id}`));
    if (kind !== "sample") return label;
    return sound.loaded.includes(id) ? `${label} ✓` : `${label} ↓`;
  }
  const pct = (p: number) => Math.round(p * 100);
</script>

<div class="menu-col sound-menu">
  <fieldset class="menu-sec">
    <legend>{t("bar2c.chords")}</legend>
    <select value={project.soundId} onchange={(e) => selectSound(e.currentTarget.value)} aria-label={t("header.sound")} title={t("header.sound")}>
      {#each INSTRUMENT_GROUPS as g (g)}
        <optgroup label={t(dynKey(`instrumentGroups.${g}`))}>
          {#each INSTRUMENTS.filter((i) => i.group === g) as i (i.id)}<option value={i.id}>{soundLabel(i.id, i.kind)}</option>{/each}
        </optgroup>
      {/each}
    </select>
    {#if sound.loading}
      <span class="loading" role="progressbar" aria-label={t("header.soundLoading")} aria-valuenow={pct(sound.progress)} aria-valuemin={0} aria-valuemax={100}>
        <span class="bar" style:width="{pct(sound.progress)}%"></span>
      </span>
      <span class="menu-hint">{t("header.loading", { percent: percentText(fmt(), pct(sound.progress)) })}</span>
    {/if}
    <label class="menu-check"><input type="checkbox" checked={project.chordsMuted} onchange={(e) => setChordsMuted(e.currentTarget.checked)} /> {t("melodyOut.chordsMute")}</label>
  </fieldset>

  <fieldset class="menu-sec">
    <legend>{t("bar2c.melody")}</legend>
    <select value={project.melodySoundId} onchange={(e) => selectMelodySound(e.currentTarget.value)} aria-label={t("melodyOut.sound")} title={t("melodyOut.sound")}>
      {#each INSTRUMENT_GROUPS as g (g)}
        <optgroup label={t(dynKey(`instrumentGroups.${g}`))}>
          {#each INSTRUMENTS.filter((i) => i.group === g) as i (i.id)}<option value={i.id}>{t(dynKey(`instruments.${i.id}`))}</option>{/each}
        </optgroup>
      {/each}
    </select>
    {#if melodySound.loading}
      <span class="menu-hint">{t("header.loading", { percent: percentText(fmt(), pct(melodySound.progress)) })}</span>
    {/if}
    <label class="menu-field">
      <span>{t("melodyOut.volume")}</span>
      <input type="range" min="0" max="1" step="0.05" value={project.melodyVolume} oninput={(e) => setMelodyVolume(+e.currentTarget.value)} />
    </label>
    <label class="menu-check"><input type="checkbox" checked={project.melodyMuted} onchange={(e) => setMelodyMuted(e.currentTarget.checked)} /> {t("melodyOut.mute")}</label>
  </fieldset>

  <fieldset class="menu-sec">
    <legend>{t("bar2c.overall")}</legend>
    <label class="menu-field" title={t("bar2c.levelTitle")}>
      <span>{t("bar2c.level")}</span>
      <input type="range" min="0" max="1" step="0.05" value={sound.level} oninput={(e) => setMasterLevel(+e.currentTarget.value)} />
    </label>
    <label class="menu-check" title={t("bar2c.audioOffTitle")}>
      <input type="checkbox" checked={sound.muted} onchange={(e) => setAudioMuted(e.currentTarget.checked)} /> {t("header.mute")}
    </label>
  </fieldset>
</div>

<style>
  .sound-menu { width: 260px; }
  .loading { width: 100%; height: 4px; background: var(--field); border-radius: 2px; overflow: hidden; }
  .bar { display: block; height: 100%; background: var(--accent); transition: width var(--duration); }
</style>
