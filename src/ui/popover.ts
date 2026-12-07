/**
 * Gemeinsames Fenster-Bauteil (`Popover.svelte`) – reine Hilfen: Lage am Anker und Tasten, die das Popover an die App
 * durchlässt.
 */
import { menuKeyPassesThrough } from "./keyDialogs";

/** Abstand zum Fensterrand. */
export const POPOVER_MARGIN = 8;
/** Abstand zum Anker. */
export const POPOVER_GAP = 6;

export interface AnchorRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Lage (position: fixed) eines Popovers der Größe width × height am Anker: darunter, links- (`start`) bzw.
 * rechtsbündig (`end`); passt es unten nicht, darüber; immer im Fenster (oben/links haben Vorrang).
 */
export function placePopover(
  anchor: AnchorRect, width: number, height: number, viewWidth: number, viewHeight: number, align: "start" | "end",
): { left: number; top: number } {
  const want = align === "start" ? anchor.left : anchor.right - width;
  const left = Math.max(POPOVER_MARGIN, Math.min(want, viewWidth - POPOVER_MARGIN - width));
  const below = anchor.bottom + POPOVER_GAP;
  const above = anchor.top - POPOVER_GAP - height;
  const top = below + height <= viewHeight - POPOVER_MARGIN || above < POPOVER_MARGIN ? below : above;
  return { left, top: Math.max(POPOVER_MARGIN, Math.min(top, viewHeight - POPOVER_MARGIN - height)) };
}

/**
 * Tasten bei offenem Popover: wie beim Rechtsklick-Menü der Timeline gehen nur Tab, Enter, Leertaste und ⌘/Strg+S an
 * die App weiter; alle übrigen Kürzel fängt das Popover ab, damit sie nicht die Folge dahinter ändern.
 */
export function popoverKeyPassesThrough(key: string, mods: { meta?: boolean; ctrl?: boolean } = {}): boolean {
  return menuKeyPassesThrough(key, mods);
}

export interface PopoverKeyLike {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
}

/**
 * Was das Popover mit einer Taste tut: Esc schließt mit Fokus zurück zum Anker und geht nicht an die App (hebt dort
 * sonst die Auswahl auf); App-Kürzel werden abgefangen (`stop`, sonst änderten sie die Folge hinter dem offenen
 * Fenster); Tab, Enter, Leertaste, ⌘/Strg+S und die vom Aufrufer durchgelassenen Tasten (`passKey`) gehen durch.
 */
export function popoverKeyAction<E extends PopoverKeyLike>(
  e: E, passKey?: (e: E) => boolean,
): { close: boolean; refocus: boolean; stop: boolean; prevent: boolean } {
  if (e.key === "Escape") return { close: true, refocus: true, stop: true, prevent: true };
  const pass = !!passKey?.(e) || popoverKeyPassesThrough(e.key, { meta: e.metaKey, ctrl: e.ctrlKey });
  return { close: false, refocus: false, stop: !pass, prevent: false };
}
