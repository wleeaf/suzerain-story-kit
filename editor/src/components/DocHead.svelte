<script lang="ts">
  // The typewritten header strip at the top of each page, like the head of a state paper.
  let { no, label }: { no: string; label: string } = $props();
</script>
<div class="dochead" aria-hidden="true">
  <span>Story Kit · unofficial</span>
  <span class="rule"></span>
  <span>File {no} — {label}</span>
</div>
<style>
  .dochead { display: flex; align-items: center; gap: .9rem; margin: 0 0 1.6rem; font-family: var(--mono); font-size: .66rem; font-weight: 600;
             letter-spacing: .16em; text-transform: uppercase; color: #9b8e74; white-space: nowrap; }
  .rule { flex: 1; height: 4px; border-top: 1px solid #cdbd9c; border-bottom: 1px solid #cdbd9c; min-width: 2rem; }
  @media (max-width: 520px) { .dochead span:first-child { display: none; } }
</style>
