//! MIDI-Bytes zerlegen: ausgehend prüfen wie Web MIDI (`send` wirft bei ungültigen Daten), eingehend in einzelne
//! Nachrichten aufteilen (Running Status, eingestreute Echtzeit-Bytes; SysEx wird verworfen).

/// Länge einer Nachricht nach ihrem Statusbyte (ohne SysEx).
fn message_len(status: u8) -> Option<usize> {
  match status {
    0x80..=0xBF | 0xE0..=0xEF => Some(3),
    0xC0..=0xDF => Some(2),
    0xF1 | 0xF3 => Some(2),
    0xF2 => Some(3),
    0xF6 | 0xF8..=0xFF => Some(1),
    _ => None, // 0xF0/0xF7 (SysEx), 0xF4/0xF5 (undefiniert), Datenbytes
  }
}

/// Zerlegt ausgehende Bytes in vollständige Nachrichten; Fehler bei unvollständigen/ungültigen Daten oder SysEx
/// (die App sendet kein SysEx).
pub fn split_outgoing(data: &[u8]) -> Result<Vec<Vec<u8>>, String> {
  let mut out = Vec::new();
  let mut i = 0;
  while i < data.len() {
    let st = data[i];
    let len = message_len(st).ok_or_else(|| format!("ungültiges Statusbyte 0x{st:02X} an Stelle {i}"))?;
    if i + len > data.len() {
      return Err(format!("unvollständige Nachricht an Stelle {i}"));
    }
    if data[i + 1..i + len].iter().any(|b| *b >= 0x80) {
      return Err(format!("Datenbyte ≥ 0x80 in der Nachricht an Stelle {i}"));
    }
    out.push(data[i..i + len].to_vec());
    i += len;
  }
  Ok(out)
}

/// Löst die Nachricht etwas, das sonst hinge? Note-Off (8n bzw. 9n mit Velocity 0), „All Sound Off“ (CC 120),
/// „All Notes Off“ (CC 123), Haltepedal bzw. Sostenuto aus (CC 64/66 < 64). Beim Beenden gehen nur sie noch hinaus.
pub fn is_release(data: &[u8]) -> bool {
  match data {
    [st, _, vel] if st & 0xF0 == 0x90 => *vel == 0,
    [st, _, _] if st & 0xF0 == 0x80 => true,
    [st, cc, v] if st & 0xF0 == 0xB0 => matches!(cc, 120 | 123) || (matches!(cc, 64 | 66) && *v < 64),
    _ => false,
  }
}

/// Zerlegt eingehende Bytes eines Pakets in Nachrichten. Running Status wird aufgelöst, Echtzeit-Bytes (F8–FF)
/// dürfen mitten in einer Nachricht stehen, SysEx und unvollständige Reste werden verworfen.
pub fn split_incoming(data: &[u8]) -> Vec<Vec<u8>> {
  let mut out = Vec::new();
  let mut running: Option<u8> = None;
  let mut cur: Vec<u8> = Vec::new();
  let mut need = 0usize;
  let mut in_sysex = false;
  for &b in data {
    if b >= 0xF8 {
      out.push(vec![b]);
      continue;
    }
    if in_sysex {
      if b == 0xF7 {
        in_sysex = false;
      } else if b >= 0x80 {
        in_sysex = false; // SysEx ohne F7 abgebrochen: Byte normal behandeln
      } else {
        continue;
      }
      if b == 0xF7 {
        continue;
      }
    }
    if b >= 0x80 {
      cur.clear();
      if b == 0xF0 {
        in_sysex = true;
        running = None;
        need = 0;
        continue;
      }
      match message_len(b) {
        Some(1) => {
          out.push(vec![b]);
          running = None;
          need = 0;
        }
        Some(len) => {
          cur.push(b);
          need = len - 1;
          running = if b < 0xF0 { Some(b) } else { None };
        }
        None => {
          running = None;
          need = 0;
        }
      }
      continue;
    }
    // Datenbyte
    if need == 0 {
      match running {
        Some(st) => {
          cur.clear();
          cur.push(st);
          need = message_len(st).unwrap() - 1;
        }
        None => continue,
      }
    }
    cur.push(b);
    need -= 1;
    if need == 0 {
      out.push(std::mem::take(&mut cur));
    }
  }
  out
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn outgoing_splits_several_messages() {
    let got = split_outgoing(&[0x90, 60, 100, 0xC0, 5, 0xF8, 0x80, 60, 0]).unwrap();
    assert_eq!(got, vec![vec![0x90, 60, 100], vec![0xC0, 5], vec![0xF8], vec![0x80, 60, 0]]);
  }

  #[test]
  fn outgoing_rejects_bad_data() {
    assert!(split_outgoing(&[0x90, 60]).is_err());
    assert!(split_outgoing(&[60, 100]).is_err());
    assert!(split_outgoing(&[0x90, 60, 0x90]).is_err());
    assert!(split_outgoing(&[0xF0, 1, 0xF7]).is_err());
    assert_eq!(split_outgoing(&[]).unwrap(), Vec::<Vec<u8>>::new());
  }

  #[test]
  fn incoming_running_status() {
    let got = split_incoming(&[0x90, 60, 100, 62, 100, 64, 0]);
    assert_eq!(got, vec![vec![0x90, 60, 100], vec![0x90, 62, 100], vec![0x90, 64, 0]]);
  }

  #[test]
  fn incoming_realtime_inside_message() {
    let got = split_incoming(&[0x90, 60, 0xF8, 100]);
    assert_eq!(got, vec![vec![0xF8], vec![0x90, 60, 100]]);
  }

  #[test]
  fn incoming_drops_sysex_and_keeps_following() {
    let got = split_incoming(&[0xF0, 0x7E, 1, 2, 0xF7, 0xB0, 64, 127]);
    assert_eq!(got, vec![vec![0xB0, 64, 127]]);
  }

  #[test]
  fn incoming_clock_and_song_position() {
    let got = split_incoming(&[0xF2, 0, 1, 0xFA, 0xF8, 0xFC]);
    assert_eq!(got, vec![vec![0xF2, 0, 1], vec![0xFA], vec![0xF8], vec![0xFC]]);
  }

  #[test]
  fn releases_are_note_offs_and_resets() {
    assert!(is_release(&[0x80, 60, 0]));
    assert!(is_release(&[0x8F, 60, 64]));
    assert!(is_release(&[0x90, 60, 0]));
    assert!(!is_release(&[0x90, 60, 1]));
    assert!(is_release(&[0xB0, 123, 0]));
    assert!(is_release(&[0xB3, 120, 0]));
    assert!(is_release(&[0xB0, 64, 0]));
    assert!(!is_release(&[0xB0, 64, 127]));
    assert!(!is_release(&[0xB0, 1, 0]));
    assert!(!is_release(&[0xF8]));
    assert!(!is_release(&[0xC0, 5]));
  }

  #[test]
  fn incoming_drops_incomplete_tail() {
    assert_eq!(split_incoming(&[0x90, 60]), Vec::<Vec<u8>>::new());
  }
}
