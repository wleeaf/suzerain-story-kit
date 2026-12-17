<script lang="ts">
  // The theme switch: System, Light or Dark (lib/theme.svelte.ts). `compact`: the small one in the top bar, without
  // its caption.
  import { theme, setTheme, type ThemeChoice } from '../lib/theme.svelte.ts';
  let { compact = false }: { compact?: boolean } = $props();
  const CHOICES: [ThemeChoice, string, string][] = [
    ['system', 'System', 'Follow your computer’s light or dark setting'],
    ['light', 'Light', 'Always light'],
    ['dark', 'Dark', 'Always dark'],
  ];
  const uid = $props.id();
</script>

<fieldset class="theme" class:compact>
  <legend class:vh={compact}>Theme</legend>
  <div class="seg">
    {#each CHOICES as [v, label, tip]}
      <label class:on={theme.choice === v} title={tip}>
        <input class="vh" type="radio" name="theme-{uid}" value={v} checked={theme.choice === v} onchange={() => setTheme(v)} />{label}
      </label>
    {/each}
  </div>
</fieldset>

<style>
  .theme { margin: 0; padding: 0; border: none; min-width: 0; }
  legend { padding: 0; margin: 0 0 .3rem; font-size: .9rem; font-weight: 500; color: var(--muted); }
  .seg { display: grid; grid-template-columns: repeat(3, 1fr); border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
  label { display: grid; place-items: center; min-height: 1.9rem; padding: 0 .6rem; cursor: pointer; font-size: .93rem; color: var(--muted); }
  label + label { border-left: 1px solid var(--line); }
  label:hover { color: var(--text); }
  label.on { background: var(--surface); color: var(--text); font-weight: 500; }
  label:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: -2px; }
  .compact .seg { display: flex; }
  .compact label { min-height: 0; height: 26px; padding: 0 9px; font-size: .93rem; }
</style>
