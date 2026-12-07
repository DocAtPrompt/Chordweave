/**
 * Ja/Nein-Rückfrage. Im Browser `window.confirm`; die Desktop-App setzt einen nativen Dialog ein (die Webansicht von
 * Tauri kennt `confirm` nicht und liefert sofort „nein“).
 */
type Ask = (message: string) => Promise<boolean>;

let impl: Ask = (message) => Promise.resolve(window.confirm(message));

export function setAsk(fn: Ask): void {
  impl = fn;
}

export function ask(message: string): Promise<boolean> {
  return impl(message);
}
