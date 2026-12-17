<script lang="ts">
  // The mod's own music and sounds (lib/audio.ts): upload Ogg Vorbis or WAV files, listen to them, see the name the
  // game plays each by, and take one out. Pickers for music and sounds (change rows, a conversation's music, a war's map
  // music) list them next to the game's. A track's loop part is uploaded as a file named like it with "_Loop".
  import { app, keepUploaded } from '../lib/state.svelte.ts';
  import { addAudio, audioKey, audioUrl, duration, loopOf, megabytes, LOOP_SUFFIX, WARN_AUDIO_BYTES, MAX_AUDIO_BYTES } from '../lib/audio.ts';
  import DocHead from './DocHead.svelte';

  const list = $derived(app.mod.audio ?? []);
  const total = $derived(list.reduce((n, a) => n + (a.bytes || 0), 0));
  let problems = $state<string[]>([]);
  let busy = $state(false);

  async function upload(e: Event) {
    const input = e.target as HTMLInputElement, files = [...(input.files ?? [])];
    input.value = '';
    if (!files.length) return;
    busy = true; problems = [];
    for (const f of files) {
      try {
        if (f.size > MAX_AUDIO_BYTES) throw new Error(`“${f.name}” is ${megabytes(f.size)}; a sound file may be at most ${MAX_AUDIO_BYTES >> 20} MB. Save it as Ogg Vorbis, which is much smaller.`);
        const name = addAudio(app.mod, f.name, new Uint8Array(await f.arrayBuffer()));
        // kept in this browser at once, not only with the next save (a reload may come first)
        const a = app.mod.audio?.find(x => x.name === name);
        if (a) await keepUploaded(`audio/${name}`, a.data);
      } catch (err: any) { problems.push(err?.message ?? String(err)); }
    }
    busy = false;
  }
  function remove(name: string) {
    const l = app.mod.audio;
    if (!l) return;
    const i = l.findIndex(a => a.name === name);
    if (i >= 0) l.splice(i, 1);
  }
  const copy = (text: string) => navigator.clipboard?.writeText(text).catch(() => {});
</script>

<section class="au">
  <DocHead label="Your mod" />
  <h1>Music and sounds</h1>
  <p class="lead">Upload your own music and sound effects as Ogg Vorbis (.ogg) or WAV files. Your scenes can play them like the
    game’s: pick them under “Play music” and “Play sound” in a change, as a conversation’s music, or as a war’s map music.</p>
  <ul class="how">
    <li>Music plays the way the game’s does: once from the start, then it loops. To give a track a separate part that
      loops, upload it as a second file named like it with <code>{LOOP_SUFFIX}</code> at the end (<code>theme.ogg</code> and
      <code>theme{LOOP_SUFFIX}.ogg</code>). Without one, the whole track loops.</li>
    <li>Ogg Vorbis is about ten times smaller than WAV. A three-minute track at quality 4 is about 3 MB.</li>
    <li>Use only music and sounds you made or may share. Players download them with your mod.</li>
  </ul>

  <div class="bar">
    <label class="btn" class:disabled={busy}>{busy ? 'Reading…' : 'Upload music or sounds…'}<input type="file" multiple accept=".ogg,.oga,.wav,audio/ogg,audio/wav,audio/x-wav" class="vh" onchange={upload} disabled={busy} /></label>
    {#if list.length}<p class="sum">{list.length} file{list.length === 1 ? '' : 's'}, {megabytes(total)} in all</p>{/if}
  </div>
  {#each problems as p}<p class="bad">{p}</p>{/each}
  {#if total > 5 * WARN_AUDIO_BYTES}
    <div class="callout warn">Your music and sounds come to {megabytes(total)}. Players download all of it with your mod, and the browser keeps it with your project. Save long tracks as Ogg Vorbis at a lower quality to make them smaller.</div>
  {/if}

  {#if !list.length}
    <div class="callout tip"><b>No music or sounds yet.</b> The game’s own tracks and sounds are always there to pick; upload files here to add your own.</div>
  {:else}
    <div class="rows">
      {#each list as a (a.name)}
        {@const loopFor = loopOf(app.mod, a.name)}
        <div class="track">
          <div class="thead">
            <b class="name">{a.name}</b>
            <span class="meta">{duration(a.secs)} · {a.channels === 1 ? 'mono' : 'stereo'} · {a.rate} Hz · {a.ext.toUpperCase()} · {megabytes(a.bytes)}</span>
          </div>
          {#if a.data}<audio controls preload="none" src={audioUrl(a)}></audio>
          {:else}<p class="bad">This file isn’t kept in this browser. Upload it again.</p>{/if}
          <div class="tfoot">
            <button class="ghost small" title="Copy the name the game plays it by" onclick={() => copy(audioKey(app.mod, a.name))}><code>{audioKey(app.mod, a.name)}</code></button>
            {#if loopFor}<span class="note">The loop part of “{loopFor}”.</span>
            {:else if list.some(x => x.name === a.name + LOOP_SUFFIX)}<span class="note">As music: plays once, then its loop part.</span>{/if}
            {#if a.bytes > WARN_AUDIO_BYTES}<span class="warn">{megabytes(a.bytes)} is large for a mod{a.ext === 'wav' ? ': save it as Ogg Vorbis' : ''}.</span>{/if}
            <button class="ghost small rm" onclick={() => remove(a.name)}>Remove</button>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .au { max-width: 56rem; margin: 0 auto; }
  .how { margin: .6rem 0 1rem; padding-left: 1.2rem; color: var(--text-2, var(--text)); line-height: 1.5; }
  .how li { margin: .25rem 0; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: .6rem 1.2rem; margin: 1rem 0 .6rem; }
  .sum { margin: 0 0 0 auto; color: var(--muted); font-size: .92rem; }
  .rows { display: flex; flex-direction: column; gap: .55rem; }
  .track { display: flex; flex-direction: column; text-align: left; gap: .4rem; padding: .6rem .75rem; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
  .thead { display: flex; justify-content: flex-start; flex-wrap: wrap; gap: .3rem 1rem; align-items: baseline; }
  .name { font-size: 1rem; }
  .meta, .note { color: var(--muted); font-size: .9rem; }
  .tfoot { display: flex; justify-content: flex-start; flex-wrap: wrap; gap: .4rem .8rem; align-items: center; }
  .rm { margin-left: auto; }
  audio { width: 100%; height: 2.2rem; }
  .bad { color: var(--bad); font-weight: 600; margin: .2rem 0; }
  .warn { color: var(--warn, var(--bad)); font-size: .9rem; }
  .disabled { opacity: .6; pointer-events: none; }
</style>
