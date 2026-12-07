/**
 * Kommentare und Testnamen aus Quelltexten lesen und auf Arbeitsnotizen prüfen (rein, ohne Importe).
 *
 * Arbeitsnotizen sind Verweise auf den Entstehungsweg statt auf die Sache: Durchsichten mit ihren Befund-Kürzeln,
 * Abschnitte der Entwurfsdokumente, Fragerunden, Vorab-Fassungen, Kürzel der Ausbaustufen, die Projektnotizen der
 * Werkstatt – dazu private Begriffe und lokale Pfade. Geprüft werden nur Kommentare und Testnamen; Code und übrige Strings nicht.
 */

export type SourceLang = "ts" | "svelte" | "rust" | "css";

export interface CommentText {
  /** Zeile (ab 1), in der der Text beginnt. */
  line: number;
  /** Text ohne Kommentarzeichen; mehrzeilige Kommentare ergeben je Zeile einen Eintrag. */
  text: string;
}

/**
 * Kommentare (`//`, `/* *\/`, in Svelte zusätzlich `<!-- -->` und Kommentare in `<style>`, in CSS nur `/* *\/`)
 * und das erste String-Argument von `describe(`, `it(`, `test(` (auch mit `.skip`, `.only`, `.each(…)` usw.).
 */
export function commentTexts(source: string, lang: SourceLang): CommentText[] {
  const out: CommentText[] = [];
  if (lang === "rust") scanRust(source, 1, out);
  else if (lang === "ts") scanJs(source, 1, out);
  else if (lang === "css") scanCss(source, 1, out);
  else scanSvelte(source, out);
  return out.sort((a, b) => a.line - b.line);
}

/**
 * Muster der Arbeitsnotizen. Musik-Text trifft nicht: „6/8“, „7/8 (2+2+3)“, „b9“, „♭13“, „C4“, „C7“, „N6“
 * (Neapolitaner), Tonal-Intervalle in Anführungszeichen (s. `PHASE_CODE`). Befund-Kürzel nur mit K und W – I, M und N
 * wären Intervalle bzw. der Neapolitaner; in Arbeitsnotizen steht neben ihnen ohnehin ein anderes Muster. Ein Kürzel in
 * Anführungszeichen ist ein Name (Regler des Controllers), keine Notiz.
 */
const NOTE_PATTERNS: RegExp[] = [
  /\bReview/,
  /\bSpec\b/,
  /§/,
  /GUI-Feinschliff|\bGUI-\d/,
  /Nutzerentscheidung/,
  /Gegenprüfung/,
  /Fix-Welle/,
  /\bPrototyp/,
  /\bFrage\s+\d/,
  /\b(?:Phase|Teil)\s+\d?[a-dA-D]\b/,
  /\bPhasen?\s+[1-6]\b/,
  /Tresor/,
  /Ordination/,
  /Praxis/,
  /\/Users\//,
  /\bCLAUDE\.md\b/i,
  /(?<![„"'`])\b[KW]\d\b(?![“"'`])/,
];

/**
 * Kürzel einer Ausbaustufe (Ziffer 2–6, Buchstabe a–d, optional eine Ziffer), nicht in ASCII-Anführungszeichen oder
 * Backticks (dort steht ein Tonal-Intervall wie die verminderte Quinte bzw. Code) und nicht direkt nach einem
 * Schrägstrich, Plus oder Punkt (Taktarten, Gruppierungen).
 */
const PHASE_CODE = /(?<![/+.'"`\w])[2-6][a-d]\d?\b(?!['"`/])/;

/** Treffer (gefundene Textstellen) der Arbeitsnotiz-Muster in einem Kommentar oder Testnamen. */
export function findNotes(text: string): string[] {
  const hits: string[] = [];
  for (const pattern of [...NOTE_PATTERNS, PHASE_CODE]) {
    const m = pattern.exec(text);
    if (m) hits.push(m[0]);
  }
  return hits;
}

// JavaScript/TypeScript ------------------------------------------------------------------------------------------

/** Davor steht ein Ausdrucksanfang → `/` beginnt einen regulären Ausdruck, keine Division. */
const REGEX_BEFORE = /(?:^|[(,=:[!&|?{};+\-*%<>~^])$/;
const REGEX_AFTER_WORD = /\b(?:return|typeof|case|do|else|in|of|new|delete|void|throw|instanceof|yield|await)$/;
/** Ende des Codes direkt vor `(`: ein Testaufruf, dessen erstes Argument der Titel ist. */
const TITLE_CALL = /(?:^|[^\w$.])(?:describe|it|test)(?:\.(?:skip|only|todo|concurrent|sequential|fails))*\s*$/;
/** Ende des Codes direkt vor `(`: `it.each`, danach folgt `(…)(titel`. */
const EACH_CALL = /(?:^|[^\w$.])(?:describe|it|test)(?:\.(?:skip|only|concurrent|sequential|fails))*\.each\s*$/;

function pushLines(out: CommentText[], text: string, line: number): void {
  text.split("\n").forEach((part, k) => out.push({ line: line + k, text: part }));
}

function scanJs(src: string, firstLine: number, out: CommentText[]): void {
  let i = 0;
  let line = firstLine;
  /** Code ohne Kommentare, Strings als `""` – nur das Ende zählt. */
  let tail = "";
  /** Klammertiefen `{`, an denen ein Platzhalter `${` eines Template-Literals endet. */
  const templates: number[] = [];
  let braces = 0;
  let parens = 0;
  /** Klammertiefen offener `.each(`-Aufrufe. */
  const eachDepths: number[] = [];
  let expectTitle = false;
  let afterEach = false;
  /** Beginn (Index nach dem Backtick), Zeile und Ebene eines Template-Literals, das ein Testname ist. */
  let titleTemplate: { start: number; line: number; level: number } | null = null;

  const addTail = (s: string) => {
    tail = (tail + s).slice(-120);
  };

  const readTemplate = (): void => {
    // i steht hinter dem Backtick bzw. hinter dem `}` eines Platzhalters
    while (i < src.length) {
      const c = src[i];
      if (c === "\\") {
        if (src[i + 1] === "\n") line++;
        i += 2;
        continue;
      }
      if (c === "`") {
        i++;
        if (titleTemplate && titleTemplate.level === templates.length) {
          out.push({ line: titleTemplate.line, text: src.slice(titleTemplate.start, i - 1) });
          titleTemplate = null;
        }
        return;
      }
      if (c === "$" && src[i + 1] === "{") {
        i += 2;
        braces++;
        templates.push(braces);
        return;
      }
      if (c === "\n") line++;
      i++;
    }
  };

  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if (c === "\n") {
      line++;
      i++;
      addTail("\n");
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      i++;
      addTail(" ");
      continue;
    }
    if (c === "/" && next === "/") {
      const end = src.indexOf("\n", i);
      const stop = end < 0 ? src.length : end;
      out.push({ line, text: src.slice(i + 2, stop) });
      i = stop;
      continue;
    }
    if (c === "/" && next === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? src.length : end;
      const text = src.slice(i + 2, stop);
      pushLines(out, text, line);
      line += text.split("\n").length - 1;
      i = end < 0 ? src.length : end + 2;
      addTail(" ");
      continue;
    }
    const isTitle = expectTitle;
    if (afterEach) {
      afterEach = false;
      if (c === "(") {
        i++;
        parens++;
        addTail("(");
        expectTitle = true;
        continue;
      }
    }
    expectTitle = false;
    if (c === '"' || c === "'") {
      const start = i + 1;
      i++;
      while (i < src.length && src[i] !== c && src[i] !== "\n") {
        if (src[i] === "\\" && src[i + 1] === "\n") line++;
        i += src[i] === "\\" ? 2 : 1;
      }
      if (isTitle) out.push({ line, text: src.slice(start, i) });
      i++;
      addTail('""');
      continue;
    }
    if (c === "`") {
      i++;
      if (isTitle) titleTemplate = { start: i, line, level: templates.length };
      readTemplate();
      addTail('""');
      continue;
    }
    if (c === "/") {
      const before = tail.trimEnd();
      if (REGEX_BEFORE.test(before) || REGEX_AFTER_WORD.test(before)) {
        i++;
        let inClass = false;
        while (i < src.length && src[i] !== "\n") {
          const r = src[i];
          if (r === "\\") i++;
          else if (r === "[") inClass = true;
          else if (r === "]") inClass = false;
          else if (r === "/" && !inClass) break;
          i++;
        }
        i++;
        while (i < src.length && /[a-z]/.test(src[i])) i++;
        addTail("/r/");
        continue;
      }
    }
    if (c === "(") {
      const before = tail.trimEnd();
      if (EACH_CALL.test(before)) eachDepths.push(parens + 1);
      else if (TITLE_CALL.test(before)) expectTitle = true;
      parens++;
    } else if (c === ")") {
      if (eachDepths.length > 0 && eachDepths[eachDepths.length - 1] === parens) {
        eachDepths.pop();
        afterEach = true;
      }
      parens--;
    } else if (c === "{") {
      braces++;
    } else if (c === "}") {
      if (templates.length > 0 && templates[templates.length - 1] === braces) {
        templates.pop();
        braces--;
        i++;
        readTemplate();
        addTail('""');
        continue;
      }
      braces--;
    }
    addTail(c);
    i++;
  }
}

// Svelte ----------------------------------------------------------------------------------------------------------

function lineAt(src: string, index: number): number {
  let n = 1;
  for (let k = 0; k < index; k++) if (src.charCodeAt(k) === 10) n++;
  return n;
}

function scanSvelte(src: string, out: CommentText[]): void {
  const parts = /<!--([\s\S]*?)-->|(<script\b[^>]*>)([\s\S]*?)<\/script>|(<style\b[^>]*>)([\s\S]*?)<\/style>/g;
  for (const m of src.matchAll(parts)) {
    const at = m.index ?? 0;
    if (m[1] !== undefined) {
      pushLines(out, m[1], lineAt(src, at));
    } else if (m[2] !== undefined) {
      const body = at + m[2].length;
      scanJs(m[3], lineAt(src, body), out);
    } else if (m[4] !== undefined) {
      const body = at + m[4].length;
      scanCss(m[5], lineAt(src, body), out);
    }
  }
}

function scanCss(src: string, firstLine: number, out: CommentText[]): void {
  for (const c of src.matchAll(/\/\*([\s\S]*?)\*\//g)) {
    pushLines(out, c[1], firstLine + lineAt(src, c.index ?? 0) - 1);
  }
}

// Rust ------------------------------------------------------------------------------------------------------------

function scanRust(src: string, firstLine: number, out: CommentText[]): void {
  let i = 0;
  let line = firstLine;
  const isWord = (ch: string | undefined) => ch !== undefined && /[\w]/.test(ch);
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if (c === "\n") {
      line++;
      i++;
      continue;
    }
    if (c === "/" && next === "/") {
      const end = src.indexOf("\n", i);
      const stop = end < 0 ? src.length : end;
      out.push({ line, text: src.slice(i + 2, stop) });
      i = stop;
      continue;
    }
    if (c === "/" && next === "*") {
      // verschachtelte Blockkommentare
      let depth = 1;
      let k = i + 2;
      while (k < src.length && depth > 0) {
        if (src[k] === "/" && src[k + 1] === "*") {
          depth++;
          k += 2;
        } else if (src[k] === "*" && src[k + 1] === "/") {
          depth--;
          k += 2;
        } else k++;
      }
      const text = src.slice(i + 2, depth === 0 ? k - 2 : k);
      pushLines(out, text, line);
      line += text.split("\n").length - 1;
      i = k;
      continue;
    }
    // Roh-Strings r"…", r#"…"#, br"…"
    if ((c === "r" || (c === "b" && next === "r")) && !isWord(src[i - 1])) {
      let k = c === "b" ? i + 2 : i + 1;
      let hashes = 0;
      while (src[k] === "#") {
        hashes++;
        k++;
      }
      if (src[k] === '"') {
        const close = '"' + "#".repeat(hashes);
        const end = src.indexOf(close, k + 1);
        const stop = end < 0 ? src.length : end + close.length;
        line += src.slice(i, stop).split("\n").length - 1;
        i = stop;
        continue;
      }
    }
    if (c === '"') {
      i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === "\\") i++;
        else if (src[i] === "\n") line++;
        i++;
      }
      i++;
      continue;
    }
    if (c === "'") {
      // Zeichen-Literal ('a', '\n', '\u{..}') oder Lebensdauer ('a)
      if (next === "\\") {
        const end = src.indexOf("'", i + 2);
        i = end < 0 ? src.length : end + 1;
        continue;
      }
      if (src[i + 2] === "'") {
        i += 3;
        continue;
      }
    }
    i++;
  }
}
