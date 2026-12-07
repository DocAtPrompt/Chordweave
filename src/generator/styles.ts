export type GenStyle = "jazz" | "pop" | "neosoul" | "film" | "modal";
export type GenStart = "tonic" | "subdominant" | "any";
export type GenEnd = "tonic" | "loop" | "half" | "deceptive" | "plagal";
export type Complexity = 1 | 2 | 3;
/** Modus, in dem ein Stil-Modell gilt (die Stufen beziehen sich immer auf die Dur-Tonleiter der Tonika). */
export type GenMode = "major" | "minor" | "dorian" | "mixolydian" | "lydian" | "phrygian";
/** Klangfarbe der Akkorde: Dreiklänge, Pop (ab 3 mit Dominantseptime/add9), Jazz-Septakkorde, Neo-Soul mit Nonen. */
export type Color = "triad" | "pop" | "jazz" | "neosoul" | "modal";

export interface Transition {
  to: string;
  weight: number;
  min: Complexity;
}

export interface Ending {
  steps: string[];
  min: Complexity;
}

export interface ModeModel {
  table: Record<string, Transition[]>;
  starts: Record<GenStart, string[]>;
  endings: Record<GenEnd, Ending[]>;
}

/** Stil des Generators; Name über i18n (`generator.styles.<id>`). */
export interface StyleModel {
  color: Color;
  /** Teilungs-Wahrscheinlichkeit pro Takt bei Rhythmus „gemischt“ (Komplexität 1). */
  splitChance: number;
  /** Stufen, die in diesem Stil als Dominante (mit kleiner Septime) klingen. */
  dominants: string[];
  modes: Partial<Record<GenMode, ModeModel>>;
}

/**
 * Kompakte Tabellen-Notation: "V:30 vi:25 | ♭VII:8 | ♭VI:6" – Ziel:Gewicht, jedes „|“ erhöht die
 * Mindest-Komplexität (1, 2, 3).
 */
function row(spec: string): Transition[] {
  return spec.split("|").flatMap((group, i) =>
    group
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((entry) => {
        const [to, weight] = entry.split(":");
        return { to, weight: Number(weight), min: (i + 1) as Complexity };
      }),
  );
}

function table(spec: Record<string, string>): Record<string, Transition[]> {
  return Object.fromEntries(Object.entries(spec).map(([from, s]) => [from, row(s)]));
}

/** Schlussformeln: "IV V I; ii V I | ♭VI ♭VII I" – Formeln mit „;“ getrennt, „|“ erhöht die Mindest-Komplexität. */
function endings(spec: Record<GenEnd, string>): Record<GenEnd, Ending[]> {
  const out = {} as Record<GenEnd, Ending[]>;
  for (const [end, s] of Object.entries(spec) as [GenEnd, string][]) {
    out[end] = s.split("|").flatMap((group, i) =>
      group
        .split(";")
        .map((f) => f.trim())
        .filter(Boolean)
        .map((f) => ({ steps: f.split(/\s+/), min: (i + 1) as Complexity })),
    );
  }
  return out;
}

// Gemeinsame Moll-Tabelle für Pop, Film und Neo-Soul (V aus harmonisch Moll gilt als leitereigen).
const MINOR_COMMON: ModeModel = {
  table: table({
    i: "♭VI:25 ♭VII:20 iv:25 ♭III:15 v:5 V:10 | IV:8 | ♭II:4",
    "♭III": "♭VI:30 ♭VII:30 iv:25 i:15",
    iv: "i:25 V:25 ♭VII:25 ♭VI:10 v:10",
    v: "i:30 ♭VI:40 iv:30",
    V: "i:70 ♭VI:30",
    "♭VI": "♭VII:35 ♭III:20 iv:15 V:20 i:10",
    "♭VII": "i:30 ♭III:35 ♭VI:20 iv:15",
    IV: "i:50 ♭VII:30 V:20",
    "♭II": "V:80 i:20",
  }),
  starts: { tonic: ["i"], subdominant: ["iv", "♭VI"], any: ["i", "♭VI", "iv", "♭III"] },
  endings: endings({
    tonic: "iv V i; ♭VI ♭VII i; ♭VI V i",
    loop: "V; ♭VII; iv V",
    half: "iv V; ♭VI V",
    deceptive: "iv V ♭VI",
    plagal: "iv i",
  }),
};

export const STYLES: Record<GenStyle, StyleModel> = {
  pop: {
    color: "pop",
    splitChance: 0.1,
    dominants: ["V"],
    modes: {
      major: {
        table: table({
          I: "V:30 vi:25 IV:30 ii:10 iii:5 | ♭VII:8 iv:6 V/vi:6 | ♭VI:6 ♭III:4",
          ii: "V:50 IV:20 vi:10 I:10",
          iii: "vi:40 IV:40 ii:10",
          IV: "I:30 V:35 vi:15 ii:10 iii:5 | iv:15 ♭VII:8 | ♭VI:5",
          V: "I:45 vi:30 IV:15 | V/vi:5 | ♭VI:6",
          vi: "IV:40 V:20 ii:15 iii:10 I:10 | V/ii:5",
          "♭VII": "I:40 IV:40 V:10",
          iv: "I:60 V:20",
          "♭VI": "♭VII:50 V:20 I:20",
          "♭III": "IV:40 ♭VII:30 ♭VI:20",
          "V/vi": "vi:80 IV:20",
          "V/ii": "ii:80 V:20",
        }),
        starts: { tonic: ["I"], subdominant: ["IV", "ii"], any: ["I", "vi", "IV", "ii"] },
        endings: endings({
          tonic: "V I; IV V I; ii V I | ♭VII I",
          loop: "V; IV V; IV",
          half: "IV V; ii V; I V",
          deceptive: "IV V vi; ii V vi",
          plagal: "IV I | iv I",
        }),
      },
      minor: MINOR_COMMON,
    },
  },

  jazz: {
    color: "jazz",
    splitChance: 0.4,
    dominants: ["V", "♭VII", "subV"],
    modes: {
      major: {
        table: table({
          I: "vi:25 ii:30 IV:10 iii:15 V:10 | V/ii:15 V/vi:8 V/V:8 ♭VII:5 | ♭III:5",
          ii: "V:60 | | subV:20",
          iii: "vi:40 ii:20 | V/ii:30",
          IV: "V:20 iii:25 I:15 ii:10 | iv:20 ♭VII:15 V/V:10",
          V: "I:60 vi:15 ii:5 IV:5 | V/vi:5 | ♭VI:10",
          vi: "ii:50 IV:20 | V/ii:20",
          "V/ii": "ii:90",
          "V/vi": "vi:90",
          "V/V": "V:90",
          subV: "I:90",
          iv: "♭VII:40 I:40 V:20",
          "♭VII": "I:80 vi:20",
          "♭VI": "V:40 ♭VII:30 I:30",
          "♭III": "♭VI:30 ii:40 IV:30",
        }),
        starts: { tonic: ["I"], subdominant: ["IV", "ii"], any: ["I", "ii", "vi", "iii"] },
        endings: endings({
          tonic: "ii V I; V I | iv ♭VII I",
          loop: "ii V; V | V/ii ii V",
          half: "ii V; I V",
          deceptive: "ii V vi",
          plagal: "IV I | IV iv I",
        }),
      },
      minor: {
        table: table({
          i: "iv:30 ♭VI:20 ii°:30 ♭III:10 | V/iv:10",
          "ii°": "V:90 | | subV:10",
          V: "i:80 ♭VI:20",
          iv: "ii°:30 ♭VII:30 V:20 i:20",
          "♭VI": "ii°:40 V:30 ♭VII:30",
          "♭VII": "♭III:70 i:30",
          "♭III": "♭VI:40 ii°:40 iv:20",
          "V/iv": "iv:90",
          subV: "i:90",
        }),
        starts: { tonic: ["i"], subdominant: ["iv", "♭VI"], any: ["i", "iv", "♭VI", "♭III"] },
        endings: endings({
          tonic: "ii° V i",
          loop: "ii° V; V",
          half: "ii° V",
          deceptive: "ii° V ♭VI",
          plagal: "iv i",
        }),
      },
    },
  },

  neosoul: {
    color: "neosoul",
    splitChance: 0.25,
    dominants: ["V"],
    modes: {
      major: {
        table: table({
          I: "IV:25 iii:15 vi:25 ii:20 | ♭VI:8 iv:8",
          ii: "V:35 iii:15 I:25 IV:15",
          iii: "vi:35 ii:30 IV:20",
          IV: "iii:30 I:20 V:15 ii:15 | iv:20",
          V: "I:40 vi:25 IV:20",
          vi: "ii:35 IV:30 V:15 iii:10",
          iv: "I:70 ♭VII:30",
          "♭VI": "♭VII:60 I:40",
          "♭VII": "I:80 IV:20",
        }),
        starts: { tonic: ["I"], subdominant: ["IV", "ii"], any: ["I", "IV", "vi", "ii"] },
        endings: endings({
          tonic: "ii V I; IV iii ii I | ♭VI ♭VII I",
          loop: "ii V; IV iii ii",
          half: "ii V; IV V",
          deceptive: "ii V vi",
          plagal: "IV I | iv I",
        }),
      },
      minor: MINOR_COMMON,
    },
  },

  film: {
    color: "triad",
    splitChance: 0.1,
    dominants: ["V"],
    modes: {
      major: {
        table: table({
          I: "IV:25 vi:25 V:20 iii:15 | ♭VI:25 ♭VII:15 iv:10 | III:10 VI:8 ♭III:8",
          IV: "I:30 V:25 vi:20 | iv:20 ♭VII:10",
          V: "I:40 vi:30 IV:20 | ♭VI:8",
          vi: "IV:35 V:25 iii:20 I:10",
          iii: "IV:40 vi:40",
          ii: "V:60 IV:30",
          "♭VI": "♭VII:40 ♭III:20 I:30 IV:10",
          "♭VII": "I:50 IV:30 ♭VI:20",
          "♭III": "♭VII:40 IV:30 ♭VI:30",
          iv: "I:60 ♭VI:20 V:20",
          III: "vi:40 IV:30 I:30",
          VI: "ii:40 IV:30 I:30",
        }),
        starts: { tonic: ["I"], subdominant: ["IV", "vi"], any: ["I", "vi", "IV", "iii"] },
        endings: endings({
          tonic: "IV V I; vi IV I | ♭VI ♭VII I; iv I",
          loop: "V; IV | ♭VII; ♭VI ♭VII",
          half: "IV V; vi V",
          deceptive: "IV V vi | IV V ♭VI",
          plagal: "IV I | iv I",
        }),
      },
      minor: MINOR_COMMON,
    },
  },

  modal: {
    color: "modal",
    splitChance: 0.1,
    dominants: [],
    modes: {
      dorian: {
        table: table({
          i: "IV:40 ♭VII:25 ♭III:15 ii:10 v:10",
          IV: "i:50 ♭VII:20 v:15 ii:15",
          "♭VII": "i:40 IV:30 ♭III:30",
          "♭III": "IV:40 ♭VII:30 i:30",
          ii: "i:30 ♭III:30 IV:40",
          v: "i:40 IV:30 ♭VII:30",
        }),
        starts: { tonic: ["i"], subdominant: ["IV"], any: ["i", "IV", "♭VII"] },
        endings: endings({
          tonic: "IV i; ♭VII i; v i",
          loop: "IV; ♭VII",
          half: "♭III IV; i IV",
          deceptive: "♭VII ♭III",
          plagal: "IV i",
        }),
      },
      mixolydian: {
        table: table({
          I: "♭VII:40 IV:30 v:15 ii:10 vi:5",
          "♭VII": "IV:40 I:50 v:10 vi:10",
          IV: "I:50 ♭VII:30 v:10 ii:10",
          v: "IV:40 I:30 ♭VII:30",
          ii: "IV:40 I:30 v:30",
          vi: "IV:50 ♭VII:30 I:20",
        }),
        starts: { tonic: ["I"], subdominant: ["IV"], any: ["I", "♭VII", "IV"] },
        endings: endings({
          tonic: "♭VII I; IV I; ♭VII IV I",
          loop: "♭VII; IV",
          half: "IV ♭VII; I ♭VII",
          deceptive: "♭VII vi",
          plagal: "IV I",
        }),
      },
      lydian: {
        table: table({
          I: "II:45 vii:15 V:15 iii:15 vi:10",
          II: "I:50 vii:20 iii:15 V:15 vi:10",
          iii: "II:30 I:40 vi:30",
          V: "I:40 II:30 vi:30",
          vi: "II:40 V:30 I:30",
          vii: "I:50 iii:25 vi:25",
        }),
        starts: { tonic: ["I"], subdominant: ["II"], any: ["I", "II", "vi"] },
        endings: endings({
          tonic: "II I; vii I",
          loop: "II; vii; vi",
          half: "vi II; I II",
          deceptive: "II vi",
          plagal: "II I",
        }),
      },
      phrygian: {
        table: table({
          i: "♭II:45 ♭vii:20 iv:15 ♭VI:10 ♭III:10",
          "♭II": "i:60 ♭vii:20 ♭III:20 ♭VI:10",
          "♭III": "♭II:30 iv:30 ♭vii:20 i:20",
          iv: "♭III:30 ♭II:30 i:40 ♭vii:15",
          "♭VI": "♭vii:40 ♭II:30 i:30",
          "♭vii": "i:50 ♭VI:25 ♭III:25",
        }),
        starts: { tonic: ["i"], subdominant: ["iv"], any: ["i", "♭II", "iv"] },
        endings: endings({
          tonic: "♭II i; ♭vii i",
          loop: "♭II; ♭vii; ♭III",
          half: "iv ♭vii; i ♭II",
          deceptive: "♭II ♭VI",
          plagal: "iv i",
        }),
      },
    },
  },
};

export const STYLE_ORDER: GenStyle[] = ["pop", "jazz", "neosoul", "film", "modal"];

/** Start- und Schluss-Optionen in Anzeigereihenfolge (Namen: i18n `generator.start.<id>`, `generator.end.<id>`). */
export const GEN_STARTS: readonly GenStart[] = ["tonic", "subdominant", "any"];
export const GEN_ENDS: readonly GenEnd[] = ["tonic", "loop", "half", "deceptive", "plagal"];
