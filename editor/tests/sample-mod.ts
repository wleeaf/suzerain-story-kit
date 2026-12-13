// A realistic Rizia mod that uses every content type: a decision offers a bridge, a decree tolls it, news and a
// report follow, a situation shows the tolls, and a resource line pays them every turn. Used by core.test.ts and by
// export-sample.ts (which writes it as a mod folder for tests/MergeTest). Its pictures (tests/art, drawn by
// tests/art/make-art.py) give the bridge its own newspaper, a picture in an article and a new place on the map.
import { readFileSync } from 'node:fs';
import type { Mod, ModImage } from '../src/lib/model.ts';
import { pngSize, toBase64 } from '../src/lib/images.ts';

/** A picture of tests/art as the editor keeps an upload. */
export function artImage(name: string): ModImage {
  const b = new Uint8Array(readFileSync(new URL(`./art/${name}.png`, import.meta.url)));
  const size = pngSize(b);
  if (typeof size === 'string') throw new Error(`${name}.png ${size}`);
  return { name, w: size.w, h: size.h, data: toBase64(b) };
}

export function sampleMod(): Mod {
  return {
    format: 1, id: 'bridge-mod', name: 'Bridge Mod', version: '0.1.0', description: 'A bridge for Havas.', pack: 'StoryPack_Rizia', idSeed: 'B71D',
    images: ['havas_courier_logo', 'havas_courier_button', 'havas_courier_button_selected', 'havas_bridge'].map(artImage),
    variables: [
      { name: 'BridgeMod.BridgeBuilt', type: 'Boolean', value: 'False', description: 'The bridge was funded.' },
      { name: 'BridgeMod.Tolls', type: 'Boolean', value: 'False', description: 'The bridge is tolled.' },
    ],
    conversations: [{
      key: 'BridgeMod_TheEngineer', autoKey: true, title: 'The Engineer', subtitle: 'Havas', type: 'InfrastructureAndTransportation', token: 'BridgeMod_TheOldBridge',
      placement: { mode: 'after', fragment: 'BridgeMod_ABridgeForHavas' }, condition: 'BridgeMod.BridgeBuilt == true', onBegin: '',
      onEnd: 'EnableReport("BridgeMod_BridgeWorksBegin");',
      body: [{ t: 'line', id: 'l1', speaker: 'Hugo Toras', text: 'The engineers are ready, Your Majesty.' }],
    }],
    items: [
      {
        id: 'd1', type: 'decision', key: 'BridgeMod_ABridgeForHavas', autoKey: true, title: 'A Bridge for Havas',
        description: 'The engineers of Havas ask for a bridge over the river.', hubTitle: '', hubDescription: 'The engineers want an answer.',
        options: [
          { text: 'Fund the bridge', cond: 'RiziaDLC.Resources_Budget >= 2',
            effects: 'RiziaDLC.Resources_Budget -= 2;\nBridgeMod.BridgeBuilt = true;\nEnableNews("BridgeMod_HavasBridgeOpens");\nEnableToken("BridgeMod_TheOldBridge");\nBridgeMod.DecreeAvailable_TollTheHavasBridge = true;' },
          { text: 'Not now', cond: '', effects: 'EnableReport("BridgeMod_BridgeWorksBegin");' },
        ],
        placement: { mode: 'with', fragment: 'Turn01_A_TorasPoliticalOverview' }, token: 'Rizia_City_Havas', condition: '', onEnd: '',
      },
      {
        id: 'r1', type: 'decree', key: 'BridgeMod_TollTheHavasBridge', autoKey: true, title: 'Toll the Havas Bridge',
        description: 'A toll is levied on every cart that crosses the new bridge.', category: 'Economy', panel: '', cost: '-1 Authority\n+1 Budget Per Turn',
        unlock: 'change', availableIf: 'BridgeMod.BridgeBuilt == true', fromTurn: 2, fromStep: null,
        blocked: [{ rule: 'RiziaDLC.Resources_Authority <= 1', message: 'Not enough authority for the toll' }],
        onEnact: 'RiziaDLC.Resources_Authority -= 1;\nBridgeMod.Tolls = true;',
        reactions: [
          { councillor: 'DecreeApproval_HugoToras', approval: 1, rule: '', otherwise: 0 },
          { councillor: 'DecreeApproval_AngelicaSazon', approval: -1, rule: 'RiziaDLC.Resources_Budget >= 5', otherwise: 1 },
        ],
      },
      {
        id: 'n1', type: 'news', key: 'BridgeMod_HavasBridgeOpens', autoKey: true, title: 'Havas Bridge Opens to Traffic',
        text: 'The new bridge opened this morning.\n\nMerchants welcomed it.', newspaper: 'Newspaper_RoyalHerald', publish: 'change', rule: '',
      },
      {
        id: 'n2', type: 'news', key: 'BridgeMod_TollsAngerMerchants', autoKey: true, title: 'Tolls Anger Merchants',
        text: 'Merchants protest the new toll.', newspaper: 'SharedNewspaper_Geopolitico', publish: 'rule', rule: 'BridgeMod.Tolls == true',
      },
      {
        id: 'g1', type: 'newspaper', key: 'BridgeMod_TheHavasCourier', autoKey: true, title: 'The Havas Courier',
        logo: 'havas_courier_logo', button: 'havas_courier_button', buttonSelected: 'havas_courier_button_selected', hiddenWhen: '',
      },
      {
        id: 'n3', type: 'news', key: 'BridgeMod_FirstCartsCross', autoKey: true, title: 'First Carts Cross the Old Bridge',
        text: 'Before dawn the first carts of grain rolled over the mended arches, cheered by the river bargemen.\n\nThe Courier counted forty carts by noon. The engineers say the bridge will carry the spring floods as well.',
        newspaper: 'BridgeMod_TheHavasCourier', picture: 'havas_bridge', publish: 'rule', rule: 'BridgeMod.BridgeBuilt == true',
      },
      {
        id: 'mp1', type: 'mapplace', key: 'BridgeMod_TheOldBridge', autoKey: true, title: 'The Old Bridge',
        base: 'Rizia_City_Havas', east: 0.04, north: -0.03, kind: 'Event', subtitle: 'Havas', picture: 'havas_bridge',
        description: 'Three stone arches over the river, mended by the engineers of Havas.\n\nCarts and barges meet here every market day.', shown: false,
      },
      {
        id: 'p1', type: 'report', key: 'BridgeMod_BridgeWorksBegin', autoKey: true, title: 'Bridge Works Begin',
        text: 'Surveyors marked the banks of the river.', kind: 'Default', token: 'Rizia_City_Havas', show: 'change', rule: '',
      },
      {
        id: 's1', type: 'situation', key: 'BridgeMod_HavasBridgeTolls', autoKey: true, title: 'Havas Bridge Tolls',
        kind: 'situation', description: 'Carts pay to cross the Havas bridge.', category: 'Economy', severity: 'Low', shownWhile: 'BridgeMod.Tolls',
      },
      {
        id: 's2', type: 'situation', key: 'BridgeMod_FreeCrossing', autoKey: true, title: 'Free Crossing',
        kind: 'policy', description: 'The bridge is free for all.', category: 'Welfare', severity: 'Medium', shownWhile: 'BridgeMod.BridgeBuilt',
      },
      {
        id: 'm1', type: 'resource', key: 'BridgeMod_BridgeTolls', autoKey: true, title: 'Bridge tolls',
        stat: 'Rizia_HUDStat_Budget', amount: 1, rule: 'BridgeMod.Tolls == true', reason: '{amount} per turn from the Havas bridge tolls',
      },
    ],
  };
}
