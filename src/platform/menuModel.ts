/**
 * Menüleiste der Desktop-App als reine Beschreibung (Rust zeichnet sie, `src-tauri/src/menu.rs`). Texte kommen über
 * `label` aus i18n (`menu.*`), damit `de.ts`/`en.ts` die einzige Quelle bleiben.
 */

export type MenuNode =
  | { kind: "item"; id: MenuAction; label: string; accel?: string; enabled: boolean }
  /** Abhakbarer Eintrag (Darstellung); Rust zeichnet ihn als `CheckMenuItem`. */
  | { kind: "check"; id: MenuAction; label: string; accel?: string; enabled: boolean; checked: boolean }
  | { kind: "predefined"; which: PredefinedItem; label?: string }
  | { kind: "separator" }
  | { kind: "submenu"; label: string; items: MenuNode[]; enabled?: boolean };

export type PredefinedItem =
  | "about" | "services" | "hide" | "hideOthers" | "showAll" | "quit"
  | "cut" | "copy" | "paste" | "selectAll" | "minimize" | "zoom";

/** Eigene Menüaktionen; `recent:<n>` öffnet den n-ten Eintrag von „Zuletzt geöffnet“. */
export type MenuAction =
  | "new" | "open" | "save" | "saveAs" | "export" | "print" | "undo" | "redo" | "recentClear" | "github" | "exit"
  | "aboutApp"
  | "viewPalette" | "viewSide" | "viewPattern"
  | `recent:${number}`;

export type MenuLabelKey =
  | "about" | "services" | "hide" | "hideOthers" | "showAll" | "quit" | "file" | "fileOther" | "new" | "open"
  | "recent" | "recentClear" | "save" | "saveAs" | "export" | "print" | "exit" | "edit" | "undo" | "redo" | "cut"
  | "copy" | "paste" | "selectAll" | "window" | "minimize" | "minimizeOther" | "zoom" | "help" | "github"
  | "view" | "viewPalette" | "viewSide" | "viewPattern";

/** macOS (App-Menü, „Ablage“) bzw. Windows/Linux (kein App-Menü, „Datei“ mit „Beenden“). */
export type MenuPlatform = "mac" | "other";

export interface MenuState {
  /** Anzeigenamen für „Zuletzt geöffnet“ (neueste zuerst). */
  recent: string[];
  /** Während Aufnahme bzw. Export gesperrt (wie die Knöpfe in der Kopfleiste). */
  busy: boolean;
  /** Ein Dateivorgang läuft (Rückfrage bzw. Dialog offen): Neu, Öffnen, Zuletzt geöffnet und Speichern gesperrt. */
  fileBusy?: boolean;
  /**
   * Ein Dialog der App ist offen (Export, Vorlagen, Controller): Aktionen, die das Projekt dahinter ändern oder einen
   * weiteren Dialog öffnen, sind gesperrt (⌘Z widerriefe sonst unsichtbar im Projekt).
   */
  dialog?: boolean;
  /** Der Druckdialog ist offen (Desktop-App: Fenster-Sheet ohne afterprint). */
  printing?: boolean;
  /**
   * Ein Popover ist offen: sperrt wie ein Dialog, außer der Darstellung (sie ändert das Projekt nicht). Getrennt von
   * `dialog`, weil ein Popover die App nicht inert macht.
   */
  popover?: boolean;
  /** Sichtbare Bereiche (Häkchen im Menü „Darstellung“); fehlend = alles sichtbar. */
  view?: { palette: boolean; side: boolean; pattern: boolean };
}

/** Ist die Aktion im Zustand erlaubt? Gilt für das Menü und für `runMenu` (Kürzel vor dem Neuzeichnen). */
export function actionEnabled(action: MenuAction, state: MenuState): boolean {
  const free = !state.busy && !state.dialog && !state.popover;
  const fileFree = !state.fileBusy;
  if (action.startsWith("recent:")) return free && fileFree;
  switch (action) {
    case "new":
    case "open":
      return free && fileFree;
    case "save":
    case "saveAs":
      return fileFree;
    case "export":
    case "undo":
    case "redo":
      return free;
    case "print":
      return free && !state.printing;
    case "recentClear":
      return state.recent.length > 0;
    case "viewPalette":
    case "viewSide":
    case "viewPattern":
    case "aboutApp":
      return !state.dialog;
    case "github":
    case "exit":
      return true;
  }
  return true;
}

export function buildMenu(label: (key: MenuLabelKey) => string, state: MenuState, platform: MenuPlatform = "mac"): MenuNode[] {
  const item = (id: MenuAction, key: MenuLabelKey, accel?: string): MenuNode => ({
    kind: "item", id, label: label(key), accel, enabled: actionEnabled(id, state),
  });
  const pre = (which: PredefinedItem, key?: MenuLabelKey): MenuNode => ({
    kind: "predefined", which, ...(key ? { label: label(key) } : {}),
  });
  const sep: MenuNode = { kind: "separator" };
  const mac = platform === "mac";
  // Ansicht: ⌘⌥1/2/3 bzw. Strg+Umschalt+1/2/3 (⌥1–7 ist im Tastatur-Spiel belegt, Strg+Alt ist unter Windows AltGr).
  const viewNow = state.view ?? { palette: true, side: true, pattern: true };
  const check = (id: MenuAction, key: MenuLabelKey, on: boolean, n: number): MenuNode => ({
    kind: "check", id, label: label(key), accel: mac ? `CmdOrCtrl+Alt+${n}` : `Ctrl+Shift+${n}`,
    enabled: actionEnabled(id, state), checked: on,
  });
  const view: MenuNode = {
    kind: "submenu",
    label: label("view"),
    items: [
      check("viewPalette", "viewPalette", viewNow.palette, 1),
      check("viewSide", "viewSide", viewNow.side, 2),
      check("viewPattern", "viewPattern", viewNow.pattern, 3),
    ],
  };
  const recentItems: MenuNode[] = state.recent.map((name, i) => ({
    kind: "item", id: `recent:${i}`, label: name, enabled: actionEnabled(`recent:${i}`, state),
  }));
  const file: MenuNode = {
    kind: "submenu",
    label: label(mac ? "file" : "fileOther"),
    items: [
      item("new", "new", "CmdOrCtrl+N"),
      item("open", "open", "CmdOrCtrl+O"),
      {
        kind: "submenu",
        label: label("recent"),
        enabled: state.recent.length > 0,
        items: [...recentItems, sep, item("recentClear", "recentClear")],
      },
      sep,
      item("save", "save", "CmdOrCtrl+S"),
      item("saveAs", "saveAs", "CmdOrCtrl+Shift+S"),
      sep,
      item("export", "export", "CmdOrCtrl+E"),
      item("print", "print", "CmdOrCtrl+P"),
      // Windows/Linux: eigener Eintrag statt des vordefinierten (der beendet ohne Sichern, A6).
      ...(mac ? [] : [sep, item("exit", "exit")]),
    ],
  };
  const edit: MenuNode = {
    kind: "submenu",
    label: label("edit"),
    items: [
      item("undo", "undo", "CmdOrCtrl+Z"),
      item("redo", "redo", "CmdOrCtrl+Shift+Z"),
      sep,
      pre("cut", "cut"),
      pre("copy", "copy"),
      pre("paste", "paste"),
      pre("selectAll", "selectAll"),
    ],
  };
  if (!mac) {
    // Kein App-Menü, kein „Ausblenden“ (Windows: Fenster verschwände ohne Taskleisten-Eintrag), kein „Zoomen“.
    return [
      file,
      edit,
      view,
      { kind: "submenu", label: label("window"), items: [pre("minimize", "minimizeOther")] },
      { kind: "submenu", label: label("help"), items: [item("github", "github"), sep, item("aboutApp", "about")] },
    ];
  }
  return [
    {
      kind: "submenu",
      label: "Chordweave",
      // Eigener Eintrag statt des nativen „Über“-Fensters: der Dialog der App zeigt auch Lizenzen und Klangquellen.
      items: [item("aboutApp", "about"), sep, pre("services", "services"), sep, pre("hide", "hide"), pre("hideOthers", "hideOthers"), pre("showAll", "showAll"), sep, pre("quit", "quit")],
    },
    file,
    edit,
    view,
    { kind: "submenu", label: label("window"), items: [pre("minimize", "minimize"), pre("zoom", "zoom")] },
    { kind: "submenu", label: label("help"), items: [item("github", "github")] },
  ];
}

/** Alle in einem Menü vorkommenden Text-Schlüssel (für den Test, dass beide Sprachen sie haben). */
export const MENU_LABEL_KEYS: MenuLabelKey[] = [
  "about", "services", "hide", "hideOthers", "showAll", "quit", "file", "fileOther", "new", "open", "recent",
  "recentClear", "save", "saveAs", "export", "print", "exit", "edit", "undo", "redo", "cut", "copy", "paste",
  "selectAll", "window", "minimize", "minimizeOther", "zoom", "help", "github", "view", "viewPalette", "viewSide",
  "viewPattern",
];
