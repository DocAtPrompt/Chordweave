<script lang="ts">
  import { dynKey } from "../i18n/fmt";
  import { modulationText } from "../i18n/format/modulate";
  import { fmt, t } from "../i18n/locale.svelte";
  import { exportState, isPreviewing, stopTemplatePreview, togglePreview } from "../services.svelte";
  import { MAX_ITEMS } from "../persistence/projectFile";
  import { project } from "../store/project.svelte";
  import {
    analyze, chordSymbol, isMajorLike, modulationRoutes, normalizeKey, shownSymbol, transpose, type Key, type ModulationRoute,
  } from "../theory";
  import { TONICS, tonicLabel } from "./keys";
  import { barShares } from "../meter";
  import { showToast } from "./toast.svelte";
  import { ui } from "./uiState.svelte";
  import Icon from "./Icon.svelte";

  const rendering = $derived(exportState.rendering);
  let switchKey = $state(true);

  const sameKey = (a: Key, b: Key) => a.tonic === b.tonic && a.scale === b.scale;

  /** Ausgangstonart = Tonart an der Bezugsstelle. */
  const fromKey = $derived(project.keyAtReference);

  /**
   * Zieltonart: die gewählte, solange die Ausgangstonart dieselbe ist wie bei der Wahl (nach einem Tonartwechsel –
   * auch per Kopfleiste, Zirkel, Undo oder anderer Bezugsstelle – gilt die Wahl nicht mehr), sonst die
   * Dominanttonart der Ausgangstonart.
   */
  const target = $derived<Key>(
    ui.modulateTarget && sameKey(ui.modulateTarget.forKey, fromKey)
      ? ui.modulateTarget.key
      : normalizeKey({ tonic: transpose(fromKey.tonic, "5P"), scale: isMajorLike(fromKey) ? "major" : "minor" }),
  );
  const reference = $derived(project.reference);
  /** Taktart an der Bezugsstelle: Längen der Routen (Takte bzw. halbe Takte) als Taktanteile. */
  const meter = $derived(project.meterAtReference);
  const routes = $derived(
    modulationRoutes(reference.ref, fromKey, target, project.sevenths).map((r) => ({ ...r, beats: barShares(r.beats, meter) })),
  );

  function setTarget(patch: Partial<Key>) {
    ui.modulateTarget = { key: normalizeKey({ ...target, ...patch }), forKey: { ...fromKey } };
  }

  /** Vorschau-ID aus dem Inhalt: Route, Zieltonart, Bezug und Akkorde. */
  function previewId(r: ModulationRoute): string {
    const ref = reference.ref ? chordSymbol(reference.ref) : "";
    return `route:${r.kind}:${target.tonic}|${target.scale}:${reference.index}:${ref}:${r.chords.map(chordSymbol).join(" ")}:${r.beats.join(" ")}`;
  }

  /**
   * Vorhören: Bezugsakkord so, wie er in der Timeline liegt (Stimmführung ohne Startakkord lässt ihn unverändert),
   * dann die Route – wie beim Übernehmen vom gespeicherten Bezugsakkord aus geführt.
   */
  function listen(r: ModulationRoute) {
    // Einfügestelle wie beim Übernehmen (Bezug auf einem N.C.: die Route ersetzt die N.C.-Plätze)
    const place = project.insertPlace("route", r.beats, switchKey ? target : null);
    const ref = place.at > 0 ? project.items[place.at - 1] : null;
    const chords = [...(ref ? [ref.chord] : []), ...r.chords];
    const beats = [...(ref ? [ref.beats] : []), ...r.beats];
    togglePreview(previewId(r), chords, beats, null, 0, meter, undefined, place);
  }

  function apply(r: ModulationRoute) {
    stopTemplatePreview();
    if (switchKey && project.keyLocked) {
      showToast(t("common.notWhileRecording"), "error");
      return;
    }
    if (!project.insertRoute(r.chords, r.beats, switchKey ? target : null)) {
      showToast(t("common.tooManyChords", { max: MAX_ITEMS }), "error");
      return;
    }
    // Nach dem Tonartwechsel wieder die Dominanttonart der neuen Tonart (an der neuen Bezugsstelle) vorschlagen.
    if (switchKey) ui.modulateTarget = null;
  }
</script>

<div class="target">
  <label>{t("modulate.to")}
    <select value={target.tonic} onchange={(e) => setTarget({ tonic: e.currentTarget.value })} aria-label={t("modulate.targetTonic")}>
      {#each TONICS as tonic (tonic)}<option value={tonic}>{tonicLabel(tonic)}</option>{/each}
    </select>
    <select value={target.scale} onchange={(e) => setTarget({ scale: e.currentTarget.value })} aria-label={t("modulate.targetMode")}>
      <option value="major">{t("modulate.modes.major")}</option>
      <option value="minor">{t("modulate.modes.minor")}</option>
    </select>
  </label>
  <label class="switch"><input type="checkbox" bind:checked={switchKey} /> {t("modulate.switchKey")}</label>
</div>
<p class="ref">
  {reference.ref
    ? t("modulate.fromReference", { chord: shownSymbol(reference.ref), roman: analyze(reference.ref, fromKey).roman })
    : t("modulate.fromStart")}
</p>
{#if routes.length === 0}
  <p class="hint">{t("modulate.noRoute")}</p>
{:else}
  <ul class="list">
    {#each routes as r (r.kind)}
      {@const playing = isPreviewing(previewId(r))}
      <li class="item">
        <div class="line">
          <strong>{t(dynKey(`modulate.routes.${r.kind}`))}</strong>
          <span class="buttons">
            <button class="play icon-btn sm" onclick={() => listen(r)} disabled={rendering} aria-label={playing ? t("common.stopListening") : t("common.listen")} title={playing ? t("common.stopListening") : t("common.listen")}>
              <Icon name={playing ? "square" : "play"} size={12} fill="currentColor" />
            </button>
            <button onclick={() => apply(r)} disabled={rendering}>{t("common.apply")}</button>
          </span>
        </div>
        <div class="chords">{r.chords.map(shownSymbol).join(" – ")}</div>
        <div class="why">{modulationText(fmt(), r.reason)}</div>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .target { display: flex; flex-wrap: wrap; gap: 6px var(--sp-3); align-items: center; margin-bottom: 6px; }
  label { display: flex; gap: var(--sp-1); align-items: center; font-size: var(--fs-md); color: var(--muted); }
  .switch { font-size: var(--fs-sm); }
  .ref { font-size: var(--fs-sm); color: var(--muted); margin: 0 0 var(--sp-2); }
  .hint { color: var(--muted); font-size: var(--fs-sm); margin: 0; }
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .item { border: 1px solid var(--border); border-radius: var(--radius); padding: var(--sp-2) 10px; background: var(--panel-2); }
  .line { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
  .buttons { display: flex; align-items: center; gap: var(--sp-1); }
  .buttons button { font-size: var(--fs-sm); padding: 2px 8px; }
  .buttons .icon-btn { padding: 0; }
  .play { color: var(--accent); }
  /* Route in der Serifenschrift */
  .chords { font-family: var(--font-chord); font-size: var(--fs-lg); font-weight: 600; margin-top: var(--sp-1); }
  .why { font-size: var(--fs-sm); color: var(--muted); margin-top: 2px; }
</style>
