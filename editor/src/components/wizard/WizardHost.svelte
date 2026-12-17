<script lang="ts">
  // Shows the wizard that is open (lib/workbench.svelte.ts ui.wizard), by its id (lib/wizards/index.ts). A new wizard
  // is added here.
  import type { Component } from 'svelte';
  import { ui } from '../../lib/workbench.svelte.ts';
  import ConversationWizard from './ConversationWizard.svelte';
  import CharacterWizard from './CharacterWizard.svelte';
  import RewriteWizard from './RewriteWizard.svelte';
  import NewsWizard from './NewsWizard.svelte';
  import GameConvWizard from './GameConvWizard.svelte';
  import GameRuleWizard from './GameRuleWizard.svelte';
  import DecisionWizard from './DecisionWizard.svelte';
  import TurnWizard from './TurnWizard.svelte';
  import MenuOptionWizard from './MenuOptionWizard.svelte';
  import EconomyWizard from './EconomyWizard.svelte';
  import RememberWizard from './RememberWizard.svelte';

  const BY_ID: Record<string, Component> = {
    conversation: ConversationWizard, character: CharacterWizard, rewrite: RewriteWizard, news: NewsWizard, gameconv: GameConvWizard,
    gamerule: GameRuleWizard, decision: DecisionWizard, turn: TurnWizard, menuoption: MenuOptionWizard, economy: EconomyWizard, remember: RememberWizard,
  };
  const Open = $derived(BY_ID[ui.wizard]);
</script>

{#if Open}{#key ui.wizard}<Open />{/key}{/if}
