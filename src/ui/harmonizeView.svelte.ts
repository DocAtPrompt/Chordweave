import { untrack } from "svelte";
import type { HarmonyRhythm } from "../store/harmonize";
import type { HarmonizePlan, HarmonizeSteps, ProjectStore } from "../store/project.svelte";
import { HARMONY_VARIANTS, type HarmonyAlternative, type HarmonyVariant } from "../theory";

/** Ruhe nach der letzten Änderung, bevor der Reiter „Melodie“ neu rechnet. */
export const HARMONIZE_DELAY = 150;

export interface HarmonizeRequest {
  rhythm: HarmonyRhythm;
  keepPinned: boolean;
  seeds: Partial<Record<HarmonyVariant, number>>;
  /**
   * Die fünf Varianten rechnen (Vorgabe ja). Ansicht B des Reiters (ein einzelnes Element gewählt) zeigt nur die
   * Alternativen: dort keine Varianten (leer, nichts gesucht).
   */
  variants?: boolean;
}

/** Eine Stufe im Reiter. */
export interface HarmonizeEntry {
  variant: HarmonyVariant;
  /** Plan (null = zu lang, über 512 Elemente); undefined = noch nie gerechnet. */
  plan: HarmonizePlan | null | undefined;
  /** Veraltet bzw. noch nicht gerechnet („wird berechnet …“): ▶ und Übernehmen gesperrt. */
  pending: boolean;
}

/** Alternativen an einer Stelle: das Element, für das gerechnet wurde, und die Liste. */
export interface AlternativesShown {
  index: number;
  list: HarmonyAlternative[];
}

export interface HarmonizeView {
  readonly plans: HarmonizeEntry[];
  /** Irgendetwas wartet auf die Neuberechnung (Stufen bzw. Alternativen). */
  readonly pending: boolean;
  readonly alternatives: AlternativesShown;
  /** Die Alternativen sind veraltet (eine Änderung wartet auf die Neuberechnung): ▶ und Ersetzen gesperrt. */
  readonly alternativesPending: boolean;
}

/**
 * Varianten und Alternativen des Reiters „Melodie“: beim Öffnen und beim Wechsel der Ansicht (A ↔ B) sofort die
 * Alternativen und die erste Stufe, danach entprellt – erst `delay` ms nach der letzten Änderung der Folge bzw. der
 * Einstellungen (Längen ziehen, Schritt-Eingabe, Tastenfolgen rechnen also nicht je Bewegung). Die Stufen werden
 * nacheinander je in einer eigenen Aufgabe gerechnet (`project.harmonizeSteps`, `setTimeout(0)` dazwischen): die
 * Anzeige füllt sich stufenweise, kein Block rechnet mehr als eine Stufe, und eine neue Änderung bzw. das Schließen des
 * Reiters verwirft den Rest der Kette. Noch nicht fertige bzw. veraltete Stufen bleiben als „wird berechnet …“
 * gesperrt. Die Suche selbst ist im Store zwischengespeichert (`HarmonizeMemo`): Änderungen, die sie nicht betreffen
 * (Pattern zuweisen), setzen die Folge nur neu zusammen. Im Komponenten- bzw. Effekt-Kontext anlegen (legt einen
 * `$effect` an).
 */
export function harmonizeView(project: ProjectStore, request: () => HarmonizeRequest, delay = HARMONIZE_DELAY): HarmonizeView {
  // Abhängigkeiten: alles, was die Harmonisierung bzw. die Alternativen ändern kann
  const deps = (): unknown[] => {
    const r = request();
    return [
      project.items, project.melodyAsTop, project.autoRevoice, project.voiceLeading, project.key, project.meter,
      project.legacyVoicing, project.harmonizeRange?.from, project.harmonizeRange?.to, project.alternativeIndex, r.rhythm,
      r.keepPinned, JSON.stringify(r.seeds), r.variants !== false,
    ];
  };
  let entries = $state.raw<HarmonizeEntry[]>([]);
  let alternatives = $state.raw<AlternativesShown>({ index: -1, list: [] });
  let alternativesPending = $state(false);
  let steps: HarmonizeSteps | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    steps = null;
  };
  // wirft die Rechnung, bleibt die alte Anzeige – aber nicht als „wird berechnet …“ gesperrt
  const settle = () => {
    stop();
    entries = entries.map((e) => (e.pending ? { ...e, pending: false } : e));
    alternativesPending = false;
  };
  const show = (s: HarmonizeSteps) => {
    if (s.done) {
      entries = s.plans.map((p) => ({ ...p, pending: false }));
      return;
    }
    const fresh = new Map(s.plans.map((p) => [p.variant, p.plan]));
    const old = new Map(entries.map((e) => [e.variant, e]));
    entries = HARMONY_VARIANTS.map((variant) =>
      fresh.has(variant)
        ? { variant, plan: fresh.get(variant)!, pending: false }
        : { variant, plan: old.get(variant)?.plan, pending: true });
  };
  /** Eine Stufe rechnen und anzeigen. */
  const advance = () => {
    const s = steps;
    if (!s) return;
    try {
      s.step();
    } catch (e) {
      settle();
      throw e;
    }
    if (s.stale) {
      // die Folge hat sich geändert: der Effekt rechnet entprellt neu
      steps = null;
      return;
    }
    show(s);
    if (s.done) steps = null;
  };
  /** Anfang einer Rechnung (eine Aufgabe): die Alternativen und die erste Stufe. */
  const begin = () => {
    const r = request();
    try {
      alternatives = { index: project.alternativeIndex, list: project.alternatives() };
      alternativesPending = false;
      if (r.variants === false) {
        steps = null;
        entries = [];
        return;
      }
      steps = project.harmonizeSteps(r.rhythm, r.keepPinned, r.seeds);
    } catch (e) {
      settle();
      throw e;
    }
    advance();
  };
  /** Die übrigen Stufen je in einer eigenen Aufgabe. */
  const loop = () => {
    if (!steps) return;
    timer = setTimeout(() => {
      timer = undefined;
      untrack(advance);
      loop();
    }, 0);
  };

  untrack(begin);
  // Stand der ersten Rechnung: ändert sich bis zum ersten Effekt-Lauf etwas (z. B. im selben Durchlauf wie das Öffnen),
  // ist die Anzeige veraltet und wird wie jede Änderung entprellt neu gerechnet
  let first: unknown[] | null = untrack(deps);
  /** Ansicht des letzten Laufs (Varianten an bzw. aus): ein Wechsel rechnet sofort wie das Öffnen. */
  let shownVariants = untrack(() => request().variants !== false);
  $effect(() => {
    const now = deps();
    const variants = now[now.length - 1] as boolean;
    if (variants !== shownVariants) {
      shownVariants = variants;
      first = null;
      stop();
      untrack(begin);
      loop();
      return stop;
    }
    if (first) {
      const same = now.length === first.length && now.every((x, i) => x === first![i]);
      first = null;
      if (same) {
        loop();
        return stop;
      }
    }
    stop();
    untrack(() => {
      entries = entries.map((e) => (e.pending ? e : { ...e, pending: true }));
    });
    alternativesPending = true;
    timer = setTimeout(() => {
      timer = undefined;
      untrack(begin);
      loop();
    }, delay);
    return stop;
  });
  return {
    get plans() {
      return entries;
    },
    get pending() {
      return alternativesPending || entries.some((e) => e.pending);
    },
    get alternatives() {
      return alternatives;
    },
    get alternativesPending() {
      return alternativesPending;
    },
  };
}
