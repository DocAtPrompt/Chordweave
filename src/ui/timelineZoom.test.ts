import { describe, expect, it } from "vitest";
import {
  DEFAULT_ZOOM, GestureZoom, PINCH_LOCK_MS, PINCH_STEP, WHEEL_LOCK_MS, WHEEL_STEP, WheelZoom, ZOOM_MAX, ZOOM_MIN, ZOOM_STEPS,
  canZoom, fitPpb, isZoomStep, isZoomWheel, scrollForZoom, wheelPixels, zoomStep,
} from "./timelineZoom";

const timelineSrc = Object.values(
  import.meta.glob<string>("/src/ui/Timeline.svelte", { query: "?raw", import: "default", eager: true }),
)[0];

// Timeline-Zoom: Stufen 24 · 36 · 48 · 64 px je Viertel, Vorgabe 36; „Einpassen“ = ganze Folge in der sichtbaren Breite
// (zwischen kleinster und größter Stufe); ⌘/Strg + Mausrad.
describe("Zoom-Stufen", () => {
  it("Stufen und Vorgabe", () => {
    expect(ZOOM_STEPS).toEqual([24, 36, 48, 64]);
    expect(DEFAULT_ZOOM).toBe(36);
    expect([ZOOM_MIN, ZOOM_MAX]).toEqual([24, 64]);
    expect(isZoomStep(48)).toBe(true);
    expect(isZoomStep(40)).toBe(false);
    expect(isZoomStep("36")).toBe(false);
  });

  it("eine Stufe größer bzw. kleiner, am Ende bleibt es", () => {
    expect(zoomStep(36, 1)).toBe(48);
    expect(zoomStep(48, -1)).toBe(36);
    expect(zoomStep(64, 1)).toBe(64);
    expect(zoomStep(24, -1)).toBe(24);
  });

  it("aus einem eingepassten Zwischenwert zur nächsten Stufe in der Richtung", () => {
    expect(zoomStep(41.5, 1)).toBe(48);
    expect(zoomStep(41.5, -1)).toBe(36);
    expect(zoomStep(30, -1)).toBe(24);
    expect(zoomStep(60, 1)).toBe(64);
  });

  it("Knöpfe am Ende der Stufen deaktiviert", () => {
    expect(canZoom(24, -1)).toBe(false);
    expect(canZoom(24, 1)).toBe(true);
    expect(canZoom(64, 1)).toBe(false);
    expect(canZoom(64, -1)).toBe(true);
    expect(canZoom(30, -1)).toBe(true);
  });
});

describe("Einpassen", () => {
  it("verfügbare Breite / Gesamtlänge, abgerundet auf 1/100 px (kein Überlauf)", () => {
    expect(fitPpb(1000, 32)).toBe(31.25);
    expect(fitPpb(1000, 30)).toBe(33.33);
    expect(30 * fitPpb(1000, 30)).toBeLessThanOrEqual(1000);
  });

  it("höchstens die größte, mindestens die kleinste Stufe (längere Folgen scrollen)", () => {
    expect(fitPpb(1000, 4)).toBe(64);
    expect(fitPpb(1000, 400)).toBe(24);
  });

  it("ohne gemessene Breite bzw. Länge: Vorgabe", () => {
    expect(fitPpb(0, 16)).toBe(DEFAULT_ZOOM);
    expect(fitPpb(800, 0)).toBe(ZOOM_MAX);
  });
});

describe("Mausrad", () => {
  it("nur mit ⌘ (Mac) bzw. Strg; Trackpad-Pinch kommt überall mit Strg", () => {
    expect(isZoomWheel({ ctrlKey: false, metaKey: true }, true)).toBe(true);
    expect(isZoomWheel({ ctrlKey: true, metaKey: false }, true)).toBe(true);
    expect(isZoomWheel({ ctrlKey: false, metaKey: true }, false)).toBe(false);
    expect(isZoomWheel({ ctrlKey: true, metaKey: false }, false)).toBe(true);
    expect(isZoomWheel({ ctrlKey: false, metaKey: false }, true)).toBe(false);
  });

  it("Zeilen und Seiten in Pixel", () => {
    expect(wheelPixels(-3, 1)).toBe(-48);
    expect(wheelPixels(1, 2)).toBe(800);
    expect(wheelPixels(-100, 0)).toBe(-100);
  });

  it("eine Rad-Rastung = eine Stufe; hoch (negativ) vergrößert", () => {
    const w = new WheelZoom();
    expect(w.push(-100, 0)).toBe(1);
    expect(w.push(100, 1000)).toBe(-1);
  });

  it("kleine Schritte (Pinch, weiches Scrollen) sammeln bis zur Schwelle", () => {
    const w = new WheelZoom();
    const steps = [-10, -10, -10, -10, -10].map((d, i) => w.push(d, i * 10));
    expect(steps).toEqual([0, 0, 0, 0, 1]);
    expect(WHEEL_STEP).toBe(50);
  });

  it("eine Geste rast nicht über alle Stufen: höchstens eine Stufe je Sperrzeit", () => {
    const w = new WheelZoom();
    let n = 0;
    // Pinch über 200 ms mit insgesamt −600 px
    for (let i = 0; i < 40; i++) n += w.push(-15, i * 5);
    expect(Math.abs(n)).toBeLessThanOrEqual(Math.ceil(200 / WHEEL_LOCK_MS));
    expect(n).toBeGreaterThan(0);
  });

  it("Richtungswechsel und Pause setzen die Sammlung zurück", () => {
    const w = new WheelZoom();
    expect(w.push(-40, 0)).toBe(0);
    expect(w.push(30, 10)).toBe(0);
    expect(w.push(-40, 20)).toBe(0);
    // Pause: die −40 von vorhin zählen nicht mehr
    expect(w.push(-40, 1000)).toBe(0);
    expect(w.push(-40, 1010)).toBe(1);
  });
});

// WebKit (Safari, Mac-App) meldet den Pinch auf dem Trackpad als `gesturestart`/`gesturechange`/`gestureend` mit
// `scale` (relativ zum Anfang der Geste), nicht als Rad mit Strg.
describe("Pinch (WebKit-Gesten)", () => {
  it("eine Stufe je deutlicher Änderung: auseinander vergrößert, zusammen verkleinert", () => {
    expect(PINCH_STEP).toBeGreaterThan(1.1);
    expect(PINCH_STEP).toBeLessThan(1.5);
    const g = new GestureZoom();
    g.start();
    expect(g.active).toBe(true);
    expect(g.push(1.05, 0)).toBe(0);
    expect(g.push(1.1, 10)).toBe(0);
    expect(g.push(PINCH_STEP + 0.01, 20)).toBe(1);
    g.end();
    expect(g.active).toBe(false);
    g.start();
    expect(g.push(0.95, 1000)).toBe(0);
    expect(g.push(1 / PINCH_STEP - 0.01, 1010)).toBe(-1);
  });

  it("weiter in derselben Geste: die nächste Stufe gilt ab dem Stand der letzten", () => {
    const g = new GestureZoom();
    g.start();
    expect(g.push(1.3, 0)).toBe(1);
    // gleich nach der Stufe: Sperre (wie beim Rad)
    expect(g.push(1.7, PINCH_LOCK_MS - 1)).toBe(0);
    // die Bewegung in der Sperrzeit zählt nicht: ab 1,7 erst wieder bei 1,7 × PINCH_STEP
    expect(g.push(1.8, PINCH_LOCK_MS + 10)).toBe(0);
    expect(g.push(1.7 * PINCH_STEP + 0.01, PINCH_LOCK_MS + 20)).toBe(1);
    // zurück: zusammen ab dem letzten Stand
    expect(g.push(1.7 * PINCH_STEP / PINCH_STEP - 0.05, 2 * PINCH_LOCK_MS + 40)).toBe(-1);
  });

  it("eine schnelle Geste rast nicht über alle Stufen", () => {
    const g = new GestureZoom();
    g.start();
    let n = 0;
    // in 200 ms auf das Vierfache
    for (let i = 1; i <= 40; i++) n += g.push(1 + (3 * i) / 40, i * 5);
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(Math.ceil(200 / PINCH_LOCK_MS));
  });

  it("ungültige Werte zählen nicht; ein neuer Anfang setzt zurück", () => {
    const g = new GestureZoom();
    g.start();
    expect(g.push(Number.NaN, 0)).toBe(0);
    expect(g.push(0, 10)).toBe(0);
    expect(g.push(1.2, 20)).toBe(0);
    g.start();
    // neuer Anfang: scale beginnt wieder bei 1
    expect(g.push(1.2, 30)).toBe(0);
  });

  it("Timeline: Gesten nicht passiv mit preventDefault, Anker unter dem Finger; Rad zählt während einer Geste nicht", () => {
    for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
      expect(timelineSrc).toContain(`el.addEventListener("${type}", `);
    }
    expect(timelineSrc).toMatch(/addEventListener\("gesturechange", onGestureChange, \{ passive: false \}\)/);
    expect(timelineSrc).toMatch(/const onGestureChange = \(e: Event\) => \{\s*e\.preventDefault\(\);/);
    expect(timelineSrc).toMatch(/pinch\.push\(g\.scale, performance\.now\(\)\)/);
    expect(timelineSrc).toMatch(/zoomBy\(dir, pointerX\(g\.clientX\)\)/);
    expect(timelineSrc).toMatch(/if \(pinch\.active\) \{\s*e\.preventDefault\(\);\s*return;\s*\}/);
    expect(timelineSrc).toMatch(/interface WebKitGestureEvent extends UIEvent/);
  });
});

describe("Lage beim Zoomen halten", () => {
  it("um die Mausposition: der Beat unter dem Zeiger bleibt an seiner Stelle", () => {
    // Zeiger 200 px im sichtbaren Teil, gescrollt 360 → Beat (360 + 200) / 36 = 15,56
    const left = scrollForZoom({ scrollLeft: 360, viewWidth: 800, oldPpb: 36, newPpb: 48, pointerX: 200 });
    expect(((left + 200) / 48).toFixed(4)).toBe(((360 + 200) / 36).toFixed(4));
  });

  it("um Abspielkopf bzw. Auswahl, wenn sichtbar", () => {
    const left = scrollForZoom({ scrollLeft: 360, viewWidth: 800, oldPpb: 36, newPpb: 24, anchorBeat: 20 });
    // Beat 20 lag bei 720 − 360 = 360 px im sichtbaren Teil
    expect(20 * 24 - left).toBe(360);
  });

  it("Anker außerhalb bzw. ohne Anker: der linke Rand bleibt", () => {
    expect(scrollForZoom({ scrollLeft: 360, viewWidth: 800, oldPpb: 36, newPpb: 72, anchorBeat: 100 })).toBe(720);
    expect(scrollForZoom({ scrollLeft: 360, viewWidth: 800, oldPpb: 36, newPpb: 48, anchorBeat: null })).toBe(480);
  });

  it("nie negativ", () => {
    expect(scrollForZoom({ scrollLeft: 0, viewWidth: 800, oldPpb: 64, newPpb: 24, pointerX: 600 })).toBe(0);
  });
});
