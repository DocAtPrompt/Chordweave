//! Dateien: Projekt lesen/schreiben (Pfade aus den nativen Dialogen bzw. „Zuletzt geöffnet“), per Finder übergebene
//! Dateien, temporäre MIDI-Datei für das Ziehen in die DAW. Datei-Befehle laufen asynchron (nicht auf dem
//! Haupt-Thread: ein großer WAV-Export hielte sonst Oberfläche, Thru und MIDI-Empfang an).

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Runtime};

#[tauri::command(async)]
pub fn file_read(path: String) -> Result<String, String> {
  std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

/// Schreibt über eine temporäre Datei im selben Ordner und benennt sie dann um (kein halb geschriebenes Projekt).
#[tauri::command(async)]
pub fn file_write(path: String, text: String) -> Result<(), String> {
  write_atomic(Path::new(&path), text.as_bytes())
}

/// Atomar schreiben: Inhalt vor dem Umbenennen auf die Platte (`sync_all`, sonst kann nach einem Absturz eine leere
/// Datei übrig bleiben), Rechte der bestehenden Datei übernehmen, bei einem Symlink das Ziel schreiben (die
/// Umbenennung ersetzte sonst den Link durch eine Datei).
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
  use std::io::Write;
  let is_link = std::fs::symlink_metadata(path).map(|m| m.file_type().is_symlink()).unwrap_or(false);
  let target = if is_link { std::fs::canonicalize(path).map_err(|e| e.to_string())? } else { path.to_path_buf() };
  let dir = target.parent().ok_or("kein Ordner")?;
  let name = target.file_name().ok_or("kein Dateiname")?.to_string_lossy();
  let tmp = dir.join(format!(".{name}.tmp"));
  let result = (|| -> std::io::Result<()> {
    let mut f = std::fs::File::create(&tmp)?;
    f.write_all(bytes)?;
    if let Ok(meta) = std::fs::metadata(&target) {
      f.set_permissions(meta.permissions())?;
    }
    f.sync_all()?;
    drop(f);
    std::fs::rename(&tmp, &target)?;
    // Auch die Umbenennung dauerhaft machen (Ordner-Eintrag).
    #[cfg(unix)]
    if let Ok(d) = std::fs::File::open(dir) {
      let _ = d.sync_all();
    }
    Ok(())
  })();
  result.map_err(|e| {
    let _ = std::fs::remove_file(&tmp);
    e.to_string()
  })
}

/// Binärdatei schreiben (Exporte; Rohdaten statt JSON-Zahlenliste, WAV kann groß sein). Pfad im Kopf `path`
/// (URI-kodiert).
#[tauri::command(async)]
pub fn file_write_bytes(request: tauri::ipc::Request<'_>) -> Result<(), String> {
  let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
    return Err("Rohdaten erwartet".into());
  };
  let path = request.headers().get("path").ok_or("Pfad fehlt")?.to_str().map_err(|e| e.to_string())?;
  let path = percent_decode(path)?;
  std::fs::write(&path, data).map_err(|e| e.to_string())
}

fn percent_decode(s: &str) -> Result<String, String> {
  let b = s.as_bytes();
  let mut out = Vec::with_capacity(b.len());
  let mut i = 0;
  while i < b.len() {
    if b[i] == b'%' && i + 2 < b.len() {
      let h = std::str::from_utf8(&b[i + 1..i + 3]).map_err(|e| e.to_string())?;
      out.push(u8::from_str_radix(h, 16).map_err(|e| e.to_string())?);
      i += 3;
    } else {
      out.push(b[i]);
      i += 1;
    }
  }
  String::from_utf8(out).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn file_exists(path: String) -> bool {
  Path::new(&path).is_file()
}

/// Per Finder übergebene Dateien, bis die Seite sie abholt.
static OPENED: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Nimmt Dateien aus „Öffnen mit“/Doppelklick/Dock entgegen (auch vor dem Laden der Seite) und meldet sie der Seite.
pub fn opened<R: Runtime>(app: &AppHandle<R>, paths: Vec<PathBuf>) {
  let paths: Vec<String> = paths.into_iter().map(|p| p.to_string_lossy().into_owned()).collect();
  if paths.is_empty() {
    return;
  }
  OPENED.lock().unwrap().extend(paths);
  let _ = app.emit("files-opened", ());
}

/// Dateien aus Startargumenten (Windows/Linux: Dateizuordnung; zweite Instanz): relative Pfade gegen `cwd`, nur
/// vorhandene Dateien (Schalter u. Ä. fallen weg). `args` ohne den Programmpfad.
pub fn files_from_args(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<PathBuf> {
  args
    .into_iter()
    .filter(|a| !a.is_empty())
    .map(|a| {
      let p = PathBuf::from(a);
      if p.is_absolute() { p } else { cwd.join(p) }
    })
    .filter(|p| p.is_file())
    .collect()
}

#[tauri::command]
pub fn files_take_opened() -> Vec<String> {
  std::mem::take(&mut *OPENED.lock().unwrap())
}

fn drag_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
  Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join("drag"))
}

/// Löscht alte Ziehdateien (beim Start).
pub fn clean_drag_dir<R: Runtime>(app: &AppHandle<R>) {
  if let Ok(dir) = drag_dir(app) {
    let _ = std::fs::remove_dir_all(dir);
  }
}

#[derive(serde::Serialize)]
pub struct DragFile {
  path: String,
  icon: String,
}

/// Legt die MIDI-Datei für das Ziehen in die DAW an (eigener Unterordner je Vorgang, damit der Dateiname frei bleibt).
#[tauri::command(async)]
pub fn drag_prepare<R: Runtime>(app: AppHandle<R>, request: tauri::ipc::Request<'_>) -> Result<DragFile, String> {
  let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
    return Err("Rohdaten erwartet".into());
  };
  let name = percent_decode(request.headers().get("name").ok_or("Name fehlt")?.to_str().map_err(|e| e.to_string())?)?;
  let safe: String = name.chars().map(|c| if matches!(c, '/' | '\\' | ':') { '-' } else { c }).collect();
  let base = drag_dir(&app)?;
  let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis();
  let dir = base.join(stamp.to_string());
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let path = dir.join(safe);
  std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
  let icon = base.join("icon.png");
  if !icon.exists() {
    std::fs::write(&icon, include_bytes!("../icons/32x32.png")).map_err(|e| e.to_string())?;
  }
  Ok(DragFile { path: path.to_string_lossy().into_owned(), icon: icon.to_string_lossy().into_owned() })
}

#[cfg(test)]
mod tests {
  use super::{files_from_args, percent_decode};

  fn temp_dir(tag: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("chordweave-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  #[test]
  fn write_atomic_creates_and_replaces_without_leftovers() {
    let dir = temp_dir("write");
    let file = dir.join("Lied.chordweave");
    super::write_atomic(&file, b"eins").unwrap();
    super::write_atomic(&file, b"zwei").unwrap();
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "zwei");
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
    std::fs::remove_dir_all(&dir).unwrap();
  }

  #[cfg(unix)]
  #[test]
  fn write_atomic_keeps_permissions_and_symlinks() {
    use std::os::unix::fs::PermissionsExt;
    let dir = temp_dir("perm");
    let file = dir.join("Lied.chordweave");
    std::fs::write(&file, "alt").unwrap();
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o640)).unwrap();
    super::write_atomic(&file, b"neu").unwrap();
    assert_eq!(std::fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o640);
    // Symlink: Link bleibt, das Ziel bekommt den Inhalt.
    let link = dir.join("Verweis.chordweave");
    std::os::unix::fs::symlink(&file, &link).unwrap();
    super::write_atomic(&link, b"per Link").unwrap();
    assert!(std::fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "per Link");
    std::fs::remove_dir_all(&dir).unwrap();
  }

  #[test]
  fn args_resolve_relative_paths_and_keep_only_files() {
    let dir = std::env::temp_dir().join(format!("chordweave-args-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("Lied.chordweave");
    std::fs::write(&file, "{}").unwrap();
    let got = files_from_args(
      vec!["Lied.chordweave".into(), "--flag".into(), String::new(), file.to_string_lossy().into_owned(), "fehlt.chordweave".into()],
      &dir,
    );
    assert_eq!(got, vec![file.clone(), file.clone()]);
    std::fs::remove_file(&file).unwrap();
    std::fs::remove_dir(&dir).unwrap();
  }

  #[test]
  fn decodes_utf8_paths() {
    assert_eq!(percent_decode("/Users/a/B%C3%BCro/Lied%201.mid").unwrap(), "/Users/a/Büro/Lied 1.mid");
    assert_eq!(percent_decode("ohne").unwrap(), "ohne");
    assert!(percent_decode("%zz").is_err());
  }
}
