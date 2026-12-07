//! CoreMIDI-Anbindung (nur macOS): Anschlüsse, Empfang, virtuelle Anschlüsse und der eigene Planer.
//!
//! Gesendet wird nie mit Zukunftszeitstempel an CoreMIDI: Der Planer-Thread (Time-Constraint-Policy) hält jede
//! Nachricht bis zu ihrer Sollzeit zurück und sendet sie dann „jetzt“. `clear()` leert nur die Warteschlange –
//! `MIDIFlushOutput` erzeugte eigene Note-Offs und schnitt neu angeschlagene Töne bis ≈ 28 ms ab (Messung 2026-10-06).

#![allow(non_upper_case_globals, deprecated, unsafe_op_in_unsafe_fn)]

use super::ids::{PortIds, format_ids, parse_ids};
use super::messages::{split_incoming, split_outgoing};
use super::queue::Queue;
use super::time::Timebase;
use core_foundation_sys::base::{CFRelease, kCFAllocatorDefault};
use core_foundation_sys::string::{CFStringCreateWithCString, CFStringGetCString, CFStringRef, kCFStringEncodingUTF8};
use coremidi_sys::*;
use serde::Serialize;
use std::collections::HashMap;
use std::ffi::{CString, c_void};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::Duration;

pub const OWN_OUT_ID: &str = "chordweave-out";
pub const OWN_IN_ID: &str = "chordweave-in";
pub const OWN_OUT_NAME: &str = "Chordweave";
pub const OWN_IN_NAME: &str = "Chordweave In";

unsafe extern "C" {
  fn mach_wait_until(deadline: u64) -> i32;
}

static TIMEBASE: OnceLock<Timebase> = OnceLock::new();

pub fn timebase() -> Timebase {
  *TIMEBASE.get_or_init(|| {
    let mut info = libc::mach_timebase_info { numer: 0, denom: 0 };
    unsafe { libc::mach_timebase_info(&mut info) };
    Timebase { numer: info.numer as u64, denom: info.denom as u64 }
  })
}

pub fn now_ticks() -> u64 {
  unsafe { libc::mach_absolute_time() }
}

/// Host-Zeit in Millisekunden (Zeitbasis der Befehle).
pub fn now_ms() -> f64 {
  timebase().ticks_to_ms(now_ticks())
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PortInfo {
  pub id: String,
  pub name: String,
  pub manufacturer: String,
  /// "input" oder "output" aus Sicht der App.
  pub kind: &'static str,
}

#[derive(Serialize, Clone, Debug)]
pub struct Incoming {
  pub time: f64,
  pub data: Vec<u8>,
}

/// Ereignisse an die Webansicht; eine Paketliste eines Eingangs = ein Ereignis (nicht eines je Nachricht).
#[derive(Serialize, Clone, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum MidiEvent {
  Messages { port: String, items: Vec<Incoming> },
  Ports { ports: Vec<PortInfo> },
}

/// Die eigenen virtuellen Anschlüsse, soweit angelegt (Eingang „Chordweave In“, Ausgang „Chordweave“) – ein nicht
/// angelegter darf nicht in der Liste stehen, sonst wählte die App ihn vor und alles ginge still verloren.
pub fn own_ports(has_source: bool, has_dest: bool) -> (Option<PortInfo>, Option<PortInfo>) {
  let input = has_dest.then(|| PortInfo { id: OWN_IN_ID.into(), name: OWN_IN_NAME.into(), manufacturer: String::new(), kind: "input" });
  let output =
    has_source.then(|| PortInfo { id: OWN_OUT_ID.into(), name: OWN_OUT_NAME.into(), manufacturer: String::new(), kind: "output" });
  (input, output)
}

pub type Emit = Arc<dyn Fn(MidiEvent) + Send + Sync>;

struct Shared {
  queue: Mutex<Queue>,
  wake: Condvar,
  /// Ausgänge der App: ID → Endpunkt (fremde Ziele); der eigene virtuelle Ausgang ist `own_source`.
  outputs: Mutex<HashMap<String, MIDIEndpointRef>>,
  emit: Mutex<Option<Emit>>,
  #[allow(dead_code)]
  client: MIDIClientRef,
  out_port: MIDIPortRef,
  in_port: MIDIPortRef,
  own_source: MIDIEndpointRef,
  own_dest: MIDIEndpointRef,
  /// Verbundene Quellen: eindeutige ID → Endpunkt.
  connected: Mutex<HashMap<i32, MIDIEndpointRef>>,
}

unsafe impl Send for Shared {}
unsafe impl Sync for Shared {}

static BACKEND: OnceLock<Result<Arc<Shared>, String>> = OnceLock::new();

fn cfstr(s: &str) -> CFStringRef {
  let c = CString::new(s).unwrap();
  unsafe { CFStringCreateWithCString(kCFAllocatorDefault, c.as_ptr(), kCFStringEncodingUTF8) }
}

fn string_prop(obj: MIDIObjectRef, prop: CFStringRef) -> Option<String> {
  unsafe {
    let mut s: CFStringRef = std::ptr::null();
    if MIDIObjectGetStringProperty(obj, prop, &mut s) != 0 || s.is_null() {
      return None;
    }
    let mut buf = [0 as std::ffi::c_char; 1024];
    let ok = CFStringGetCString(s, buf.as_mut_ptr(), buf.len() as _, kCFStringEncodingUTF8);
    CFRelease(s as *const c_void);
    if ok == 0 {
      return None;
    }
    Some(std::ffi::CStr::from_ptr(buf.as_ptr()).to_string_lossy().into_owned())
  }
}

fn unique_id(obj: MIDIObjectRef) -> i32 {
  let mut v: i32 = 0;
  unsafe { MIDIObjectGetIntegerProperty(obj, kMIDIPropertyUniqueID, &mut v) };
  v
}

fn endpoint_info(e: MIDIEndpointRef, kind: &'static str, prefix: &str) -> PortInfo {
  let name = unsafe { string_prop(e, kMIDIPropertyDisplayName).or_else(|| string_prop(e, kMIDIPropertyName)) };
  PortInfo {
    id: format!("{prefix}{}", unique_id(e)),
    name: name.unwrap_or_else(|| "MIDI".into()),
    manufacturer: unsafe { string_prop(e, kMIDIPropertyManufacturer) }.unwrap_or_default(),
    kind,
  }
}

/// Paketliste in einem 4-Byte-ausgerichteten Puffer (`MIDIPacket` ist `packed(4)`).
struct PacketList {
  buf: Vec<u32>,
  cur: *mut MIDIPacket,
}

impl PacketList {
  fn new() -> Self {
    let mut buf = vec![0u32; 4096];
    let cur = unsafe { MIDIPacketListInit(buf.as_mut_ptr() as *mut MIDIPacketList) };
    PacketList { buf, cur }
  }

  /// false, wenn die Liste voll ist.
  fn add(&mut self, ts: u64, data: &[u8]) -> bool {
    let p = unsafe {
      MIDIPacketListAdd(
        self.buf.as_mut_ptr() as *mut MIDIPacketList,
        (self.buf.len() * 4) as _,
        self.cur,
        ts,
        data.len() as _,
        data.as_ptr(),
      )
    };
    if p.is_null() {
      return false;
    }
    self.cur = p;
    true
  }

  fn ptr(&self) -> *const MIDIPacketList {
    self.buf.as_ptr() as *const MIDIPacketList
  }
}

unsafe fn for_each_packet(list: *const MIDIPacketList, mut f: impl FnMut(u64, &[u8])) {
  let n = (*list).numPackets;
  let mut p = std::ptr::addr_of!((*list).packet) as *const MIDIPacket;
  for _ in 0..n {
    let ts = std::ptr::addr_of!((*p).timeStamp).read_unaligned();
    let len = std::ptr::addr_of!((*p).length).read_unaligned() as usize;
    let data = std::slice::from_raw_parts(std::ptr::addr_of!((*p).data) as *const u8, len);
    f(ts, data);
    p = MIDIPacketNext(p);
  }
}

fn emit(sh: &Shared, ev: MidiEvent) {
  let cb = sh.emit.lock().unwrap().clone();
  if let Some(cb) = cb {
    cb(ev);
  }
}

fn deliver(port: String, list: *const MIDIPacketList) {
  let Some(Ok(sh)) = BACKEND.get() else { return };
  let tb = timebase();
  let mut items = Vec::new();
  unsafe {
    for_each_packet(list, |ts, data| {
      let t = if ts == 0 { now_ticks() } else { ts };
      for m in split_incoming(data) {
        items.push(Incoming { time: tb.ticks_to_ms(t), data: m });
      }
    })
  };
  if !items.is_empty() {
    emit(sh, MidiEvent::Messages { port, items });
  }
}

unsafe extern "C" fn read_input(list: *const MIDIPacketList, _port_ref: *mut c_void, src_ref: *mut c_void) {
  deliver(format!("in-{}", src_ref as isize as i32), list);
}

unsafe extern "C" fn read_own_dest(list: *const MIDIPacketList, _r: *mut c_void, _s: *mut c_void) {
  deliver(OWN_IN_ID.into(), list);
}

unsafe extern "C" fn notify(msg: *const MIDINotification, _r: *mut c_void) {
  if (*msg).messageID as u32 == kMIDIMsgSetupChanged as u32 {
    if let Some(Ok(sh)) = BACKEND.get() {
      refresh(sh);
    }
  }
}

/// Liste neu aufbauen, Quellen (ab)verbinden, Ausgänge zuordnen und melden.
fn refresh(sh: &Shared) {
  let ports = scan(sh);
  emit(sh, MidiEvent::Ports { ports });
}

fn scan(sh: &Shared) -> Vec<PortInfo> {
  let mut ports = Vec::new();
  let mut outs = HashMap::new();
  unsafe {
    let mut seen = HashMap::new();
    for i in 0..MIDIGetNumberOfSources() {
      let e = MIDIGetSource(i);
      if e == sh.own_source || e == 0 {
        continue;
      }
      let info = endpoint_info(e, "input", "in-");
      seen.insert(unique_id(e), e);
      ports.push(info);
    }
    let (own_in, own_out) = own_ports(sh.own_source != 0, sh.own_dest != 0);
    ports.extend(own_in);
    {
      let mut connected = sh.connected.lock().unwrap();
      for (uid, e) in connected.iter() {
        if seen.get(uid) != Some(e) {
          MIDIPortDisconnectSource(sh.in_port, *e);
        }
      }
      connected.retain(|uid, e| seen.get(uid) == Some(e));
      for (uid, e) in seen {
        if !connected.contains_key(&uid) {
          MIDIPortConnectSource(sh.in_port, e, uid as isize as *mut c_void);
          connected.insert(uid, e);
        }
      }
    }
    for i in 0..MIDIGetNumberOfDestinations() {
      let e = MIDIGetDestination(i);
      if e == sh.own_dest || e == 0 {
        continue;
      }
      let info = endpoint_info(e, "output", "out-");
      outs.insert(info.id.clone(), e);
      ports.push(info);
    }
    ports.extend(own_out);
  }
  let mut old = sh.outputs.lock().unwrap();
  let old_ids: Vec<String> = old.keys().cloned().collect();
  let new_ids: Vec<String> = outs.keys().cloned().collect();
  *old = outs;
  drop(old);
  sh.queue.lock().unwrap().clear_vanished(&old_ids, &new_ids);
  ports
}

/// Gespeicherte eindeutige ID setzen (Kollision o. Ä. wird hingenommen – dann bleibt die von CoreMIDI vergebene) und
/// die tatsächliche zurückgeben.
unsafe fn keep_unique_id(obj: MIDIObjectRef, saved: Option<i32>) -> Option<i32> {
  if obj == 0 {
    return saved;
  }
  if let Some(id) = saved {
    MIDIObjectSetIntegerProperty(obj, kMIDIPropertyUniqueID, id);
  }
  Some(unique_id(obj)).filter(|v| *v != 0)
}

/// Legt Client, Ports, virtuelle Anschlüsse und den Planer an. Muss auf einem Thread mit laufender CFRunLoop
/// (Haupt-Thread) aufgerufen werden, sonst kommen keine Änderungsmeldungen. `ids_file`: bleibende IDs der virtuellen
/// Anschlüsse (nur beim ersten Aufruf von Belang).
pub fn init(ids_file: Option<&std::path::Path>) -> Result<(), String> {
  BACKEND
    .get_or_init(|| unsafe {
      let mut client: MIDIClientRef = 0;
      let st = MIDIClientCreate(cfstr("Chordweave"), Some(notify), std::ptr::null_mut(), &mut client);
      if st != 0 {
        return Err(format!("MIDIClientCreate: {st}"));
      }
      let mut out_port: MIDIPortRef = 0;
      let st = MIDIOutputPortCreate(client, cfstr("Chordweave Out"), &mut out_port);
      if st != 0 {
        return Err(format!("MIDIOutputPortCreate: {st}"));
      }
      let mut in_port: MIDIPortRef = 0;
      let st = MIDIInputPortCreate(client, cfstr("Chordweave In"), Some(read_input), std::ptr::null_mut(), &mut in_port);
      if st != 0 {
        return Err(format!("MIDIInputPortCreate: {st}"));
      }
      let mut own_source: MIDIEndpointRef = 0;
      if MIDISourceCreate(client, cfstr(OWN_OUT_NAME), &mut own_source) != 0 {
        own_source = 0;
        eprintln!("Chordweave: virtueller Ausgang nicht verfügbar");
      }
      let mut own_dest: MIDIEndpointRef = 0;
      if MIDIDestinationCreate(client, cfstr(OWN_IN_NAME), Some(read_own_dest), std::ptr::null_mut(), &mut own_dest) != 0 {
        own_dest = 0;
        eprintln!("Chordweave: virtueller Eingang nicht verfügbar");
      }
      if let Some(file) = ids_file {
        let saved = parse_ids(&std::fs::read_to_string(file).unwrap_or_default());
        let now = PortIds { source: keep_unique_id(own_source, saved.source), dest: keep_unique_id(own_dest, saved.dest) };
        if now != saved {
          if let Some(dir) = file.parent() {
            let _ = std::fs::create_dir_all(dir);
          }
          let _ = std::fs::write(file, format_ids(now));
        }
      }
      let sh = Arc::new(Shared {
        queue: Mutex::new(Queue::default()),
        wake: Condvar::new(),
        outputs: Mutex::new(HashMap::new()),
        emit: Mutex::new(None),
        client,
        out_port,
        in_port,
        own_source,
        own_dest,
        connected: Mutex::new(HashMap::new()),
      });
      scan(&sh);
      let sh2 = sh.clone();
      std::thread::Builder::new()
        .name("midi-planer".into())
        .spawn(move || run_scheduler(sh2))
        .map_err(|e| e.to_string())?;
      Ok(sh)
    })
    .as_ref()
    .map(|_| ())
    .map_err(|e| e.clone())
}

fn backend() -> Result<&'static Arc<Shared>, String> {
  match BACKEND.get() {
    Some(Ok(sh)) => Ok(sh),
    Some(Err(e)) => Err(e.clone()),
    None => Err("MIDI nicht gestartet".into()),
  }
}

/// Setzt den Empfänger für Ereignisse und liefert die aktuelle Anschlussliste.
pub fn start(cb: Emit) -> Result<Vec<PortInfo>, String> {
  let sh = backend()?;
  *sh.emit.lock().unwrap() = Some(cb);
  Ok(scan(sh))
}

pub struct SendItem {
  pub port: String,
  /// Sollzeit in Host-Millisekunden; ≤ jetzt bzw. 0 = sofort.
  pub at: f64,
  pub data: Vec<u8>,
}

pub enum Op {
  Send(SendItem),
  Clear(String),
}

/// Prüft alle Sendungen (alles oder nichts, wie ein einzelnes `send`) und führt die Operationen der Reihe nach aus.
pub fn run(ops: Vec<Op>) -> Result<(), String> {
  let sh = backend()?;
  let tb = timebase();
  enum Checked {
    Send(String, u64, Vec<Vec<u8>>),
    Clear(String),
  }
  let mut checked = Vec::with_capacity(ops.len());
  for op in ops {
    checked.push(match op {
      Op::Send(it) => Checked::Send(it.port, tb.ms_to_ticks(it.at), split_outgoing(&it.data)?),
      Op::Clear(port) => Checked::Clear(port),
    });
  }
  let mut q = sh.queue.lock().unwrap();
  for c in checked {
    match c {
      Checked::Send(port, due, msgs) => {
        for m in msgs {
          q.push(due, port.clone(), m);
        }
      }
      // Wie Web MIDI: bereits Fälliges (auch Sofort-Nachrichten davor im selben Stapel) gilt als gesendet.
      Checked::Clear(port) => q.clear_port(&port, now_ticks()),
    }
  }
  sh.wake.notify_one();
  Ok(())
}

/// Beenden: geplante Note-Offs (und Pedal aus, All Notes Off) sofort senden, alles andere verwerfen – der Planer
/// endet mit dem Prozess, Töne blieben sonst in DAW bzw. Synth hängen.
pub fn flush_for_exit() {
  let Some(Ok(sh)) = BACKEND.get() else { return };
  let items = sh.queue.lock().unwrap().take_releases();
  dispatch(sh, items);
}

fn set_time_constraint() -> i32 {
  let tb = timebase();
  unsafe {
    let mut pol = libc::thread_time_constraint_policy {
      period: tb.ms_to_ticks(1.0) as u32,
      computation: tb.ms_to_ticks(0.1) as u32,
      constraint: tb.ms_to_ticks(0.5) as u32,
      preemptible: 1,
    };
    libc::thread_policy_set(
      libc::pthread_mach_thread_np(libc::pthread_self()),
      libc::THREAD_TIME_CONSTRAINT_POLICY as u32,
      &mut pol as *mut _ as *mut i32,
      libc::THREAD_TIME_CONSTRAINT_POLICY_COUNT,
    )
  }
}

fn run_scheduler(sh: Arc<Shared>) {
  let kr = set_time_constraint();
  if kr != 0 {
    eprintln!("Chordweave: Time-Constraint-Policy nicht gesetzt ({kr})");
  }
  let tb = timebase();
  // Die letzte ≈ 1 ms vor der Sollzeit wartet der Thread per mach_wait_until (genauer als Condvar, aber nicht
  // unterbrechbar – eine Sofort-Nachricht wartet höchstens so lange).
  let spin = tb.ms_to_ticks(1.0);
  let mut q = sh.queue.lock().unwrap();
  loop {
    match q.next_due() {
      None => q = sh.wake.wait(q).unwrap(),
      Some(due) => {
        let now = now_ticks();
        if due > now + spin {
          let wait = tb.ticks_to_ms(due - now - spin);
          q = sh.wake.wait_timeout(q, Duration::from_secs_f64(wait / 1000.0)).unwrap().0;
          continue;
        }
        if due > now {
          drop(q);
          unsafe { mach_wait_until(due) };
          q = sh.queue.lock().unwrap();
        }
        // Nach dem Warten neu prüfen: ein clear() kann die Nachrichten verworfen haben.
        let items = q.pop_due(now_ticks());
        drop(q);
        dispatch(&sh, items);
        q = sh.queue.lock().unwrap();
      }
    }
  }
}

fn dispatch(sh: &Shared, items: Vec<super::queue::Item>) {
  if items.is_empty() {
    return;
  }
  let outputs = sh.outputs.lock().unwrap().clone();
  // Reihenfolge je Ausgang erhalten: aufeinanderfolgende Nachrichten an denselben Ausgang in eine Paketliste.
  let mut i = 0;
  while i < items.len() {
    let port = items[i].port.clone();
    let mut pl = PacketList::new();
    while i < items.len() && items[i].port == port {
      if !pl.add(0, &items[i].data) {
        break;
      }
      i += 1;
    }
    unsafe {
      if port == OWN_OUT_ID {
        if sh.own_source != 0 {
          MIDIReceived(sh.own_source, pl.ptr());
        }
      } else if let Some(dest) = outputs.get(&port) {
        MIDISend(sh.out_port, *dest, pl.ptr());
      }
      // Unbekannter/abgesteckter Ausgang: still verwerfen (wie Web MIDI).
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn own_ports_only_when_created() {
    let (i, o) = own_ports(true, true);
    assert_eq!(i.unwrap().name, OWN_IN_NAME);
    assert_eq!(o.unwrap().id, OWN_OUT_ID);
    assert_eq!(own_ports(false, true).1, None);
    assert_eq!(own_ports(true, false).0, None);
  }

  #[test]
  fn messages_event_is_one_per_packet_list() {
    let ev = MidiEvent::Messages {
      port: "in-1".into(),
      items: vec![Incoming { time: 1.5, data: vec![0x90, 60, 1] }, Incoming { time: 1.5, data: vec![0xF8] }],
    };
    assert_eq!(
      serde_json::to_string(&ev).unwrap(),
      r#"{"type":"messages","port":"in-1","items":[{"time":1.5,"data":[144,60,1]},{"time":1.5,"data":[248]}]}"#
    );
  }
}
