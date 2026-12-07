<script lang="ts">
  // „Über Chordweave“: Version, Copyright und Lizenz, Links zum Repo und zu den Fehlerberichten, Ko-fi, Fremd-Lizenzen
  // und die Quellen der Sample-Klänge (Namensnennung der CC-Lizenzen). Lizenztexte werden erst beim Aufklappen
  // geladen – die Sammeldatei der Rust-Crates ist groß; im Browser wie in der Desktop-App liegen sie unter `licenses/`.
  import { APP_VERSION } from "../appVersion";
  import { dynKey } from "../i18n/fmt";
  import { t } from "../i18n/locale.svelte";
  import { ISSUES_URL, KOFI_URL, REPO_URL } from "../links";
  import { openExternal } from "./externalLink";
  import Icon from "./Icon.svelte";
  import { SAMPLE_SOURCES, THIRD_PARTY, type ThirdParty } from "./thirdParty";
  import { ui } from "./uiState.svelte";

  const GPL_FILE = "LICENSE-GPL-3.0.txt";

  /** Geladene Lizenztexte je Datei (null = Laden fehlgeschlagen); mehrere Einträge teilen sich eine Sammeldatei. */
  const texts = $state<Record<string, string | null>>({});
  /** Aufgeklappte Einträge: nur dort steht der Text im Dokument. */
  const opened = $state<Record<string, boolean>>({});
  const pending = new Set<string>();

  function close() {
    ui.aboutOpen = false;
  }

  /**
   * Beim Öffnen Fokus auf „Schließen“ (Enter bzw. Esc schließen). Beim Schließen – Knopf, Hintergrund oder Esc in
   * App.svelte – werden die aufgeklappten Einträge vergessen: beim nächsten Öffnen sind alle zu, und kein Lizenztext
   * steht verborgen im Dokument. Geladene Texte bleiben zwischengespeichert.
   */
  function whileOpen(node: HTMLElement) {
    node.querySelector<HTMLElement>("button.done")?.focus();
    return {
      destroy() {
        for (const key of Object.keys(opened)) delete opened[key];
      },
    };
  }

  async function load(file: string) {
    if (pending.has(file)) return;
    pending.add(file);
    // Erneuter Versuch nach einem Fehler: wieder „Lädt …“.
    delete texts[file];
    try {
      const res = await fetch(import.meta.env.BASE_URL + "licenses/" + file);
      texts[file] = res.ok ? await res.text() : null;
    } catch {
      texts[file] = null;
    } finally {
      pending.delete(file);
    }
  }

  function toggle(key: string, file: string, open: boolean) {
    opened[key] = open;
    if (open && typeof texts[file] !== "string") void load(file);
  }

  /** Web-Links öffnen außerhalb der App (Desktop: Standard-Browser des Systems). */
  function follow(e: MouseEvent, url: string) {
    e.preventDefault();
    void openExternal(url);
  }

  const textLabel = (tp: ThirdParty) => t(tp.kind === "npm" || tp.kind === "rust" ? "about.collectedTexts" : "about.licenseText");
</script>

{#snippet webLink(url: string, label: string)}
  <a href={url} target="_blank" rel="noopener noreferrer" onclick={(e) => follow(e, url)}>{label}</a>
{/snippet}

{#snippet licenseText(key: string, file: string, label: string)}
  <details data-file={file} open={opened[key] === true} ontoggle={(e) => toggle(key, file, e.currentTarget.open)}>
    <summary>{label}</summary>
    {#if opened[key]}
      {#if typeof texts[file] === "string"}
        <pre>{texts[file]}</pre>
      {:else if texts[file] === null}
        <p class="note" role="status">{t("about.loadFailed")}</p>
      {:else}
        <p class="note" role="status">{t("about.loading")}</p>
      {/if}
    {/if}
  </details>
{/snippet}

{#if ui.aboutOpen}
  <div class="backdrop" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && close()}>
    <div class="dialog" role="dialog" aria-modal="true" aria-label={t("about.title")} tabindex="-1" use:whileOpen>
      <div class="title">
        <h2>Chordweave <span class="version">{t("about.version", { version: APP_VERSION })}</span></h2>
        <button type="button" class="icon-btn ghost" onclick={close} aria-label={t("common.close")} title={t("common.close")}><Icon name="x" size={17} /></button>
      </div>
      <div class="body">
        <p class="description">{t("about.description")}</p>
        <div class="legal">
          <p>{t("about.copyright")}</p>
          <p>{t("about.license")}</p>
          {@render licenseText("gpl", GPL_FILE, t("about.licenseText"))}
        </div>
        <p class="links">
          {@render webLink(REPO_URL, t("about.repo"))}
          <span aria-hidden="true">·</span>
          {@render webLink(ISSUES_URL, t("about.issues"))}
        </p>
        <div>
          <button type="button" class="kofi" title={KOFI_URL} onclick={() => void openExternal(KOFI_URL)}>{t("about.kofi")}</button>
        </div>
        <section aria-labelledby="about-third-party">
          <h3 id="about-third-party">{t("about.thirdParty")}</h3>
          <ul>
            {#each THIRD_PARTY as tp, i (tp.name)}
              <li>
                <div class="entry">{@render webLink(tp.url, tp.name)} <span class="license">{tp.license}</span></div>
                {#if tp.file}{@render licenseText(`tp${i}`, tp.file, textLabel(tp))}{/if}
              </li>
            {/each}
          </ul>
        </section>
        <section aria-labelledby="about-sounds">
          <h3 id="about-sounds">{t("about.sounds")}</h3>
          <p class="note">{t("about.soundsHint")}</p>
          <ul>
            {#each SAMPLE_SOURCES as s (s.instrument)}
              <li>
                <span class="instrument">{t(dynKey(`instruments.${s.instrument}`))}:</span>
                {@render webLink(s.url, s.source)}
                <span class="license">{s.license}</span>
              </li>
            {/each}
          </ul>
        </section>
      </div>
      <div class="actions">
        <button type="button" class="primary done" onclick={close}>{t("common.close")}</button>
      </div>
    </div>
  </div>
{/if}

<style>
  /* Rahmen, Titel und Fußzeile: gemeinsame Dialog-Stile in app.css; nur der Inhalt scrollt, „Schließen“ bleibt sichtbar. */
  .dialog { width: min(600px, calc(100vw - 32px)); overflow: hidden; }
  .version { margin-left: var(--sp-2); font-size: var(--fs-md); font-weight: normal; color: var(--muted); }
  .body { flex: 1 1 auto; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: var(--sp-3); padding-right: var(--sp-1); }
  p { margin: 0; }
  .description { font-size: var(--fs-md); }
  .legal { display: flex; flex-direction: column; gap: 2px; font-size: var(--fs-md); }
  .links { display: flex; flex-wrap: wrap; gap: var(--sp-2); font-size: var(--fs-md); }
  h3 { margin: 0 0 var(--sp-1); font-size: var(--fs-md); font-weight: 600; color: var(--text); }
  ul { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-sm); }
  .entry { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: baseline; }
  .license, .note, .instrument { color: var(--muted); }
  .note { font-size: var(--fs-sm); }
  a { color: var(--accent-ink); text-decoration: underline; text-underline-offset: 2px; }
  details { font-size: var(--fs-sm); }
  summary { cursor: pointer; color: var(--muted); width: fit-content; }
  pre {
    margin: var(--sp-1) 0 0;
    max-height: 240px;
    overflow: auto;
    padding: var(--sp-2);
    white-space: pre-wrap;
    font-family: var(--font-mono);
    font-size: var(--fs-xs);
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
</style>
