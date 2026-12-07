//! Tauri-Befehle der MIDI-Nachbildung (Gegenstück: `src/platform/desktop/midiShim.ts`).

use super::coremidi::{self, MidiEvent, PortInfo, SendItem};
use serde::Deserialize;
use std::sync::Arc;
use tauri::ipc::Channel;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Started {
  ports: Vec<PortInfo>,
  now: f64,
}

/// Verbindet die Webansicht: Ereignisse (Nachrichten, Anschlussliste) gehen über `events`.
#[tauri::command]
pub fn midi_start(events: Channel<MidiEvent>) -> Result<Started, String> {
  coremidi::init(None)?;
  let ports = coremidi::start(Arc::new(move |ev| {
    let _ = events.send(ev);
  }))?;
  Ok(Started { ports, now: coremidi::now_ms() })
}

#[tauri::command]
pub fn midi_now() -> f64 {
  coremidi::now_ms()
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Op {
  Send { port: String, at: f64, data: Vec<u8> },
  Clear { port: String },
}

/// Sendungen und `clear()` in der Reihenfolge der Webansicht (ein Aufruf je JavaScript-Durchlauf).
#[tauri::command]
pub fn midi_run(ops: Vec<Op>) -> Result<(), String> {
  coremidi::run(
    ops
      .into_iter()
      .map(|o| match o {
        Op::Send { port, at, data } => coremidi::Op::Send(SendItem { port, at, data }),
        Op::Clear { port } => coremidi::Op::Clear(port),
      })
      .collect(),
  )
}
