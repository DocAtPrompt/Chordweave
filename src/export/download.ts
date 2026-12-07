/** Eigene Behandlung statt Browser-Download (Desktop-App: Sichern-Dialog). */
export type DownloadHandler = (blob: Blob, fileName: string) => void;

let handler: DownloadHandler | null = null;

export function setDownloadHandler(h: DownloadHandler | null): void {
  handler = h;
}

/** Löst den Download eines Blobs aus (Desktop-App: Sichern-Dialog). */
export function downloadBlob(blob: Blob, fileName: string): void {
  if (handler) {
    handler(blob, fileName);
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Datei als data:-URL (für Drag & Drop, das keine Blob-URLs aus Downloads zieht). */
export function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `data:${mime};base64,${btoa(bin)}`;
}
