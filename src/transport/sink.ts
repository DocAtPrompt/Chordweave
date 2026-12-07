export interface NoteSink {
  noteOn(midi: number, velocity: number, time: number): void;
  noteOff(midi: number, time: number): void;
  allOff(): void;
}
