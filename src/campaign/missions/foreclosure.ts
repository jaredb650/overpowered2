/** Foreclosure, Mission 2. The Holdfast director owns the set pieces and the runner owns their handoffs. */
import type { AllyType } from '../../allies/data';
import type { EnemyId } from '../../core/gameplay';
import type { Beat, Cue, Loadout, Mission, Step } from '../types';
import { CALLS, FORECLOSURE_LINES, FRONTS } from './foreclosure.lines';
import { BATTLES, MARKS, OVERWATCH, ROUTES, SKY_ROUTES, SLIP_DOORS, SLIP_ROUTES, ZONES } from './foreclosure.places';

const say = (id: string, wait = false): Step => ({ do: 'say', line: `mission.foreclosure.${id}`, wait });
const council = (id: string, wait = false): Step => say(`council.${id}`, wait);
const harbour = (id: string, wait = false): Step => say(`harbour.${id}`, wait);
const radio = (id: string, wait = false): Step => say(`radio.${id}`, wait);

/** The kit a checkpoint promises. Start: SMG, shotgun, sword, 2 grenades. Satchels on the flats, launcher at the wall, Thresher at the quay. */
const KIT = {
  issued: { weapons: ['smg', 'shotgun', 'sword'], grenades: 2 },
  satchel: { weapons: ['smg', 'shotgun', 'satchel', 'sword'], grenades: 2, mods: ['satchelDemo'] },
  launcher: { weapons: ['smg', 'shotgun', 'rocket', 'sword'], grenades: 2 },
  quay: { weapons: ['smg', 'thresher', 'rocket', 'sword'], grenades: 3 },
} as const satisfies Record<string, Loadout>;

/** The 14th Recoveries: six land, one is lost in the market, one in the stacks, and four hold the Slip. */
const FOURTEENTH = ['rifleman', 'gunner', 'rifleman', 'medic', 'rocketeer', 'shotgunner'] as const;
const squadOf = (n: number, at: string): Step => ({ do: 'roster', men: FOURTEENTH.slice(0, n), at });

/** Another squad's fight beside the player's (src/campaign/war.ts): its Bailiffs at `at`, the militia across at `from` (BATTLES). */
const battle = (id: keyof typeof BATTLES, bailiffs: readonly AllyType[], militia: readonly EnemyId[], ensure = false): Step => ({
  do: 'battle', id, bailiffs, at: BATTLES[id]!.at, militia, from: BATTLES[id]!.from, ensure,
});
/** The squad under the wall east of the gate, from the wall to the Square. */
const EAST_STREET = battle('eastStreet', ['rifleman', 'gunner', 'rocketeer'], ['trooper', 'gunner'], true);
/** The militia coming back at a battle each time it is cleared: its counter-attack, booked under the battle so the war holds it there. */
const counter = (id: keyof typeof BATTLES, men: readonly EnemyId[]): Cue => ({
  when: { left: 0, tag: id }, repeat: true, run: [{ do: 'squad', tag: id, men, at: BATTLES[id]!.from, orders: 'hold' }],
});
/** A squad, held on its mark until shot at or walked up on, put back after a restart. */
const posted = (tag: string, men: readonly EnemyId[], at: string): Step => ({ do: 'squad', tag, men, at, orders: 'hold', ensure: true });
/** A militiaman on a mounted gun: the man and the gun (`spec.emplacements` index: the wall guns 0 and 1, the roof guns 2 and 3). */
const gunner = (tag: string, at: string, gun: number): Step[] => [posted(tag, ['gunner'], at), { do: 'call', name: 'crew', arg: `${tag}:${gun}` }];
/** The two technicals, on their tracks from the flats' edge to the gate, crew out at the end. */
const TECHNICALS: readonly Step[] = [
  { do: 'vehicle', tag: 'technical.west', kind: 'humvee', at: 'techW0', route: 'technicalWest', crew: ['trooper', 'gunner'], crewTag: 'technical.crew', ensure: true },
  { do: 'vehicle', tag: 'technical.east', kind: 'humvee', at: 'techE0', route: 'technicalEast', crew: ['trooper', 'rocketeer'], crewTag: 'technical.crew', ensure: true },
];

// Bring the roadblock up as soon as a runner crosses Crane Street. The normal
// approach and the Stacks checkpoint use the same booking, even after a kill.
const GRANDAD: Step = { do: 'vehicle', tag: 'grandad', kind: 'tank', at: 'hoist', holds: 'hoist', ensure: true };

/** A beat in the Frame starts in a fresh one, so a restart gets one. */
const inFrame = (at: string): Step => ({ do: 'frame', act: 'board', at });
const REPLACEMENT = ['mission.foreclosure.council.replacement'];

const BEATS: readonly Beat[] = [
  {
    id: 'briefing',
    title: 'Notice of Foreclosure',
    start: [
      { do: 'music', state: 'outpost' },
      council('brief.form'),
      council('brief.objection'),
      council('brief.frame'),
      { do: 'cutscene', id: 'briefing' },
      { do: 'signal', name: 'briefed' },
    ],
    until: { signal: 'briefed' },
  },
  {
    id: 'overwatch',
    title: 'Overwatch',
    // A restart here is another go in the gunship, not another sitting through the notice.
    checkpoint: { at: 'lz', loadout: KIT.issued },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 1 },
      { do: 'objective', id: 'mission', text: 'Foreclose on Holdfast' },
      { do: 'objective', id: 'cover', text: 'Cover the 14th\'s landing', at: 'lz' },
      squadOf(6, 'lz'),
      // The second stick, fighting into the east shanties beside the first.
      battle('flats', ['rifleman', 'gunner', 'medic'], ['trooper', 'gunner']),
      // Out of the shanties at the LZ, in the open: the first thing under the crosshair.
      { do: 'squad', tag: 'ow.rush', men: ['trooper', 'trooper', 'gunner', 'rocketeer'], at: 'openGround' },
      ...gunner('ow.roofWest', 'roofGunWest', 2),
      ...gunner('ow.roofEast', 'roofGunEast', 3),
      // The anti-air: a rocketeer at each end of the flats, hunting the gunship (callins/antiAir.ts).
      posted('ow.aaWest', ['rocketeer'], 'aaWest'),
      posted('ow.aaEast', ['rocketeer'], 'aaEast'),
      ...TECHNICALS,
      // A trench for the white phosphorus, and the fuel farm with men round it for the glide bomb.
      posted('ow.trench', ['trooper', 'trooper', 'trooper'], 'trench'),
      posted('ow.fuel', ['trooper', 'rocketeer', 'trooper'], 'fuelDepot'),
      harbour('wave'),
      radio('cover'),
      council('lease'),
      { do: 'hint', text: 'The anti-air locks on with a rising tone: {jump} throws flares.', seconds: 8 },
      { do: 'call', name: 'fc.sappers', arg: 'barracks:barracks.flats,barracks.shantiesWest,barracks.shantiesEast,barracks.shantiesNorth' },
      { do: 'sortie', over: OVERWATCH.over },
      { do: 'done', id: 'cover' },
      radio('lease'),
      { do: 'signal', name: 'landed' },
    ],
    cues: [
      { when: { after: 22 }, run: [harbour('stove')] },
      { when: { after: 50 }, run: [harbour('lock')] },
      // The shanties keep coming while the gunship is up: more men in the open, and a hunter for every one shot off the anti-air.
      { when: { left: 1, tag: 'ow.rush' }, repeat: true, run: [{ do: 'squad', tag: 'ow.rush', men: ['trooper', 'gunner', 'trooper'], at: 'outerShacks' }] },
      { when: { left: 0, tag: 'ow.trench' }, repeat: true, run: [{ do: 'squad', tag: 'ow.trench', men: ['trooper', 'trooper', 'rocketeer'], at: 'trench', orders: 'hold' }] },
      { when: { left: 0, tag: 'ow.aaEast' }, repeat: true, run: [{ do: 'squad', tag: 'ow.aaEast', men: ['rocketeer', 'trooper'], at: 'aaEast', orders: 'hold' }] },
      counter('flats', ['trooper', 'gunner']),
    ],
    until: { signal: 'landed' },
  },
  {
    id: 'landing',
    title: 'The Flats',
    checkpoint: { at: 'lz', loadout: KIT.issued },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 2 },
      { do: 'sweep', tag: 'ow.rush' },
      { do: 'sweep', tag: 'ow.trench' },
      // The gunship's far targets are not the landing's fight, and the draw budget wants their bodies back.
      { do: 'sweep', tag: 'ow.fuel' },
      { do: 'sweep', tag: 'ow.aaWest' },
      { do: 'sweep', tag: 'ow.aaEast' },
      squadOf(6, 'lz'),
      battle('flats', ['rifleman', 'gunner', 'medic'], ['trooper', 'gunner'], true),
      { do: 'rack', weapon: 'satchel', at: 'satchelRack', mods: ['satchelDemo'], label: 'SATCHEL CHARGES' },
      { do: 'call', name: 'fc.sappers', arg: 'barracks:barracks.flats,barracks.shantiesWest,barracks.shantiesEast,barracks.shantiesNorth' },
      { do: 'objective', id: 'shanties', text: 'Clear the shanties and both patrol vehicles', at: 'outerShacks' },
      harbour('landing'),
      council('satchel'),
      { do: 'hint', text: 'Walk over the cyan satchel kit ahead. Clear the shanties before moving up to the wall.', seconds: 10 },
      ...TECHNICALS,
      { do: 'call', name: 'mark', arg: 'technical.west' },
      { do: 'call', name: 'mark', arg: 'technical.east' },
      posted('shacks', ['trooper', 'gunner', 'trooper', 'rocketeer'], 'outerShacks'),
      // In the shack, behind boards: one satchel or rocket flattens the shack and him in it.
      posted('sniper', ['sniper'], 'sniperShack'),
    ],
    cues: [
      { when: { after: 10 }, run: [harbour('barracks.flats')] },
      { when: { all: [{ cleared: ['shacks', 'sniper'] }, { not: { cleared: ['technical.west', 'technical.east'] } }] },
        run: [{ do: 'objective', id: 'shanties', text: 'Destroy the marked patrol vehicles' }] },
      { when: { all: [{ cleared: ['technical.west', 'technical.east'] }, { not: { cleared: ['shacks', 'sniper'] } }] },
        run: [{ do: 'objective', id: 'shanties', text: 'Clear the remaining shanty defenders', at: 'outerShacks' }] },
      { when: { zone: 'wallFoot' }, run: [
        { do: 'hint', text: 'The wall team needs the flats secured first. Clear the marked targets outside.', seconds: 7 },
      ] },
      // The sniper's first round puts one of the six down: the revive, taught on a man who needs it.
      {
        when: { all: [{ after: 16 }, { not: { cleared: 'sniper' } }] },
        run: [
          { do: 'call', name: 'wound', arg: 'rocketeer@sniperShack' },
          { do: 'hint', text: 'Bailiff down. Hold {interact} on him: a stim gets him up.', seconds: 9 },
          council('revive'),
        ],
      },
      counter('flats', ['trooper', 'rocketeer']),
    ],
    // Not the technicals' crews: a crew that got out before a checkpoint is not put back by `ensure` with its burnt-out technical.
    until: { cleared: ['shacks', 'sniper', 'technical.west', 'technical.east'] },
  },
  {
    id: 'wall',
    title: 'The Wall',
    checkpoint: { at: 'shanties', loadout: KIT.satchel },
    start: [
      { do: 'done', id: 'shanties' },
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 3 },
      squadOf(6, 'shanties'),
      { do: 'stop', battle: 'flats' },
      { do: 'sweep', tag: 'technical.crew' },
      { do: 'sweep', tag: 'ow.roofWest' },
      { do: 'sweep', tag: 'ow.roofEast' },
      { do: 'call', name: 'fc.sappers', arg: 'barracks:stop' },
      { do: 'objective', id: 'wall', text: 'Silence the two wall gunners and open a way in', at: 'breach' },
      { do: 'rack', weapon: 'rocket', at: 'breachKit', label: 'ROCKET LAUNCHER' },
      // The painted segment and the gate: whichever goes first, by the charge, satchels, or rockets, is the way in.
      { do: 'call', name: 'watch', arg: 'frontWall' },
      harbour('wall'),
      // Pinned in the trench under the west wall gun, and the squad under the wall east of the gate.
      battle('westWall', ['rifleman', 'rifleman', 'medic'], ['trooper', 'rocketeer'], true),
      EAST_STREET,
      ...gunner('wallGun.west', 'wallGunWest', 0),
      ...gunner('wallGun.east', 'wallGunEast', 1),
      { do: 'hint', text: 'Walk over the cyan launcher kit. Open the orange chevrons or cover the Bailiff.', seconds: 8 },
    ],
    cues: [
      { when: { signal: 'war:breached' }, run: [
        { do: 'hint', text: '' },
        { do: 'objective', id: 'wall', text: 'Way open. Finish the marked wall gunners' },
      ] },
      { when: { all: [{ cleared: ['wallGun.west', 'wallGun.east'] }, { not: { signal: 'war:breached' } }] },
        run: [{ do: 'objective', id: 'wall', text: 'Cover the Bailiff or breach the orange chevrons', at: 'breach' }] },
      // The squad advances even if its player covers it from the flats.
      {
        when: { all: [{ not: { signal: 'war:breached' } }, { any: [{ zone: 'wallFoot' }, { after: 4 }, { cleared: ['wallGun.west', 'wallGun.east'] }] }] },
        run: [
          council('breach'),
          { do: 'call', name: 'charge', arg: 'breach' },
          { do: 'hint', text: 'Cover the Bailiff at the orange chevrons. His ten-second countdown starts at the wall.', seconds: 8 },
        ],
      },
      { when: { signal: 'war:noBreacher' }, run: [
        { do: 'hint', text: 'No Bailiff available. Revive a squadmate or use the launcher or satchels on the chevrons.', seconds: 8 },
      ] },
      counter('westWall', ['trooper', 'trooper']),
    ],
    until: { all: [{ cleared: ['wallGun.west', 'wallGun.east'] }, { signal: 'war:breached' }] },
  },
  {
    id: 'market',
    title: 'The Market',
    checkpoint: { at: 'gate', loadout: KIT.launcher },
    start: [
      { do: 'done', id: 'wall' },
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 3 },
      squadOf(6, 'gate'),
      { do: 'stop', battle: 'westWall' },
      EAST_STREET,
      battle('marketCorner', ['rifleman', 'gunner', 'medic'], ['trooper', 'gunner'], true),
      { do: 'call', name: 'fc.sappers', arg: 'barracks:barracks.market' },
      { do: 'objective', id: 'square', text: 'Enter through the breach and clear the market guards', at: 'square' },
      harbour('market'),
      // Riot shields in the lane with a Warden behind them, riflemen on the roofs over it.
      posted('lanes', ['riot', 'trooper', 'riot', 'warden'], 'lanes'),
      posted('roof.west', ['trooper'], 'marketRoofWest'),
      posted('roof.north', ['sniper'], 'marketRoofNorth'),
      posted('roof.east', ['trooper'], 'marketRoofEast'),
    ],
    cues: [
      { when: { zone: 'craneStreet' }, run: [GRANDAD, { do: 'call', name: 'mark', arg: 'grandad' }] },
      { when: { after: 8 }, run: [harbour('barracks.market')] },
      // A round off the north roof, and one of the six does not get up.
      { when: { all: [{ after: 20 }, { not: { cleared: 'roof.north' } }] }, run: [{ do: 'call', name: 'lose', arg: 'shotgunner@marketRoofNorth' }, harbour('lost')] },
      { when: { after: 30 }, run: [{ do: 'squad', tag: 'lanes', men: ['brute', 'trooper'], at: 'lanes', orders: 'hold' }] },
      {
        when: { event: 'enemy:surrendered' },
        run: [
          { do: 'hint', text: 'Tap {interact} to question a prisoner or hold {interact} to cuff them.', seconds: 8 },
          council('prisoners'),
        ],
      },
      counter('marketCorner', ['trooper', 'rocketeer']),
    ],
    until: { cleared: ['lanes', 'roof.west', 'roof.north', 'roof.east'] },
  },
  {
    id: 'courier',
    title: 'The Square',
    cutRadio: true,
    checkpoint: { at: 'square', loadout: KIT.launcher },
    start: [
      { do: 'done', id: 'square' },
      { do: 'music', state: 'outpost' },
      { do: 'stop', battle: 'eastStreet' },
      { do: 'stop', battle: 'marketCorner' },
      { do: 'call', name: 'fc.sappers', arg: 'barracks:stop' },
      { do: 'callins', held: true },
      // The breath: the 22nd hold the Square's north side while the militia regroup on Crane Street.
      battle('squareCounter', ['rifleman', 'gunner', 'medic'], ['trooper', 'trooper']),
      squadOf(5, 'square'),
      GRANDAD,
      council('fees'),
      { do: 'call', name: 'courier', arg: 'courierWreck' },
      { do: 'call', name: 'fc.flakSalvo', arg: 'courierHit' },
      // Skip releases the player straight into the same live encounter. The
      // aircraft continues down on its own clock, with no wait for the wreck.
      { do: 'cutscene', id: 'intercept' },
      { do: 'signal', name: 'interceptOver' },
    ],
    cues: [
      { when: { signal: 'war:hit' }, run: [
        { do: 'say', line: 'mission.foreclosure.radio.courier', now: true },
        { do: 'call', name: 'fc.flakSalvo', arg: 'courierBurning' },
      ] },
      { when: { signal: 'war:downed' }, run: [harbour('iron')] },
    ],
    until: { signal: 'interceptOver' },
  },
  {
    id: 'stacks',
    title: 'The Stacks',
    checkpoint: { at: 'square', loadout: KIT.launcher },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 3 },
      { do: 'stop', battle: 'squareCounter' },
      { do: 'call', name: 'wreck', arg: 'courierWreck' },
      { do: 'call', name: 'fc.slipWreck', arg: 'doorGun' },
      squadOf(5, 'square'),
      { do: 'callins', held: true },
      battle('quayRoad', ['rifleman', 'gunner', 'medic'], ['trooper', 'gunner'], true),
      { do: 'call', name: 'fc.sappers', arg: 'barracks:barracks.stacks,barracks.cannery' },
      // Said again so a jump straight here has it. A restart has it anyway: objectives are saved with the checkpoint.
      { do: 'objective', id: 'smoke', text: 'Destroy Grandad and clear the stack tops', at: 'hoist' },
      { do: 'rack', weapon: 'sabot', at: 'craneCab', optional: true },
      posted('stacks.aisle', ['trooper', 'gunner', 'trooper', 'rocketeer'], 'stacks'),
      posted('stacks.sniperA', ['sniper'], 'stacksSniperA'),
      posted('stacks.sniperB', ['sniper'], 'stacksSniperB'),
      GRANDAD,
      { do: 'call', name: 'mark', arg: 'grandad' },
      { do: 'drop', item: 'ammo', at: 'aisleSouth' },
    ],
    cues: [
      { when: { not: { cleared: 'grandad' } }, run: [
        harbour('stacks.grandad'),
        { do: 'hint', text: 'Shoot the orange freight above Grandad or flank over the stacks.', seconds: 9 },
      ] },
      { when: { after: 6 }, run: [harbour('barracks.stacks')] },
      { when: { after: 11 }, run: [harbour('stacks.goggles')] },
      { when: { all: [{ after: 24 }, { not: { cleared: 'stacks.sniperA' } }] }, run: [{ do: 'call', name: 'lose', arg: 'medic@stacksSniperA' }, harbour('stacks.lost')] },
      { when: { cleared: 'grandad' }, run: [
        { do: 'objective', id: 'smoke', text: 'Clear the stack tops and crane aisle' },
        { do: 'hint', text: 'Stairs on the east side lead to the stack tops.', seconds: 5 },
        { do: 'say', line: 'mission.foreclosure.harbour.grandad.down', now: true },
      ] },
      counter('quayRoad', ['trooper', 'rocketeer']),
    ],
    until: { cleared: ['stacks.aisle', 'stacks.sniperA', 'stacks.sniperB', 'grandad'] },
  },
  {
    id: 'quay',
    title: 'The Quay',
    checkpoint: { at: 'quay', loadout: KIT.launcher },
    start: [
      { do: 'done', id: 'smoke' },
      { do: 'music', state: 'outpost' },
      { do: 'stop', battle: 'quayRoad' },
      { do: 'call', name: 'fc.sappers', arg: 'barracks:stop' },
      { do: 'call', name: 'wreck', arg: 'courierWreck' },
      { do: 'call', name: 'fc.slipWreck', arg: 'doorGun' },
      squadOf(4, 'quay'),
      { do: 'callins', held: true },
      { do: 'drop', item: 'health', at: 'quayHealth' },
      { do: 'drop', item: 'armor', at: 'quayArmour' },
      { do: 'objective', id: 'thresher', text: 'Take the Thresher from the quay crane', at: 'thresherRack' },
      { do: 'rack', weapon: 'thresher', at: 'thresherRack' },
      { do: 'hint', text: 'Follow the blue lights up the quay stairs.', seconds: 7 },
      council('quay.meter'),
      harbour('quay.warn'),
    ],
    until: { signal: 'took:thresher' },
  },
  {
    id: 'slip',
    title: 'The Slip',
    checkpoint: { at: 'slip', loadout: KIT.quay },
    start: [
      { do: 'done', id: 'thresher' },
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 4 },
      { do: 'call', name: 'wreck', arg: 'courierWreck' },
      { do: 'call', name: 'fc.slipBoot', arg: 'ready:85' },
      squadOf(4, 'slip'),
      { do: 'callins', held: true },
      { do: 'objective', id: 'initBoot', text: 'Start the Frame in the dry dock', at: 'frame' },
      council('slip.ready'),
      { do: 'hint', text: 'Drop into the Slip. Press {interact} beside the Frame.', seconds: 10 },
    ],
    cues: [
      {
        when: { signal: 'fc:bootStarted' },
        run: [
          { do: 'done', id: 'initBoot' },
          { do: 'objective', id: 'hold', text: 'Hold the Slip  /  1 of 3  ·  Scout cars' },
          council('boot'),
          { do: 'hint', text: 'Both ramps! Use the door gun by the wreck. Clear the wave to speed up the boot.', seconds: 9 },
          { do: 'vehicle', tag: 'slip.techWest', kind: 'humvee', at: 'scoutWest', route: 'scoutWest', followGrade: true, crew: ['trooper', 'brute', 'gunner'], crewTag: 'slip.west' },
          { do: 'vehicle', tag: 'slip.techEast', kind: 'humvee', at: 'scoutEast', route: 'scoutEast', followGrade: true, crew: ['trooper', 'rocketeer', 'trooper'], crewTag: 'slip.east' },
          { do: 'door', door: 'scoutWest', open: 1 },
          { do: 'door', door: 'scoutEast', open: 1 },
        ],
      },
      {
        when: { signal: 'fc:slipWave1' },
        run: [
          { do: 'objective', id: 'hold', text: 'Hold the Slip  /  2 of 3  ·  Trucks' },
          { do: 'drop', item: 'ammo', at: 'doorGun' },
          harbour('slip.trucks'),
          { do: 'hint', text: 'Cargo trucks in the next bays. Watch for troops at the tailgates.', seconds: 7 },
          { do: 'vehicle', tag: 'slip.truck1', kind: 'truck', at: 'freightEast', route: 'freightEast', followGrade: true, crew: ['trooper', 'rocketeer', 'trooper', 'gunner'], crewTag: 'slip.w2' },
          { do: 'vehicle', tag: 'slip.truck2', kind: 'truck', at: 'freightWest', route: 'freightWest', followGrade: true, crew: ['trooper', 'gunner', 'brute'], crewTag: 'slip.w2' },
          { do: 'door', door: 'freightEast', open: 1 },
          { do: 'door', door: 'freightWest', open: 1 },
        ],
      },
      {
        when: { signal: 'fc:slipWave2' },
        run: [
          { do: 'objective', id: 'hold', text: 'Hold the Slip  /  3 of 3  ·  Air assault' },
          { do: 'drop', item: 'health', at: 'frame' },
          harbour('slip.ropes'),
          harbour('slip.bird'),
          { do: 'vehicle', tag: 'slip.rope', kind: 'transport', at: 'slipRopeIn', route: 'slipRope', crew: ['juggernaut', 'trooper', 'gunner', 'trooper'], crewTag: 'slip.jug' },
          { do: 'vehicle', tag: 'slip.chopper', kind: 'chopper', at: 'slipAirIn', route: 'slipPursuit' },
        ],
      },
    ],
    until: { signal: 'fc:booted' },
  },
  {
    id: 'mount',
    title: 'The Frame',
    checkpoint: { at: 'slip', loadout: KIT.quay },
    start: [
      { do: 'done', id: 'initBoot' },
      { do: 'done', id: 'hold' },
      { do: 'music', state: 'outpost' },
      // Leave the surviving assault force in the dock for the Frame.
      { do: 'call', name: 'fc.slipBootOff' },
      { do: 'call', name: 'fc.slipWreck', arg: 'doorGun' },
      squadOf(4, 'slip'),
      { do: 'callins', held: true },
      harbour('boot'),
      { do: 'objective', id: 'board', text: 'Board the Distraint Frame', at: 'frame' },
      { do: 'hint', text: 'Press {interact} at the Frame to board. Finish off any survivors from the cockpit.', seconds: 9 },
      { do: 'frame', act: 'kneel', at: 'frame' },
      { do: 'done', id: 'board' },
      { do: 'signal', name: 'mounted' },
    ],
    until: { signal: 'mounted' },
  },
  {
    id: 'foreclosure',
    title: 'Foreclosure',
    checkpoint: { at: 'frame', loadout: KIT.quay },
    redeployLines: REPLACEMENT,
    start: [
      // The 14th hold the Slip. Friendlies at the Frame's feet would be crushed.
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 4 },
      { do: 'roster', men: [] },
      { do: 'callins', held: true },
      inFrame('frame'),
      { do: 'call', name: 'fc.sappers', arg: 'on' },
      { do: 'call', name: 'fc.sappers', arg: 'barracks:barracks.cannery,barracks.stacks,barracks.market' },
      { do: 'call', name: 'fc.sappers', arg: 'rampage' },
      { do: 'objective', id: 'back', text: 'Bring down the marked buildings and crane', at: 'backStreet' },
      council('foreclosure.rampage'),
      { do: 'hint', text: 'Follow the gold DEMOLISH marker. Ram supports with {dash} or shoot them. {jump} jets over the stacks.', seconds: 11 },
      { do: 'squad', tag: 'back.aisle', men: ['trooper', 'rocketeer', 'trooper', 'gunner'], at: 'stacks' },
      { do: 'squad', tag: 'back.men', men: ['rocketeer', 'trooper', 'riot', 'trooper', 'rocketeer'], at: 'backStreet' },
      { do: 'vehicle', tag: 'back.technical', kind: 'humvee', at: 'aisleNorth', crew: ['trooper', 'gunner'], crewTag: 'back.crew' },
      { do: 'vehicle', tag: 'back.truck', kind: 'truck', at: 'backStreet', crew: ['trooper', 'brute'], crewTag: 'back.crew' },
      { do: 'vehicle', tag: 'back.tank', kind: 'tank', at: 'backTank' },
      { do: 'call', name: 'mark', arg: 'back.tank' },
      { do: 'call', name: 'mark', arg: 'back.technical' },
      { do: 'call', name: 'mark', arg: 'back.truck' },
    ],
    cues: [
      { when: { signal: 'fc:rampageDone' }, run: [{ do: 'objective', id: 'back', text: 'Destroy the remaining vehicles and infantry' }] },
      { when: { after: 6 }, run: [harbour('foreclosure.start')] },
      { when: { after: 18 }, run: [harbour('foreclosure.sappers')] },
      { when: { after: 28 }, run: [council('foreclosure.stalls')] },
      { when: { signal: 'fc:craneDown' }, run: [harbour('foreclosure.crane'), council('foreclosure.crane')] },
      { when: { cleared: 'back.tank' }, run: [harbour('foreclosure.tank')] },
    ],
    until: { all: [{ cleared: ['back.aisle', 'back.men', 'back.crew', 'back.technical', 'back.truck', 'back.tank'] }, { signal: 'fc:rampageDone' }] },
  },
  {
    id: 'flak',
    title: 'The Harbour Wall',
    checkpoint: { at: 'harbour', loadout: KIT.quay },
    redeployLines: REPLACEMENT,
    start: [
      { do: 'done', id: 'back' },
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 4 },
      { do: 'roster', men: [] },
      { do: 'callins', held: true },
      inFrame('harbour'),
      { do: 'call', name: 'fc.sappers', arg: 'barracks:stop' },
      { do: 'call', name: 'fc.sappers', arg: 'barracks:barracks.harbour' },
      { do: 'call', name: 'fc.sappers', arg: 'off' },
      { do: 'call', name: 'fc.flakStart', arg: 'pod:howitzerPod' },
      { do: 'objective', id: 'howitzer', text: 'Install the 105mm Howitzer upgrade pod', at: 'howitzerPod' },
      council('flak.pod'),
      { do: 'hint', text: 'Move beside the golden Upgrade Pod and hold {interact} to mount the 105mm Howitzer on your Frame.', seconds: 10 },
      { do: 'squad', tag: 'flak', men: ['gunner', 'rocketeer', 'trooper', 'rocketeer'], at: 'flakTower', orders: 'hold' },
    ],
    cues: [
      {
        when: { signal: 'upgrade:howitzer' },
        run: [
          { do: 'done', id: 'howitzer' },
          { do: 'call', name: 'fc.flakStart' },
          { do: 'objective', id: 'flak', text: 'Flatten the Flak Tower with the 105mm Howitzer', at: 'flakTower' },
          council('flak.howitzer'),
          harbour('flak.start'),
          { do: 'hint', text: 'Use {aim} to blast the tower piers. Knock out the roof guns to stop their fire.', seconds: 10 },
        ],
      },
      { when: { signal: 'flak:gun' }, run: [harbour('flak.hit')] },
      { when: { signal: 'flak:cleared' }, run: [harbour('flak.collapse')] },
    ],
    until: { all: [{ signal: 'upgrade:howitzer' }, { signal: 'flak:flattened' }] },
  },
  {
    id: 'pans',
    title: 'The Pans',
    checkpoint: { at: 'harbour', loadout: KIT.quay },
    redeployLines: REPLACEMENT,
    start: [
      { do: 'done', id: 'flak' },
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 4 },
      { do: 'roster', men: [] },
      { do: 'callins', held: false },
      { do: 'call', name: 'fc.sappers', arg: 'barracks:stop' },
      { do: 'call', name: 'fc.hideBoss' },
      inFrame('harbour'),
      { do: 'call', name: 'fc.flakStart', arg: 'equip' },
      { do: 'call', name: 'fc.motherReveal' },
      council('sky'),
      council('pans.breach'),
      harbour('mother'),
      { do: 'objective', id: 'salt', text: 'Blast through the West Wall onto the Salt Flats', at: 'pans' },
      { do: 'hint', text: 'Blast through the West Wall with {aim} or take the West Gate.', seconds: 9 },
    ],
    cues: [
      {
        when: { zone: 'westGate' },
        run: [
          { do: 'done', id: 'salt' },
          { do: 'signal', name: 'convoyEngaged' },
          harbour('pans.convoy'),
          { do: 'objective', id: 'convoy', text: 'Destroy the Salt Flats Armored Convoy', at: 'convoyTank1' },
          { do: 'vehicle', tag: 'convoy.truck1', kind: 'truck', at: 'convoyTruck1', crew: ['trooper', 'gunner', 'rocketeer'], crewTag: 'convoy.crew' },
          { do: 'vehicle', tag: 'convoy.truck2', kind: 'truck', at: 'convoyTruck2', crew: ['trooper', 'brute', 'gunner'], crewTag: 'convoy.crew' },
          { do: 'vehicle', tag: 'convoy.truck3', kind: 'truck', at: 'convoyTruck3', crew: ['trooper', 'rocketeer', 'trooper'], crewTag: 'convoy.crew' },
          { do: 'vehicle', tag: 'convoy.tank1', kind: 'tank', at: 'convoyTank1' },
          { do: 'vehicle', tag: 'convoy.tank2', kind: 'tank', at: 'convoyTank2' },
          { do: 'call', name: 'mark', arg: 'convoy.truck1' },
          { do: 'call', name: 'mark', arg: 'convoy.truck2' },
          { do: 'call', name: 'mark', arg: 'convoy.truck3' },
          { do: 'call', name: 'mark', arg: 'convoy.tank1' },
          { do: 'call', name: 'mark', arg: 'convoy.tank2' },
          { do: 'call', name: 'fc.slipWreck', arg: 'fastRope:convoyLz1:convoyLz1' },
          { do: 'call', name: 'fc.slipWreck', arg: 'fastRope:convoyLz2:convoyLz2' },
        ],
      },
    ],
    until: { all: [{ any: [{ zone: 'westGate' }, { signal: 'convoyEngaged' }] }, { cleared: ['convoy.truck1', 'convoy.truck2', 'convoy.truck3', 'convoy.tank1', 'convoy.tank2'] }] },
  },
  {
    id: 'mother',
    title: 'Old Mother',
    checkpoint: { at: 'pans', loadout: KIT.quay },
    redeployLines: REPLACEMENT,
    start: [
      { do: 'done', id: 'salt' },
      { do: 'done', id: 'convoy' },
      { do: 'music', state: 'commander' },
      { do: 'threat', level: 5 },
      { do: 'roster', men: [] },
      { do: 'callins', held: false },
      inFrame('pans'),
      { do: 'call', name: 'fc.flakStart', arg: 'equip' },
      { do: 'sweep' },
      { do: 'call', name: 'fc.motherFight' },
      { do: 'objective', id: 'mother', text: 'Break Old Mother\'s tracks', at: 'mother' },
      harbour('mother.hunt'),
      { do: 'hint', text: 'Hit the tracks and turrets with {aim}. Use smoke when you hear a lock.', seconds: 9 },
      { do: 'squad', tag: 'mother.crew', men: ['trooper', 'rocketeer', 'gunner'], at: 'deckCrew', orders: 'hold' },
    ],
    cues: [
      {
        when: { signal: 'mother:drag' },
        run: [
          { do: 'objective', id: 'mother', text: 'Strip the guns and launcher' },
          harbour('mother.drag'),
          { do: 'hint', text: 'Dodge the lunges and mortar rings. Strip the remaining guns.', seconds: 8 },
        ],
      },
      {
        when: { signal: 'mother:exposed' },
        run: [
          { do: 'objective', id: 'mother', text: 'Destroy the exposed stern engine' },
          harbour('mother.exposed'),
          { do: 'hint', text: 'The stern is open. Fire into the glowing engine.', seconds: 9 },
        ],
      },
    ],
    until: { signal: 'mother:destroyed' },
  },
  {
    id: 'deck',
    title: 'The Harbourmaster',
    checkpoint: { at: 'pans', loadout: KIT.quay },
    redeployLines: REPLACEMENT,
    start: [
      { do: 'done', id: 'mother' },
      { do: 'music', state: 'commander' },
      { do: 'threat', level: 5 },
      { do: 'roster', men: [] },
      { do: 'callins', held: false },
      inFrame('pans'),
      { do: 'call', name: 'fc.flakStart', arg: 'equip' },
      { do: 'sweep', tag: 'mother.crew' },
      { do: 'call', name: 'fc.motherDeck', arg: 'rival:rivalSpawn' },
      { do: 'objective', id: 'rival', text: 'Defeat the Harbourmaster\'s Ironclad Frame' },
      { do: 'say', line: 'mission.foreclosure.harbour.rival.enter', now: true, again: true },
      council('mother.destroyed'),
      council('rival.detect'),
      { do: 'hint', text: 'Sever the amber arm joints. Hit the visor when it flashes white.', seconds: 10 },
    ],
    cues: [
      {
        when: { signal: 'harbour:ejected' },
        run: [
          { do: 'done', id: 'rival' },
          { do: 'music', state: 'outpost' },
          { do: 'call', name: 'fc.hideBoss' },
          { do: 'call', name: 'fc.surrender' },
          { do: 'say', line: 'mission.foreclosure.harbour.rival.eject', now: true, again: true },
          harbour('form'),
          council('rival.cuff'),
          { do: 'objective', id: 'harbour', text: 'Capture the Harbourmaster or eliminate her' },
          { do: 'hint', text: 'Exit with {interact}. Hold {interact} beside her to collect the $5,000 capture bonus.', seconds: 12 },
        ],
      },
      { when: { signal: 'fc:cuffed' }, run: [{ do: 'say', line: 'mission.foreclosure.council.end.cuffed.bonus', now: true }] },
      { when: { signal: 'fc:killed' }, run: [{ do: 'say', line: 'mission.foreclosure.council.end.killed', now: true }] },
    ],
    until: { signal: 'fc:harbourDone' },
  },
  {
    id: 'ending',
    title: 'Notice of Completion',
    checkpoint: { at: 'pans', loadout: KIT.quay },
    redeployLines: REPLACEMENT,
    start: [
      { do: 'done', id: 'harbour' },
      { do: 'roster', men: [] },
      { do: 'callins', held: false },
      { do: 'call', name: 'fc.hideBoss' },
      { do: 'sweep' },
      { do: 'music', state: 'outpost' },
      { do: 'call', name: 'fc.hideBoss', arg: 'nuke' },
      council('nuke.auth'),
      { do: 'objective', id: 'nuke', text: 'Liquidate Holdfast', at: 'square' },
    ],
    cues: [
      {
        when: { signal: 'nuke:detonated' },
        run: [
          { do: 'done', id: 'nuke' },
          { do: 'done', id: 'mission' },
          { do: 'music', state: 'menu' },
          { do: 'cutscene', id: 'ending' },
          { do: 'finish' },
        ],
      },
      // Let the whiteout recede before the voice starts. The film and the
      // closing statement share the same time, and one skip ends both.
      {
        when: { signal: 'nuke:detonated' },
        run: [
          { do: 'wait', seconds: 2.2 },
          { do: 'say', line: 'mission.foreclosure.council.nuke.detonated', now: true },
          council('end.removed'),
          council('end.deductions'),
          council('end.tallow'),
        ],
      },
    ],
  },
];

export const FORECLOSURE: Mission = {
  id: 'foreclosure',
  title: 'Foreclosure',
  loadout: KIT.issued,
  zones: ZONES,
  marks: MARKS,
  routes: { ...ROUTES, ...SKY_ROUTES, ...SLIP_ROUTES },
  doors: SLIP_DOORS,
  cutscenes: {
    // Over Holdfast: in from the sea over the flak tower and the stacks, then down over the wall to the Flats where the 14th land.
    briefing: {
      shots: [
        { from: [144, 42, -148], via: [99, 29, -132], to: [64, 23, -118], lookFrom: [68, 4, -66], lookTo: [20, 14, -102], fov: 53, seconds: 5, fadeIn: 1.1, caption: 'Holdfast  //  Free Port' },
        { from: [108, 10, -48], via: [88, 8, -52], to: [65, 11, -48], lookFrom: [82, 6, -61], lookTo: [51, 10, -15], seconds: 5.1, fov: 57, caption: 'The Quay  //  Bonded freight' },
        { from: [33, 34, -35], via: [46, 27, -9], to: [53, 14, 10], lookFrom: [60, 7, 2], lookTo: [70, 1, 39], fov: 58, seconds: 4.8, caption: 'Notice of Foreclosure  //  7742-F' },
        { from: [70, 3, 15], via: [68, 4, 28], to: [70, 9, 39], lookFrom: [70, 2, 34], lookTo: [70, 9.5, 51], seconds: 5, fov: 64, caption: 'Market Square  //  Main gate' },
        { from: [116, 22, 73], via: [85, 16, 85], to: [52, 9, 108], lookFrom: [66, 2, 50], lookTo: [40, 0, 95], fov: 52, seconds: 5.6, fadeOut: 0.8, caption: 'The Flats  //  14th Recoveries' },
      ],
    },
    // Cut on motion. Keep the Packmule crossing the frame until it takes
    // the hit (10.90s, after the fee notice), follow it down, then reveal the roadblock at eye level.
    intercept: {
      simulationTime: true,
      shots: [
        { from: [250, 71, 167], via: [212, 90, 148], to: [157, 86, 119], lookFrom: [213, 74, 165], lookTo: [149, 68, 83], seconds: 5.6, fov: 53, caption: 'Bureau courier  //  Inbound' },
        { from: [111, 55, 107], via: [81, 50, 75], to: [61, 43, 42], lookFrom: [144, 66, 84], lookTo: [94, 55, 31], seconds: 2.55, fov: 49 },
        { from: [49, 39, 48], via: [41, 32, 12], to: [48, 30, -24], lookFrom: [98, 61, 39], lookTo: [86, 48, -26], seconds: 2.75, fov: 45 },
        { from: [117, 47, -6], via: [140, 37, -36], to: [149, 12, -64], lookFrom: [87, 50, -25], lookTo: [125, 10, -84], seconds: 2.5, fov: 52 },
        { from: [103, 4, -73], to: [102, 1, -73], lookFrom: [123, 3, -82], lookTo: [124, -3, -84], seconds: 1.25, fov: 60 },
        { from: [51.8, 6.5, 7], via: [52.5, 4, 0], to: [56, 1.5, -9], lookFrom: [56.5, 7.3, -20], lookTo: [56.5, 1.9, -20], seconds: 2.1, fov: 48, fadeOut: 0.28, caption: 'Crane aisle  //  Grandad' },
      ],
    },
    ending: {
      shots: [
        // Hold the street through the arrival of the shock front, then pull
        // back over the salt to catch the trailing metal crossing the wall.
        { from: [49, 7.4, 74], via: [43, 7.8, 84], to: [38, 5.8, 97], lookFrom: [56, 5, 41], lookTo: [62, 9, 33], seconds: 3.7, fov: 76 },
        { from: [18, 14, 116], via: [-14, 23, 127], to: [-48, 36, 125], lookFrom: [62, 10, 33], lookTo: [65, 50, -10], seconds: 2.9, fov: 62 },
        { from: [164, 22, -143], via: [148, 17, -135], to: [110, 15, -119], lookFrom: [115, -2, -83], lookTo: [86, -2, -79], seconds: 5.6, fov: 56, caption: 'Holdfast  //  Dry dock' },
        { from: [15, 4, 117], via: [48, 8, 111], to: [83, 13, 98], lookFrom: [50, 3, 68], lookTo: [98, 2, 56], seconds: 5.4, fov: 60, caption: 'Notice served  //  7742-F' },
        { from: [-95, 10, -28], via: [-161, 35, 26], to: [-243, 87, 81], lookFrom: [67, 56, -10], lookTo: [65, 119, -10], seconds: 10.4, fov: 66, fadeOut: 2.8, caption: 'Free Port of Holdfast  //  Closed' },
      ],
      endsBlack: true,
    },
  },
  lines: FORECLOSURE_LINES,
  // The draw budget (docs/campaign/FORECLOSURE.md, Measured): every man, dead or alive, is about six draws and 15k triangles.
  corpses: 8,
  maxHostile: 24,
  calls: CALLS,
  fronts: FRONTS,
  redeployLines: ['mission.council.redeploy.fee', 'mission.council.redeploy.keep'],
  beats: BEATS,
};
