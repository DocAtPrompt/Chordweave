/** Läuft die App als Desktop-App (Tauri)? */
export function isDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Desktop-App auf macOS (natives MIDI über CoreMIDI). */
export function isMacDesktop(): boolean {
  return isDesktop() && /Macintosh|Mac OS X/.test(navigator.userAgent);
}

/**
 * Mac-Tastatur (Browser oder Desktop-App): ⌘ statt Strg in Kürzeln (wie der Hinweis im Export-Dialog). Ohne `navigator`
 * (Tests, SSR) false. `navigator.platform` ist veraltet, liefert aber in allen Zielen (Chrome, WKWebView, WebView2)
 * weiterhin „MacIntel“ bzw. „Win32“ – für die Wahl der Kürzel reicht das (Rückfall auf den User-Agent).
 */
export function isMacPlatform(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}
