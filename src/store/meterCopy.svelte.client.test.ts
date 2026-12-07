import { describe, expect, it } from "vitest";
import { makeChord } from "../theory";
import type { Meter } from "../meter";
import { ProjectStore } from "./project.svelte";

// Laufzeit-Test (Projekt „client“): `$state`-Proxys aus der Oberfläche (z. B. `ui.keyDialog.meter` im Dialog
// „Taktart ab hier …“) dürfen nicht als Taktart im Store landen – der Store speichert immer eine eigene Kopie.
function setup() {
  const project = new ProjectStore();
  project.voiceLeading = "off";
  for (const r of ["C", "F", "D", "G"]) project.append(makeChord(r, "maj"));
  const dialog = $state({ meter: { num: 7, den: 8, groups: [3, 2, 2] } as Meter });
  return { project, dialog };
}

describe("Store speichert Taktarten als Kopie", () => {
  it("„Taktart ab hier …“ am ersten Akkord: Anfangstaktart ist kein Proxy der Oberfläche", () => {
    const { project, dialog } = setup();
    project.setMeterChange(project.items[0].id, dialog.meter);
    expect(project.meter).toEqual({ num: 7, den: 8, groups: [3, 2, 2] });
    dialog.meter.groups!.splice(0, 3, 2, 2, 3);
    dialog.meter.num = 5;
    expect(project.meter).toEqual({ num: 7, den: 8, groups: [3, 2, 2] });
  });

  it("Taktartwahl im ersten Abschnitt und Wechsel weiter hinten ebenso", () => {
    const { project, dialog } = setup();
    project.setSectionMeter(dialog.meter);
    project.setMeterChange(2, dialog.meter);
    project.setMeterChange(3, { num: 3, den: 4 });
    dialog.meter.num = 5;
    dialog.meter.groups = [3, 2];
    expect(project.meter).toEqual({ num: 7, den: 8, groups: [3, 2, 2] });
    project.setMeterChange(2, dialog.meter);
    dialog.meter.num = 7;
    dialog.meter.groups = [2, 3, 2];
    expect(project.items[2].meter).toEqual({ num: 5, den: 8 });
  });
});
