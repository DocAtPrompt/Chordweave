/**
 * Nachbildung von Web MIDI für die Desktop-App (macOS): WebKit hat kein Web MIDI, das Rust-Modul spricht CoreMIDI an.
 * Die App nutzt weiter `navigator.requestMIDIAccess()`; diese Datei stellt die benutzten Teile bereit (Ein-/Ausgänge,
 * `send(data, timestamp)`, `clear()`, `onmidimessage`, `statechange`). Der Kern ist rein und über `MidiTransport`
 * testbar; `installMidiShim` verbindet ihn mit den Tauri-Befehlen.
 */

export interface PortInfo {
  id: string;
  name: string;
  manufacturer: string;
  kind: "input" | "output";
}

/** Empfang: eine Paketliste eines Eingangs je Ereignis (ein Kanal-Ereignis statt eines je Nachricht). */
export type TransportEvent =
  | { type: "messages"; port: string; items: { time: number; data: number[] }[] }
  | { type: "ports"; ports: PortInfo[] };

export type TransportOp = { op: "send"; port: string; at: number; data: number[] } | { op: "clear"; port: string };

/** Rust-Seite: Zeiten in Host-Millisekunden. */
export interface MidiTransport {
  start(onEvent: (e: TransportEvent) => void): Promise<{ ports: PortInfo[]; now: number }>;
  now(): Promise<number>;
  /** Führt Operationen der Reihe nach aus (alles oder nichts bei ungültigen Daten). */
  run(ops: TransportOp[]): Promise<void>;
}

export interface ShimOptions {
  /** Zeitbasis der App (Standard `performance.now()`). */
  perfNow?: () => number;
  /** Abstand der Uhrabgleiche in ms (0 = nur beim Start). */
  resyncMs?: number;
  /** Auflösung von `perfNow` in ms (WKWebView: 1 ms). */
  resolutionMs?: number;
  onError?: (err: unknown) => void;
}

/** Länge einer Nachricht nach dem Statusbyte; null = ungültig bzw. SysEx (sendet die App nicht). */
function messageLength(status: number): number | null {
  if (status >= 0x80 && status <= 0xbf) return 3;
  if (status >= 0xc0 && status <= 0xdf) return 2;
  if (status >= 0xe0 && status <= 0xef) return 3;
  if (status === 0xf1 || status === 0xf3) return 2;
  if (status === 0xf2) return 3;
  if (status === 0xf6 || status >= 0xf8) return 1;
  return null;
}

/** Prüft ausgehende Daten wie Web MIDI (wirft `TypeError`; technische Meldung wie die des Browsers, englisch). */
export function validateMidiData(data: ArrayLike<number>): number[] {
  const bytes = Array.from(data);
  let i = 0;
  while (i < bytes.length) {
    const st = bytes[i];
    const len = Number.isInteger(st) && st >= 0 && st <= 255 ? messageLength(st) : null;
    if (len === null) throw new TypeError(`Invalid MIDI status byte at index ${i}`);
    if (i + len > bytes.length) throw new TypeError(`Incomplete MIDI message at index ${i}`);
    for (let k = i + 1; k < i + len; k++) {
      const b = bytes[k];
      if (!Number.isInteger(b) || b < 0 || b > 0x7f) throw new TypeError(`Invalid MIDI data byte at index ${k}`);
    }
    i += len;
  }
  return bytes;
}

class ShimPort extends EventTarget {
  state: "connected" | "disconnected" = "connected";
  readonly connection = "open";
  readonly version = "";
  onstatechange: ((e: Event) => void) | null = null;
  constructor(
    readonly id: string,
    public name: string,
    public manufacturer: string,
    readonly type: "input" | "output",
  ) {
    super();
  }
  open(): Promise<this> {
    return Promise.resolve(this);
  }
  close(): Promise<this> {
    return Promise.resolve(this);
  }
}

class ShimInput extends ShimPort {
  onmidimessage: ((e: MIDIMessageEvent) => void) | null = null;
  constructor(id: string, name: string, manufacturer: string) {
    super(id, name, manufacturer, "input");
  }
  deliver(data: Uint8Array, timeStamp: number): void {
    const ev = new Event("midimessage") as Event & { data: Uint8Array; timeStamp: number };
    Object.defineProperty(ev, "data", { value: data });
    Object.defineProperty(ev, "timeStamp", { value: timeStamp });
    this.onmidimessage?.(ev as unknown as MIDIMessageEvent);
    this.dispatchEvent(ev);
  }
}

class ShimOutput extends ShimPort {
  constructor(
    id: string,
    name: string,
    manufacturer: string,
    private readonly core: ShimCore,
  ) {
    super(id, name, manufacturer, "output");
  }
  send(data: ArrayLike<number>, timestamp?: number): void {
    const bytes = validateMidiData(data);
    if (this.state === "disconnected") return;
    this.core.enqueue({ op: "send", port: this.id, at: this.core.toHost(timestamp), data: bytes });
  }
  clear(): void {
    this.core.enqueue({ op: "clear", port: this.id });
  }
}

/**
 * Schätzt einen festen Versatz aus Schranken: Jede Messung liefert ein Intervall, in dem der wahre Wert liegen muss;
 * der Schnitt aller Intervalle wird mit jeder Messung enger, sein Mittelpunkt ist der Schätzwert. Widerspricht eine
 * Messung um mehr als `tolerance` (z. B. nach dem Ruhezustand), beginnt die Schätzung neu; ein kleinerer Widerspruch
 * (Rundung) zieht den Wert auf die Mitte zwischen beiden.
 */
export class OffsetBounds {
  private lo = 0;
  private hi = 0;
  private known = false;

  constructor(private readonly tolerance: number) {}

  add(lo: number, hi: number): void {
    if (!this.known) {
      [this.lo, this.hi, this.known] = [lo, hi, true];
      return;
    }
    const nlo = Math.max(this.lo, lo);
    const nhi = Math.min(this.hi, hi);
    if (nlo <= nhi) [this.lo, this.hi] = [nlo, nhi];
    else if (nlo - nhi > this.tolerance) [this.lo, this.hi] = [lo, hi];
    else this.lo = this.hi = (nlo + nhi) / 2;
  }

  get value(): number | null {
    return this.known ? (this.lo + this.hi) / 2 : null;
  }
}

class ShimCore {
  offset = 0;
  /** Versatz Host-Zeit − App-Zeit; beide Uhren sind mach_absolute_time, es gibt keine Drift. */
  private readonly bounds = new OffsetBounds(2);
  private pending: TransportOp[] = [];
  private flushQueued = false;
  /**
   * Höchstens ein Aufruf an Rust unterwegs; was inzwischen anfällt, geht danach in einem Aufruf (sonst staute sich bei
   * Sendungen schneller als der IPC-Rundlauf eine Kette auf). Ein `clear` überholt nie eine frühere Sendung.
   */
  private inFlight: Promise<void> | null = null;

  constructor(
    private readonly transport: MidiTransport,
    private readonly perfNow: () => number,
    private readonly resolution: number,
    private readonly onError: (err: unknown) => void,
  ) {}

  /** App-Zeit (performance.now) → Host-Zeit; ohne Zeitstempel oder in der Vergangenheit = 0 (sofort). */
  toHost(timestamp?: number): number {
    if (timestamp === undefined || !(timestamp > this.perfNow())) return 0;
    return timestamp + this.offset;
  }

  toPerf(hostMs: number): number {
    return hostMs - this.offset;
  }

  /**
   * Uhrabgleich: Die Host-Zeit wurde zwischen t0 und t1 (App-Zeit, Raster `resolution`) gelesen → Versatz ∈
   * [host − t1 − resolution, host − t0]. Kurze Rundläufe engen ein, lange schaden nicht.
   */
  async sync(): Promise<void> {
    const t0 = this.perfNow();
    const host = await this.transport.now();
    const t1 = this.perfNow();
    this.bounds.add(host - t1 - this.resolution, host - t0);
    this.offset = this.bounds.value ?? this.offset;
  }

  enqueue(op: TransportOp): void {
    this.pending.push(op);
    if (this.flushQueued || this.inFlight) return;
    this.flushQueued = true;
    queueMicrotask(() => {
      this.flushQueued = false;
      this.pump();
    });
  }

  /** Schickt alles Ausstehende in einem Aufruf, sofern keiner unterwegs ist; danach den Rest. */
  private pump(): void {
    if (this.inFlight || !this.pending.length) return;
    const ops = this.pending;
    this.pending = [];
    this.inFlight = this.transport
      .run(ops)
      .catch((err) => this.onError(err))
      .finally(() => {
        this.inFlight = null;
        this.pump();
      });
  }

  /** Schickt Ausstehendes sofort und wartet, bis Rust alles übernommen hat (vor dem Beenden). */
  async drain(): Promise<void> {
    this.pump();
    while (this.inFlight) {
      await this.inFlight;
      this.pump();
    }
  }
}

class ShimAccess extends EventTarget {
  readonly inputs = new Map<string, ShimInput>();
  readonly outputs = new Map<string, ShimOutput>();
  readonly sysexEnabled = false;
  onstatechange: ((e: Event) => void) | null = null;

  constructor(private readonly core: ShimCore) {
    super();
  }

  setPorts(ports: PortInfo[], notify: boolean): void {
    const next = new Map(ports.map((p) => [p.id, p]));
    for (const map of [this.inputs, this.outputs] as Map<string, ShimPort>[]) {
      for (const [id, port] of [...map]) {
        const info = next.get(id);
        if (info && info.kind === port.type) {
          port.name = info.name;
          port.manufacturer = info.manufacturer;
          continue;
        }
        port.state = "disconnected";
        map.delete(id);
        if (notify) this.fire(port);
      }
    }
    for (const p of ports) {
      const map = (p.kind === "input" ? this.inputs : this.outputs) as Map<string, ShimPort>;
      if (map.has(p.id)) continue;
      const port =
        p.kind === "input"
          ? new ShimInput(p.id, p.name, p.manufacturer)
          : new ShimOutput(p.id, p.name, p.manufacturer, this.core);
      map.set(p.id, port);
      if (notify) this.fire(port);
    }
  }

  private fire(port: ShimPort): void {
    const ev = new Event("statechange") as Event & { port: ShimPort };
    Object.defineProperty(ev, "port", { value: port });
    this.onstatechange?.(ev);
    this.dispatchEvent(ev);
    port.onstatechange?.(ev);
    port.dispatchEvent(new Event("statechange"));
  }

  receive(portId: string, items: { time: number; data: number[] }[]): void {
    const input = this.inputs.get(portId);
    if (!input) return;
    for (const m of items) input.deliver(new Uint8Array(m.data), this.core.toPerf(m.time));
  }
}

export interface MidiShim {
  access: MIDIAccess;
  /** Beendet den regelmäßigen Uhrabgleich. */
  dispose(): void;
  /** Schickt Ausstehendes sofort und wartet, bis Rust alles übernommen hat (vor dem Beenden). */
  drain(): Promise<void>;
  /** Ein Uhrabgleich (sonst regelmäßig nach `resyncMs`). */
  sync(): Promise<void>;
}

/** Startet die Verbindung zu Rust und baut das `MIDIAccess`-Objekt. */
export async function createMidiAccess(transport: MidiTransport, opts: ShimOptions = {}): Promise<MidiShim> {
  const perfNow = opts.perfNow ?? (() => performance.now());
  const onError = opts.onError ?? ((err) => console.error("MIDI (nativ):", err));
  const core = new ShimCore(transport, perfNow, opts.resolutionMs ?? 1, onError);
  const access = new ShimAccess(core);
  const early: TransportEvent[] = [];
  let ready = false;
  const handle = (e: TransportEvent) => {
    if (!ready) {
      early.push(e);
      return;
    }
    if (e.type === "ports") access.setPorts(e.ports, true);
    else access.receive(e.port, e.items);
  };
  let started: { ports: PortInfo[]; now: number };
  try {
    started = await transport.start(handle);
  } catch (err) {
    // CoreMIDI nicht verfügbar: wie ein Browser ohne Web MIDI („nicht verfügbar“, nicht „verweigert“).
    throw new DOMException(String(err), "NotSupportedError");
  }
  for (let i = 0; i < 3; i++) await core.sync();
  access.setPorts(started.ports, false);
  ready = true;
  for (const e of early.splice(0)) handle(e);
  const resync = opts.resyncMs ?? 5000;
  const timer = resync > 0 ? setInterval(() => core.sync().catch(onError), resync) : null;
  return {
    access: access as unknown as MIDIAccess,
    dispose: () => {
      if (timer) clearInterval(timer);
    },
    drain: () => core.drain(),
    sync: () => core.sync(),
  };
}

/** Die gemeinsame Verbindung (null, solange keine Nachbildung angefragt wurde). */
let shared: Promise<MidiShim> | null = null;

/**
 * Vor dem Beenden: Ausstehende Sendungen (Note-Offs nach dem Lösen) sofort an Rust und warten, bis sie dort sind.
 * Ohne Nachbildung bzw. ohne Verbindung sofort fertig.
 */
export async function drainMidiShim(): Promise<void> {
  const shim = await shared?.catch(() => null);
  await shim?.drain();
}

/** Ersetzt `navigator.requestMIDIAccess` durch die Nachbildung (eine gemeinsame Verbindung). */
export function installMidiShim(transport: MidiTransport): void {
  shared = null;
  const request = () => {
    shared ??= createMidiAccess(transport).catch((err) => {
      shared = null;
      throw err;
    });
    return shared.then((s) => s.access);
  };
  Object.defineProperty(navigator, "requestMIDIAccess", { value: request, configurable: true });
}
