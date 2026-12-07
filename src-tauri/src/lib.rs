mod activity;
mod exit;
mod files;
mod menu;
mod midi;
mod window;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    // Zuerst: Eine zweite Instanz (Windows: Doppelklick auf eine Datei; macOS: `open -n`) gibt ihre Dateien an diese
    // ab und endet – zwei Instanzen überschrieben sich gegenseitig Autosave und Dateien.
    .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
      files::opened(app, files::files_from_args(args.into_iter().skip(1), std::path::Path::new(&cwd)));
      window::focus(app);
    }))
    .plugin(tauri_plugin_window_state::Builder::default().build())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_drag::init())
    .invoke_handler(tauri::generate_handler![
      menu::menu_set,
      exit::exit_ready,
      exit::app_quit,
      activity::activity_set,
      files::file_read,
      files::file_write,
      files::file_exists,
      files::file_write_bytes,
      files::files_take_opened,
      files::drag_prepare,
      #[cfg(target_os = "macos")]
      midi::commands::midi_start,
      #[cfg(target_os = "macos")]
      midi::commands::midi_now,
      #[cfg(target_os = "macos")]
      midi::commands::midi_run,
    ])
    .setup(|app| {
      // CoreMIDI-Client auf dem Haupt-Thread (Run-Loop für Änderungsmeldungen).
      #[cfg(target_os = "macos")]
      if let Err(e) = midi::coremidi::init(
        tauri::Manager::path(app).app_data_dir().ok().map(|d| d.join("midi-ports.txt")).as_deref(),
      ) {
        eprintln!("Chordweave: MIDI nicht verfügbar: {e}");
      }
      window::create(app)?;
      menu::forward_events(app.handle());
      files::clean_drag_dir(app.handle());
      // Windows/Linux: per Dateizuordnung übergebene Datei kommt als Startargument (macOS: RunEvent::Opened).
      #[cfg(not(target_os = "macos"))]
      files::opened(
        app.handle(),
        files::files_from_args(std::env::args().skip(1), &std::env::current_dir().unwrap_or_default()),
      );
      #[cfg(target_os = "macos")]
      exit::install(app.handle());
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| match event {
      #[cfg(any(target_os = "macos", target_os = "ios"))]
      tauri::RunEvent::Opened { urls } => {
        files::opened(app, urls.into_iter().filter_map(|u| u.to_file_path().ok()).collect());
      }
      tauri::RunEvent::ExitRequested { api, .. } => {
        if !exit::request(app) {
          api.prevent_exit();
        }
      }
      tauri::RunEvent::WindowEvent { event: tauri::WindowEvent::CloseRequested { api, .. }, .. } => {
        if !exit::request(app) {
          api.prevent_close();
        }
      }
      _ => {}
    });
}
