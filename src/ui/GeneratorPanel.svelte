<script lang="ts">
  import { generate, type GeneratedProgression, type GenParams, type GenRhythm } from "../generator/generate";
  import { GEN_ENDS, GEN_STARTS, STYLE_ORDER } from "../generator/styles";
  import { exportState, isPreviewing, stopTemplatePreview, togglePlayItems } from "../services.svelte";
  import { project, type InsertMode } from "../store/project.svelte";
  import { chordSymbol } from "../theory";
  import { dynKey } from "../i18n/fmt";
  import { generatorHintText } from "../i18n/format/generator";
  import { MAX_ITEMS } from "../persistence/projectFile";
  import { fmt, t } from "../i18n/locale.svelte";
  import { gen, randomSeed } from "./generatorState.svelte";
  import { barShares } from "../meter";
  import { showToast } from "./toast.svelte";
  import Icon from "./Icon.svelte";
  import { insertModeLabel } from "./insertMode";

  /** Einfügeart des Dialogs (Umschalter oben). */
  let { mode }: { mode: InsertMode } = $props();

  const VARIANTS = 3;
  const BARS: GenParams["bars"][] = [4, 8, 12, 16];
  const RHYTHMS: GenRhythm[] = ["bar", "half", "mixed"];
  const COMPLEXITY = [
    { value: 1, id: "simple" },
    { value: 2, id: "colorful" },
    { value: 3, id: "rich" },
  ] as const;

  const rendering = $derived(exportState.rendering);
  /** Beschriftung der Art („N.C. füllen“, wenn die Auswahl mit einem N.C. beginnt) für den Tooltip von ▶. */
  const modeLabel = $derived.by(() => {
    const r = project.selectionRange;
    return insertModeLabel(mode, { hasSelection: !!r, selectionStartsNc: !!r && project.items[r.from]?.chord === null });
  });
  /** Generiert in der Tonart an der Bezugsstelle. */
  const key = $derived(project.keyAtReference);
  /**
   * „Ein bzw. zwei Akkorde pro Takt“ als Taktanteile der Taktart an der Bezugsstelle; eingefügt wird in dieser Taktart
   * (Taktartwechsel, wo nötig) – Vorschau = Ergebnis.
   */
  const meter = $derived(project.meterAtReference);
  const lengths = (g: GeneratedProgression) => barShares(g.beats, meter);
  const variants = $derived(
    Array.from({ length: VARIANTS }, (_, i) => generate({ ...gen, seed: gen.seed + i }, key)),
  );

  /** Akkorde taktweise: „Dm7 G7 | Cmaj7“ (aus den 4/4-Längen des Generators; Takte bleiben bei der Umrechnung erhalten). */
  function bars(g: GeneratedProgression): string {
    const out: string[][] = [];
    let beat = 0;
    g.chords.forEach((c, i) => {
      const bar = Math.floor(beat / 4);
      (out[bar] ??= []).push(chordSymbol(c));
      beat += g.beats[i];
    });
    return out.map((b) => b.join(" ")).join(" | ");
  }

  function apply(g: GeneratedProgression) {
    stopTemplatePreview();
    if (!project.insertMany(g.chords, lengths(g), mode, undefined, key, meter)) {
      showToast(t("common.tooManyChords", { max: MAX_ITEMS }), "error");
      return;
    }
    showToast(t("generator.applied", { style: t(dynKey(`generator.styles.${gen.style}`)), seed: gen.seed }));
  }

  /** Übernimmt eine gültige Eingabe (gerundet, nicht negativ); das Feld zeigt danach immer den tatsächlichen Seed. */
  function setSeed(input: HTMLInputElement) {
    const value = input.valueAsNumber;
    if (Number.isFinite(value)) gen.seed = Math.max(0, Math.floor(value));
    input.value = String(gen.seed);
  }

  /** Vorschau-ID aus dem Inhalt: Tonart, Parameter und Seed der Variante, Einfügeart. */
  function previewId(i: number): string {
    const { tonic, scale } = key;
    return `gen:${tonic}-${scale}:${JSON.stringify(meter)}:${JSON.stringify({ ...gen, seed: gen.seed + i })}:${mode}`;
  }

  /** ▶ spielt genau das Ergebnis der gewählten Einfügeart (Vorschau = Ergebnis, wie `insertMany`). */
  function listen(g: GeneratedProgression, i: number) {
    const id = previewId(i);
    if (isPreviewing(id)) return stopTemplatePreview();
    const preview = project.insertPreview(g.chords, lengths(g), mode, key, meter);
    if (!preview) showToast(t("common.tooManyChords", { max: MAX_ITEMS }), "error");
    else togglePlayItems(id, preview);
  }
</script>

<div class="body">
  <div class="params">
    <label>{t("generator.style")}
      <select bind:value={gen.style}>
        {#each STYLE_ORDER as s (s)}<option value={s}>{t(dynKey(`generator.styles.${s}`))}</option>{/each}
      </select>
    </label>
    <label>{t("generator.length")}
      <select bind:value={gen.bars}>
        {#each BARS as b (b)}<option value={b}>{t("generator.bars", { count: b })}</option>{/each}
      </select>
    </label>
    <label>{t("generator.rhythm")}
      <select bind:value={gen.rhythm}>
        {#each RHYTHMS as r (r)}<option value={r}>{t(`generator.rhythms.${r}`)}</option>{/each}
      </select>
    </label>
    <label>{t("generator.complexity")}
      <select bind:value={gen.complexity}>
        {#each COMPLEXITY as c (c.value)}<option value={c.value}>{t(`generator.complexityLevels.${c.id}`)}</option>{/each}
      </select>
    </label>
    <label>{t("generator.startLabel")}
      <select bind:value={gen.start}>
        {#each GEN_STARTS as s (s)}<option value={s}>{t(dynKey(`generator.start.${s}`))}</option>{/each}
      </select>
    </label>
    <label>{t("generator.endLabel")}
      <select bind:value={gen.end}>
        {#each GEN_ENDS as e (e)}<option value={e}>{t(dynKey(`generator.end.${e}`))}</option>{/each}
      </select>
    </label>
    <div class="labelled">
      <label for="gen-seed">Seed</label>
      <span class="seed">
        <input id="gen-seed" type="number" min="0" step="1" value={gen.seed} onchange={(e) => setSeed(e.currentTarget)} />
        <button onclick={() => (gen.seed = randomSeed())} aria-label={t("generator.newSeed")} title={t("generator.newSeed")}><Icon name="dices" size={14} /></button>
      </span>
    </div>
    {#if variants[0].hint}<p class="hint">{generatorHintText(fmt(), variants[0].hint)}</p>{/if}
  </div>
  <ul class="list">
    {#each variants as g, i (i)}
      {@const id = previewId(i)}
      {@const name = t("generator.variant", { n: i + 1 })}
      {@const playing = isPreviewing(id)}
      <li class="item">
        <div class="line">
          <button class="play icon-btn sm" onclick={() => listen(g, i)} disabled={rendering}
            aria-label={playing ? t("lib2c.stopTo", { name }) : t("lib2c.listenTo", { name })} title={playing ? t("common.stopListening") : t(`lib2c.listenHints.${modeLabel}`)}>
            <Icon name={playing ? "square" : "play"} size={12} fill="currentColor" />
          </button>
          <strong>{name}</strong>
          <span class="hint">Seed {gen.seed + i}</span>
          {#if i > 0}<button class="ghost seed-use" onclick={() => (gen.seed = gen.seed + i)}>{t("generator.useSeed")}</button>{/if}
          <button class="insert" onclick={() => apply(g)} disabled={rendering} aria-label={t("lib2c.insertTo", { name })}>{t("lib2c.insert")}</button>
        </div>
        <div class="romans">{g.romans.join(" – ")}</div>
        <div class="chords">{bars(g)}</div>
      </li>
    {/each}
  </ul>
</div>

<style>
  .body { display: grid; grid-template-columns: 190px minmax(0, 1fr); gap: 14px; min-height: 0; flex: 1; }
  .params { display: flex; flex-direction: column; gap: var(--sp-2); }
  label, .labelled { display: flex; flex-direction: column; gap: 3px; font-size: var(--fs-sm); color: var(--muted); }
  .seed { display: flex; gap: var(--sp-1); }
  .seed input { flex: 1; min-width: 0; }
  .list { list-style: none; margin: 0; padding: 0 4px 0 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--sp-2); }
  .item { border: 1px solid var(--border); border-radius: var(--radius); padding: var(--sp-2) 10px; background: var(--panel-2); }
  .line { display: flex; align-items: center; gap: var(--sp-2); }
  .line .seed-use { margin-left: auto; font-size: var(--fs-sm); padding: 3px 8px; }
  .line .insert { font-size: var(--fs-sm); padding: 3px 10px; }
  .line .hint + .insert { margin-left: auto; }
  .play { color: var(--accent); }
  .romans { font-size: var(--fs-sm); color: var(--muted); margin-top: var(--sp-1); }
  .chords { font-family: var(--font-chord); font-size: var(--fs-lg); font-weight: 600; margin-top: 2px; }
  .hint { color: var(--muted); font-size: var(--fs-sm); margin: 0; }
  @media (max-width: 640px) { .body { grid-template-columns: minmax(0, 1fr); } }
</style>
