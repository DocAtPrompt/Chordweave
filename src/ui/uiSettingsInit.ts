/**
 * Lädt Sprache und Theme auf Modulebene. Muss der erste Import in `main.ts` sein: ES-Module werten alle Importe vor
 * dem Rumpf aus – modulweite Anweisungen (Store-Singleton `project` mit Standardnamen, Start-Toasts der Dienste)
 * liefen sonst mit der Standardsprache statt der eingestellten.
 */
import { initUiSettings } from "./uiSettings.svelte";

initUiSettings();
