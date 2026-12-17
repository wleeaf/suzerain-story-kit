<script lang="ts">
  // Not written yet: a placeholder the wizard replaces.
  import WizardDialog from './WizardDialog.svelte';
  import { closeWizard } from '../../lib/workbench.svelte.ts';
  let step = $state(0);
</script>

<WizardDialog title="MenuOption" steps={['Coming']} bind:step onclose={closeWizard} onfinish={closeWizard}>
  {#snippet children()}<p>This wizard is being written.</p>{/snippet}
</WizardDialog>
