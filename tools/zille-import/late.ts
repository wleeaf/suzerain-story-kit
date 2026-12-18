// Slice 7 of the Zille War import: the treaty, the victory scenes, the war's end and the national map (F20, F21, F26).
//
// 3.1 built these from C#: the treaty talks with Smolak (ZilleTreaty: three paged panels of terms with a leverage bar,
// a conversation that opens the right one and reads the signed treaty aloud, a schedule, the map changes and the news of
// the signing), the victory parade or homecoming in Zille (VictoryParade), the public's verdict when the war ends, and
// the national map (StrategicMap: the part of Zille Rizia holds painted with a front band, the badges, Zille city's token,
// the Kreleck isles), and the outcome written into the game's own state (LateState: a liberation is the game's return of
// Zille, with MapChange_Zille annexing it on the national and world maps; Wehlen hostile after the war). Here the panels
// become choice panels, the conversations conversations placed in the steps 3.1 offered them in, the C# step functions
// routines, and the map map paints, map place statuses and routines.
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { Conversation, Item } from '../../editor/src/lib/model.ts';
import { newItem, typeById } from '../../editor/src/lib/types/index.ts';
import { warFacts } from '../../editor/src/lib/types/warop.ts';
import { pngSize, toBase64 } from '../../editor/src/lib/images.ts';
import { structure, type GameLink } from './structure.ts';
import { TypeRef } from './interp.ts';
import { Sym } from './csx.ts';
import type { Slice5, portDecrees } from './decrees.ts';
import { guardOf } from './decrees.ts';
import type { Scene } from './scenes.ts';

type S5 = ReturnType<typeof portDecrees>;

export interface LateCtx {
  op: Item;
  captured: (town: string) => string;
  rename: Map<string, string>;
  gameLink: GameLink;
  tokenName: (smk: string) => string;
  scenes: Scene[];
  cur: string;
  declared: string;
  active: string;
  /** Where the importer keeps the pictures it makes (map.py's folder). */
  mapDir: string;
  here: string;
  repo: string;
}

export function portLate(c: Slice5, s5: S5, x: LateCtx) {
  const { z, mod, report, rewrite: rw } = c;
  const it = z.interp;
  const K = (cls: string, name: string) => it.member(new TypeRef(cls), name);
  const S = (cls: string, m: string, ...a: any[]) => it.runStatic(cls, m, a);
  const { tr, own, at, attempt, hooks } = s5;
  const CUR = x.cur;
  const add = (type: string, title: string, key: string, props: Record<string, any>): Item => {
    const i = Object.assign(newItem(mod, typeById(type)!, title), { title }, props);   // the title as players read it
    i.key = key; i.autoKey = false;
    mod.items.push(i);
    return i;
  };
  const routine = (key: string, title: string, when: 'once' | 'turn' | 'step', rule: string, changes: string) => add('routine', title, key, { when, rule: rw(rule), changes: rw(changes) });
  const nodesOf = (conv: string) => z.talks.filter(t => t.conv === conv).flatMap(t => t.nodes);

  // ---- the war's state, as the 3.1 LateKit read it
  const over: string = K('WarFlags', 'Over'), lib: string = K('ZilleCampaign', 'VarLiberated'), cityHeld: string = K('WarFlags', 'ZilleCityHeld');
  const cease: string = K('WarFlow', 'VarCeasefire');
  const LIB = `${lib} == true`, PART = `${over} == true && ${lib} == false && ${cityHeld} == true`;
  const endTurn: string = K('WorldSystems', 'VarEndTurn');
  const zilleCities: string[] = [...K('AfterAction', 'ZilleCities')];

  // ================================================================ F21: the public's verdict when the war ends
  {
    const applied: string = own(K('VictoryParade', 'VarOpinionApplied'), 'Boolean');
    const op = 'RiziaDLC.Country_PublicOpinion';
    const r = routine('ZilleWar_Routine_WarEndOpinion', 'The end of the war moves public opinion', 'once', `${x.declared} == true && ${over} == true && ${applied} == false`, [
      `${applied} = true;`,
      `if ${LIB} then`, `${op} += 6;`, `elseif ${x.captured('Zille')} == true then`, `${op} += 2;`, `elseif ${cease} == true then`, `${op} -= 1;`, 'else', `${op} -= 3;`, 'end',
    ].join('\n'));
    report.converted.push({ what: 'the public’s verdict when the war ends: +6 for a liberation, +2 with Zille city held, -1 after a ceasefire the King sought, -3 for a lost war', from: `VictoryParade.OnWarEnded (${at('VictoryParade', 'OnWarEnded')})`, to: `routine ${r.key}`, route: 'hand-mapped' });
  }

  // ================================================================ F21: the war's outcome in the game's own state
  // LateState.OnStep (3.1, every step of a declared war): the outcome written into the game's Zille flags once per
  // outcome (a liberation is the game's own return of Zille: ZilleReturn_Success, who governs it, the Reclaimed
  // Territories authority line, and MapChange_Zille, which annexes Zille on the national and the world map and shows
  // Zille city and Nanta as Rizian cities), Wehlen hostile after the war, the game's Wehlen flags a war makes false, the
  // Royal Herald's story of the Turn 9 Crown choice, and the game's liberation texts rewritten for a liberation by force.
  {
    const L = (n: string): string => K('LateState', n);
    const outcome = own(L('VarOutcomeApplied'), 'String'), byForce = own(L('VarByForce'), 'Boolean');
    const zLost = own(L('VarZilleLost'), 'Boolean'), divided = own(L('VarDivided'), 'Boolean');
    const synced = own(L('VarAdminSynced'), 'Boolean');
    const admin: string = own(K('EarlyT7', 'VarZilleAdmin'), 'String');
    const R = (n: string) => `RiziaDLC.${n}`;
    const brenas = R('ZilleOwnership_Brenas'), imperii = R('ZilleOwnership_RiziaImperii'), reclaim = R('Authority_Modifier_TerritorialReclaimation');
    const ret = R('ZilleReturn_Success');
    const cleared = ['Situation_Diplomacy_AN_ThreatMitigationProtocol', 'Policy_Diplomacy_ZLLAActive', 'ZilleReferendum_StoppedByAN', 'ZilleReferendum_Won',
      'ZilleReferendum_Lost', 'Turn08_ZilleNeg_GiveSmolakEstelasHome', 'Situation_Law_WehlenRights_Full', 'Situation_Law_WehlenRights_WorkersOnly'].map(R);
    const mapChange = 'EvaluateConditionalInstruction("MapChange_Zille");';
    const rLib = routine('ZilleWar_Routine_Outcome_Liberated', 'A liberated Zille returns to Rizia', 'step', `${x.declared} == true && ${over} == true && ${LIB} && ${outcome} != "liberated"`, [
      `${outcome} = "liberated";`, `${byForce} = true;`, `${zLost} = false;`, `${divided} = false;`, `${ret} = true;`,
      // the Turn 7 war debate may already have decided who governs Zille; else the Crown, until the Turn 9 speech
      `if ${admin} == "brenas" then`, `${brenas} = true;`, `${imperii} = false;`, `elseif ${brenas} != true then`, `${imperii} = true;`, 'end',
      `if ${reclaim} < 1 then`, `if ${brenas} == true then`, `${reclaim} = 1;`, 'else', `${reclaim} = 2;`, 'end', 'end',
      ...cleared.map(v => `${v} = false;`),
      mapChange,
    ].join('\n'));
    // The liberation can come before the Turn 7 House debate: its answer is written into the game's ownership flags when
    // it is given, once and only before the Turn 9 speech (which decides it again). 3.1 left the map as the liberation
    // drew it; here the map follows the answer (MapChange_Zille again: Brenas's green, or the Crown's own colours).
    const rAdmin = routine('ZilleWar_Routine_Outcome_Administration', 'Who governs a liberated Zille, as the King told the House', 'step',
      `${x.declared} == true && ${LIB} && (${admin} == "brenas" || ${admin} == "imperii") && ${synced} == false && ${CUR} < 9`, [
        `${synced} = true;`,
        `if ${admin} == "brenas" then`, `${brenas} = true;`, `${imperii} = false;`, `${reclaim} = 1;`, 'else', `${brenas} = false;`, `${imperii} = true;`, `${reclaim} = 2;`, 'end',
        `if ${ret} == true then`, mapChange, 'end',
      ].join('\n'));
    const rPart = routine('ZilleWar_Routine_Outcome_Divided', 'The war ends with Zille divided', 'step',
      `${x.declared} == true && ${PART} && ${outcome} != "partial" && ${outcome} != "liberated"`,
      [`${outcome} = "partial";`, `${divided} = true;`, `${zLost} = false;`, `${ret} = false;`].join('\n'));
    const rLost = routine('ZilleWar_Routine_Outcome_Lost', 'The war ends with Zille city Wehzek', 'step',
      `${x.declared} == true && ${over} == true && ${lib} == false && ${cityHeld} == false && ${outcome} != "lost" && ${outcome} != "liberated"`,
      [`${outcome} = "lost";`, `${zLost} = true;`, `${divided} = false;`, `${ret} = false;`].join('\n'));
    report.converted.push({ what: 'the war’s outcome in the game’s own Zille state, once per outcome: a liberation is the game’s return of Zille (ZilleReturn_Success, Zille governed by Brenas or the Crown, the Reclaimed Territories line, the AN protocol, the lease and the referendum cleared, and MapChange_Zille: Zille annexed on the national and world maps, Zille city and Nanta shown as Rizian cities); a divided or a lost Zille keeps it Wehzek; the Turn 7 debate’s answer on who governs a liberated Zille',
      from: `LateState.OnStep, ApplyOutcome (${at('LateState', 'ApplyOutcome')})`, to: `routines ${[rLib, rAdmin, rPart, rLost].map(r => r.key).join(', ')}`, route: 'hand-mapped' });
    report.handMapped.push({ what: 'who governs a liberated Zille after the Turn 7 debate', where: at('LateState', 'ApplyOutcome'), why: '3.1 changed the ownership flags and left the map as the liberation drew it; the port runs MapChange_Zille again, so the map shows the colours of the administration the King chose' });

    // Wehlen after the war: Hostile, its standing at -6 or lower, until a treaty settles Zille; then Unfriendly (3.1 held
    // the standing at -3 when it left -4 to -1; here it is kept between them).
    const peace: string = K('ZilleTreaty', 'VarPeace');
    const afterWar = `${x.declared} == true && ${over} == true && ${peace} == false`, afterTreaty = `${x.declared} == true && ${over} == true && ${peace} == true`;
    const relHostile = add('relation', 'Wehlen hostile after the war', 'ZilleWar_Relation_WehlenAfterWar', {
      country: 'Rizia_Country_Wehlen', levels: [{ rule: rw(afterWar), level: 'Hostile' }], shift: 0, shiftRule: '', floor: null, floorRule: '', ceiling: -6, ceilingRule: rw(afterWar) });
    const relTreaty = add('relation', 'Wehlen unfriendly after the treaty', 'ZilleWar_Relation_WehlenAfterTreaty', {
      country: 'Rizia_Country_Wehlen', levels: [{ rule: rw(afterTreaty), level: 'Unfriendly' }], shift: 0, shiftRule: '', floor: -4, floorRule: rw(afterTreaty), ceiling: -1, ceilingRule: rw(afterTreaty) });
    report.converted.push({ what: 'Wehlen after the war: hostile, its standing held at -6 or lower, until a treaty settles Zille, then unfriendly', from: `LateState.KeepWehlenHostile, PatchRelationsInstruction (${at('LateState', 'KeepWehlenHostile')})`, to: `foreign relations ${relHostile.key}, ${relTreaty.key}`, route: 'hand-mapped' });
    report.handMapped.push({ what: 'Wehlen’s standing after a treaty', where: at('LateState', 'KeepWehlenHostile'), why: '3.1 set it to -3 whenever it left -4 to -1; a foreign relation keeps it between a floor and a ceiling, so it stays at the nearer end' });

    // The game's Wehlen flags a war makes false, each step of a declared war (the wedding invitation, the Intermerkopum, the
    // trade deals and the pipeline, the referendum's answers), and the Intermerkopum without Wehlen.
    const offs = ['Trait_PacifistKing', 'Turn08_Wehlen_SmolakInvitedToWedding', 'Diplomacy_Wehlen_IntermerkopumPotential', 'Diplomacy_Wehlen_IntermerkopumApproved',
      'Policy_Diplomacy_TradeDeal_Wehlen', 'Situation_Diplomacy_Wehlen_ImportTobacco', 'Situation_Diplomacy_Wehlen_ExportGas', 'Policy_Economy_WehlenPipeline_Project',
      'ZilleReferendum_Approved', 'ZilleReferendum_Disapproved', 'ZilleReferendum_NotStoppedByAN', 'ZilleReferendum_SmolakOffer_Accepted'].map(R);
    const imc = 'RiziaDLCText.IntermerkopumCountries', imcWords = 'Pales, Derdia and Morella';
    const rOff = routine('ZilleWar_Routine_WarKeepsWehlenFlagsOff', 'A war keeps the game’s Wehlen flags off', 'step',
      `${x.declared} == true && (${offs.map(v => `${v} == true`).join(' || ')} || ${imc} != "${imcWords}")`,
      [...offs.map(v => `${v} = false;`), `${imc} = "${imcWords}";`].join('\n'));
    report.converted.push({ what: `the game’s Wehlen flags a war makes false (${offs.length}: the peaceful king, the wedding invitation, the Intermerkopum, the trade deals, the pipeline, the referendum’s answers) and the Intermerkopum without Wehlen`, from: `LateState.OnStep (${at('LateState', 'OnStep')})`, to: `routine ${rOff.key}`, route: 'hand-mapped' });

    // The Royal Herald's "Zille Incorporated Into Rizia Imperii", after the Turn 9 speech's Crown choice in a liberated Zille.
    attempt('the Royal Herald’s story of Zille given to the Crown', at('LateState', 'PublishImperii'), () => {
      tr.where = at('LateState', 'PublishImperii');
      const g = guardOf(tr.changes(tr.method('LateState', 'PublishImperii')).split('\n'));
      const r = routine('ZilleWar_Routine_ImperiiNews', 'The papers on Zille given to the Crown', 'once', g.rule, g.changes.join('\n'));
      report.converted.push({ what: 'the Royal Herald on Zille given to the Crown at the Turn 9 speech, after a liberation', from: `LateState.PublishImperii (${at('LateState', 'PublishImperii')})`, to: `routine ${r.key}`, route: 'automatic' });
    });

    // The game's liberation texts, rewritten while a war's outcome makes them read wrong (LateState.Swaps): one edit per
    // text, its versions in 3.1's order.
    attempt('the game’s liberation texts rewritten for a war', at('LateState', 'OverrideTexts'), () => {
      const swaps: any[] = [...K('LateState', 'Swaps')];
      const m = (o: any, k: string) => it.member(o, k);
      const byName = new Map<string, { news: boolean; cases: { when: string; title: string; text: string }[] }>();
      for (const s of swaps) {
        tr.where = at('LateState', 'OverrideTexts');
        const name: string = m(s, 'Name'), news: boolean = m(s, 'IsNews');
        const e = byName.get(name) ?? { news, cases: [] };
        e.cases.push({ when: rw(tr.rule(m(s, 'When'))), title: m(s, 'Title'), text: m(s, 'Text') });
        byName.set(name, e);
      }
      const made: Item[] = [];
      for (const [name, e] of byName) {
        const file = e.news ? 'NewsData' : 'ReportData', group = e.news ? 'NewsProperties' : 'ReportProperties';
        const rule = e.cases.length === 1 ? e.cases[0].when : e.cases.map(cs => `(${cs.when})`).join(' || ');
        for (const [field, pick] of [['Title', (cs: any) => cs.title], ['Description', (cs: any) => cs.text]] as const) {
          const last = e.cases.at(-1)!;
          const variants = e.cases.slice(0, -1).filter(cs => pick(cs) !== pick(last)).map((cs, i) => ({ id: `v${i + 1}`, rule: cs.when, text: pick(cs) }));
          made.push(add('textedit', `${e.news ? 'Article' : 'Report'} of the game after the war: ${name} (${field === 'Title' ? 'title' : 'text'})`, `ZilleWar_Late_${name}_${field}`, {
            target: `${file}/${name}`, field: `${group}.${field}`, mode: 'replace', text: pick(last), when: 'rule', rule, expects: {}, ...(variants.length ? { variants: { text: variants } } : {}) }));
        }
      }
      report.converted.push({ what: `the game’s texts a war’s outcome makes read wrong (the reunion article and the Nanta festival after a liberation, Operation Sanctuary’s camps while Mave Nortus is occupied): ${made.length} text edits, each while its rule holds`,
        from: `LateState.OverrideTexts, Swaps (${at('LateState', 'OverrideTexts')})`, to: 'game text edits ZilleWar_Late_*', route: 'automatic' });
    });
  }

  // ================================================================ F20: the treaty
  const T = (n: string): string => K('ZilleTreaty', n);
  const term = (key: string): string => S('ZilleTreaty', 'Term', key);
  const kind = own(T('VarKind'), 'String'), signed = own(T('VarSigned'), 'Boolean'), leverage = own(T('VarLeverage'), 'Integer');
  /** A city Rizia's troops left under a recognition (3.1 kept the names in ZilleTreaty.VarWithdrawn). */
  const withdrawnOf = (town: string): string => own(`ZilleWar.Treaty_Withdrawn_${town.replace(/[^A-Za-z]/g, '')}`, 'Boolean');
  own(T('VarLeverageAtDraft'), 'Integer');
  const panelKey = new Map<string, string>();
  {
    // The three panels, from ZilleTreaty.Panels: one per outcome, each a choice panel whose options set their term and move
    // the leverage bar (the conversation recounts the leverage from the terms after the panel, as 3.1 did).
    const panels: any[] = [...K('ZilleTreaty', 'Panels')];
    const p = (o: any, k: string) => it.member(o, k);
    let nOpts = 0, nPages = 0;
    for (const panel of panels) {
      const name: string = p(panel, 'Name'), bar: number = p(panel, 'Bar');
      const key = `ZilleWar_Panel_${name.replace(/^Panel_ZilleWar_/, '')}`;
      panelKey.set(name, key);
      const pages = [...p(panel, 'Pages')].map((g: any) => {
        nPages++;
        const min: number = p(g, 'Min'), max: number = p(g, 'Max');
        const one = min === 1 && max === 1;
        return {
          kind: one ? 'one' : 'many', title: p(g, 'Title'), subtitle: p(g, 'Subtitle'), min: one ? 1 : Math.max(0, min), max: one ? 1 : max < 0 ? null : max, picture: '',
          options: [...p(g, 'Options')].map((o: any) => {
            nOpts++;
            const lev: number = p(o, 'Lev'), title: string = p(o, 'Title');
            const sign = lev >= 0 ? `+${lev}` : String(lev);
            return { title: lev === 0 ? title : `${title} [${sign} Leverage]`, description: '', cond: rw(p(o, 'Condition') ?? ''), effects: `${term(p(o, 'Key'))} = true;`, bar: lev, counter: 0 };
          }),
        };
      });
      add('choicepanel', p(panel, 'Title'), key, {
        description: p(panel, 'Description'), pages, barText: 'Negotiation Leverage', barVar: leverage, barMin: -bar, barMax: bar,
        counterText: '', counterVar: '', next: '', then: '', mustChange: false,
      });
    }
    report.converted.push({ what: `the treaty’s three panels of terms (${nPages} pages, ${nOpts} terms) with the leverage bar`, from: `ZilleTreaty.Panels, Install (${at('ZilleTreaty', 'Install')})`, to: `choice panels ${[...panelKey.values()].join(', ')}`, route: 'automatic' });
  }

  // The talks: ZilleTreaty's conversation and the lines ReactionsForeign adds to it, one graph.
  {
    const conv: string = T('Conv');
    const ns = nodesOf(conv);
    const start = ns.find(n => n.hooks.some(h => h.at.sel === 'start' && h.at.conv === conv)) ?? ns[0];
    if (!start) report.problems.push(`${conv}: not found in the 3.1 source`);
    else {
      const r = structure(ns, start.name, x.rename, x.gameLink);
      r.problems = r.problems.filter(q => !q.includes('compares with nil'));
      // the panels by the port's names
      const fixPanels = (o: any): any => {
        if (typeof o === 'string') { let s = o; for (const [a, b] of panelKey) s = s.split(`"${a}"`).join(`"${b}"`); return s; }
        if (Array.isArray(o)) return o.map(fixPanels);
        if (o && typeof o === 'object') { for (const k of Object.keys(o)) o[k] = fixPanels(o[k]); return o; }
        return o;
      };
      const body = fixPanels(r.body), sections = fixPanels(r.sections);
      // The table opens the turn after the war ends, in its ninth step (after that turn's Derdian and Rumburg talks), and
      // on any later turn until the talks are held: placed with a scene of step 9 of each turn from 5 to 10.
      const STEP9 = ['Turn05_FPnT_MorellaNegotiationsFeedback', 'Turn06_P_LucitaAzaroUpdate', 'Turn07_FPnT_RumburgMeeting', 'Turn08_A_RustyPhoneCall', 'Turn9_FPnT_ZilleReferendum', 'Turn10_War_Pales_Loss'];
      const due = `${x.declared} == true && ${over} == true && ${kind} == "" && ${endTurn} > 0 && ${CUR} > ${endTurn}`;
      const looks: [string, string, string][] = [
        ['Lib', 'The Treaty of Kreleck', 'A Wehzek ferry, Strait of Kreleck'],
        ['Part', 'The Mave Nortus Treaty', 'Schoolhouse on the armistice line'],
        ['Lost', 'The Terms of Wraclawitz', 'Presidential Palace, Wraclawitz'],
      ];
      const ruleOf: Record<string, string> = { Lib: LIB, Part: PART, Lost: `${over} == true && ${lib} == false && ${cityHeld} == false` };
      const token = x.tokenName('Rizia_Country_Wehlen');
      const times = looks.flatMap(([w, title, subtitle]) => STEP9.map((fragment, i) => ({
        key: `ZilleWar_Treaty_${w}${i ? `_${i + 1}` : ''}`, title, subtitle, placement: { mode: 'with' as const, fragment }, token, condition: `${due} && ${ruleOf[w]}`,
      })));
      const [first, ...more] = times;
      const c: Conversation = {
        key: first.key, autoKey: false, title: first.title, subtitle: first.subtitle, type: 'ForeignPolicyAndTrade', token, placement: first.placement, condition: first.condition,
        onBegin: '', onEnd: '', body, sections, repeats: more,
      };
      mod.conversations.push(c);
      for (const q of r.problems) report.notConverted.push({ what: `${conv}: a line or link`, why: q });
      report.converted.push({ what: `the treaty talks with Smolak (${ns.length} nodes, with ReactionsForeign’s; ${r.sections.length} shared sections, ${r.actions} action options, ${r.cues} music cues): the hub before the draft, the panel, the verdict, the trims and threats, the signing read aloud`, from: `${conv} (ZilleTreaty.RegisterTalk ${at('ZilleTreaty', 'RegisterTalk')}, ReactionsForeign.cs)`, to: `conversation ${c.key} with ${more.length} more times`, route: 'automatic' });
      report.handMapped.push({ what: 'when the treaty talks come up', where: `ZilleTreaty.Schedule (${at('ZilleTreaty', 'Schedule')})`, why: `3.1 added the scene from C# the turn after the war ended, from step 9, until the talks were held; the port places it with a scene of step 9 of each turn from 5 to 10 (${STEP9.join(', ')}), shown when ${due}, titled per outcome (Kreleck, Mave Nortus, Wraclawitz)` });
      report.handMapped.push({ what: 'the subtitle of the Mave Nortus talks while Mave Nortus is occupied', where: at('ZilleTreaty', 'Schedule'), why: '3.1 chose “Schoolhouse north of Mave Nortus” when the town was Rizian; the port keeps “Schoolhouse on the armistice line”' });
    }
  }

  // The treaty's step function: the threat made at the table, kept for the perception rows; the map changes once signed.
  {
    const threat: string = own(T('VarThreat'), 'String'), gas: string = own(T('VarThreatGas'), 'Boolean'), armed: string = own(T('VarThreatArmed'), 'Boolean');
    routine('ZilleWar_Routine_TreatyThreatGas', 'A threat of nerve agent at the table', 'once', `${threat} == "gas" && ${gas} == false`, `${gas} = true;`);
    routine('ZilleWar_Routine_TreatyThreatArmed', 'A threat of arms at the table', 'once', `(${threat} == "missiles" || ${threat} == "invasion") && ${armed} == false`, `${armed} = true;`);
    // ApplyMap: Auremina to Rizia, Mave Nortus freed, and a recognition withdraws Rizia's troops from the Zille cities.
    const occ = (t: string): string => S('WarFlags', 'Occupied', t);
    const withdrawn: string = own(T('VarWithdrawn'), 'String');
    void withdrawn;
    const changes = [
      `if ${term('Aure')} == true then`, `${x.captured('Auremina')} = true;`, 'end',
      `if (${term('Mave')} == true && (${kind} == "recognized" || ${kind} == "terms")) || ${term('MaveBack')} == true then`, `${occ('Mave Nortus')} = false;`, 'end',
      `if ${kind} == "recognized" then`,
      ...zilleCities.map(t => `if ${x.captured(t)} == true then\n${withdrawnOf(t)} = true;\n${x.captured(t)} = false;\nend`),
      'end',
    ].join('\n');
    const applied: string = own(T('VarMapApplied'), 'Boolean');
    const r = routine('ZilleWar_Routine_TreatyMap', 'The signed treaty redraws the map', 'once', `${signed} == true && ${applied} == false`, `${applied} = true;\n${changes}`);
    report.converted.push({ what: 'what the signed treaty does to the map: Auremina to Rizia, Mave Nortus freed, Rizia’s troops out of the Zille cities after a recognition; and the threat made at the table, for the perception rows', from: `ZilleTreaty.OnStep, ApplyMap (${at('ZilleTreaty', 'ApplyMap')})`, to: `routines ${r.key}, ZilleWar_Routine_TreatyThreatGas, ZilleWar_Routine_TreatyThreatArmed`, route: 'hand-mapped' });
    report.handMapped.push({ what: 'the cities Rizia’s troops leave after a recognition', where: at('ZilleTreaty', 'ApplyMap'), why: `3.1 kept their names in one text (${T('VarWithdrawn')}); the port keeps a yes/no per city (${zilleCities.map(withdrawnOf).join(', ')}), which the papers on the treaty read` });
  }

  // The papers on the signing, per kind of treaty (ZilleTreaty.Publish), once.
  {
    const done: string = own(T('VarNewsDone'), 'Boolean');
    let ok = 0;
    const KINDS = ['renounced', 'border', 'accord', 'recognized', 'terms'];
    // Each article joins sentences chosen by the terms (string.Join of the optional ones, "…" + (a ? x : y)): the
    // translator keeps them as pieces, and each paragraph becomes a few parts, written once when it is published.
    // The places it names are read as 3.1 read them, from the map after the treaty changed it.
    const list = (items: { when: string; v: string }[]) => Object.assign(new Sym('list'), { items });
    const cap = (t: string) => `${x.captured(t)} == true`;
    const wordRows: any[] = [];
    const wordsMade = new Map<string, string>();
    const words = (rows: { value: string; rule: string }[], items: { when: string; v: string }[]) => {
      const sig = JSON.stringify(rows);
      let name = wordsMade.get(sig);
      if (!name) {
        name = own(`ZilleWar.Words_Treaty${wordRows.length + 1}`, 'String');
        wordRows.push({ flag: name, mode: 'list', rule: '', rows, otherwise: '', value: '', join: 'and' });
        wordsMade.set(sig, name);
      }
      return Object.assign(new Sym('s'), { e: name, items });
    };
    const wehzekItems = ['Auremina', 'Isor', 'Nanta'].map(t => ({ v: t, when: t === 'Auremina' ? `!(${cap(t)}) && ${term('Aure')} == false` : `!(${cap(t)})` }));
    const calls: Record<string, (a: any[], t: any) => any> = {
      'ZilleTreaty.Withdrawn': () => list(zilleCities.map(t => ({ v: t, when: `${withdrawnOf(t)} == true` }))),
      'ZilleTreaty.WehzekTowns': () => words(wehzekItems.map(i => ({ value: i.v, rule: i.when })), wehzekItems),
      'Front.Join': ([l]: any[]) => l instanceof Sym && l.k === 'list' ? words(l.items.map((i: any) => ({ value: String(i.v), rule: i.when })), l.items) : tr.fail('Front.Join of something other than a list'),
    };
    const leaves: Record<string, () => any> = { 'Front.Held': () => list(zilleCities.map(t => ({ v: t, when: cap(t) }))) };
    const keep = { calls: Object.fromEntries(Object.keys(calls).map(k => [k, hooks.calls![k]])), leaves: Object.fromEntries(Object.keys(leaves).map(k => [k, hooks.leaves?.[k]])) };
    Object.assign(hooks.calls!, calls);
    hooks.leaves = { ...(hooks.leaves ?? {}), ...leaves };
    const wasShown = tr.placeholders;
    tr.segments = true; tr.placeholders = true;
    for (const k of KINDS) {
      const r = attempt(`the papers on the treaty (${k})`, at('ZilleTreaty', 'Publish'), () => {
        tr.where = at('ZilleTreaty', 'Publish');
        const ch = tr.changes(tr.method('ZilleTreaty', 'Publish'), [k]);
        if (!ch.trim()) throw new Error('no changes');
        return routine(`ZilleWar_Routine_TreatyNews_${k}`, `The papers on the treaty: ${k}`, 'once', `${kind} == "${k}" && ${done} == false`, `${done} = true;\n${ch}`);
      });
      if (r) ok++;
    }
    tr.segments = false; tr.placeholders = wasShown;
    for (const [k, v] of Object.entries(keep.calls)) if (v) hooks.calls![k] = v; else delete hooks.calls![k];
    for (const [k, v] of Object.entries(keep.leaves)) if (v) hooks.leaves![k] = v; else delete hooks.leaves![k];
    if (wordRows.length) add('facts', 'The places the papers on the treaty name', 'ZilleWar_Facts_TreatyWords', { facts: wordRows });
    report.converted.push({ what: `the papers on the signed treaty: ${ok} of its ${KINDS.length} kinds`, from: `ZilleTreaty.Publish (${at('ZilleTreaty', 'Publish')})`, to: 'routines ZilleWar_Routine_TreatyNews_*', route: 'automatic' });
  }

  // ================================================================ F21: the victory parade, or the homecoming
  {
    const conv: string = K('VictoryParade', 'Conv');
    const ns = nodesOf(conv);
    const start = ns.find(n => n.hooks.some(h => h.at.sel === 'start' && h.at.conv === conv)) ?? ns[0];
    if (!start) report.problems.push(`${conv}: not found in the 3.1 source`);
    else {
      const r = structure(ns, start.name, x.rename, x.gameLink);
      r.problems = r.problems.filter(q => !q.includes('compares with nil'));
      const offered: string = own(K('VictoryParade', 'VarOffered'), 'Boolean');
      // The turn after the war, once the talks are held (the step after them at the earliest), up to turn 9.
      const STEP10 = ['Turn05_P_ManusVinaTalk', 'Turn06_FPnT_PalesDealSigning', 'Turn07_FPnT_DukeVisit', 'Turn08_Decision_RRGNationalization', 'Turn9_FPnT_ZilleReferendumInterference'];
      const FIRST = ['Turn06_Decision_MalenyevistWorkersStrike', 'Turn07_Decision_OP1_MilitiaJoinsWar', 'Turn08_Decision_VendonesamLoses', 'Turn9_FPnT_Mediation'];
      const due = `${x.declared} == true && ${over} == true && ${offered} == false && ${kind} != "" && ${endTurn} > 0 && ${CUR} > ${endTurn} && ${CUR} <= 9`;
      const token = x.tokenName('Rizia_City_Zille');
      const looks: [string, string, string, string][] = [['Parade', 'Victory Parade in Zille', 'Fedo Square, Zille', LIB], ['Homecoming', 'Homecoming in Zille City', 'Zille City', PART]];
      const times = looks.flatMap(([w, title, subtitle, rule]) => [...STEP10, ...FIRST].map((fragment, i) => ({
        key: `ZilleWar_Victory_${w}${i ? `_${i + 1}` : ''}`, title, subtitle, placement: { mode: 'with' as const, fragment }, token, condition: `${due} && ${rule}`,
      })));
      const [first, ...more] = times;
      const c: Conversation = {
        key: first.key, autoKey: false, title: first.title, subtitle: first.subtitle, type: 'Personal', token, placement: first.placement, condition: first.condition,
        onBegin: `${offered} = true;`, onEnd: '', body: r.body, sections: r.sections, repeats: more,
      };
      mod.conversations.push(c);
      for (const q of r.problems) report.notConverted.push({ what: `${conv}: a line or link`, why: q });
      report.converted.push({ what: `the victory parade in Zille, or the homecoming in Zille city (${ns.length} nodes; ${r.sections.length} shared sections, ${r.actions} action options, ${r.cues} music cues)`, from: `${conv} (VictoryParade.RegisterTalk ${at('VictoryParade', 'RegisterTalk')})`, to: `conversation ${c.key} with ${more.length} more times`, route: 'automatic' });
      report.handMapped.push({ what: 'when the parade or the homecoming comes up', where: `VictoryParade.OnStep (${at('VictoryParade', 'OnStep')})`, why: `3.1 added it from C# at any step of the turns after the war, once the talks were held, up to turn 9; the port places it in step 10 of turns 5 to 9 (the step after the talks) and in the first step of turns 6 to 9, shown when ${due} and the outcome fits` });
    }
  }

  // ================================================================ F26: the national map
  {
    const pictures = mapPictures(x);
    for (const [name, file] of pictures) {
      const png = new Uint8Array(readFileSync(file));
      const sz = pngSize(png);
      if (typeof sz === 'string') { report.problems.push(`${file}: ${sz}`); continue; }
      mod.images.push({ name, w: sz.w, h: sz.h, data: toBase64(png) });
    }
    const held = warFacts(mod, x.op).heldTiles.name;
    const vZilleAdmin: string = own(K('EarlyT7', 'VarZilleAdmin'), 'String');
    // the colours of the Zille layer the game shows: Brenas, or the Crown's own administration (MapChange_Zille)
    const crown = `(RiziaDLC.MapLayer_Zille_OwnState == true || (RiziaDLC.MapLayer_Zille_Brenas == false && ${vZilleAdmin} == "imperii"))`;
    const divided = `${x.declared} == true && ${lib} == false && RiziaDLC.ZilleReturn_Success == false`;
    // Zille's districts (index i+1 is tile tiles[i]); a city's district follows its city flag (a treaty can cede it),
    // the others the land tiles the operation leaves Rizia.
    const tiles: string[] = JSON.parse(readFileSync(join(x.repo, 'art/build/strategic/zille_tile_index.json'), 'utf8')).tiles;
    const townOf = new Map(zilleCities.map(t => [S('ZilleCampaign', 'TownTile', t) as string, t]));
    const parts = tiles.map((t, i) => townOf.has(t)
      ? { name: `${townOf.get(t)} (tile ${t})`, index: i + 1, when: `${x.captured(townOf.get(t)!)} == true`, tiles: '' }
      : { name: `Tile ${t}`, index: i + 1, when: '', tiles: t });
    const band = { band: true, bandColour: '#f28434', bandWidth: 7, bandWhen: '' };
    const paints: Item[] = [];
    for (const [w, layer, rule] of [['Brenas', 'MapLayer_Zille_Brenas', `!${crown}`], ['Crown', 'MapLayer_Zille_OwnState', crown]] as const) {
      paints.push(add('mappaint', `Divided Zille (${w} colours)`, `ZilleWar_Paint_Divided${w}`, {
        layer, regions: 'zille_districts', fill: 'layer', colour: '#6b8f5a', outside: 'layer', when: `${divided} && ${rule}`, heldTiles: held, parts: structuredClone(parts), ...band, order: 0,
      }));
      paints.push(add('mappaint', `The Kreleck isles (${w} colours)`, `ZilleWar_Paint_Isles${w}`, {
        layer, regions: 'kreleck_isles', fill: 'average', colour: '#6b8f5a', outside: 'clear', when: `${signed} == true && ${rule}`, heldTiles: '',
        parts: [{ name: 'Rotsla', index: 1, when: `${term('Isles')} == true`, tiles: '' }, { name: 'Wals', index: 2, when: `${term('Isles')} == true || ${term('IslesWals')} == true`, tiles: '' }],
        band: false, bandColour: '#f28434', bandWidth: 6, bandWhen: '', order: 1,
      }));
    }
    // The world map: its Zille layer is a small picture (256 px) and the isles lie just west of it, so their picture
    // holds them moved 64 px right (3.1's world_isles_index.png, where its art fills them) and the paint is drawn moved
    // back by as much.
    paints.push(add('mappaint', 'The Kreleck isles (world map)', 'ZilleWar_Paint_IslesWorld', {
      layer: 'MapLayer_World_Zille_Rizia', regions: 'kreleck_isles_world', fill: 'average', colour: '#6b8f5a', outside: 'clear', when: `${signed} == true`, heldTiles: '',
      parts: [{ name: 'Rotsla', index: 1, when: `${term('Isles')} == true`, tiles: '' }, { name: 'Wals', index: 2, when: `${term('Isles')} == true || ${term('IslesWals')} == true`, tiles: '' }],
      band: false, bandColour: '#f28434', bandWidth: 6, bandWhen: '', order: 1, offsetX: -64, offsetY: 0,
    }));
    report.converted.push({ what: `the part of Zille Rizia holds, painted in the colours of the Zille layer the game shows (Brenas or the Crown’s), with the orange Wehzek band along the front (${parts.length} districts: ${parts.filter(p => p.when).length} follow their city, the rest the land tiles the operation leaves Rizia), and the Kreleck isles once the Treaty of Kreleck returns them`,
      from: `StrategicMap.ApplyLayer, Compose, ApplyIsles (${at('StrategicMap', 'ApplyLayer')}); art/build/strategic/zille_tile_index.png, zille_isles_index.png, world_isles_index.png`, to: `map paints ${paints.map(p => p.key).join(', ')}; pictures zille_districts, kreleck_isles, kreleck_isles_world (the mod’s own index pictures; the layer’s colours are read in the game; the world map’s isles drawn moved 64 px west, off its small Zille layer, as 3.1 moved its clone)`, route: 'hand-mapped' });

    // Badges: "Front Line" while the war is fought, "Divided Territory" after it while Rizia holds part of Zille, "Under
    // Occupation" on the Rizian towns Wehlen holds. 3.1 put the first two on the Zille event place; the game (4.0) shows no
    // statuses on an event place (found in the game: a status added there never appears), so they go on Zille city's own
    // place, which the map shows while Rizia holds the city (the routines below).
    const anyHeld = `(${zilleCities.map(t => `${x.captured(t)} == true`).join(' || ')})`;
    const zilleEvent = 'Rizia_City_Zille';
    const badges: Item[] = [];
    badges.push(add('mapstatus', 'Front Line', 'ZilleWar_Status_FrontLine', {
      place: zilleEvent, text: 'Rizian and Wehzek troops trade fire across the region. Every offensive redraws the line and puts towns under a new flag.',
      icon: 'Icons/ui_icon_flag', color: 'RedNegative', show: 'rule', rule: `${x.active} == true && ${lib} == false`, progress: false, turns: 2, onFull: '', onAdd: '', onRemove: '',
    }));
    badges.push(add('mapstatus', 'Divided Territory', 'ZilleWar_Status_Divided', {
      place: zilleEvent, text: 'An uneasy line of contact splits the region, watched by Alliance observers. Rizia administers the districts it took, while Wehlen keeps its grip on the rest.',
      icon: 'Icons/ui_icon_flag', color: 'OrangeMild', show: 'rule', rule: `${divided} && ${x.active} == false && ${anyHeld}`, progress: false, turns: 2, onFull: '', onAdd: '', onRemove: '',
    }));
    // StrategicMap.RizianCities (a list of C# tuples, written out here): the Rizian towns with a token of their own.
    const RIZIAN: [string, string][] = [['Mave Nortus', 'Rizia_City_MaveNortus'], ['Jales', 'Rizia_City_Jales']];
    for (const [town, tok] of RIZIAN) {
      badges.push(add('mapstatus', 'Under Occupation', `ZilleWar_Status_Occupied_${town.replace(/\W/g, '')}`, {
        place: x.tokenName(tok), text: `Wehzek troops hold ${town}. Its people wait behind the line for the army to come back.`,
        icon: 'Icons/ui_icon_flag', color: 'RedNegative', show: 'rule', rule: `${S('WarFlags', 'Occupied', town)} == true`, progress: false, turns: 2, onFull: '', onAdd: '', onRemove: '',
      }));
    }
    report.handMapped.push({ what: 'Front Line and Divided Territory', where: at('StrategicMap', 'OnStep'), why: '3.1 put them on the Zille event place; the game (4.0) shows no statuses on an event place, so they are on Zille city’s place and seen while Rizia holds the city' });
    report.converted.push({ what: `the map’s badges: Front Line and Divided Territory on Zille city, Under Occupation on ${RIZIAN.length} Rizian towns while Wehlen holds them`, from: `StrategicMap.OnStep, EnsureBadges (${at('StrategicMap', 'OnStep')})`, to: `map place statuses ${badges.map(b => b.key).join(', ')}`, route: 'hand-mapped' });
    report.handMapped.push({ what: 'Divided Territory: “Rizia holds part of Zille”', where: at('StrategicMap', 'HeldZilleTiles'), why: '3.1 counted the Zille tiles Rizia held; the badge reads the four Zille city flags, so ground held without a city does not show it' });
    report.handMapped.push({ what: 'Under Occupation', where: at('StrategicMap', 'OnStep'), why: '3.1 put the game’s own status on the towns; a map place status of the kit is a record of the mod, with its own text in the game’s icon and colour' });

    // Zille city's own token: shown under military administration (civil after the decree) while Rizia holds the city.
    const tokenState: string = own('ZilleWar.Map_ZilleToken', 'String');
    const civil = 'ZilleWar.Decree_CivilAdmin';
    const want = (s: string) => `${tokenState} != "${s}"`;
    const r1 = routine('ZilleWar_Routine_ZilleTokenMilitary', 'Zille city under military administration', 'step', `${divided} && ${cityHeld} == true && ${civil} == false && ${want('military')}`,
      `${tokenState} = "military";\nEnableToken("Rizia_City_Zille");\nUpdateCitySubtitle("Rizia_City_Zille", "Military Administration");`);
    const r2 = routine('ZilleWar_Routine_ZilleTokenCivil', 'Zille city under civil administration', 'step', `${divided} && ${cityHeld} == true && ${civil} == true && ${want('civil')}`,
      `${tokenState} = "civil";\nEnableToken("Rizia_City_Zille");\nUpdateCitySubtitle("Rizia_City_Zille", "Civil Administration");`);
    const r3 = routine('ZilleWar_Routine_ZilleTokenOff', 'Zille city in Wehzek hands', 'step', `${divided} && ${cityHeld} == false && ${tokenState} != "" && ${want('off')}`,
      `${tokenState} = "off";\nDisableToken("Rizia_City_Zille");`);
    report.converted.push({ what: 'Zille city’s own token while Rizia holds the city (military, then civil administration)', from: at('StrategicMap', 'OnStep'), to: `routines ${[r1, r2, r3].map(r => r.key).join(', ')}`, route: 'hand-mapped' });
  }

  // ================================================================ the summary page, the ruler's title and the credits
  {
    // The summary's Zille segment (Rizia_SummarySegment_2) shows its first row that holds: 3.1 put the war's rows before
    // the game's (LateState.UpdateSummary), and wrote the cities into the text each time; here two list facts name them.
    const W = (cty: string) => cty === 'Zille' ? 'Zille city' : cty;
    const held = own('ZilleWar.Sum_HeldWords', 'String'), wehzek = own('ZilleWar.Sum_WehzekWords', 'String');
    add('facts', 'The cities the summary page names', 'ZilleWar_Facts_SummaryWords', { facts: [
      { flag: held, mode: 'list', rule: '', rows: zilleCities.map(t => ({ value: W(t), rule: `${x.captured(t)} == true` })), otherwise: '', value: '', join: 'and' },
      { flag: wehzek, mode: 'list', rule: '', rows: zilleCities.map(t => ({ value: W(t), rule: `${x.captured(t)} == false` })), otherwise: '', value: '', join: 'and' },
    ] });
    const LOST = `${over} == true && ${lib} == false && ${cityHeld} == false`;
    const allHeld = zilleCities.map(t => `${x.captured(t)} == true`).join(' && ');
    const anyHeld = zilleCities.map(t => `${x.captured(t)} == true`).join(' || ');
    const rowsEd = add('rowsedit', 'The Zille War on the summary page', 'ZilleWar_Rows_Summary', {
      target: 'SummarySegmentData/Rizia_SummarySegment_2', at: 'first', after: 0, rows: [
        { text: 'After a quarter of a century under Wehzek rule, Rizia took Zille back by force of arms.', rule: LIB },
        { text: 'By the close of the Zille War, every city in the province was back in Rizian hands, the last of them returned under the Mave Nortus Treaty.', rule: `${PART} && ${allHeld}` },
        { text: `The Zille War divided the province along a new border, leaving {${held}} in Rizian hands and {${wehzek}} still Wehzek.`, rule: `${PART} && ${kind} == "border"` },
        { text: `The Zille War divided the province along the armistice line, leaving {${held}} in Rizian hands and {${wehzek}} still Wehzek.`, rule: PART },
        { text: `Rizia lost the war for Zille: Zille city remained under Wehzek control, even though {${held}} stayed behind Rizian lines.`, rule: `${LOST} && (${anyHeld})` },
        { text: 'Rizia lost the war for Zille, leaving Wehlen with a tighter grip on the region.', rule: LOST },
      ] });
    const restorer: string = own(K('LateState', 'VarTitleRestorer'), 'Boolean');
    const titleEd = add('rowsedit', 'The Restorer among the ruler’s titles', 'ZilleWar_Rows_Title', {
      target: 'CompassTitleData/Rizia_Compass_Title', at: 'after', after: 3, rows: [{ text: 'the Restorer', rule: `${restorer} == true` }] });
    report.converted.push({ what: 'the Zille War on the summary page (liberated, divided along the armistice line or a new border, lost) and “the Restorer” among the ruler’s titles', from: `LateState.UpdateSummary, UpdateTitle (${at('LateState', 'UpdateSummary')})`, to: `summary or title rows ${rowsEd.key}, ${titleEd.key}; facts ZilleWar_Facts_SummaryWords`, route: 'hand-mapped' });
    report.handMapped.push({ what: 'the summary’s eight fact rows (casualties, the operation, the ceasefire, the treaty, prisoners, the embargo, the square, the strait)', where: at('LateState', 'UpdateSummary'),
      why: 'a summary segment shows only its first row that holds, and in an ended war one of 3.1’s three war rows before them always holds, so 3.1 never showed them; the port leaves them out' });
    const cr = add('credits', 'The Zille War in the credits', 'ZilleWar_Credits', { at: 'start', rows: [
      { text: 'The Zille War (Wleeaf Edition)', kind: 'primary-group-title' }, { text: 'Wleeaf, Taceddin Sancak', kind: 'primary-name' }] });
    report.converted.push({ what: 'the credits line: the mod’s title and its makers at the head of Rizia’s credits', from: 'CreditsLine (CreditsLine.cs)', to: `credits lines ${cr.key}`, route: 'hand-mapped' });
    // 3.1's mark on the main menu (MainMenuBadge.cs): its title block under the game's own SUZERAIN logo, which stays.
    const look = add('menulook', 'The Zille War on the main menu', 'ZilleWar_MainMenuLook', { logo: '', heading: 'THE ZILLE WAR', subtitle: 'Wleeaf Edition', rules: true });
    report.converted.push({ what: 'the main menu badge: “THE ZILLE WAR” between two gold rules and “Wleeaf Edition” beneath, under the SUZERAIN logo', from: 'MainMenuBadge (MainMenuBadge.cs)', to: `main menu look ${look.key}`, route: 'hand-mapped' });
  }
}

/** The 3.1 index pictures as the kit reads them (red = part number, 8-bit RGBA); made once by a small Python step. */
function mapPictures(x: LateCtx): [string, string][] {
  const out: [string, string][] = [['zille_districts', join(x.mapDir, 'zille_districts.png')], ['kreleck_isles', join(x.mapDir, 'kreleck_isles.png')], ['kreleck_isles_world', join(x.mapDir, 'kreleck_isles_world.png')]];
  if (out.every(([, f]) => existsSync(f))) return out;
  const src = join(x.repo, 'art/build/strategic');
  const py = [
    'import sys', 'from PIL import Image',
    'def go(a, b):', '  im = Image.open(a)', '  im = im.convert("L") if im.mode in ("L", "P", "I") else im.split()[0]',
    '  px = im.load(); w, h = im.size', '  o = Image.new("RGBA", (w, h))', '  op = o.load()',
    '  for y in range(h):', '    for x in range(w):', '      v = px[x, y]', '      op[x, y] = (v, 0, 0, 255 if v else 0)',
    '  o.save(b, optimize=True)',
    `go(sys.argv[1] + "/zille_tile_index.png", sys.argv[3])`, `go(sys.argv[1] + "/zille_isles_index.png", sys.argv[4])`,
    // the world map's isles: only where 3.1's art fills them (the map's own black coast stays drawn around the paint)
    'def fill(a, art, b):', '  im = Image.open(a); ar = Image.open(art).convert("RGBA")', '  px = im.load(); ap = ar.load(); w, h = im.size',
    '  o = Image.new("RGBA", (w, h))', '  op = o.load()',
    '  for y in range(h):', '    for x in range(w):', '      r, g, bb, al = ap[x, y]', '      v = px[x, y] if al > 127 and max(r, g, bb) > 100 else 0',
    '      op[x, y] = (v, 0, 0, 255 if v else 0)', '  o.save(b, optimize=True)',
    `fill(sys.argv[1] + "/world_isles_index.png", sys.argv[1] + "/world_isles.png", sys.argv[5])`,
  ].join('\n');
  execFileSync('python3', ['-I', '-c', py, src, '', out[0][1], out[1][1], out[2][1]], { stdio: 'inherit' });
  return out;
}
