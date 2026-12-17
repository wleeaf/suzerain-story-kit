<script lang="ts">
  // A picture for a wizard: one the mod already has, or a PNG from the computer (added to the mod when the wizard
  // finishes). A thumbnail shows the one picked; a size the game shows it at is said, and a shape far from it warned.
  import { app } from '../../../lib/state.svelte.ts';
  import { imageUrl, pngSize, toBase64, type ImageFit } from '../../../lib/images.ts';
  import type { PictureAnswer } from '../../../lib/wizards/common.ts';

  let { value = $bindable(), fit, label, empty = 'No picture' }: { value: PictureAnswer; fit?: ImageFit; label: string; empty?: string } = $props();
  const uid = $props.id();
  let problem = $state(''), size = $state<{ w: number; h: number } | null>(null);
  const url = $derived(value.upload ? `data:image/png;base64,${toBase64(value.upload.bytes)}` : imageUrl(app.mod.images.find(i => i.name === value.name)));
  const shape = $derived.by(() => {
    const s = value.upload ? size : app.mod.images.find(i => i.name === value.name);
    if (!fit || !s) return '';
    return Math.abs(fit.w / fit.h - s.w / s.h) / (fit.w / fit.h) > 0.15 ? `It is ${s.w}×${s.h}; the game shows ${fit.what} at ${fit.w}×${fit.h}, so it will look squeezed or stretched.` : '';
  });
  async function upload(e: Event) {
    const input = e.target as HTMLInputElement, f = input.files?.[0];
    input.value = '';
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    const s = pngSize(bytes);
    if (typeof s === 'string') { problem = `“${f.name}” ${s}`; return; }
    problem = ''; size = s;
    value = { name: '', upload: { fileName: f.name, bytes } };
  }
</script>

<div class="field"><span id="{uid}-l">{label}</span>
  <div class="pic">
    {#if url}<img src={url} alt="" style:aspect-ratio={fit ? `${fit.w} / ${fit.h}` : undefined} />{/if}
    <div class="col">
      <select aria-labelledby="{uid}-l" value={value.upload ? '\u0000new' : value.name} onchange={e => { const v = e.currentTarget.value; if (v !== '\u0000new') value = { name: v }; }}>
        <option value="">{empty}</option>
        {#if value.upload}<option value={'\u0000new'}>{value.upload.fileName} (new)</option>{/if}
        {#each app.mod.images as i}<option value={i.name}>{i.name}</option>{/each}
      </select>
      <label class="btn small up">Upload a PNG…<input type="file" accept="image/png" onchange={upload} /></label>
    </div>
  </div>
  {#if fit}<small>The game shows it at {fit.w}×{fit.h} pixels.</small>{/if}
  {#if problem || shape}<small class="bad">{problem || shape}</small>{/if}
</div>

<style>
  .pic { display: flex; gap: 12px; align-items: flex-start; }
  .pic img { width: 96px; max-height: 96px; object-fit: cover; border: 1px solid var(--line); border-radius: 4px; background: var(--surface-2); }
  .col { display: flex; flex-direction: column; gap: 6px; min-width: 0; flex: 1; }
  .up { position: relative; align-self: flex-start; cursor: pointer; }
  .up input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  small.bad { color: var(--bad); }
</style>
