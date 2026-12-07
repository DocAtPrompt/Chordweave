<script lang="ts">
  import { tick } from "svelte";
  import { analysisText } from "../i18n/format/analysis";
  import { reasonText } from "../i18n/format/reason";
  import { fmt, t } from "../i18n/locale.svelte";
  import { offerChord } from "../inputService.svelte";
  import { previewChord, resumeAfterPlace } from "./uiPreview";
  import { MAX_ITEMS } from "../persistence/projectFile";
  import { project } from "../store/project.svelte";
  import { analyze, chordSymbol, shownSymbol, suggestNext, type Chord, type Suggestion, type Tier } from "../theory";
  import { categoryClass } from "./categories";
  import { CHORD_MIME } from "./dnd";
  import { showToast } from "./toast.svelte";
  import { ui } from "./uiState.svelte";

  /** Stufen in Anzeige-Reihenfolge (Namen über `suggestions.tiers.*`). */
  const TIERS: Tier[] = ["strong", "soft", "surprising"];

  const reference = $derived(project.reference);
  /** Bezugsakkord und Kandidaten in der Tonart des Bezugsakkords. */
  const key = $derived(project.keyAtReference);
  const suggestions = $derived(
    suggestNext(reference.ref, reference.prev, key, project.sevenths, { all: ui.showAllSurprising }),
  );
  const heading = $derived(
    reference.ref
      ? t("suggestions.after", { chord: shownSymbol(reference.ref), roman: analyze(reference.ref, key).roman })
      : t("suggestions.start"),
  );

  let root = $state<HTMLElement>();

  function show(e: MouseEvent, chord: Chord) {
    // „Akkord wählen“ im Controller-Dialog: der Klick legt den Akkord auf das Pad.
    if (offerChord(chord)) return;
    project.showSuggestion(chord);
    // Beim Doppelklick nicht ein zweites Mal vorhören. Klang wie beim Einfügen nach dem Bezug (Vorschau = Ergebnis).
    if (e.detail <= 1) void previewChord(project.draftVoiced);
  }

  async function insert(chord: Chord) {
    // Der fokussierte Eintrag verschwindet mit den neuen Vorschlägen; bei Tastaturbedienung den Fokus halten.
    const hadFocus = !!root && document.activeElement instanceof HTMLElement && root.contains(document.activeElement);
    if (!project.insertAfterReference(chord)) {
      showToast(t("common.tooManyChords", { max: MAX_ITEMS }), "error");
      return;
    }
    // Hat der erste Klick des Doppelklicks die Wiedergabe pausiert, läuft sie weiter (bewusst so: der Doppelklick soll
    // anhängen, nicht anhalten – die Pause kam nur vom Vorhören des ersten Klicks).
    void resumeAfterPlace();
    if (!hadFocus) return;
    await tick();
    root?.querySelector<HTMLElement>(".entry")?.focus();
  }

  function details(s: Suggestion): string {
    return [analysisText(fmt(), s.analysis), ...s.reasons.slice(1).map((r) => reasonText(fmt(), r))].join(" · ");
  }

  function dragStart(e: DragEvent, chord: Chord) {
    if (!e.dataTransfer) return;
    e.dataTransfer.setData(CHORD_MIME, JSON.stringify(chord));
    e.dataTransfer.effectAllowed = "copy";
  }
</script>

<div bind:this={root}>
  <p class="ref">{heading}</p>
  {#each TIERS as tier (tier)}
    {@const list = suggestions[tier]}
    <div class="tier">
      <h3>
        {t(`suggestions.tiers.${tier}`)} <span class="count">{list.length}</span>
        {#if tier === "surprising"}
          <label class="all"><input type="checkbox" bind:checked={ui.showAllSurprising} /> {t("suggestions.showAll")}</label>
        {/if}
      </h3>
      {#if list.length === 0}
        <p class="none">{t("suggestions.none")}</p>
      {:else}
        <ul class="list">
          {#each list as s (chordSymbol(s.chord))}
            <li>
              <button
                class="entry {categoryClass(s.analysis.category)}"
                draggable="true"
                title={details(s)}
                onclick={(ev) => show(ev, s.chord)}
                ondblclick={() => {
                  if (!offerChord(s.chord)) void insert(s.chord);
                }}
                onkeydown={(ev) => {
                  if (ev.key !== "Enter") return;
                  ev.preventDefault();
                  ev.stopPropagation();
                  if (!offerChord(s.chord)) void insert(s.chord);
                }}
                ondragstart={(ev) => dragStart(ev, s.chord)}
              >
                <span class="head"><span class="sym">{chordSymbol(s.chord)}</span> <span class="rn">{s.analysis.roman}</span></span>
                <span class="why">{reasonText(fmt(), s.reasons[0])}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/each}
</div>

<style>
  .ref { font-size: var(--fs-md); font-weight: 600; margin: 0 0 var(--sp-2); }
  .all { margin-left: auto; display: flex; gap: var(--sp-1); align-items: center; font-weight: 400; cursor: pointer; }
  .tier { margin-bottom: var(--sp-3); }
  h3 { display: flex; align-items: baseline; gap: 0.3em; font-size: var(--fs-xs); font-weight: 600; color: var(--muted); margin: 0 0 var(--sp-1); }
  .count { font-weight: 400; opacity: 0.7; font-variant-numeric: tabular-nums; }
  .none { font-size: var(--fs-sm); color: var(--muted); opacity: 0.7; margin: 0; }
  /* Keine eigene Scrollfläche: die Spalte bzw. der Reiterbereich scrollt als Ganzes. */
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .entry { display: flex; flex-direction: column; align-items: flex-start; width: 100%; text-align: left; padding: 5px 9px; border-width: 1px; }
  .head { display: flex; gap: 6px; align-items: baseline; }
  .sym { font-family: var(--font-chord); font-weight: 600; font-size: var(--fs-lg); }
  .rn { font-size: var(--fs-xs); opacity: 0.85; }
  .why { font-size: var(--fs-sm); opacity: 0.85; }
</style>
