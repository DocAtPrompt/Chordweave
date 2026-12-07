import { padNumber, type ControllerEvent, type SlotRef } from "../../input/controller";
import type { Fmt } from "../fmt";

/** Quelle einer Belegung (Note, Controller oder Programm auf einem Kanal). */
export interface SourceRef {
  type: "note" | "cc" | "program";
  number: number;
  channel: number;
}

/** „Pad 3“ bzw. „Regler 2“ / „Knob 2“. */
export function slotText(f: Fmt, ref: SlotRef): string {
  return ref.kind === "field" ? f.t("controller.pad", { n: padNumber(ref.bank, ref.index) }) : f.t("controller.knob", { n: ref.index + 1 });
}

/** „Note 36 · K10“ / „Note 36 · ch10“, „CC 21 · K1“, „Program 1 · K1“ (Programme 1-basiert). */
export function sourceText(f: Fmt, s: SourceRef): string {
  return f.t(`controller.sources.${s.type}`, { n: s.type === "program" ? s.number + 1 : s.number, channel: s.channel });
}

/** Pad, Regler oder „Akkord-Zone“ / „Chord zone“. */
function slotOrZoneText(f: Fmt, slot: SlotRef | "zone"): string {
  return slot === "zone" ? f.t("controller.zone") : slotText(f, slot);
}

/** Meldung nach dem Lernen: „Pad 3: Note 36 · K10 (war Pad 1)“ bzw. „Akkord-Zone ab Note 48“. */
export function learnedText(f: Fmt, ev: Extract<ControllerEvent, { kind: "learned" }>): string {
  if (ev.slot === "zone" || !ev.source) return f.t("controller.learnedZone", { start: ev.map.zone.start });
  const params = { slot: slotText(f, ev.slot), source: sourceText(f, ev.source) };
  return ev.replaced
    ? f.t("controller.learnedReplaced", { ...params, replaced: slotText(f, ev.replaced) })
    : f.t("controller.learned", params);
}

/** Grund, warum ein Pad stumm bleibt bzw. das Belegen scheitert. */
export function controllerReasonText(f: Fmt, reason: "noChordForDegree" | "noFreePad"): string {
  return f.t(`controller.reasons.${reason}`);
}

/** Hinweis zu einem stummen Akkord-Trigger: „Pad 3: Stufe hat in dieser Tonart keinen Akkord“. */
export function unresolvedText(f: Fmt, ev: Extract<ControllerEvent, { kind: "unresolved" }>): string {
  return `${slotOrZoneText(f, ev.slot)}: ${controllerReasonText(f, ev.reason)}`;
}
