//! Bleibende eindeutige IDs der virtuellen Anschlüsse („Chordweave“, „Chordweave In“): Apple empfiehlt, sie über
//! Starts hinweg wiederzuverwenden – DAWs merken sich Anschlüsse an der ID. Gespeichert als kleine Textdatei im
//! App-Datenordner („source=…“, „dest=…“).

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct PortIds {
  pub source: Option<i32>,
  pub dest: Option<i32>,
}

/// Liest die Datei; Unlesbares wird ignoriert (dann vergibt CoreMIDI neue IDs).
pub fn parse_ids(text: &str) -> PortIds {
  let mut ids = PortIds::default();
  for line in text.lines() {
    let Some((k, v)) = line.split_once('=') else { continue };
    let Ok(v) = v.trim().parse::<i32>() else { continue };
    if v == 0 {
      continue;
    }
    match k.trim() {
      "source" => ids.source = Some(v),
      "dest" => ids.dest = Some(v),
      _ => {}
    }
  }
  ids
}

pub fn format_ids(ids: PortIds) -> String {
  let mut out = String::new();
  if let Some(v) = ids.source {
    out.push_str(&format!("source={v}\n"));
  }
  if let Some(v) = ids.dest {
    out.push_str(&format!("dest={v}\n"));
  }
  out
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn round_trip_and_tolerant_parsing() {
    let ids = PortIds { source: Some(-123456), dest: Some(987654) };
    assert_eq!(parse_ids(&format_ids(ids)), ids);
    assert_eq!(parse_ids(""), PortIds::default());
    assert_eq!(parse_ids("source=abc\ndest=0\nfoo=3\nkaputt"), PortIds::default());
    assert_eq!(parse_ids(" dest = 42 \r\n"), PortIds { source: None, dest: Some(42) });
  }
}
