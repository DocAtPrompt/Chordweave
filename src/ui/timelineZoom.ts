// Zoom der Timeline – reine Hilfen; Zustand je Gerät in den Geräte-Einstellungen (`ViewSettings.zoom`/`zoomFit`), nie
// im Projekt.

/** Stufen in px je Viertel-Beat; Vorgabe 36. */
export const ZOOM_STEPS = [24, 36, 48, 64] as const;
export type ZoomStep = (typeof ZOOM_STEPS)[number];
export const DEFAULT_ZOOM: ZoomStep = 36;
export const ZOOM_MIN: ZoomStep = ZOOM_STEPS[0];
export const ZOOM_MAX: ZoomStep = ZOOM_STEPS[ZOOM_STEPS.length - 1];

export function isZoomStep(v: unknown): v is ZoomStep {
  return typeof v === "number" && (ZOOM_STEPS as readonly number[]).includes(v);
}

/**
 * Nächste Stufe in Richtung `dir` (+1 größer, −1 kleiner); `current` darf ein eingepasster Zwischenwert sein. Am Ende
 * der Stufen bleibt die äußerste Stufe.
 */
export function zoomStep(current: number, dir: 1 | -1): ZoomStep {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > current) ?? ZOOM_MAX;
  return [...ZOOM_STEPS].reverse().find((s) => s < current) ?? ZOOM_MIN;
}

/** Gibt es in Richtung `dir` noch eine Stufe? (Knöpfe − / + am Ende deaktiviert) */
export function canZoom(current: number, dir: 1 | -1): boolean {
  return dir > 0 ? current < ZOOM_MAX : current > ZOOM_MIN;
}

/**
 * „Einpassen“: px je Beat, damit `beats` in `width` passen – höchstens die größte, mindestens die kleinste Stufe
 * (längere Folgen scrollen dann). Auf 1/100 px abgerundet, damit kein Rundungsüberlauf einen Scrollbalken erzeugt.
 * Ohne gemessene Breite die Vorgabe.
 */
export function fitPpb(width: number, beats: number): number {
  if (!(width > 0)) return DEFAULT_ZOOM;
  if (!(beats > 0)) return ZOOM_MAX;
  const ppb = Math.floor((width / beats) * 100) / 100;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, ppb));
}

/**
 * Zoomt dieses Rad-Ereignis? ⌘ auf dem Mac, sonst Strg; Trackpad-Pinch kommt in Chrome überall mit `ctrlKey`. WebKit
 * (Safari, Mac-App) meldet den Pinch dagegen als Geste (`GestureZoom`).
 */
export function isZoomWheel(e: { ctrlKey: boolean; metaKey: boolean }, mac: boolean): boolean {
  return e.ctrlKey || (mac && e.metaKey);
}

/** `WheelEvent.deltaY` in Pixel (`deltaMode` 0 = Pixel, 1 = Zeilen, 2 = Seiten). */
export function wheelPixels(deltaY: number, deltaMode: number): number {
  return deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 800 : deltaY;
}

/** Schwelle in px für eine Stufe (eine Rad-Rastung liefert meist ≈ 100, ein Pinch viele kleine Schritte). */
export const WHEEL_STEP = 50;
/** Nach einer Stufe: so lange zählt das Rad nicht (eine schnelle Geste rast nicht über alle Stufen). */
export const WHEEL_LOCK_MS = 150;
/** Pause, nach der Gesammeltes verfällt. */
export const WHEEL_IDLE_MS = 250;

/**
 * Sammelt Rad-Schritte zu Zoom-Stufen: +1 = größer (Rad hoch bzw. Pinch auseinander, negatives deltaY), −1 = kleiner,
 * 0 = noch keine Stufe. Eine Richtungsänderung oder eine Pause setzt die Sammlung zurück; nach jeder Stufe sperrt
 * `WHEEL_LOCK_MS`.
 */
export class WheelZoom {
  private acc = 0;
  private last = -Infinity;
  private lockUntil = -Infinity;

  push(deltaPx: number, now: number): -1 | 0 | 1 {
    if (now - this.last > WHEEL_IDLE_MS) this.acc = 0;
    this.last = now;
    if (now < this.lockUntil) return 0;
    if (deltaPx === 0) return 0;
    if (Math.sign(deltaPx) !== Math.sign(this.acc)) this.acc = 0;
    this.acc += deltaPx;
    if (Math.abs(this.acc) < WHEEL_STEP) return 0;
    const dir = this.acc < 0 ? 1 : -1;
    this.acc = 0;
    this.lockUntil = now + WHEEL_LOCK_MS;
    return dir;
  }
}

/** Faktor des Pinch (WebKit-Geste `scale`) für eine Stufe – etwa so deutlich wie `WHEEL_STEP` beim Rad. */
export const PINCH_STEP = 1.25;
/** Nach einer Stufe: so lange zählt die Geste nicht (wie `WHEEL_LOCK_MS`). */
export const PINCH_LOCK_MS = 150;

/**
 * Pinch auf dem Trackpad in WebKit: `gesturestart`/`gesturechange`/`gestureend` mit `scale` relativ zum Anfang der
 * Geste. Eine Stufe je Änderung um `PINCH_STEP` gegenüber dem Stand der letzten Stufe: +1 = größer (auseinander),
 * −1 = kleiner, 0 = noch keine. Nach jeder Stufe sperrt `PINCH_LOCK_MS`; was in der Sperrzeit geschieht, zählt nicht.
 * `active` zwischen Anfang und Ende (das Rad zoomt währenddessen nicht doppelt).
 */
export class GestureZoom {
  active = false;
  private base = 1;
  private lockUntil = -Infinity;

  start(): void {
    this.active = true;
    this.base = 1;
    this.lockUntil = -Infinity;
  }

  end(): void {
    this.active = false;
  }

  push(scale: number, now: number): -1 | 0 | 1 {
    if (!(scale > 0) || !Number.isFinite(scale)) return 0;
    if (now < this.lockUntil) {
      this.base = scale;
      return 0;
    }
    const ratio = scale / this.base;
    const dir = ratio >= PINCH_STEP ? 1 : ratio <= 1 / PINCH_STEP ? -1 : 0;
    if (!dir) return 0;
    this.base = scale;
    this.lockUntil = now + PINCH_LOCK_MS;
    return dir;
  }
}

/** Lage vor dem Zoomen: sichtbarer Ausschnitt und Anker (Zeigerposition im Ausschnitt bzw. Beat von Abspielkopf/Auswahl). */
export interface ZoomScroll {
  scrollLeft: number;
  viewWidth: number;
  oldPpb: number;
  newPpb: number;
  /** Zeiger (Mausrad): Abstand zum linken Rand des sichtbaren Ausschnitts in px. */
  pointerX?: number;
  /** Abspielkopf bzw. Auswahlanfang in Beats (Knöpfe); null = keiner. */
  anchorBeat?: number | null;
}

/**
 * Neues `scrollLeft`, damit der Anker an seiner Stelle bleibt: der Beat unter dem Zeiger, sonst Abspielkopf bzw.
 * Auswahl, wenn sichtbar, sonst der linke Rand. Nie negativ (das Ende begrenzt der Browser).
 */
export function scrollForZoom(z: ZoomScroll): number {
  const { scrollLeft, viewWidth, oldPpb, newPpb } = z;
  let beat = scrollLeft / oldPpb;
  let offset = 0;
  if (z.pointerX !== undefined) {
    beat = (scrollLeft + z.pointerX) / oldPpb;
    offset = z.pointerX;
  } else if (z.anchorBeat != null) {
    const x = z.anchorBeat * oldPpb - scrollLeft;
    if (x >= 0 && x <= viewWidth) {
      beat = z.anchorBeat;
      offset = x;
    }
  }
  return Math.max(0, beat * newPpb - offset);
}
