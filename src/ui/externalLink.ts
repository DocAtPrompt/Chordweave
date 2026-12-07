import { isDesktop } from "../platform/detect";

/**
 * Öffnet eine Web-Adresse außerhalb der App: in der Desktop-App im Standard-Browser des Systems (die Webansicht öffnet
 * keine neuen Fenster), im Browser in einem neuen Tab ohne Zugriff auf diese Seite.
 */
export async function openExternal(url: string): Promise<void> {
  if (isDesktop()) {
    const files = await import("../platform/desktop/files");
    await files.openExternal(url);
    return;
  }
  window.open(url, "_blank", "noopener");
}
