import { afterEach, describe, expect, it } from "vitest";
import { render } from "svelte/server";
import { APP_VERSION } from "../appVersion";
import { ISSUES_URL, KOFI_URL, REPO_URL } from "../links";
import { SAMPLE_SOURCES, THIRD_PARTY } from "./thirdParty";
import AboutDialog from "./AboutDialog.svelte";
import source from "./AboutDialog.svelte?raw";
import { setLocale } from "../i18n/locale.svelte";
import { anyDialogOpen, ui } from "./uiState.svelte";

/** Sichtbarer Text ohne Tags, Entities von Svelte zurückgewandelt. */
const text = (html: string) =>
  html
    .replace(/<!--[^>]*-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ");

function open(locale: "de" | "en"): string {
  setLocale(locale);
  ui.aboutOpen = true;
  return render(AboutDialog).body;
}

afterEach(() => {
  ui.aboutOpen = false;
  setLocale("de");
});

describe("Über Chordweave", () => {
  it("geschlossen: nichts gerendert, offen: zählt als Dialog", () => {
    expect(text(render(AboutDialog).body).trim()).toBe("");
    expect(anyDialogOpen()).toBe(false);
    ui.aboutOpen = true;
    expect(anyDialogOpen()).toBe(true);
  });

  it("Version, Copyright und Lizenz je Sprache", () => {
    const de = text(open("de"));
    expect(de).toContain(`Version ${APP_VERSION}`);
    expect(de).toContain("Copyright © 2026 DocAtPrompt");
    expect(de).toContain("GPL");
    expect(de).toContain("oder später");
    const en = text(open("en"));
    expect(en).toContain(`Version ${APP_VERSION}`);
    expect(en).toContain("Copyright © 2026 DocAtPrompt");
    expect(en).toContain("GPL");
    expect(en).toContain("or later");
  });

  it("Links zum Repo und zu den Fehlerberichten, Ko-fi als Knopf", () => {
    const body = open("de");
    expect(body).toContain(`href="${REPO_URL}"`);
    expect(body).toContain(`href="${ISSUES_URL}"`);
    const kofi = [...body.matchAll(/<button[^>]*>/g)].filter((m) => m[0].includes(KOFI_URL));
    expect(kofi).toHaveLength(1);
    expect(text(body)).toContain("Chordweave unterstützen (Ko-fi)");
    expect(text(open("en"))).toContain("Support Chordweave (Ko-fi)");
  });

  it("jede Fremd-Lizenz mit Name, Lizenz, Link und aufklappbarem Text", () => {
    const body = open("de");
    const plain = text(body);
    for (const tp of THIRD_PARTY) {
      expect(plain, tp.name).toContain(tp.name);
      expect(plain, tp.name).toContain(tp.license);
      expect(body, tp.name).toContain(`href="${tp.url}"`);
    }
    // je Fremd-Lizenz ein <details>, dazu der Text der GPL
    const files = [...body.matchAll(/<details[^>]*data-file="([^"]+)"/g)].map((m) => m[1]);
    expect(files).toEqual(["LICENSE-GPL-3.0.txt", ...THIRD_PARTY.map((tp) => tp.file)]);
    // Lizenztexte erst beim Aufklappen (rust-crates.txt ist groß)
    expect(plain).not.toContain("GNU GENERAL PUBLIC LICENSE");
  });

  it("jede Klangquelle vollständig mit Lizenz und Link, Hinweis auf das Laden aus dem Netz", () => {
    const body = open("de");
    const plain = text(body);
    expect(plain).toContain("beim ersten Gebrauch aus dem Netz geladen");
    for (const s of SAMPLE_SOURCES) {
      expect(plain, s.instrument).toContain(s.source);
      expect(plain, s.instrument).toContain(s.license);
      expect(body, s.instrument).toContain(`href="${s.url}"`);
    }
    expect(text(open("en"))).toContain("downloaded on first use");
  });

  it("Schließen vergisst aufgeklappte Lizenztexte, auf jedem Weg (Knopf, Hintergrund, Esc)", () => {
    // Der Dialog bleibt eingehängt, nur sein Inhalt steht im {#if}; Esc schließt in App.svelte über ui.aboutOpen.
    // Beim Aushängen des Dialogs (destroy der Aktion) wird `opened` geleert – sonst stünde nach dem erneuten Öffnen der
    // Text eines zugeklappten <details> verborgen im Dokument.
    const action = /function (\w+)\(node: HTMLElement\)[\s\S]*?destroy\(\)\s*\{([\s\S]*?)\}/.exec(source);
    expect(action, "Aktion mit destroy").not.toBeNull();
    expect(action![2]).toMatch(/for \(const key of Object\.keys\(opened\)\) delete opened\[key\]/);
    expect(source).toMatch(new RegExp(`role="dialog"[^>]*use:${action![1]}`));
    // Aufgeklappt im Dokument genau dann, wenn der Zustand es sagt.
    expect(source).toMatch(/<details[^>]*open=\{opened\[key\] === true\}/);
    // geschlossen gerendert: kein aufgeklappter Eintrag
    expect(open("de")).not.toMatch(/<details[^>]*\sopen/);
  });

  it("lädt Lizenztexte über die Basis-URL der App und öffnet Web-Links über openExternal", () => {
    expect(source).toContain('import.meta.env.BASE_URL + "licenses/"');
    expect(source).not.toMatch(/\.txt\?raw/);
    expect(source).toContain("openExternal");
  });
});
