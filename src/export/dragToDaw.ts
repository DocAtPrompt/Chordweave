import { bytesToDataUrl } from "./download";

/**
 * Experimentell: Chrome legt beim Ziehen mit „DownloadURL“ eine Datei am Ablageort an.
 * Ob eine DAW sie annimmt, hängt von der DAW ab.
 */
export function setMidiDragData(e: DragEvent, bytes: Uint8Array, fileName: string): void {
  if (!e.dataTransfer) return;
  const url = bytesToDataUrl(bytes, "audio/midi");
  e.dataTransfer.effectAllowed = "copy";
  e.dataTransfer.setData("DownloadURL", `audio/midi:${fileName}:${url}`);
  e.dataTransfer.setData("text/plain", fileName);
}
