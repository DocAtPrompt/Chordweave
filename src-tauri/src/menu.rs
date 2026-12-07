//! Menüleiste: Die Webansicht beschreibt das Menü (Texte aus i18n, Sperren, „Zuletzt geöffnet“), Rust zeichnet es
//! nur. Klicks auf eigene Einträge gehen als Ereignis `menu` (ID) zurück an die Seite.

use serde::Deserialize;
use tauri::menu::{AboutMetadata, CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Runtime};

#[derive(Deserialize, Debug)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum MenuNode {
  Item { id: String, label: String, accel: Option<String>, enabled: bool },
  /// Abhakbarer Eintrag (Menü „Darstellung“); das Häkchen kommt aus dem Modell der Seite.
  Check { id: String, label: String, accel: Option<String>, enabled: bool, checked: bool },
  Predefined { which: String, label: Option<String> },
  Separator,
  Submenu { label: String, items: Vec<MenuNode>, enabled: Option<bool> },
}

enum Built<R: Runtime> {
  Item(MenuItem<R>),
  Check(CheckMenuItem<R>),
  Predefined(PredefinedMenuItem<R>),
  Submenu(Submenu<R>),
}

impl<R: Runtime> Built<R> {
  fn as_item(&self) -> &dyn IsMenuItem<R> {
    match self {
      Built::Item(i) => i,
      Built::Check(i) => i,
      Built::Predefined(i) => i,
      Built::Submenu(i) => i,
    }
  }
}

fn predefined<R: Runtime>(app: &AppHandle<R>, which: &str, label: Option<&str>) -> tauri::Result<PredefinedMenuItem<R>> {
  match which {
    "about" => {
      let info = app.package_info();
      PredefinedMenuItem::about(
        app,
        label,
        Some(AboutMetadata {
          name: Some(info.name.clone()),
          version: Some(info.version.to_string()),
          website: Some("https://github.com/DocAtPrompt/Chordweave".into()),
          ..Default::default()
        }),
      )
    }
    "services" => PredefinedMenuItem::services(app, label),
    "hide" => PredefinedMenuItem::hide(app, label),
    "hideOthers" => PredefinedMenuItem::hide_others(app, label),
    "showAll" => PredefinedMenuItem::show_all(app, label),
    "quit" => PredefinedMenuItem::quit(app, label),
    "cut" => PredefinedMenuItem::cut(app, label),
    "copy" => PredefinedMenuItem::copy(app, label),
    "paste" => PredefinedMenuItem::paste(app, label),
    "selectAll" => PredefinedMenuItem::select_all(app, label),
    "minimize" => PredefinedMenuItem::minimize(app, label),
    "zoom" => PredefinedMenuItem::maximize(app, label),
    "fullscreen" => PredefinedMenuItem::fullscreen(app, label),
    "closeWindow" => PredefinedMenuItem::close_window(app, label),
    other => Err(tauri::Error::AssetNotFound(format!("unbekannter Menüeintrag {other}"))),
  }
}

fn build<R: Runtime>(app: &AppHandle<R>, node: &MenuNode) -> tauri::Result<Built<R>> {
  Ok(match node {
    MenuNode::Item { id, label, accel, enabled } => {
      Built::Item(MenuItem::with_id(app, id.as_str(), label, *enabled, accel.as_deref())?)
    }
    MenuNode::Check { id, label, accel, enabled, checked } => {
      Built::Check(CheckMenuItem::with_id(app, id.as_str(), label, *enabled, *checked, accel.as_deref())?)
    }
    MenuNode::Predefined { which, label } => Built::Predefined(predefined(app, which, label.as_deref())?),
    MenuNode::Separator => Built::Predefined(PredefinedMenuItem::separator(app)?),
    MenuNode::Submenu { label, items, enabled } => {
      let sub = Submenu::new(app, label, enabled.unwrap_or(true))?;
      for child in items {
        let built = build(app, child)?;
        sub.append(built.as_item())?;
      }
      Built::Submenu(sub)
    }
  })
}

/// Ersetzt die Menüleiste (bei jedem Sprachwechsel, jeder Sperre, jeder Änderung von „Zuletzt geöffnet“).
#[tauri::command]
pub fn menu_set<R: Runtime>(app: AppHandle<R>, menus: Vec<MenuNode>) -> Result<(), String> {
  let menu = Menu::new(&app).map_err(|e| e.to_string())?;
  for node in &menus {
    let built = build(&app, node).map_err(|e| e.to_string())?;
    menu.append(built.as_item()).map_err(|e| e.to_string())?;
  }
  app.set_menu(menu).map_err(|e| e.to_string())?;
  Ok(())
}

/// Leitet Klicks auf eigene Einträge an die Seite weiter.
pub fn forward_events<R: Runtime>(app: &AppHandle<R>) {
  app.on_menu_event(|app, ev| {
    let _ = app.emit("menu", ev.id().0.clone());
  });
}

#[cfg(test)]
mod tests {
  use super::MenuNode;

  #[test]
  fn liest_abhakbare_eintraege_aus_dem_modell() {
    let json = r#"[{"kind":"submenu","label":"Darstellung","items":[
      {"kind":"check","id":"viewPalette","label":"Palette","accel":"CmdOrCtrl+Alt+1","enabled":true,"checked":false},
      {"kind":"item","id":"undo","label":"Widerrufen","enabled":true}]}]"#;
    let menus: Vec<MenuNode> = serde_json::from_str(json).expect("Modell lesbar");
    let MenuNode::Submenu { items, .. } = &menus[0] else { panic!("Untermenü erwartet") };
    match &items[0] {
      MenuNode::Check { id, accel, checked, enabled, .. } => {
        assert_eq!(id, "viewPalette");
        assert_eq!(accel.as_deref(), Some("CmdOrCtrl+Alt+1"));
        assert!(!checked);
        assert!(enabled);
      }
      other => panic!("Check erwartet, war {other:?}"),
    }
    assert!(matches!(&items[1], MenuNode::Item { accel: None, .. }));
  }
}
