/** Von Vite beim Bauen aus `package.json` eingesetzt (`define` in `vite.config.ts`). */
declare const __APP_VERSION__: string;

/** Version der App, z. B. „0.9.0“ – einzige Quelle ist `package.json`. */
export const APP_VERSION: string = __APP_VERSION__;
