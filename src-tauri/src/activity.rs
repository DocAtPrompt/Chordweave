//! Zeitkritische Aktivität (macOS): verhindert App Nap, solange Wiedergabe, Aufnahme, laufende DAW (Clock) oder
//! Live-Spiel läuft. Ein- und Ausschalten bestimmt die Webansicht (Anlässe zählen, Nachlauf).

#[cfg(target_os = "macos")]
mod imp {
  use objc2::rc::Retained;
  use objc2::runtime::{NSObjectProtocol, ProtocolObject};
  use objc2_foundation::{NSActivityOptions, NSProcessInfo, NSString};
  use std::cell::RefCell;

  thread_local! {
    static TOKEN: RefCell<Option<Retained<ProtocolObject<dyn NSObjectProtocol>>>> = const { RefCell::new(None) };
  }

  /// Nur auf dem Haupt-Thread aufrufen.
  pub fn set(on: bool) {
    TOKEN.with(|t| {
      let mut t = t.borrow_mut();
      let info = NSProcessInfo::processInfo();
      match (on, t.is_some()) {
        (true, false) => {
          let reason = NSString::from_str("Chordweave: MIDI-Wiedergabe");
          *t = Some(info.beginActivityWithOptions_reason(
            // Ohne IdleSystemSleepDisabled: der Mac darf im Leerlauf weiter schlafen (nur App Nap und Timer-Drosselung aus).
            NSActivityOptions::UserInitiatedAllowingIdleSystemSleep | NSActivityOptions::LatencyCritical,
            &reason,
          ));
        }
        (false, true) => {
          if let Some(token) = t.take() {
            unsafe { info.endActivity(&token) };
          }
        }
        _ => {}
      }
    });
  }
}

#[tauri::command]
pub fn activity_set<R: tauri::Runtime>(app: tauri::AppHandle<R>, on: bool) -> Result<(), String> {
  #[cfg(target_os = "macos")]
  app.run_on_main_thread(move || imp::set(on)).map_err(|e| e.to_string())?;
  #[cfg(not(target_os = "macos"))]
  let _ = (app, on);
  Ok(())
}
