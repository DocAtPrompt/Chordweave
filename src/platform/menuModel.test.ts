import { describe, expect, it } from "vitest";
import { de } from "../i18n/de";
import { en } from "../i18n/en";
import { actionEnabled, buildMenu, MENU_LABEL_KEYS, type MenuNode } from "./menuModel";

function items(nodes: MenuNode[]): MenuNode[] {
  return nodes.flatMap((n) => (n.kind === "submenu" ? [n, ...items(n.items)] : [n]));
}

const label = (k: string) => `<${k}>`;

describe("Menü-Modell", () => {
  it("hat für jeden Text-Schlüssel Texte in beiden Sprachen", () => {
    for (const k of MENU_LABEL_KEYS) {
      expect(de.menu[k], k).toBeTruthy();
      expect(en.menu[k], k).toBeTruthy();
    }
    expect(Object.keys(de.menu).sort()).toEqual([...MENU_LABEL_KEYS].sort());
  });

  it("nutzt nur bekannte Schlüssel und eindeutige IDs", () => {
    const used: string[] = [];
    const menu = buildMenu((k) => (used.push(k), label(k)), { recent: ["a.chords.json"], busy: false });
    expect(used.every((k) => (MENU_LABEL_KEYS as string[]).includes(k))).toBe(true);
    const ids = items(menu).flatMap((n) => (n.kind === "item" || n.kind === "check" ? [n.id] : []));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("Ablage: Kürzel wie auf dem Mac üblich", () => {
    const menu = buildMenu(label, { recent: [], busy: false });
    const accel = Object.fromEntries(items(menu).flatMap((n) => ((n.kind === "item" || n.kind === "check") && n.accel ? [[n.id, n.accel]] : [])));
    expect(accel).toEqual({
      new: "CmdOrCtrl+N", open: "CmdOrCtrl+O", save: "CmdOrCtrl+S", saveAs: "CmdOrCtrl+Shift+S", export: "CmdOrCtrl+E",
      print: "CmdOrCtrl+P", undo: "CmdOrCtrl+Z", redo: "CmdOrCtrl+Shift+Z",
      viewPalette: "CmdOrCtrl+Alt+1", viewSide: "CmdOrCtrl+Alt+2", viewPattern: "CmdOrCtrl+Alt+3",
    });
  });

  it("sperrt während Aufnahme/Export alles außer Speichern", () => {
    const menu = buildMenu(label, { recent: ["x"], busy: true });
    const enabled = Object.fromEntries(items(menu).flatMap((n) => (n.kind === "item" ? [[n.id, n.enabled]] : [])));
    expect(enabled).toMatchObject({ new: false, open: false, "recent:0": false, save: true, saveAs: true, export: false, print: false, undo: false, redo: false });
  });

  it("„Zuletzt geöffnet“: Einträge in Reihenfolge, leer gesperrt", () => {
    const menu = buildMenu(label, { recent: ["B", "A"], busy: false });
    const recent = items(menu).find((n) => n.kind === "submenu" && n.label === "<recent>");
    expect(recent?.kind === "submenu" && recent.items.map((n) => (n.kind === "item" ? n.label : n.kind))).toEqual(["B", "A", "separator", "<recentClear>"]);
    const empty = items(buildMenu(label, { recent: [], busy: false })).find((n) => n.kind === "submenu" && n.label === "<recent>");
    expect(empty?.kind === "submenu" && empty.enabled).toBe(false);
  });

  it("sperrt während eines Dateivorgangs Neu, Öffnen, Zuletzt geöffnet und Speichern", () => {
    const menu = buildMenu(label, { recent: ["x"], busy: false, fileBusy: true });
    const enabled = Object.fromEntries(items(menu).flatMap((n) => (n.kind === "item" ? [[n.id, n.enabled]] : [])));
    expect(enabled).toMatchObject({ new: false, open: false, "recent:0": false, save: false, saveAs: false, export: true, undo: true });
  });

  it("sperrt bei offenem Dialog Neu, Öffnen, Zuletzt, Exportieren, Drucken, Widerrufen, Wiederholen", () => {
    const state = { recent: ["x"], busy: false, dialog: true };
    const menu = buildMenu(label, state);
    const enabled = Object.fromEntries(items(menu).flatMap((n) => (n.kind === "item" ? [[n.id, n.enabled]] : [])));
    expect(enabled).toMatchObject({
      new: false, open: false, "recent:0": false, export: false, print: false, undo: false, redo: false, save: true, saveAs: true,
      github: true,
    });
    // runMenu prüft dasselbe (das Kürzel kann ankommen, bevor das Menü neu gezeichnet ist).
    for (const a of ["new", "open", "recent:0", "export", "print", "undo", "redo"] as const) expect(actionEnabled(a, state), a).toBe(false);
    expect(actionEnabled("save", state)).toBe(true);
    expect(actionEnabled("undo", { recent: [], busy: false })).toBe(true);
  });

  it("sperrt Drucken, solange der Druckdialog offen ist", () => {
    const state = { recent: [], busy: false, printing: true };
    const print = items(buildMenu(label, state)).find((n) => n.kind === "item" && n.id === "print");
    expect(print?.kind === "item" && print.enabled).toBe(false);
    expect(actionEnabled("print", state)).toBe(false);
    expect(actionEnabled("export", state)).toBe(true);
  });

  it("macOS: App-Menü mit Diensten/Ausblenden/Beenden, „Ablage“, Fenster mit Zoomen", () => {
    const menu = buildMenu(label, { recent: [], busy: false }, "mac");
    expect(menu.map((m) => (m.kind === "submenu" ? m.label : m.kind))).toEqual(["Chordweave", "<file>", "<edit>", "<view>", "<window>", "<help>"]);
    const pre = items(menu).flatMap((n) => (n.kind === "predefined" ? [n.which] : []));
    expect(pre).toEqual(expect.arrayContaining(["services", "hide", "hideOthers", "showAll", "quit", "minimize", "zoom"]));
    expect(items(menu).some((n) => n.kind === "item" && n.id === "exit")).toBe(false);
  });

  it("macOS: das App-Menü beginnt mit dem eigenen Eintrag „Über Chordweave“ (öffnet den Dialog der App)", () => {
    const menu = buildMenu(label, { recent: [], busy: false }, "mac");
    const app = menu[0].kind === "submenu" ? menu[0].items : [];
    expect(app[0]).toMatchObject({ kind: "item", id: "aboutApp", label: "<about>", enabled: true });
    expect(items(menu).some((n) => n.kind === "predefined" && n.which === "about")).toBe(false);
  });

  it("„Über Chordweave“ ist bei offenem Dialog gesperrt, nicht bei Aufnahme oder Dateivorgang", () => {
    expect(actionEnabled("aboutApp", { recent: [], busy: false, dialog: true })).toBe(false);
    expect(actionEnabled("aboutApp", { recent: [], busy: true, fileBusy: true, printing: true })).toBe(true);
  });

  it("Windows/Linux: kein App-Menü, „Datei“ mit eigenem „Beenden“, Fenster nur Minimieren, „Über“ im Hilfe-Menü", () => {
    const menu = buildMenu(label, { recent: [], busy: false }, "other");
    expect(menu.map((m) => (m.kind === "submenu" ? m.label : m.kind))).toEqual(["<fileOther>", "<edit>", "<view>", "<window>", "<help>"]);
    const pre = items(menu).flatMap((n) => (n.kind === "predefined" ? [n.which] : []));
    for (const w of ["services", "hide", "hideOthers", "showAll", "quit", "zoom"]) expect(pre, w).not.toContain(w);
    const file = menu[0].kind === "submenu" ? menu[0].items : [];
    const last = file.at(-1);
    expect(last?.kind === "item" && [last.id, last.label]).toEqual(["exit", "<exit>"]);
    const win = menu[3].kind === "submenu" ? menu[3].items : [];
    expect(win.map((n) => (n.kind === "predefined" ? [n.which, n.label] : n.kind))).toEqual([["minimize", "<minimizeOther>"]]);
    const help = menu[4].kind === "submenu" ? menu[4].items : [];
    expect(help.map((n) => (n.kind === "item" ? n.id : n.kind === "predefined" ? n.which : n.kind))).toEqual(["github", "separator", "aboutApp"]);
    expect(items(menu).some((n) => n.kind === "predefined" && n.which === "about")).toBe(false);
    // Beenden bleibt auch während Aufnahme/Export möglich (sichert vorher).
    const busy = items(buildMenu(label, { recent: [], busy: true, fileBusy: true, dialog: true }, "other"));
    expect(busy.find((n) => n.kind === "item" && n.id === "exit")).toMatchObject({ enabled: true });
  });

  it("Darstellung: drei abhakbare Einträge mit dem Zustand der Ansicht", () => {
    const view = { palette: true, side: false, pattern: true };
    const menu = buildMenu(label, { recent: [], busy: false, view }, "mac");
    const sub = menu.find((m) => m.kind === "submenu" && m.label === "<view>");
    expect(sub?.kind === "submenu" && sub.items.map((n) => (n.kind === "check" ? [n.id, n.label, n.checked, n.enabled] : n.kind))).toEqual([
      ["viewPalette", "<viewPalette>", true, true],
      ["viewSide", "<viewSide>", false, true],
      ["viewPattern", "<viewPattern>", true, true],
    ]);
    // ohne Angabe: alles sichtbar (Vorgabe)
    const plain = items(buildMenu(label, { recent: [], busy: false }, "mac")).filter((n) => n.kind === "check");
    expect(plain.every((n) => n.kind === "check" && n.checked)).toBe(true);
  });

  it("Darstellung unter Windows/Linux: Strg+Umschalt+1/2/3", () => {
    const accel = Object.fromEntries(
      items(buildMenu(label, { recent: [], busy: false }, "other")).flatMap((n) => (n.kind === "check" && n.accel ? [[n.id, n.accel]] : [])),
    );
    expect(accel).toEqual({ viewPalette: "Ctrl+Shift+1", viewSide: "Ctrl+Shift+2", viewPattern: "Ctrl+Shift+3" });
  });

  it("Darstellung ist nur bei offenem Dialog gesperrt, nicht während Aufnahme, Export oder bei offenem Popover", () => {
    for (const a of ["viewPalette", "viewSide", "viewPattern"] as const) {
      expect(actionEnabled(a, { recent: [], busy: true, fileBusy: true, printing: true, popover: true }), a).toBe(true);
      expect(actionEnabled(a, { recent: [], busy: false, dialog: true }), a).toBe(false);
    }
  });

  it("ein offenes Popover sperrt wie ein Dialog, Speichern bleibt", () => {
    const state = { recent: ["x"], busy: false, popover: true };
    for (const a of ["new", "open", "recent:0", "export", "print", "undo", "redo"] as const) expect(actionEnabled(a, state), a).toBe(false);
    expect(actionEnabled("save", state)).toBe(true);
    expect(actionEnabled("github", state)).toBe(true);
  });
});
