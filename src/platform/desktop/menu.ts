import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { MenuAction, MenuNode } from "../menuModel";

export const setMenu = (menus: MenuNode[]) => invoke<void>("menu_set", { menus });

export function onMenu(cb: (action: MenuAction) => void): Promise<() => void> {
  return listen<MenuAction>("menu", (e) => cb(e.payload));
}
