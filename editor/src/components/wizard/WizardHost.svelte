<script lang="ts">
  // Shows the wizard that is open (lib/workbench.svelte.ts ui.wizard), by its id. A new wizard is added here.
  import { ui } from '../../lib/workbench.svelte.ts';
  import ExampleWizard from './ExampleWizard.svelte';
</script>

{#if ui.wizard === 'example'}<ExampleWizard />{/if}
