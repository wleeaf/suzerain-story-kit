<script lang="ts">
  // Shows the wizard that is open (lib/workbench.svelte.ts ui.wizard), by its id (lib/wizards/index.ts). A new wizard
  // is added here.
  import { ui } from '../../lib/workbench.svelte.ts';
  import ConversationWizard from './ConversationWizard.svelte';
  import CharacterWizard from './CharacterWizard.svelte';
</script>

{#if ui.wizard === 'conversation'}<ConversationWizard />
{:else if ui.wizard === 'character'}<CharacterWizard />
{/if}
