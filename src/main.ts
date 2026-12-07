// Zuerst: Sprache und Theme laden, bevor App und Dienste ihre modulweiten Startwerte bilden (siehe uiSettingsInit.ts).
import "./ui/uiSettingsInit";
// Globale Regeln vor den Komponenten: deren Stile folgen im Bundle danach und gehen bei gleicher Spezifität vor.
import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";
import { isDesktop, isMacDesktop } from "./platform/detect";

const target = document.getElementById("app");
if (!target) throw new Error("#app fehlt");

export default mount(App, { target });

// Desktop-App: Plattform-Teile nachladen (nie im Browser).
if (isDesktop()) void import("./desktop.svelte").then((m) => m.startDesktop({ mac: isMacDesktop() }));


// Browser-Prüfung der Taktarten (Mess-Helfer, nur im Dev-Server): window.patternTimes, metronomeClicks, padTimes, barMapNow.
if (import.meta.env.DEV) void import("./meterProbe").then((m) => m.registerMeterProbe());
