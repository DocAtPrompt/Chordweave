//! Natives MIDI: reine Teile (Zeit, Warteschlange, Nachrichten) und die CoreMIDI-Anbindung (nur macOS).
//! Windows nutzt das Web MIDI von WebView2 – die reinen Teile sind dort ungenutzt.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

pub mod ids;
pub mod messages;
pub mod queue;
pub mod time;

#[cfg(target_os = "macos")]
pub mod coremidi;
#[cfg(target_os = "macos")]
pub mod commands;
