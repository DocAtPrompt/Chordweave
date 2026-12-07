export interface Toast {
  id: number;
  text: string;
  kind: "info" | "error";
}

const DURATION_MS = 4500;
let next = 0;

export const toasts = $state<Toast[]>([]);

export function showToast(text: string, kind: Toast["kind"] = "info"): void {
  const id = ++next;
  toasts.push({ id, text, kind });
  setTimeout(() => dismissToast(id), DURATION_MS);
}

export function dismissToast(id: number): void {
  const idx = toasts.findIndex((t) => t.id === id);
  if (idx >= 0) toasts.splice(idx, 1);
}
