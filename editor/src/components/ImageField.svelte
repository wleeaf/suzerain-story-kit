<script lang="ts">
  // A picture field: one of the mod's uploaded PNG pictures (or none), with a thumbnail, and an upload button that
  // adds a new picture to the mod and picks it. The picture travels in the mod as images/<name>.png.
  import { app, keepUploaded } from '../lib/state.svelte.ts';
  import { addImage, imageUrl, type ImageFit } from '../lib/images.ts';

  let { value = $bindable(), id, empty = 'No picture', fit }: { value: string; id: string; empty?: string; fit?: ImageFit } = $props();
  const img = $derived(app.mod.images.find(i => i.name === value));
  let problem = $state('');

  async function upload(e: Event) {
    const input = e.target as HTMLInputElement, f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      const name = addImage(app.mod, f.name, new Uint8Array(await f.arrayBuffer()));
      value = name; problem = '';
      // kept in this browser at once, not only with the next save (a reload may come first)
      const img = app.mod.images.find(i => i.name === name);
      if (img) await keepUploaded(name, img.data);
    }
    catch (err: any) { problem = err?.message ?? String(err); }
  }
</script>

<div class="pic">
  {#if img?.data}<img src={imageUrl(img)} alt="" style:aspect-ratio={fit ? `${fit.w} / ${fit.h}` : undefined} />{/if}
  <div class="grow col">
    <div class="line">
      <select {id} bind:value>
        <option value="">{empty}</option>
        {#each app.mod.images as i (i.name)}<option value={i.name}>{i.name} ({i.w}×{i.h})</option>{/each}
      </select>
      <label class="btn small">Upload a PNG…<input type="file" accept=".png,image/png" class="vh" onchange={upload} /></label>
    </div>
    {#if problem}<small class="bad">{problem}</small>{/if}
    {#if fit}<small class="size">Shown at {fit.w}×{fit.h} in the game.</small>{/if}
  </div>
</div>

<style>
  .pic { display: flex; gap: .6rem; align-items: flex-start; flex: 1; min-width: 0; }
  .col { display: flex; flex-direction: column; gap: .25rem; min-width: 0; }
  .line { display: flex; gap: .4rem; align-items: center; }
  .line select { flex: 1; min-width: 0; }
  img { width: 5.5rem; max-height: 5.5rem; object-fit: contain; border: 1px solid var(--rule); background: var(--img-bg); flex: 0 0 auto; }
  .bad { color: var(--bad); font-weight: 600; }
  .size { color: var(--muted); }
</style>
