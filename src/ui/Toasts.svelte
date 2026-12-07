<script lang="ts">
  import { t } from "../i18n/locale.svelte";
  import Icon from "./Icon.svelte";
  import { dismissToast, toasts } from "./toast.svelte";
</script>

<div class="toasts" role="status" aria-live="polite">
  {#each toasts as toast (toast.id)}
    <div class="toast" class:error={toast.kind === "error"}>
      <span>{toast.text}</span>
      <button class="icon-btn sm ghost" onclick={() => dismissToast(toast.id)} aria-label={t("common.close")} title={t("common.close")}><Icon name="x" size={14} /></button>
    </div>
  {/each}
</div>

<style>
  .toasts { position: fixed; right: var(--sp-4); bottom: var(--sp-4); display: flex; flex-direction: column; gap: var(--sp-2); z-index: 20; }
  .toast {
    display: flex;
    gap: var(--sp-2);
    align-items: center;
    background: var(--panel-2);
    border: 1px solid var(--border-strong);
    border-left: 3px solid var(--accent);
    border-radius: var(--radius);
    padding: 6px 6px 6px 12px;
    font-size: var(--fs-md);
    max-width: 380px;
    box-shadow: 0 10px 30px var(--shadow), inset 0 1px 0 var(--edge);
  }
  .toast.error { border-left-color: var(--danger); }
</style>
