<script lang="ts">
  // The kind of form, in a small line above its title. `no` (the old printed form number) is not shown.
  let { label }: { no?: string; label: string } = $props();
</script>
<p class="kind">{label}</p>
<style>
  .kind { margin: 0 0 .5rem; font-size: .85rem; font-weight: 600; color: var(--muted); }
</style>
