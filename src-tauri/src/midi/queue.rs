//! Warteschlange des MIDI-Planers: Nachrichten nach Sollzeit, bei gleicher Sollzeit in Sende-Reihenfolge.

use std::cmp::Reverse;
use std::collections::BinaryHeap;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item {
  pub due: u64,
  pub seq: u64,
  pub port: String,
  pub data: Vec<u8>,
}

impl Ord for Item {
  fn cmp(&self, o: &Self) -> std::cmp::Ordering {
    (self.due, self.seq).cmp(&(o.due, o.seq))
  }
}
impl PartialOrd for Item {
  fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> {
    Some(self.cmp(o))
  }
}

#[derive(Default)]
pub struct Queue {
  heap: BinaryHeap<Reverse<Item>>,
  seq: u64,
}

impl Queue {
  pub fn push(&mut self, due: u64, port: String, data: Vec<u8>) {
    let seq = self.seq;
    self.seq += 1;
    self.heap.push(Reverse(Item { due, seq, port, data }));
  }

  /// Sollzeit der nächsten Nachricht.
  pub fn next_due(&self) -> Option<u64> {
    self.heap.peek().map(|r| r.0.due)
  }

  /// Alle bis `now` fälligen Nachrichten in Reihenfolge.
  pub fn pop_due(&mut self, now: u64) -> Vec<Item> {
    let mut out = Vec::new();
    while self.heap.peek().is_some_and(|r| r.0.due <= now) {
      out.push(self.heap.pop().unwrap().0);
    }
    out
  }

  /// Web MIDI `clear()`: verwirft die noch geplanten Nachrichten eines Ausgangs (Sollzeit nach `now`). Bis `now` fällige
  /// – ohne Zeitstempel bzw. mit vergangener Sollzeit gesendet, im Browser also schon unterwegs – bleiben (sonst gingen
  /// z. B. Note-Offs und Pedal aus verloren, die im selben JS-Durchlauf vor dem `clear()` gesendet wurden).
  pub fn clear_port(&mut self, port: &str, now: u64) {
    self.retain(|i| i.port != port || i.due <= now);
  }

  fn retain(&mut self, keep: impl Fn(&Item) -> bool) {
    let items = std::mem::take(&mut self.heap).into_vec();
    self.heap = items.into_iter().filter(|r| keep(&r.0)).collect();
  }

  /// Beenden: leert die Warteschlange und liefert nur die Nachrichten, die etwas lösen (Note-Offs, Pedal aus …), in
  /// Reihenfolge – sie gehen sofort hinaus, geplante Note-Ons entfallen (sonst hingen Töne in DAW bzw. Synth).
  pub fn take_releases(&mut self) -> Vec<Item> {
    let mut items: Vec<Item> = std::mem::take(&mut self.heap).into_vec().into_iter().map(|r| r.0).collect();
    items.sort();
    items.retain(|i| super::messages::is_release(&i.data));
    items
  }

  /// Verwirft die geplanten Nachrichten aller Ausgänge, die nicht mehr da sind (abgesteckt): Steckt man einen
  /// Ausgang innerhalb des Vorlaufs wieder an, kämen sonst Note-Ons ohne ihre Note-Offs an.
  pub fn clear_vanished(&mut self, old: &[String], current: &[String]) {
    let gone: Vec<&String> = old.iter().filter(|p| !current.contains(p)).collect();
    if !gone.is_empty() {
      self.retain(|i| !gone.contains(&&i.port));
    }
  }

  #[cfg(test)]
  pub fn len(&self) -> usize {
    self.heap.len()
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn ports(items: &[Item]) -> Vec<(&str, u8)> {
    items.iter().map(|i| (i.port.as_str(), i.data[1])).collect()
  }

  #[test]
  fn orders_by_due_then_send_order() {
    let mut q = Queue::default();
    q.push(30, "a".into(), vec![0x90, 3, 1]);
    q.push(10, "a".into(), vec![0x90, 1, 1]);
    q.push(10, "b".into(), vec![0x90, 2, 1]);
    q.push(20, "a".into(), vec![0x80, 1, 0]);
    assert_eq!(q.next_due(), Some(10));
    assert_eq!(ports(&q.pop_due(20)), vec![("a", 1), ("b", 2), ("a", 1)]);
    assert_eq!(q.next_due(), Some(30));
  }

  #[test]
  fn same_due_keeps_send_order_for_many() {
    let mut q = Queue::default();
    for n in 0..50u8 {
      q.push(5, "a".into(), vec![0x90, n, 1]);
    }
    let got: Vec<u8> = q.pop_due(5).iter().map(|i| i.data[1]).collect();
    assert_eq!(got, (0..50).collect::<Vec<u8>>());
  }

  #[test]
  fn nothing_due_yet() {
    let mut q = Queue::default();
    q.push(100, "a".into(), vec![0xF8]);
    assert!(q.pop_due(99).is_empty());
    assert_eq!(q.len(), 1);
  }

  #[test]
  fn take_releases_keeps_only_note_offs_in_order_and_empties() {
    let mut q = Queue::default();
    q.push(30, "a".into(), vec![0x80, 3, 0]);
    q.push(10, "a".into(), vec![0x90, 1, 100]);
    q.push(20, "b".into(), vec![0x90, 2, 0]);
    q.push(20, "a".into(), vec![0xB0, 123, 0]);
    q.push(40, "a".into(), vec![0xF8]);
    let got: Vec<(&str, Vec<u8>)> = q.take_releases().iter().map(|i| (if i.port == "a" { "a" } else { "b" }, i.data.clone())).collect();
    assert_eq!(got, vec![("b", vec![0x90, 2, 0]), ("a", vec![0xB0, 123, 0]), ("a", vec![0x80, 3, 0])]);
    assert_eq!(q.len(), 0);
    assert_eq!(q.next_due(), None);
  }

  #[test]
  fn clear_vanished_drops_only_unplugged_outputs() {
    let mut q = Queue::default();
    q.push(10, "out-1".into(), vec![0x90, 1, 1]);
    q.push(10, "out-2".into(), vec![0x90, 2, 1]);
    q.push(10, "chordweave-out".into(), vec![0x90, 3, 1]);
    q.clear_vanished(&["out-1".into(), "out-2".into()], &["out-2".into(), "out-9".into()]);
    assert_eq!(ports(&q.pop_due(10)), vec![("out-2", 2), ("chordweave-out", 3)]);
  }

  #[test]
  fn clear_port_keeps_other_ports_and_order() {
    let mut q = Queue::default();
    q.push(10, "a".into(), vec![0x90, 1, 1]);
    q.push(10, "b".into(), vec![0x90, 2, 1]);
    q.push(10, "a".into(), vec![0x90, 3, 1]);
    q.push(10, "b".into(), vec![0x90, 4, 1]);
    q.clear_port("a", 5);
    assert_eq!(ports(&q.pop_due(10)), vec![("b", 2), ("b", 4)]);
  }

  #[test]
  fn clear_port_keeps_already_due_messages() {
    // Web MIDI: Was ohne Zeitstempel (0) bzw. mit vergangener Sollzeit gesendet wurde, ist schon unterwegs – clear()
    // verwirft nur Geplantes (z. B. Pedal aus und Note-Offs vor dem allOff beim Beenden).
    let mut q = Queue::default();
    q.push(0, "a".into(), vec![0xB0, 64, 0]);
    q.push(0, "a".into(), vec![0x80, 60, 0]);
    q.push(100, "a".into(), vec![0x90, 1, 1]);
    q.push(150, "a".into(), vec![0x80, 2, 0]);
    q.push(201, "a".into(), vec![0x90, 3, 1]);
    q.clear_port("a", 150);
    let got: Vec<Vec<u8>> = q.pop_due(u64::MAX).into_iter().map(|i| i.data).collect();
    assert_eq!(got, vec![vec![0xB0, 64, 0], vec![0x80, 60, 0], vec![0x90, 1, 1], vec![0x80, 2, 0]]);
  }

  #[test]
  fn clear_vanished_drops_due_messages_too() {
    let mut q = Queue::default();
    q.push(0, "out-1".into(), vec![0x80, 1, 0]);
    q.clear_vanished(&["out-1".into()], &[]);
    assert_eq!(q.len(), 0);
  }
}
