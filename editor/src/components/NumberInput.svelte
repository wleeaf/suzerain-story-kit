<script lang="ts">
  // A number box that can be emptied while typing. The value follows every valid number typed; an emptied box keeps
  // the old value until the writer leaves it, then becomes `blank` (null) if the field allows that, or 0.
  let { value = $bindable(), blank = false, id, min, max, step = 1, placeholder = '', class: cls = '', label }: {
    value: number | null | undefined; blank?: boolean; id?: string; min?: number; max?: number; step?: number; placeholder?: string; class?: string; label?: string;
  } = $props();
  import { untrack } from 'svelte';
  const show = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? '' : String(v));
  let text = $state(show(value));
  // a value changed elsewhere (undo, another field) shows here, unless it is what is typed already
  $effect(() => {
    const v = value;
    untrack(() => {
      if (text.trim() === '' && el && document.activeElement === el) return; // being emptied to type another number
      if (text.trim() === '' || Number(text) !== v) text = show(v);
    });
  });
  let el: HTMLInputElement | undefined = $state();
  function input(e: Event) {
    text = (e.target as HTMLInputElement).value;
    if (text.trim() === '') { if (blank) value = null; return; }
    const n = Number(text);
    if (Number.isFinite(n)) value = n;
  }
  function leave() {
    // a box that loses the focus because its form is closing has nothing to write (its item may be gone)
    if (!el?.isConnected) return;
    try {
      if (text.trim() !== '') { text = show(value); return; }
      value = blank ? null : 0;
      text = show(value);
    } catch { /* the form closed under the box */ }
  }
</script>
<input bind:this={el} {id} class={cls} type="number" inputmode="decimal" {min} {max} {step} {placeholder} aria-label={label} value={text} oninput={input} onblur={leave} />
