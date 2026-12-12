<script lang="ts">
  // The kit's own emblem: an oxblood wax seal with a brass rim. Original artwork, drawn in SVG.
  let { size = 38 }: { size?: number } = $props();
</script>
<svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
  <defs>
    <radialGradient id="seal-wax" cx="38%" cy="32%" r="75%">
      <stop offset="0" stop-color="#c7493a" /><stop offset=".55" stop-color="#94281c" /><stop offset="1" stop-color="#5c140c" />
    </radialGradient>
    <linearGradient id="seal-rim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f1d79b" /><stop offset=".5" stop-color="#b8903f" /><stop offset="1" stop-color="#7b5a22" />
    </linearGradient>
  </defs>
  <circle cx="20" cy="20" r="19" fill="url(#seal-rim)" />
  <circle cx="20" cy="20" r="17.2" fill="url(#seal-wax)" />
  <circle cx="20" cy="20" r="14.6" fill="none" stroke="#f1d79b" stroke-opacity=".55" stroke-width=".9" stroke-dasharray=".1 2.25" stroke-linecap="round" />
  <circle cx="20" cy="20" r="12.4" fill="none" stroke="#f1d79b" stroke-opacity=".35" stroke-width=".6" />
  <path d="M20 6.6l.7 1.5 1.6.2-1.2 1.1.3 1.6-1.4-.8-1.4.8.3-1.6-1.2-1.1 1.6-.2z" fill="#f1d79b" fill-opacity=".85" />
  <text x="20" y="26.3" text-anchor="middle" font-family="Fraunces Variable, Georgia, serif" font-weight="700" font-size="16" fill="#fbe9c6">S</text>
</svg>
