import { describe, expect, it } from "vitest";
import { MESSAGES } from "../i18n/fmt";
import { translate } from "../i18n/translate";
import type { Locale, MessageKey } from "../i18n/types";

const files = import.meta.glob<string>(["/src/ui/TransportBar.svelte", "/src/ui/LiveGroup.svelte", "/src/app.css"], {
  query: "?raw", import: "default", eager: true,
});
const raw = (path: string) => files[path];
const src = raw("/src/ui/TransportBar.svelte");
const live = raw("/src/ui/LiveGroup.svelte");
const css = raw("/src/app.css");

/** Inhalt des `@container (max-width: Npx)`-Blocks mit `marker` (ohne verschachtelte Klammern). */
function containerBlock(px: number, marker: string): string {
  const re = new RegExp(`@container \\(max-width: ${px}px\\) \\{([\\s\\S]*?)\\n  \\}`, "g");
  const block = [...src.matchAll(re)].map((m) => m[1]).find((b) => b.includes(marker));
  if (!block) throw new Error(`kein @container ${px}px mit ${marker}`);
  return block;
}
/** Breite der Positionsanzeige in ch aus einer Regel `.pos { … inline-size: Nch … }`. */
function posCh(css: string): number {
  const m = css.match(/\.pos \{[^}]*inline-size: (\d+)ch/);
  if (!m) throw new Error("keine feste Breite der Position");
  return Number(m[1]);
}
const token = (name: string) => Number(css.match(new RegExp(`--${name}: (\\d+)px`))![1]);

// Transportzeile: einzeilig ab 1000 × 640 (innen ≈ 584 px), mit Live-Gruppe eine geplante zweite Zeile statt eines
// zufälligen Umbruchs.
describe("Transportzeile", () => {
  it("kein Abstandhalter; Live-Gruppe und Stumm-Knöpfe rechts in einem gemeinsamen Block", () => {
    expect(src).not.toMatch(/class="spacer"/);
    expect(src).toMatch(/<div class="tail" class:live=\{inputState\.visible\}>\s*\{#if inputState\.visible\}<LiveGroup \/>\{\/if\}\s*<div class="mutes"/);
    expect(src).toMatch(/\.mutes \{[^}]*margin-inline-start: auto/);
    expect(src).toMatch(/\.tail > :global\(\*\) \{ flex: none; \}/);
  });
  it("unter 1120 px Containerbreite mit Live-Gruppe: eigene Zeile", () => {
    expect(src).toMatch(/@container \(max-width: 1120px\) \{\s*\.tail\.live \{ flex-basis: 100%; \}/);
  });
  it("unter 640 px: Stumm-Knöpfe nur als Symbole, Namen bleiben in aria-label und title", () => {
    expect(src).toMatch(/@container \(max-width: 640px\) \{[^}]*\.mute \.abbr \{ display: none; \}/);
    expect(src).toMatch(/aria-label=\{t\("melodyOut\.chordsMute"\)\} title=\{t\("melodyOut\.chordsMute"\)\}/);
    expect(src).toMatch(/<Icon name="piano" size=\{13\} \/>/);
    expect(src).toMatch(/<Icon name="eighth-note" size=\{13\} \/>/);
  });
});

// Ohne festen Platz ließen Vorzähler und Aufnahme die Zeile wachsen (56 → 83–94 px), die Timeline sprang.
describe("Positionsanzeige reserviert ihren Platz", () => {
  it("feste Breite in ch je Stufe, kein min-width, Überlauf mit Ellipse", () => {
    const base = src.match(/\n  \.pos \{[^}]*\}/)![0];
    expect(base).toMatch(/box-sizing: content-box/);
    expect(base).toMatch(/overflow: hidden/);
    expect(base).toMatch(/text-overflow: ellipsis/);
    expect(base).not.toMatch(/min-width/);
    expect(posCh(base)).toBeGreaterThan(0);
    expect(containerBlock(780, ".pos")).toMatch(/\.pos \{[^}]*inline-size: \d+ch/);
    expect(src).not.toMatch(/\.pos \{[^}]*min-width/);
  });
  it("die Schrift der Aufnahme sitzt in einem inneren Feld (die Breite in ch hängt an der Schrift der Anzeige)", () => {
    expect(src).toMatch(/<span class="pos recpos"[^>]*><span class="rectext">\{recText\}<\/span><\/span>/);
    expect(src).toMatch(/\.recpos \.rectext \{[^}]*font-size: var\(--fs-lg\)/);
    // schmal: gleiche Schriftgröße wie die Position
    expect(containerBlock(780, ".pos")).toMatch(/\.recpos \.rectext \{ font-size: inherit; \}/);
  });
  it("Anzeige der Aufnahme in Kurzform; der lange Text steht im title", () => {
    expect(src).toMatch(/t\(`bar2c\.recShort\.\$\{/);
    expect(src).toMatch(/title=\{recTitle\}/);
    for (const k of ['"input.recPosition"', '"melodyInput.recPosition"', '"input.recCountIn"', '"input.recWaiting"']) expect(src).toContain(k);
  });
  it("jede Kurzform passt in DE und EN in die reservierte Breite – breit groß, schmal in der Schrift der Position", () => {
    const wideCh = posCh(src.match(/\n  \.pos \{[^}]*\}/)![0]);
    const narrowCh = posCh(containerBlock(780, ".pos"));
    const ratio = token("fs-md") / token("fs-lg");
    for (const locale of ["de", "en"] as Locale[]) {
      const tr = (k: string, p: Record<string, number> = {}) => translate(MESSAGES[locale], locale, k as MessageKey, p);
      const texts = [
        tr("bar2c.recShort.waitClock"),
        tr("bar2c.recShort.countIn", { beat: 9 }),
        tr("bar2c.recShort.recording", { bar: 999, beat: 9 }),
      ];
      for (const text of texts) {
        expect(text, `${locale}: ${text}`).not.toMatch(/^bar2c\./);
        const len = [...text].length;
        expect(len, `${locale} schmal: ${text}`).toBeLessThanOrEqual(narrowCh);
        expect(len, `${locale} breit (groß): ${text}`).toBeLessThanOrEqual(Math.floor(wideCh * ratio));
      }
    }
  });
});

// Ohne Vorkehrung ragte ein Live-Hinweis links aus der Zeile und ließ sie für 3 s wachsen; unter ≈ 760 px brach der
// Block der Live-Gruppe selbst um (Stumm-Knöpfe allein in Zeile 3).
describe("Live-Gruppe in der Transportzeile", () => {
  it("der Hinweis schwebt (ohne Einfluss aufs Layout) und bleibt eine Statusmeldung", () => {
    expect(live).toMatch(/<span class="hint warn" role="status">/);
    expect(live).toMatch(/\.live \{[^}]*position: relative/);
    expect(live).toMatch(/\.hint \{[^}]*position: absolute/);
    expect(live).toMatch(/\.hint \{[^}]*pointer-events: none/);
  });
  it("Live-Gruppe und Stumm-Knöpfe brechen nie untereinander um; der erkannte Akkord gibt nach", () => {
    expect(src).toMatch(/\.tail\.live \{ flex-wrap: nowrap; \}/);
    expect(src).toMatch(/\.tail > :global\(\.live\) \{ flex: 0 1 auto; min-width: 0; \}/);
    expect(live).toMatch(/\.live > :global\(\.detect\) \{[^}]*min-width: 0/);
    expect(live).toMatch(/\.sym \{[^}]*text-overflow: ellipsis/);
  });
  it("schmal mit Live-Gruppe: Stumm-Knöpfe nur als Symbole", () => {
    expect(containerBlock(760, ".tail.live")).toMatch(/\.tail\.live \.mute \.abbr \{ display: none; \}/);
    expect(containerBlock(760, ".tail.live")).toMatch(/\.tail\.live \.mute \.sym \{ display: inline-flex; \}/);
  });
  it("Bass-Knöpfe Q/W/E mit Bedeutung im zugänglichen Namen", () => {
    expect(live).toMatch(/aria-label=\{t\(`bar2c\.bassAria\.\$\{v\.id\}`\)\}/);
  });
});
