/**
 * Svelte-Aktion: setzt beim Einhängen des Dialog-Elements den Fokus auf das erste Element zu selector (beim Laden wie
 * beim Öffnen über die Kopfleiste, unabhängig von der Reihenfolge der Effekte; wie RevoiceDialog).
 */
export function focusOnOpen(selector: string): (node: HTMLElement) => void {
  return (node) => node.querySelector<HTMLElement>(selector)?.focus();
}
