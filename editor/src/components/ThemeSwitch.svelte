<script lang="ts">
  // The theme switch at the foot of the sidebar: System, Light or Dark (lib/theme.svelte.ts).
  import { theme, setTheme, type ThemeChoice } from '../lib/theme.svelte.ts';
  const CHOICES: [ThemeChoice, string, string][] = [
    ['system', 'System', 'Follow your computer’s light or dark setting'],
    ['light', 'Light', 'Always light'],
    ['dark', 'Dark', 'Always dark'],
  ];
</script>

<fieldset class="theme">
  <legend>Theme</legend>
  <div class="seg">
    {#each CHOICES as [v, label, tip]}
      <label class:on={theme.choice === v} title={tip}>
        <input class="vh" type="radio" name="theme" value={v} checked={theme.choice === v} onchange={() => setTheme(v)} />{label}
      </label>
    {/each}
  </div>
</fieldset>

<style>
  .theme { margin: 0; padding: 0; border: none; min-width: 0; }
  legend { padding: 0; margin: 0 0 .3rem; font-size: .78rem; font-weight: 600; color: var(--muted); }
  .seg { display: grid; grid-template-columns: repeat(3, 1fr); border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); padding: 2px; gap: 2px; }
  label { display: grid; place-items: center; min-height: 1.9rem; padding: 0 .3rem; border-radius: 4px; cursor: pointer; font-size: .85rem; font-weight: 600; color: var(--text-2); }
  label:hover { background: var(--line-2); color: var(--text); }
  label.on { background: var(--accent-soft); color: var(--accent-2); box-shadow: inset 0 0 0 1px var(--accent); }
  label:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 1px; }
</style>
