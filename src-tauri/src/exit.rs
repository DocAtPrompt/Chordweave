//! Beenden ohne Datenverlust: Vor dem Beenden bekommt die Seite Gelegenheit, den ausstehenden Autosave zu schreiben
//! (die Webansicht feuert dabei kein pagehide). Spätestens nach `GRACE` endet die App trotzdem.
//!
//! macOS: Tauri (tao) beantwortet `applicationShouldTerminate:` nicht – ⌘Q, „Beenden“ im Dock und Abmelden beenden
//! die App sofort (nur `RunEvent::Exit`). Deshalb ergänzt `install` die Methode im App-Delegate: Antwort „später“,
//! Seite sichern lassen, dann `replyToApplicationShouldTerminate:`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Runtime};

static READY: AtomicBool = AtomicBool::new(false);
static ASKED: AtomicBool = AtomicBool::new(false);
const GRACE: Duration = Duration::from_millis(1500);
/// Nachlauf nach „gesichert“: WebKit schreibt `localStorage` asynchron (eigener Prozess) – endet die App sofort, geht
/// der eben geschriebene Autosave unter Last verloren (gemessen: 2 von 15 Beenden bei voller CPU-Last; mit 300 ms 0 von 20).
const STORAGE_SETTLE: Duration = Duration::from_millis(300);

/// Art des Abschlusses: Antwort an macOS (`replyToApplicationShouldTerminate:`) bzw. Tauri-Beenden.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum DoneKind {
  #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
  Reply,
  Exit,
}

/// Abschlüsse aller Beenden-Wege, die während des Nachlaufs kamen (⌘Q und Fenster schließen): höchstens einer je
/// Art, der erste bleibt; ein späterer Weg ersetzt einen früheren nicht (sonst bliebe die Antwort an macOS aus).
/// Die Antwort an macOS läuft zuerst.
pub struct DoneSlot<F> {
  items: Vec<(DoneKind, F)>,
}

impl<F> DoneSlot<F> {
  pub const fn new() -> Self {
    DoneSlot { items: Vec::new() }
  }

  pub fn set(&mut self, kind: DoneKind, f: F) {
    if !self.items.iter().any(|(k, _)| *k == kind) {
      self.items.push((kind, f));
    }
  }

  pub fn take(&mut self) -> Vec<F> {
    let mut items = std::mem::take(&mut self.items);
    items.sort_by_key(|(k, _)| *k);
    items.into_iter().map(|(_, f)| f).collect()
  }
}

type Done = Box<dyn FnOnce() + Send>;
static DONE_SLOT: Mutex<DoneSlot<Done>> = Mutex::new(DoneSlot::new());

fn finish() {
  // Beim ersten Mal (Seite bzw. Nachlauf, je nachdem, was zuerst kommt): geplante Note-Offs sofort hinaus, bevor der
  // Prozess und mit ihm der MIDI-Planer endet.
  if !READY.swap(true, Ordering::SeqCst) {
    #[cfg(target_os = "macos")]
    crate::midi::coremidi::flush_for_exit();
  }
  let done = DONE_SLOT.lock().unwrap().take();
  for f in done {
    f();
  }
}

fn set_done(kind: DoneKind, f: Done) {
  DONE_SLOT.lock().unwrap().set(kind, f);
}

/// Für `RunEvent::ExitRequested`/`CloseRequested`: true = jetzt beenden; false = aufgeschoben.
pub fn request<R: Runtime>(app: &AppHandle<R>) -> bool {
  if READY.load(Ordering::SeqCst) {
    return true;
  }
  let handle = app.clone();
  set_done(DoneKind::Exit, Box::new(move || handle.exit(0)));
  if !ASKED.swap(true, Ordering::SeqCst) {
    let _ = app.emit("before-exit", ());
    std::thread::spawn(|| {
      std::thread::sleep(GRACE);
      finish();
    });
  }
  false
}

/// Die Seite hat gesichert; nach `STORAGE_SETTLE` beenden (der Nachlauf über `GRACE` bleibt die Obergrenze).
#[tauri::command]
pub fn exit_ready() {
  std::thread::spawn(|| {
    std::thread::sleep(STORAGE_SETTLE);
    finish();
  });
}

/// Beenden aus dem eigenen Menüeintrag (Windows/Linux): derselbe Weg wie Fenster schließen – die Seite sichert und löst
/// Töne (before-exit), danach endet die App.
#[tauri::command]
pub fn app_quit<R: Runtime>(app: AppHandle<R>) {
  if request(&app) {
    app.exit(0);
  }
}

#[cfg(target_os = "macos")]
mod mac {
  use super::*;
  use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
  use std::sync::OnceLock;
  use objc2::{msg_send, sel};

  static EMIT: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

  const NS_TERMINATE_NOW: usize = 1;
  const NS_TERMINATE_LATER: usize = 2;

  extern "C" fn should_terminate(_this: &AnyObject, _cmd: Sel, _sender: *mut AnyObject) -> usize {
    if READY.load(Ordering::SeqCst) {
      return NS_TERMINATE_NOW;
    }
    set_done(DoneKind::Reply, Box::new(|| {
      // Antwort auf dem Haupt-Thread (über die Run-Loop im Modal-Modus).
      dispatch_main(|| unsafe {
        let app: *mut AnyObject = msg_send![objc2::class!(NSApplication), sharedApplication];
        let _: () = msg_send![app, replyToApplicationShouldTerminate: true];
      });
    }));
    if !ASKED.swap(true, Ordering::SeqCst) {
      if let Some(emit) = EMIT.get() {
        emit();
      }
      std::thread::spawn(|| {
        std::thread::sleep(GRACE);
        finish();
      });
    }
    NS_TERMINATE_LATER
  }

  fn dispatch_main(f: impl FnOnce() + Send + 'static) {
    // libdispatch-Hauptwarteschlange: läuft auch im Modal-Modus der Run-Loop nach NSTerminateLater.
    unsafe extern "C" {
      static _dispatch_main_q: std::ffi::c_void;
      fn dispatch_async_f(q: *const std::ffi::c_void, ctx: *mut std::ffi::c_void, work: extern "C" fn(*mut std::ffi::c_void));
    }
    extern "C" fn tramp(ctx: *mut std::ffi::c_void) {
      let f: Box<Box<dyn FnOnce()>> = unsafe { Box::from_raw(ctx as *mut Box<dyn FnOnce()>) };
      f();
    }
    let boxed: Box<Box<dyn FnOnce()>> = Box::new(Box::new(f));
    unsafe { dispatch_async_f(&_dispatch_main_q, Box::into_raw(boxed) as *mut _, tramp) };
  }

  /// Ergänzt `applicationShouldTerminate:` im App-Delegate von tao (nach dem Start aufrufen).
  pub fn install<R: Runtime>(app: &AppHandle<R>) {
    let handle = app.clone();
    let _ = EMIT.set(Box::new(move || {
      let _ = handle.emit("before-exit", ());
    }));
    unsafe {
      let ns_app: *mut AnyObject = msg_send![objc2::class!(NSApplication), sharedApplication];
      let delegate: *mut AnyObject = msg_send![ns_app, delegate];
      if delegate.is_null() {
        eprintln!("Chordweave: kein App-Delegate – Beenden ohne Sichern");
        return;
      }
      let cls: *const AnyClass = objc2::ffi::object_getClass(delegate as *const _) as *const AnyClass;
      let imp: Imp = std::mem::transmute::<extern "C" fn(&AnyObject, Sel, *mut AnyObject) -> usize, Imp>(should_terminate);
      let ok = objc2::ffi::class_addMethod(cls as *mut _, sel!(applicationShouldTerminate:), imp, c"Q@:@".as_ptr());
      if !ok.as_bool() {
        eprintln!("Chordweave: applicationShouldTerminate: nicht ergänzt");
      }
    }
  }
}

#[cfg(target_os = "macos")]
pub use mac::install;

#[cfg(test)]
mod tests {
  use super::{DoneKind, DoneSlot};

  #[test]
  fn second_way_does_not_replace_reply_and_reply_runs_first() {
    let mut slot = DoneSlot::new();
    slot.set(DoneKind::Exit, "exit 1");
    slot.set(DoneKind::Reply, "reply 1");
    slot.set(DoneKind::Exit, "exit 2");
    slot.set(DoneKind::Reply, "reply 2");
    assert_eq!(slot.take(), vec!["reply 1", "exit 1"]);
    assert!(slot.take().is_empty());
  }
}
