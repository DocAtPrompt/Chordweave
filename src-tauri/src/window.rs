//! Hauptfenster: Hintergrund-Drosselung aus (Wiedergabe plant in JavaScript voraus; gemessen kamen geplante Noten
//! bei verstecktem Fenster sonst bis 63 ms zu spät).

use tauri::{App, AppHandle, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Hauptfenster nach vorn (zweite Instanz gestartet, z. B. Doppelklick auf eine Datei unter Windows).
pub fn focus<R: Runtime>(app: &AppHandle<R>) {
  if let Some(w) = app.get_webview_window("main") {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
  }
}

pub fn create<R: Runtime>(app: &App<R>) -> tauri::Result<WebviewWindow<R>> {
  let w = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
    .title("Chordweave")
    .inner_size(1280.0, 860.0)
    .min_inner_size(720.0, 560.0)
    // macOS ≥ 14: Webansicht im Hintergrund nicht anhalten/drosseln.
    .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled);
  // Windows: Tauris eigener Drop-Handler (WebView2) schluckt HTML5-Ziehen in der Seite (Palette, Vorschläge, Zirkel
  // → Timeline, Umsortieren). Die App nimmt keine Dateien per Ablegen ins Fenster an.
  #[cfg(target_os = "windows")]
  let w = w.disable_drag_drop_handler();
  #[cfg(target_os = "macos")]
  disable_window_tabbing();
  let w = w.build()?;
  #[cfg(target_os = "macos")]
  disable_hidden_timer_throttling(&w)?;
  Ok(w)
}

/// Kein automatisches Fenster-Tabbing: AppKit hängt sonst an das Menü „Darstellung“/„View“ „Tableiste einblenden“ und
/// „Alle Tabs anzeigen“ an (die App hat genau ein Fenster). „Vollbildmodus“ bleibt.
#[cfg(target_os = "macos")]
fn disable_window_tabbing() {
  unsafe {
    use objc2::{class, msg_send};
    let _: () = msg_send![class!(NSWindow), setAllowsAutomaticWindowTabbing: false];
  }
}

/// WebKit drosselt Timer verdeckter Seiten zusätzlich auf 1 s (unabhängig von der Hintergrund-Richtlinie). Die
/// Einstellungen sind privat, aber seit Jahren vorhanden; fehlt eine, bleibt es bei der Drosselung.
#[cfg(target_os = "macos")]
fn disable_hidden_timer_throttling<R: Runtime>(w: &WebviewWindow<R>) -> tauri::Result<()> {
  w.with_webview(|pw| unsafe {
    use objc2::runtime::AnyObject;
    use objc2::{msg_send, sel};
    let wv = pw.inner() as *mut AnyObject;
    let config: *mut AnyObject = msg_send![wv, configuration];
    let prefs: *mut AnyObject = msg_send![config, preferences];
    let r1: bool = msg_send![prefs, respondsToSelector: sel!(_setHiddenPageDOMTimerThrottlingEnabled:)];
    if r1 {
      let _: () = msg_send![prefs, _setHiddenPageDOMTimerThrottlingEnabled: false];
    }
    let r2: bool = msg_send![prefs, respondsToSelector: sel!(_setHiddenPageDOMTimerThrottlingAutoIncreases:)];
    if r2 {
      let _: () = msg_send![prefs, _setHiddenPageDOMTimerThrottlingAutoIncreases: false];
    }
    let r3: bool = msg_send![prefs, respondsToSelector: sel!(_setPageVisibilityBasedProcessSuppressionEnabled:)];
    if r3 {
      let _: () = msg_send![prefs, _setPageVisibilityBasedProcessSuppressionEnabled: false];
    }
    if !(r1 && r2 && r3) {
      eprintln!("Chordweave: WebKit-Einstellungen zur Timer-Drosselung nicht alle vorhanden ({r1} {r2} {r3})");
    }
  })
}
