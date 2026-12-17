<script lang="ts">
  // The answers the player can pick at the end of a conversation's first lines: each one's button and the reply it
  // gets. None is fine: the conversation then just ends.
  import type { AnswerChoice } from '../../../lib/wizards/common.ts';

  let { answers = $bindable(), speakers, max = 4 }: { answers: AnswerChoice[]; speakers: { value: string; label: string }[]; max?: number } = $props();
  const uid = $props.id();
  const add = () => (answers = [...answers, { menu: '', reply: '', replySpeaker: speakers[0]?.value ?? '' }]);
</script>

{#if answers.length}
  <ol class="ans">
    {#each answers as a, i}
      <li>
        <label class="field"><span>Answer {String.fromCharCode(65 + i)}: what the player picks</span>
          <input id="{uid}-m{i}" bind:value={a.menu} placeholder={i === 0 ? 'e.g. I will think about it.' : 'e.g. Out of the question.'} /></label>
        <div class="field"><span id="{uid}-r{i}">The reply</span>
          <div class="who"><select aria-labelledby="{uid}-r{i}" bind:value={a.replySpeaker}>{#each speakers as s}<option value={s.value}>{s.label}</option>{/each}</select>
            <button class="small ghost" onclick={() => (answers = answers.filter((_, j) => j !== i))}>Remove this answer</button></div>
          <textarea aria-labelledby="{uid}-r{i}" rows="2" bind:value={a.reply} placeholder="Optional: what they say back"></textarea>
        </div>
      </li>
    {/each}
  </ol>
{:else}
  <p class="none">No answers: the conversation ends after its lines.</p>
{/if}
{#if answers.length < max}<button class="small" onclick={add}>+ {answers.length ? 'Another answer' : 'Let the player answer'}</button>{/if}

<style>
  .ans { list-style: none; margin: 0 0 10px; padding: 0; }
  .ans li { padding: 10px 0 2px; border-bottom: 1px solid var(--line-2); }
  .who { display: flex; gap: 8px; align-items: center; margin-bottom: 6px; }
  .who button { margin-left: auto; }
  textarea, input { width: 100%; box-sizing: border-box; }
  .none { color: var(--muted); margin: 0 0 10px; }
</style>
