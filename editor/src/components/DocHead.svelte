<script lang="ts">
  // The printed head of a form: its number and edition, its official name, and which copy of the set it is.
  let { no, label }: { no: string; label: string } = $props();
</script>
<div class="formhead" aria-hidden="true">
  <div class="no"><small>Form</small><b>SK-{no}</b><small>Rev. 4.0</small></div>
  <div class="name"><small>Story Kit Printing Office · unofficial fan tool</small><b>{label}</b></div>
  <div class="copy"><small>Copy</small><b class="copyname"></b></div>
</div>
<span class="stub" aria-hidden="true">Form SK-{no} · Rev. 4.0 · Detach here</span>
<style>
  .formhead { display: grid; grid-template-columns: auto 1fr auto; margin: 0 0 2rem; border: 1px solid var(--rule); border-top-width: 3px; border-top-color: var(--form); }
  .formhead > div { display: flex; flex-direction: column; justify-content: center; padding: .35rem .7rem .4rem; min-width: 0; }
  .formhead > div + div { border-left: 1px solid var(--rule); }
  small { font: 600 .62rem/1.15 var(--caps); letter-spacing: .14em; text-transform: uppercase; color: var(--form); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  b { font: 700 1.05rem/1.15 var(--caps); letter-spacing: .08em; text-transform: uppercase; color: var(--form-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .no { text-align: center; }
  .no b { font: 800 1.35rem/1 var(--stencil); letter-spacing: .04em; }
  .copyname::after { content: var(--copy-name); }
  .copy { text-align: right; }
  .stub {
    position: absolute; left: 1.55rem; top: 5.6rem; translate: -50% 0; writing-mode: vertical-rl; transform: rotate(180deg);
    font: 600 .62rem/1 var(--caps); letter-spacing: .2em; text-transform: uppercase; color: var(--rule); white-space: nowrap; pointer-events: none;
  }
  @media (max-width: 640px) {
    .formhead { grid-template-columns: auto 1fr; }
    .copy { display: none !important; }
    .name small { display: none; }
    .stub { display: none; }
  }
</style>
