export type TemplateCategory = "cadence" | "pop" | "jazz" | "blues" | "neosoul" | "film";

export interface TemplateStep {
  roman: string;
  beats: number;
}

/** Vorlage; Name und Beschreibung über i18n (`templates.<id>.name`, `templates.<id>.description`). */
export interface Template {
  id: string;
  category: TemplateCategory;
  /** minor: wird in der gleichnamigen Molltonart aufgelöst. */
  mode: "major" | "minor";
  steps: TemplateStep[];
}

/** Kategorien in Anzeigereihenfolge (Name: i18n `templateCategories.<id>`). */
export const CATEGORY_ORDER: TemplateCategory[] = ["cadence", "pop", "jazz", "blues", "neosoul", "film"];

/** Stufen mit einheitlicher Länge, z. B. seq(4, "I", "IV", "V"). */
function seq(beats: number, ...romans: string[]): TemplateStep[] {
  return romans.map((roman) => ({ roman, beats }));
}

/** Stufen mit eigener Länge: steps(["I7", 4], ["v7", 2]). */
function steps(...list: [string, number][]): TemplateStep[] {
  return list.map(([roman, beats]) => ({ roman, beats }));
}

export const TEMPLATES: Template[] = [
  // Kadenzen
  { id: "authentic", category: "cadence", mode: "major", steps: seq(4, "I", "IV", "V", "I") },
  { id: "plagal", category: "cadence", mode: "major", steps: seq(4, "I", "IV", "I", "I") },
  { id: "deceptive", category: "cadence", mode: "major", steps: seq(4, "I", "IV", "V", "vi") },
  { id: "half", category: "cadence", mode: "major", steps: seq(4, "I", "vi", "IV", "V") },
  { id: "minor-cadence", category: "cadence", mode: "minor", steps: seq(4, "i", "iv", "V", "i") },
  { id: "andalusian", category: "cadence", mode: "minor", steps: seq(4, "i", "♭VII", "♭VI", "V") },

  // Pop
  { id: "axis", category: "pop", mode: "major", steps: seq(4, "I", "V", "vi", "IV") },
  { id: "axis-minor", category: "pop", mode: "major", steps: seq(4, "vi", "IV", "I", "V") },
  { id: "fifties", category: "pop", mode: "major", steps: seq(4, "I", "vi", "IV", "V") },
  { id: "pachelbel", category: "pop", mode: "major", steps: seq(4, "I", "V", "vi", "iii", "IV", "I", "IV", "V") },
  { id: "pop-4", category: "pop", mode: "major", steps: seq(4, "I", "IV", "vi", "V") },
  { id: "mixolydian", category: "pop", mode: "major", steps: seq(4, "I", "♭VII", "IV", "I") },
  { id: "royal-road", category: "pop", mode: "major", steps: seq(4, "IVmaj7", "V7", "iii7", "vi7") },
  { id: "minor-pop", category: "pop", mode: "minor", steps: seq(4, "i", "♭VI", "♭III", "♭VII") },

  // Jazz
  { id: "ii-v-i", category: "jazz", mode: "major", steps: seq(4, "ii7", "V7", "Imaj7", "Imaj7") },
  { id: "ii-v-i-minor", category: "jazz", mode: "minor", steps: seq(4, "iiø7", "V7", "i7", "i7") },
  { id: "turnaround", category: "jazz", mode: "major", steps: seq(2, "Imaj7", "vi7", "ii7", "V7") },
  { id: "iii-vi-ii-v", category: "jazz", mode: "major", steps: seq(4, "iii7", "vi7", "ii7", "V7", "Imaj7") },
  { id: "rhythm-changes", category: "jazz", mode: "major", steps: seq(2, "Imaj7", "vi7", "ii7", "V7", "iii7", "VI7", "ii7", "V7", "Imaj7", "I7", "IVmaj7", "iv7", "iii7", "VI7", "ii7", "V7") },
  { id: "rhythm-bridge", category: "jazz", mode: "major", steps: seq(8, "III7", "VI7", "II7", "V7") },
  { id: "coltrane", category: "jazz", mode: "major", steps: seq(4, "Imaj7", "♭III7", "♭VImaj7", "VII7", "IIImaj7", "V7", "Imaj7") },
  { id: "backdoor", category: "jazz", mode: "major", steps: seq(4, "iv7", "♭VII7", "Imaj7", "Imaj7") },
  { id: "tritone-turnaround", category: "jazz", mode: "major", steps: seq(2, "Imaj7", "♭III7", "♭VI7", "♭II7") },
  { id: "autumn-chain", category: "jazz", mode: "major", steps: seq(4, "ii7", "V7", "Imaj7", "IVmaj7", "viiø7", "III7", "vi7", "vi7") },

  // Blues
  { id: "blues-12", category: "blues", mode: "major", steps: seq(4, "I7", "I7", "I7", "I7", "IV7", "IV7", "I7", "I7", "V7", "IV7", "I7", "V7") },
  { id: "blues-quick", category: "blues", mode: "major", steps: seq(4, "I7", "IV7", "I7", "I7", "IV7", "IV7", "I7", "I7", "V7", "IV7", "I7", "V7") },
  { id: "blues-jazz", category: "blues", mode: "major", steps: steps(["I7", 4], ["IV7", 4], ["I7", 4], ["v7", 2], ["I7", 2], ["IV7", 4], ["♯iv°7", 4], ["I7", 4], ["VI7", 4], ["ii7", 4], ["V7", 4], ["I7", 2], ["VI7", 2], ["ii7", 2], ["V7", 2]) },
  { id: "blues-minor", category: "blues", mode: "minor", steps: seq(4, "i7", "i7", "i7", "i7", "iv7", "iv7", "i7", "i7", "♭VI7", "V7", "i7", "V7") },
  { id: "blues-8", category: "blues", mode: "major", steps: seq(4, "I7", "V7", "IV7", "IV7", "I7", "V7", "I7", "V7") },

  // Neo-Soul / R&B
  { id: "neosoul-1", category: "neosoul", mode: "major", steps: seq(4, "Imaj9", "iii7", "vi9", "IVmaj9") },
  { id: "neosoul-2", category: "neosoul", mode: "major", steps: seq(4, "ii9", "V13", "Imaj9", "Imaj9") },
  { id: "neosoul-3", category: "neosoul", mode: "major", steps: seq(4, "IVmaj7", "iii7", "ii7", "Imaj7") },
  { id: "neosoul-4", category: "neosoul", mode: "major", steps: seq(4, "♭VImaj7", "♭VII9", "Imaj9", "Imaj9") },
  { id: "neosoul-minor", category: "neosoul", mode: "minor", steps: seq(4, "i9", "iv9", "♭VIImaj7", "♭IIImaj7") },

  // Film / Modal
  { id: "epic", category: "film", mode: "major", steps: seq(4, "I", "♭VI", "♭III", "♭VII") },
  { id: "mediants", category: "film", mode: "major", steps: seq(4, "I", "III", "♭VI", "I") },
  { id: "dorian", category: "film", mode: "minor", steps: seq(4, "i7", "IV7", "i7", "IV7") },
  { id: "phrygian", category: "film", mode: "minor", steps: seq(4, "i", "♭II", "i", "♭II") },
  { id: "lydian", category: "film", mode: "major", steps: seq(4, "I", "II", "I", "II") },
  { id: "heroic", category: "film", mode: "major", steps: seq(4, "I", "♭VII", "IV", "V") },
];
