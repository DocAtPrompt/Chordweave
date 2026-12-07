/** Stellt einen nicht enthaltenen aktuellen Wert voran, damit ein Select nie leer erscheint. */
export function withCurrent(list: readonly string[], current: string | undefined): readonly string[] {
  if (!current || list.includes(current)) return list;
  return [current, ...list];
}
