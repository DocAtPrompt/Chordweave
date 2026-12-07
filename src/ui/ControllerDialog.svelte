<script lang="ts">
  import {
    CONTROLLER_ACTIONS, FIELDS_PER_BANK, KNOB_TARGETS, ZONE_MAX_START, ZONE_SIZE, padNumber,
    portConnected, resolveTarget, type Bank, type ControllerAction, type ControllerField, type KnobTarget,
    type LearnRequest, type LearnedSource,
  } from "../input/controller";
  import {
    cancelControllerLearn, clearController, clearControllerSlot, closeControllerDialog, controllerState, exportController,
    importController, inputState, setControllerAction, setControllerKnob, setControllerZone, slotKey, startChordPick,
    startControllerLearn, toggleFieldKind,
  } from "../inputService.svelte";
  import { dynKey } from "../i18n/fmt";
  import { sourceText as formatSource } from "../i18n/format/controller";
  import { fmt, t } from "../i18n/locale.svelte";
  import { isDesktop } from "../platform/detect";
  import { midiState } from "../services.svelte";
  import { project } from "../store/project.svelte";
  import { midiToName, pretty, shownSymbol } from "../theory";
  import { ui } from "./uiState.svelte";
  import Icon from "./Icon.svelte";

  let bank = $state<Bank>("A");
  /** Export mit Portnamen (nur nötig, wenn mehrere Geräte dieselben Nachrichten senden). */
  let keepPorts = $state(false);
  let dialog = $state<HTMLDivElement>();
  let fileInput = $state<HTMLInputElement>();

  const map = $derived(controllerState.map);
  const fields = $derived(map.fields.filter((f) => f.bank === bank));
  const learning = $derived(controllerState.learning);
  const midiReady = $derived(midiState.status === "ready");

  // Beim Öffnen den Fokus in den Dialog legen.
  $effect(() => {
    dialog?.focus();
  });

  function isLearning(req: LearnRequest): boolean {
    const l = learning;
    if (!l || l.kind !== req.kind) return false;
    if (l.kind === "field" && req.kind === "field") return l.bank === req.bank && l.index === req.index;
    if (l.kind === "knob" && req.kind === "knob") return l.index === req.index;
    return l.kind === "zoneStart";
  }

  function toggleLearn(req: LearnRequest) {
    if (isLearning(req)) cancelControllerLearn();
    else startControllerLearn(req);
  }

  const actionName = (a: ControllerAction) => fmt().t(dynKey(`controller.actions.${a}`));

  function fieldName(f: ControllerField): string {
    const target = f.target;
    if (!target) return t("controller.dialog.empty");
    if (target.kind === "action") return actionName(target.action);
    const c = resolveTarget(target, project.workKey);
    if (target.kind === "degree") return c ? `${target.roman} · ${shownSymbol(c)}` : `${target.roman} · –`;
    return c ? shownSymbol(c) : "–";
  }

  function fieldType(f: ControllerField): string {
    const target = f.target;
    if (!target) return "–";
    return t(`controller.dialog.fieldTypes.${target.kind}`);
  }

  const noteName = (n: number) => pretty(midiToName(n));
  const inputNames = $derived(inputState.inputs.map((p) => p.name));
  /** Quelle mit Eingang („alle“ ohne Namen) und Kennzeichnung, wenn der Eingang gerade nicht verbunden ist. */
  function sourceText(s: LearnedSource): string {
    const text = `${formatSource(fmt(), s)}${s.port ? ` · ${s.port}` : ""}`;
    return portConnected(s.port, inputNames) ? text : t("common.notConnected", { name: text });
  }
  const offline = (s: LearnedSource | null) => !!s && !portConnected(s.port, inputNames);
  const zoneStarts = Array.from({ length: ZONE_MAX_START + 1 }, (_, n) => n);

  async function onImport(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    importController(await file.text());
  }

  function onBackdrop(e: PointerEvent) {
    if (e.target === e.currentTarget) closeControllerDialog();
  }
</script>

{#if ui.controllerOpen}
  <div class="backdrop" role="presentation" onpointerdown={onBackdrop}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="ctl-title" tabindex="-1" bind:this={dialog}>
      <div class="title">
        <h2 id="ctl-title">{t("controller.dialog.title")}</h2>
        <button class="icon-btn ghost" onclick={closeControllerDialog} aria-label={t("common.close")} title={t("common.close")}><Icon name="x" size={17} /></button>
      </div>
      {#if !midiReady}
        <!-- Desktop-App: kein Knopf „MIDI verbinden“ (verbindet beim Start selbst). -->
        <p class="hint warn">{isDesktop() ? t("controller.dialog.midiUnavailable") : t("controller.dialog.midiNotConnected", { connect: t("header.connectMidi") })}</p>
      {/if}
      {#if learning}
        <p class="hint learn" role="status">
          {learning.kind === "zoneStart" ? t("controller.dialog.learnZoneStart") : learning.kind === "knob" ? t("controller.dialog.learnKnob") : t("controller.dialog.learnPad")}
        </p>
      {/if}

      <section>
        <div class="head">
          <h3>{t("controller.dialog.pads")}</h3>
          <div class="pills" role="group" aria-label={t("controller.dialog.bankLabel")}>
            {#each ["A", "B"] as const as b (b)}
              <button class="pill" class:on={bank === b} aria-pressed={bank === b} onclick={() => (bank = b)}>{t("controller.dialog.bank", { bank: b })}</button>
            {/each}
          </div>
        </div>
        <div class="grid">
          {#each fields as f (f.bank + f.index)}
            {@const key = slotKey({ kind: "field", bank: f.bank, index: f.index })}
            {@const req = { kind: "field", bank: f.bank, index: f.index } as const}
            <div class="field" class:flash={controllerState.flash === key} class:learning={isLearning(req)}>
              <div class="fhead">
                <span class="pad">{t("controller.dialog.padShort", { n: padNumber(f.bank, f.index) })}</span>
                <span class="type">{fieldType(f)}</span>
              </div>
              <div class="name" title={fieldName(f)}>{fieldName(f)}</div>
              <div class="msg" class:offline={offline(f.source)} title={f.source ? sourceText(f.source) : undefined}>{f.source ? sourceText(f.source) : t("controller.dialog.notLearned")}</div>
              <div class="actions">
                <button onclick={() => toggleLearn(req)}>{isLearning(req) ? t("common.cancel") : t("controller.dialog.learn")}</button>
                <button onclick={() => startChordPick(f.bank, f.index)} title={t("controller.dialog.pickChordTitle")}>{t("controller.dialog.pickChord")}</button>
                <select
                  aria-label={t("controller.dialog.padAction", { n: padNumber(f.bank, f.index) })}
                  value={f.target?.kind === "action" ? f.target.action : ""}
                  onchange={(e) => setControllerAction(f.bank, f.index, (e.currentTarget.value || null) as ControllerAction | null)}
                >
                  <option value="">{t("controller.dialog.actionPlaceholder")}</option>
                  {#each CONTROLLER_ACTIONS as a (a)}<option value={a}>{actionName(a)}</option>{/each}
                </select>
                {#if f.target && f.target.kind !== "action"}
                  <button onclick={() => toggleFieldKind(f.bank, f.index)} title={t("controller.dialog.toggleKindTitle")}>
                    {f.target.kind === "degree" ? t("controller.dialog.toFixed") : t("controller.dialog.toDegree")}
                  </button>
                {/if}
                <button onclick={() => clearControllerSlot({ kind: "field", bank: f.bank, index: f.index })} disabled={!f.source && !f.target}>{t("controller.dialog.clear")}</button>
              </div>
            </div>
          {/each}
        </div>
      </section>

      <section class="zone" class:flash={controllerState.flash === "zone"}>
        <h3>{t("controller.zone")}</h3>
        <label><input type="checkbox" checked={map.zone.enabled} onchange={(e) => setControllerZone({ enabled: e.currentTarget.checked })} /> {t("controller.dialog.zoneOn")}</label>
        <label>
          {t("controller.dialog.zoneFrom")}
          <select value={map.zone.start} onchange={(e) => setControllerZone({ start: +e.currentTarget.value })} aria-label={t("controller.dialog.zoneStartLabel")}>
            {#each zoneStarts as n (n)}<option value={n}>{noteName(n)}</option>{/each}
          </select>
          {t("controller.dialog.zoneTo", { note: noteName(map.zone.start + ZONE_SIZE - 1) })}
        </label>
        <button onclick={() => toggleLearn({ kind: "zoneStart" })}>{isLearning({ kind: "zoneStart" }) ? t("common.cancel") : t("controller.dialog.zoneHit")}</button>
        <label>
          {t("controller.dialog.zoneInput")}
          <select value={map.zone.port} onchange={(e) => setControllerZone({ port: e.currentTarget.value })} aria-label={t("controller.dialog.zoneInputLabel")}>
            <option value="">{t("common.allInputs")}</option>
            {#each inputState.inputs as p (p.id)}<option value={p.name}>{p.name}</option>{/each}
            {#if !portConnected(map.zone.port, inputNames)}
              <option value={map.zone.port}>{t("common.notConnected", { name: map.zone.port })}</option>
            {/if}
          </select>
        </label>
        <p class="hint">{t("controller.dialog.zoneHint")}</p>
      </section>

      <section>
        <h3>{t("controller.dialog.knobs")}</h3>
        <div class="knobs">
          {#each map.knobs as k (k.index)}
            {@const req = { kind: "knob", index: k.index } as const}
            <div class="knob" class:flash={controllerState.flash === slotKey({ kind: "knob", index: k.index })} class:learning={isLearning(req)}>
              <span class="pad">{t("controller.dialog.knobShort", { n: k.index + 1 })}</span>
              <select
                value={k.target ?? ""}
                onchange={(e) => setControllerKnob(k.index, (e.currentTarget.value || null) as KnobTarget | null)}
                aria-label={t("controller.dialog.knobTarget", { n: k.index + 1 })}
              >
                <option value="">{t("controller.dialog.targetPlaceholder")}</option>
                {#each KNOB_TARGETS as kt (kt)}<option value={kt}>{fmt().t(dynKey(`controller.knobs.${kt}`))}</option>{/each}
              </select>
              <span class="msg" class:offline={offline(k.source)} title={k.source ? sourceText(k.source) : undefined}>{k.source ? sourceText(k.source) : t("controller.dialog.notLearned")}</span>
              <button onclick={() => toggleLearn(req)}>{isLearning(req) ? t("common.cancel") : t("controller.dialog.learn")}</button>
              <button class="icon-btn sm" onclick={() => clearControllerSlot({ kind: "knob", index: k.index })} disabled={!k.source && !k.target} aria-label={t("controller.dialog.clearKnob", { n: k.index + 1 })} title={t("controller.dialog.clearKnob", { n: k.index + 1 })}><Icon name="x" size={13} /></button>
            </div>
          {/each}
        </div>
      </section>

      <div class="footer">
        <button onclick={() => exportController(keepPorts)}>{t("controller.dialog.export")}</button>
        <label title={t("controller.dialog.keepPortsTitle")}>
          <input type="checkbox" bind:checked={keepPorts} /> {t("controller.dialog.keepPorts")}
        </label>
        <button onclick={() => fileInput?.click()}>{t("controller.dialog.import")}</button>
        <input class="file" type="file" accept=".json,application/json" bind:this={fileInput} onchange={onImport} tabindex="-1" aria-hidden="true" />
        <button class="danger" onclick={clearController}>{t("controller.dialog.clearAll")}</button>
        <span class="hint">{t("controller.dialog.footer", { pads: FIELDS_PER_BANK * 2 })}</span>
      </div>
    </div>
  </div>
{/if}

<style>
  /* Rahmen, Titel und Fußzeile: gemeinsame Dialog-Stile in app.css */
  .dialog { width: min(860px, calc(100vw - 32px)); }
  h3 { margin: 0; font-size: var(--fs-md); color: var(--muted); font-weight: 600; }
  section { border: 1px solid var(--border); border-radius: var(--radius); padding: var(--sp-2) var(--sp-3) var(--sp-3); }
  .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--sp-2); }
  .grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--sp-2); }
  @media (max-width: 700px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .field {
    border: 1px solid var(--border); border-radius: var(--radius); padding: 6px; background: var(--panel-2);
    display: flex; flex-direction: column; gap: 3px; min-width: 0; transition: background var(--duration), border-color var(--duration);
  }
  .flash { background: var(--accent-soft); border-color: var(--accent); }
  .learning { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .fhead { display: flex; justify-content: space-between; font-size: var(--fs-xs); color: var(--muted); }
  .pad { font-weight: 600; color: var(--text); }
  .name { font-family: var(--font-chord); font-weight: 600; font-size: var(--fs-lg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .msg { font-size: var(--fs-xs); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .actions { display: flex; flex-wrap: wrap; gap: 3px; }
  .actions button, .actions select { font-size: var(--fs-xs); padding: 2px 6px; }
  .actions select { max-width: 100%; padding-right: 20px; }
  .zone { display: flex; flex-wrap: wrap; gap: var(--sp-2) var(--sp-4); align-items: center; }
  .zone h3 { flex-basis: 100%; }
  .zone .hint { flex-basis: 100%; margin: 0; }
  label { display: flex; gap: 6px; align-items: center; font-size: var(--fs-md); }
  .knobs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px var(--sp-4); margin-top: var(--sp-2); }
  @media (max-width: 700px) { .knobs { grid-template-columns: minmax(0, 1fr); } }
  .knob { display: flex; gap: 6px; align-items: center; border: 1px solid transparent; border-radius: var(--radius); padding: 2px 4px; }
  .knob .msg { flex: 1; }
  .footer { justify-content: flex-start; }
  .file { display: none; }
  .danger { color: var(--danger-soft); }
  .hint { color: var(--muted); font-size: var(--fs-sm); }
  .warn { color: var(--warn); }
  .offline { color: var(--warn); }
  .learn { color: var(--accent-ink); }
</style>
