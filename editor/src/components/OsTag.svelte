<script lang="ts">
  // "Windows", "Linux", "Steam Deck" or "macOS" with its mark: heads steps that are for one kind of computer.
  import OsIcon from './OsIcon.svelte';
  let { os, text }: { os: 'windows' | 'linux' | 'deck' | 'mac'; text?: string } = $props();
  const NAME = { windows: 'Windows', linux: 'Linux', deck: 'Steam Deck', mac: 'macOS' };
</script>
<span class="ostag"><OsIcon {os} size={14} />{text ?? NAME[os]}</span>
<style>
  .ostag { display: inline-flex; align-items: center; gap: .35rem; padding: .05rem .5rem; border: 1px solid var(--line); border-radius: 999px; background: var(--surface-2); font-size: .82rem; font-weight: 600; color: var(--text); white-space: nowrap; vertical-align: .05em; }
</style>
