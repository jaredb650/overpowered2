/**
 * Campaign Mission 5 — "Desert Raid" (Surplus, the Saltblood shantytown).
 *
 * Led by TIAMAT (angry Council alien ogre-robot) with deadpan Council scolding & comedic trash-talk
 * against Hadrek Quist ("the Salt King").
 *
 * Eight full sections with checkpoints on every beat and Thermal Vision brain chip equipped:
 *   1. approach      — Dawn 3-truck convoy rollout under the Needle's Eye and over the dunes, 4 lookout posts & raiders off every crest
 *   2. the_wall      — Broadside pass along the scrap wall that hits back in three rising stages (battlements, side gates, everything), Warthog breach & dismount
 *   3. the_warren    — A crewed .50 owns the avenue: get round it. Then the bounty: the town comes back down the street with a truck through a shack wall, and the rooftop minigun is there to meet it
 *   4. pump_yard     — The Water Tower is mined: shoot a charge and it lands on the men in the street, or walk under it and Quist drops it. The flood goes down the drain after the player, through a dark sewer with the lamps going
 *   5. high_terraces — A marksman to each of four timber towers, with a glint and a laser before every shot; cut the legs. Men on ropes off the west cliff
 *   6. salt_cave     — Close quarters under gantries that drop, until the lamps are shot out or Quist throws the breaker, and then they come
 *   7. the_plane     — The corridor behind the slamming doors, then Quist himself: five endings
 *   8. exfil         — Forecourt pickup, live cuffed Quist escort, running fight down the bypass canyon, the Brine Hauler over the dunes to the Needle's Eye & the town-flattening ending
 */
import type { Loadout, Mission, Step, Trigger } from '../types';
import { LINES, REDEPLOY_LINES } from './desertRaid.lines';
import { CUTSCENES, DOORS, MARKS, ROUTES, ZONES } from './desertRaid.places';

const say = (key: string, opts: { wait?: boolean; now?: boolean; again?: boolean; within?: number; unless?: string } = {}): Step => ({
  do: 'say',
  line: `mission.desert_raid.${key}`,
  ...opts,
});

/** Standard raid loadout with Flail LMG as default key-1 weapon and Thermal Vision brain chip fitted for the dark Sewer & Salt Cave. */
const RAID_LOADOUT: Loadout = {
  weapons: ['flail', 'ultramag', 'satchel', 'knife'],
  mods: ['satchelDemo'],
  grenades: 4,
  chip: 'thermal',
};

/** Three ambushes in the dark, in water up to their knees. Ordered while he is still busy in the yard over their heads, or as the tower goes. */
const SEWER_AMBUSHES: readonly Step[] = [
  { do: 'squad', tag: 'sewer_gallery', men: ['trooper', 'gunner', 'brute', 'riot', 'gunner'], at: 'sewerGallery', orders: 'ambush', ensure: true },
  { do: 'squad', tag: 'sewer_exit_guard', men: ['trooper', 'warden', 'gunner'], at: 'sewerExitGuard', orders: 'ambush', ensure: true },
  { do: 'squad', tag: 'sewer_sump', men: ['trooper', 'riot', 'gunner'], at: 'sewerSump', orders: 'ambush', ensure: true },
];

/** Somebody who runs straight through the Warren and on. The next section picks him up wherever he has got to. */
const PAST_THE_WARREN: readonly Trigger[] = [{ zone: 'pumpTrigger' }, { zone: 'sewer' }, { zone: 'terracesEntry' }];

export const DESERT_RAID: Mission = {
  id: 'desert_raid',
  title: 'Desert Raid',
  corpses: 44,
  loadout: RAID_LOADOUT,
  redeployLines: REDEPLOY_LINES,
  lines: LINES,
  marks: MARKS,
  zones: ZONES,
  doors: DOORS,
  routes: ROUTES,
  cutscenes: CUTSCENES,

  beats: [
    // -------------------------------------------------------------------------------------------
    // Section 1: The Approach (dawn open desert on the Jackal .50-cal HMG + 40mm AGL turret)
    // -------------------------------------------------------------------------------------------
    {
      id: 'approach',
      title: 'The Approach',
      checkpoint: { at: 'approachStart', loadout: RAID_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 3, grade: 'regular' },
        { do: 'music', state: 'easy' },
        { do: 'door', door: 'plane.door1', open: 1, seconds: 0 },
        { do: 'door', door: 'plane.door2', open: 1, seconds: 0 },
        // The column rolls up to its start line under the film, and TIAMAT starts shouting over it.
        { do: 'call', name: 'dr.approachStage' },
        { do: 'call', name: 'dr.escortStart' },
        say('tiamat.approach.start'),
        { do: 'cutscene', id: 'opening' },
        { do: 'banner', text: 'DESERT RAID', sub: 'SURPLUS // DAWN APPROACH' },
        { do: 'call', name: 'dr.approachStart' },
        // 4 manned lookout posts across the dawn dunes (10 human lookouts total)
        { do: 'squad', tag: 'lookout_1', men: ['trooper', 'trooper', 'gunner'], at: 'lookoutPost1', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'lookout_2', men: ['trooper', 'sniper'], at: 'lookoutPost2', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'lookout_3', men: ['trooper', 'gunner', 'sniper'], at: 'lookoutPost3', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'lookout_4', men: ['trooper', 'gunner'], at: 'lookoutPost4', orders: 'hold', ensure: true },
        // The raiders come with the road (`APPROACH_EVENTS` in desert/convoy.ts), and so do these.
        say('radio.approach.lookouts'),
        say('quist.approach.warn'),
        { do: 'objective', id: 'approach_surplus', text: 'Ride the convoy across the dunes to Surplus', at: 'mainGateObj' },
        { do: 'hint', text: 'You man the Jackal technical turret — LMB fire, RMB zoom, hold [R] to switch between .50-cal HMG and 40mm grenades. Shred Saltblood lookouts, motos, quads, and technicals!', seconds: 8 },
        { do: 'until', when: { any: [{ signal: 'dr:approach_done' }, { after: 60 }] } },
        { do: 'done', id: 'approach_surplus' },
        { do: 'goto', beat: 'the_wall' },
      ],
      cues: [
        {
          // The second pack comes off the crest beyond the Needle's Eye, and one of them from behind.
          when: { signal: 'dr:second_pack' },
          run: [say('radio.approach.bikes', { within: 6 })],
        },
        {
          when: { signal: 'dr:town_sighted' },
          run: [
            say('tiamat.approach.horizon'),
            { do: 'banner', text: 'SURPLUS', sub: 'THE SALT KING AT HOME' },
          ],
        },
      ],
    },

    // -------------------------------------------------------------------------------------------
    // Section 2: The Wall (broadside shooting gallery & Warthog gate breach)
    // -------------------------------------------------------------------------------------------
    {
      id: 'the_wall',
      title: 'The Wall',
      checkpoint: { at: 'wallGate', loadout: RAID_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 4, grade: 'regular' },
        { do: 'music', state: 'hard' },
        { do: 'sweep', tag: 'lookout_1' },
        { do: 'sweep', tag: 'lookout_2' },
        { do: 'sweep', tag: 'lookout_3' },
        { do: 'sweep', tag: 'lookout_4' },
        { do: 'banner', text: 'THE WALL', sub: 'SURPLUS PERIMETER // BROADSIDE PASS' },
        { do: 'call', name: 'dr.wallLoop' },
        { do: 'call', name: 'dr.escortStart' },
        // 16 visible Saltblood defenders across elevated wall battlements (y = 3.6) and watchtowers
        { do: 'squad', tag: 'wall_west_top', men: ['trooper', 'trooper', 'gunner'], at: 'wallWestTop', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'wall_center_top', men: ['trooper', 'gunner', 'sniper', 'trooper'], at: 'wallCenterTop', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'wall_east_top', men: ['trooper', 'trooper', 'gunner'], at: 'wallEastTop', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'wall_towers_w', men: ['sniper', 'trooper', 'gunner'], at: 'wallTowersWest', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'wall_towers_e', men: ['sniper', 'trooper', 'gunner'], at: 'wallTowersEast', orders: 'hold', ensure: true },
        say('tiamat.wall.broadside'),
        { do: 'objective', id: 'shred_wall', text: 'Tear apart the outer wall, watchtowers & Saltblood defenders', at: 'mainGateObj' },
        { do: 'hint', text: 'Hammer the scrap wall with LMB .50-cal HMG, RMB zoom, and hold [R] to switch to 40mm grenades — blast holes through panels, drop watchtowers by their legs, and clear the battlements!', seconds: 8 },
        // 1: the battlements. The west gate opens at 9 s and the east at 15 (the cues).
        {
          do: 'until',
          when: {
            any: [
              { cleared: ['wall_west_top', 'wall_center_top', 'wall_east_top', 'wall_towers_w', 'wall_towers_e'] },
              { after: 22 },
            ],
          },
        },
        // 2: quads out of both gates, and new men up on the walkway where the first ones fell.
        { do: 'call', name: 'dr.wallSurge', arg: '1' },
        { do: 'squad', tag: 'wall_reserve', men: ['gunner', 'trooper', 'gunner', 'trooper'], at: 'wallCenterTop', orders: 'hold', ensure: true },
        { do: 'until', when: { any: [{ signal: 'dr:wall_shredded' }, { after: 14 }] } },
        // 3: everything they have left. TIAMAT has had enough of the gate.
        { do: 'call', name: 'dr.wallSurge', arg: '2' },
        { do: 'done', id: 'shred_wall' },
        { do: 'objective', id: 'breach_gate', text: 'Hold them off the convoy until the Warthog reaches the Bulldozer Gate', at: 'mainGateObj' },
        say('quist.wall.gate'),
        say('tiamat.wall.warthog'),
        say('radio.wall.warthog', { wait: true }),
        { do: 'call', name: 'dr.warthogGate' },
        { do: 'until', when: { any: [{ signal: 'dr:gate_breached' }, { after: 12 }] } },
        { do: 'done', id: 'breach_gate' },
        { do: 'call', name: 'dr.dropSquads' },
        { do: 'call', name: 'dr.dismount' },
        say('tiamat.wall.breached', { now: true }),
        { do: 'wait', seconds: 1.5 },
        { do: 'goto', beat: 'the_warren' },
      ],
      cues: [
        {
          when: { after: 9 },
          run: [
            { do: 'call', name: 'dr.sideTruckWest' },
            say('quist.wall.trucks'),
            say('radio.wall.sidegates', { within: 20 }),
            // The Council has been listening to all of this. Only if there is still a wall to talk over.
            say('council.approach.scold', { unless: 'dr:wall_shredded' }),
            say('tiamat.approach.defiant', { unless: 'dr:wall_shredded' }),
          ],
        },
        {
          when: { after: 15 },
          run: [
            { do: 'call', name: 'dr.sideTruckEast' },
          ],
        },
      ],
    },

    // -------------------------------------------------------------------------------------------
    // Section 3: The Warren — a hunt north through the town with a gun at the end of the street, and then the town turns round
    // -------------------------------------------------------------------------------------------
    {
      id: 'the_warren',
      title: 'The Warren',
      checkpoint: { at: 'warrenStart', loadout: RAID_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 5, grade: 'regular' },
        { do: 'music', state: 'hard' },
        { do: 'call', name: 'dr.leave', arg: 'wall_west_top,wall_center_top,wall_east_top,wall_towers_w,wall_towers_e,wall_reserve' },
        { do: 'banner', text: 'THE WARREN', sub: 'SHANTYTOWN // CUT YOUR OWN WAY' },
        { do: 'call', name: 'dr.warrenStart' },
        { do: 'drop', item: 'ammo', at: 'warrenDropAmmo' },
        { do: 'drop', item: 'health', at: 'warrenDropHealth' },
        { do: 'drop', item: 'ammo', at: 'warrenRoofAmmo' },
        // Hidden off-path Easter egg weapon caches (no HUD beacons)
        { do: 'rack', weapon: 'piledriver', at: 'secretPiledriver', optional: true, hidden: true, label: 'PILEDRIVER .50 BMG' },
        {
          do: 'rack',
          weapon: 'billhook',
          at: 'secretBillhook',
          optional: true,
          hidden: true,
          mods: ['billhookFlechette', 'billhookDot'],
          label: 'BILLHOOK (FLECHETTE + REFLEX)',
        },
        // The hunt: a .50 that owns the avenue, a squad either side of it, and three on the roofs who cross by the catwalk.
        { do: 'squad', tag: 'warren_gunner', men: ['gunner', 'trooper'], at: 'warrenGunCrew', ensure: true },
        { do: 'squad', tag: 'warren_south', men: ['trooper', 'trooper', 'gunner', 'riot'], at: 'warrenSouthPost', ensure: true },
        { do: 'squad', tag: 'warren_west_roof', men: ['trooper', 'gunner', 'trooper'], at: 'warrenWestRoof', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'warren_east_alley', men: ['trooper', 'gunner', 'trooper'], at: 'warrenEastAlley', ensure: true },
        say('tiamat.warren.enter'),
        { do: 'objective', id: 'street_gun', text: 'Get round the side of the heavy gun pinning the avenue', at: 'streetGun' },
        { do: 'hint', text: 'That .50 covers the avenue and nothing else. Go round it through the shacks. Grenades and satchels open walls; rifle fire does not.', seconds: 9 },
        { do: 'until', when: { any: [{ signal: 'dr:street_gun_out' }, { signal: 'dr:bounty' }, ...PAST_THE_WARREN] } },
        { do: 'done', id: 'street_gun' },
        { do: 'objective', id: 'push_warren', text: 'Fight north through the Warren to the Pump Yard', at: 'pumpEntry' },
        {
          do: 'until',
          when: {
            any: [
              { all: [{ signal: 'dr:bounty' }, { zone: 'pumpApproach' }, { any: [{ kills: 15 }, { after: 40 }] }] },
              { cleared: ['warren_south', 'warren_west_roof', 'warren_east_alley', 'warren_gunner', 'warren_bounty_w', 'warren_bounty_e', 'warren_bounty_n', 'warren_truck_crew'] },
              ...PAST_THE_WARREN,
            ],
          },
        },
        { do: 'done', id: 'push_warren' },
        { do: 'done', id: 'roof_gun' },
        { do: 'goto', beat: 'pump_yard' },
      ],
      cues: [
        {
          when: { all: [{ after: 14 }, { not: { signal: 'dr:bounty' } }] },
          run: [say('tiamat.warren.minigun', { within: 12, unless: 'dr:bounty' })],
        },
        // The tower's guard, on their marks while there is still a town between them and him.
        {
          when: { all: [{ signal: 'dr:bounty' }, { kills: 11 }] },
          run: [{ do: 'squad', tag: 'pump_tower_guard', men: ['trooper', 'gunner', 'brute', 'trooper', 'warden'], at: 'pumpTowerGuard', orders: 'hold', ensure: true }],
        },
        // The turn: a year of water for a head, and the whole town comes down the avenue, a truck with it, through whatever is in the way.
        {
          when: { any: [{ zone: 'warrenMid' }, { signal: 'dr:street_gun_out' }, { all: [{ cleared: ['warren_south', 'warren_east_alley'] }, { after: 25 }] }] },
          run: [
            { do: 'signal', name: 'dr:bounty' },
            say('quist.warren.bounty', { now: true }),
            { do: 'objective', id: 'roof_gun', text: 'Optional: man the rooftop minigun and hold the street', at: 'warrenMinigun' },
            { do: 'release', tag: 'warren_west_roof' },
            { do: 'squad', tag: 'warren_bounty_n', men: ['trooper', 'trooper', 'gunner', 'riot', 'trooper'], at: 'warrenBountyNorth', ensure: true },
            { do: 'squad', tag: 'warren_bounty_e', men: ['trooper', 'gunner', 'trooper', 'riot'], at: 'warrenBountyEast', ensure: true },
            { do: 'wait', seconds: 5 },
            { do: 'vehicle', tag: 'warren_truck', kind: 'truck', at: 'warrenTruck0', route: 'warrenTruck', crew: ['trooper', 'brute', 'gunner', 'trooper'], crewTag: 'warren_truck_crew', ensure: true },
            { do: 'squad', tag: 'warren_bounty_w', men: ['trooper', 'gunner', 'trooper', 'trooper'], at: 'warrenBountyWest', ensure: true },
            { do: 'drop', item: 'health', at: 'warrenNorthHealth' },
            say('radio.warren.squad'),
            say('quist.warren.banter'),
            say('tiamat.warren.push'),
            say('council.warren.scold'),
            say('tiamat.warren.defiant'),
          ],
        },
      ],
    },

    // -------------------------------------------------------------------------------------------
    // Section 4: The Pump Yard & Storm Sewer — his tower, his charges, and everything in it on its way down the drain after the player
    // -------------------------------------------------------------------------------------------
    {
      id: 'pump_yard',
      title: 'The Pump Yard & Storm Sewer',
      checkpoint: { at: 'pumpEntry', loadout: RAID_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'call', name: 'chip', arg: 'thermal' },
        { do: 'threat', level: 6, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'banner', text: 'THE PUMP YARD', sub: 'SURPLUS WATER WORKS // STORM SEWER' },
        { do: 'call', name: 'dr.leave', arg: 'warren_south,warren_west_roof,warren_east_alley,warren_gunner,warren_bounty_w,warren_bounty_e,warren_bounty_n,warren_truck_crew' },
        { do: 'call', name: 'dr.pumpStart' },
        { do: 'call', name: 'dr.quistSeen', arg: 'pumpStation' },
        { do: 'drop', item: 'ammo', at: 'pumpDropAmmo' },
        { do: 'drop', item: 'health', at: 'pumpDropHealth' },
        // Hidden Flail MG42 Spec cache behind the NW steel water cistern
        {
          do: 'rack',
          weapon: 'flail',
          at: 'secretFlail',
          optional: true,
          hidden: true,
          mods: ['flailHeavy', 'flailAp', 'flailStock', 'flailHolo', 'flailLam', 'flailBox', 'flailBolt'],
          label: 'FLAIL MG42 SPEC (HOLO + LIGHTENED BOLT)',
        },
        // The tower's guard stand where it will land.
        { do: 'squad', tag: 'pump_tower_guard', men: ['trooper', 'gunner', 'brute', 'trooper', 'warden'], at: 'pumpTowerGuard', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'pump_west', men: ['trooper', 'gunner', 'warden', 'riot'], at: 'pumpWest', ensure: true },
        { do: 'squad', tag: 'pump_east', men: ['trooper', 'riot', 'sniper', 'gunner'], at: 'pumpEast', ensure: true },
        say('tiamat.pump.enter'),
        { do: 'objective', id: 'cross_pump', text: 'Cross the Pump Yard to the Water Tower', at: 'waterTowerObj' },
        { do: 'hint', text: 'Quist has mined the tower\'s two north legs. Shoot a charge and it comes down on the street, and on anyone standing in it.', seconds: 9 },
        { do: 'until', when: { any: [{ signal: 'dr:tower_dropped' }, { zone: 'sewer' }, { zone: 'terracesEntry' }] } },
        { do: 'done', id: 'cross_pump' },
        { do: 'call', name: 'dr.quistRuns' },
        say('quist.pump.tower', { now: true }),
        say('tiamat.pump.sewer'),
        { do: 'objective', id: 'enter_sewer', text: 'The street is shut. Drop into the storm sewer by the west grate', at: 'sewerGrate' },
        { do: 'drop', item: 'health', at: 'sewerDropHealth' },
        { do: 'drop', item: 'ammo', at: 'sewerDropAmmo' },
        ...SEWER_AMBUSHES,
        { do: 'until', when: { zone: 'terracesEntry' } },
        { do: 'done', id: 'enter_sewer' },
        { do: 'done', id: 'exit_sewer' },
        { do: 'goto', beat: 'high_terraces' },
      ],
      cues: [
        {
          when: { zone: 'sewer' },
          run: [
            { do: 'music', state: 'easy' },
            { do: 'done', id: 'enter_sewer' },
            { do: 'objective', id: 'exit_sewer', text: 'Follow the water north to the ramp up to the High Terraces', at: 'sewerExit' },
            { do: 'hint', text: 'Press [T] for Thermal. The lamps will not last, and the water is coming in behind you.', seconds: 8 },
            { do: 'call', name: 'dr.leave', arg: 'pump_west,pump_east,pump_tower_guard' },
            say('quist.sewer.dark.1'),
            { do: 'wait', seconds: 4.5 },
            say('tiamat.sewer.ambush'),
            { do: 'wait', seconds: 4.0 },
            say('quist.sewer.dark.2'),
          ],
        },
        { when: { kills: 6 }, run: SEWER_AMBUSHES },
        // The towers are manned before he puts his head out.
        {
          when: { zone: 'sewerNorth' },
          run: [
            say('tiamat.sewer.exit'),
            { do: 'call', name: 'dr.perch' },
            { do: 'squad', tag: 'perch_w', men: ['sniper'], at: 'perchWest', orders: 'hold', ensure: true },
            { do: 'squad', tag: 'perch_e', men: ['sniper'], at: 'perchEast', orders: 'hold', ensure: true },
            { do: 'squad', tag: 'perch_nw', men: ['sniper'], at: 'perchNorthWest', orders: 'hold', ensure: true },
            { do: 'squad', tag: 'perch_ne', men: ['sniper'], at: 'perchNorthEast', orders: 'hold', ensure: true },
          ],
        },
      ],
    },

    // -------------------------------------------------------------------------------------------
    // Section 5: The High Terraces — a duel straight up: a marksman to a tower, and the towers are only timber
    // -------------------------------------------------------------------------------------------
    {
      id: 'high_terraces',
      title: 'The High Terraces',
      checkpoint: { at: 'terracesStart', loadout: RAID_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'call', name: 'chip', arg: 'thermal' },
        { do: 'call', name: 'dr.leave', arg: 'pump_west,pump_east,pump_tower_guard,sewer_sump,sewer_gallery,sewer_exit_guard' },
        { do: 'threat', level: 6, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'banner', text: 'THE HIGH TERRACES', sub: 'THE PERCHES // VERTICAL VILLAGE' },
        { do: 'call', name: 'dr.terracesStart' },
        { do: 'call', name: 'dr.quistSeen', arg: 'terraceLedge' },
        { do: 'drop', item: 'ammo', at: 'terracesDropAmmo' },
        { do: 'drop', item: 'health', at: 'terracesDropHealth' },
        // Hidden RGL Grenade Launcher right after emerging from the storm sewer (behind SW watchtower)
        { do: 'rack', weapon: 'mgl', at: 'secretRgl', optional: true, hidden: true, label: 'RGL GRENADE LAUNCHER' },
        { do: 'squad', tag: 'perch_w', men: ['sniper'], at: 'perchWest', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'perch_e', men: ['sniper'], at: 'perchEast', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'perch_nw', men: ['sniper'], at: 'perchNorthWest', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'perch_ne', men: ['sniper'], at: 'perchNorthEast', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'terrace_courtyard', men: ['trooper', 'gunner', 'riot'], at: 'terraceCourtyard', ensure: true },
        { do: 'squad', tag: 'terrace_court_e', men: ['trooper', 'brute'], at: 'terraceCourtEast', ensure: true },
        { do: 'squad', tag: 'terrace_tents_mid', men: ['trooper', 'gunner', 'trooper', 'gunner', 'warden'], at: 'terraceTentsMid', orders: 'hold', ensure: true },
        say('quist.terraces.mock'),
        say('tiamat.terraces.start'),
        { do: 'objective', id: 'climb_terraces', text: 'Climb the High Terraces to the Salt Cave mouth', at: 'caveMouthObj' },
        { do: 'hint', text: 'A glint and a red line mean a sniper has you: break sideways. Any gun will cut the timber legs out from under him.', seconds: 9 },
        { do: 'until', when: { zone: 'caveEntry' } },
        { do: 'done', id: 'climb_terraces' },
        { do: 'goto', beat: 'salt_cave' },
      ],
      cues: [
        {
          when: { any: [{ zone: 'terraceMidZone' }, { cleared: ['terrace_courtyard', 'terrace_court_e'] }] },
          run: [
            { do: 'release', tag: 'terrace_tents_mid' },
            { do: 'squad', tag: 'cliff_ropes', men: ['trooper', 'gunner', 'trooper', 'trooper'], at: 'terraceCliff', ensure: true },
            { do: 'drop', item: 'ammo', at: 'terracesUpperAmmo' },
            say('quist.terraces.banter'),
            say('tiamat.terraces.push'),
            { do: 'until', when: { any: [{ cleared: 'cliff_ropes' }, { after: 14 }] } },
            { do: 'squad', tag: 'terrace_upper_guard', men: ['gunner', 'warden', 'trooper', 'brute'], at: 'terraceUpperGuard', ensure: true },
            // Waiting inside the mouth of the cave, from before he can see into it.
            { do: 'squad', tag: 'cave_mouth_guard', men: ['trooper', 'gunner'], at: 'caveMouthWest', orders: 'hold', ensure: true },
            { do: 'squad', tag: 'cave_mouth_east', men: ['riot', 'gunner'], at: 'caveMouthEast', orders: 'hold', ensure: true },
          ],
        },
      ],
    },

    // -------------------------------------------------------------------------------------------
    // Section 6: The Salt Cave — close work under hanging loads, until somebody puts the lights out
    // -------------------------------------------------------------------------------------------
    {
      id: 'salt_cave',
      title: 'The Salt Cave',
      checkpoint: { at: 'caveStart', loadout: RAID_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'call', name: 'chip', arg: 'thermal' },
        { do: 'call', name: 'dr.leave', arg: 'perch_w,perch_e,perch_nw,perch_ne,terrace_tents_mid,terrace_courtyard,terrace_court_e,cliff_ropes,terrace_upper_guard' },
        { do: 'threat', level: 7, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'banner', text: 'THE SALT CAVE', sub: 'THE CISTERN TUNNELS // SUBTERRANEAN PUSH' },
        { do: 'call', name: 'dr.caveStart' },
        { do: 'drop', item: 'ammo', at: 'caveDropAmmo' },
        { do: 'drop', item: 'health', at: 'caveDropHealth' },
        { do: 'squad', tag: 'cave_mouth_guard', men: ['trooper', 'gunner'], at: 'caveMouthWest', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'cave_mouth_east', men: ['riot', 'gunner'], at: 'caveMouthEast', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'cave_chamber_main', men: ['brute', 'gunner', 'trooper'], at: 'caveChamberMain', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'cave_chamber_east', men: ['warden', 'gunner', 'riot'], at: 'caveChamberEast', orders: 'hold', ensure: true },
        say('tiamat.cave.start'),
        { do: 'objective', id: 'push_cave', text: 'Fight through the Salt Cave to the crashed cargo plane', at: 'planeEntry' },
        { do: 'hint', text: 'Shoot a post and the gantry drops its crates on whoever is under it. The lamps shoot out too: Thermal [T] sees without them.', seconds: 9 },
        { do: 'until', when: { zone: 'planeForecourtZone' } },
        { do: 'done', id: 'push_cave' },
        { do: 'goto', beat: 'the_plane' },
      ],
      cues: [
        {
          when: { any: [{ zone: 'caveMidZone' }, { cleared: ['cave_mouth_guard', 'cave_mouth_east'] }] },
          run: [
            { do: 'call', name: 'dr.quistSeen', arg: 'caveExit' },
            say('quist.cave.warn', { now: true }),
            { do: 'release', tag: 'cave_chamber_main' },
            { do: 'drop', item: 'health', at: 'caveMidHealth' },
            { do: 'drop', item: 'ammo', at: 'caveMidAmmo' },
            { do: 'wait', seconds: 2.4 },
            { do: 'call', name: 'dr.caveBreaker' },
            { do: 'wait', seconds: 3 },
            // The plane's first bay, which he could see straight into from the mouth of the cave.
            { do: 'squad', tag: 'plane_bay1', men: ['warden', 'riot', 'gunner', 'trooper'], at: 'planeBay1', orders: 'ambush', ensure: true },
          ],
        },
        // In the dark, by the player's own hand or by Quist's, they stop waiting for him.
        {
          when: { signal: 'dr:cave_dark' },
          run: [
            { do: 'release', tag: 'cave_mouth_guard' },
            { do: 'release', tag: 'cave_mouth_east' },
            { do: 'release', tag: 'cave_chamber_main' },
            { do: 'release', tag: 'cave_chamber_east' },
            { do: 'squad', tag: 'cave_exit_ambush', men: ['brute', 'warden', 'trooper', 'riot'], at: 'caveExitAmbush', ensure: true },
            { do: 'hint', text: 'LIGHTS OUT. They are coming to you.', seconds: 5 },
            say('tiamat.cave.push'),
          ],
        },
        // The plane's garrison, while there is still rock between him and them.
        {
          when: { zone: 'caveNorthZone' },
          run: [
            { do: 'squad', tag: 'plane_forecourt', men: ['warden', 'trooper', 'trooper'], at: 'planeForecourtGuard', orders: 'hold', ensure: true },
            { do: 'squad', tag: 'plane_forecourt_e', men: ['riot', 'gunner'], at: 'planeForecourtEast', orders: 'hold', ensure: true },
          ],
        },
      ],
    },

    // -------------------------------------------------------------------------------------------
    // Section 7: The Crashed Cargo Plane — a corridor of slamming doors, and the man who slams them
    // -------------------------------------------------------------------------------------------
    {
      id: 'the_plane',
      title: 'The Crashed Cargo Plane',
      checkpoint: { at: 'planeEntry', loadout: RAID_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'call', name: 'chip', arg: 'thermal' },
        { do: 'call', name: 'dr.leave', arg: 'cave_mouth_guard,cave_mouth_east,cave_chamber_main,cave_chamber_east,cave_exit_ambush' },
        { do: 'threat', level: 7, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'banner', text: 'THE PLANE', sub: 'HADREK QUIST // CRASHED FUSELAGE' },
        { do: 'door', door: 'plane.door1', open: 1, seconds: 0 },
        { do: 'door', door: 'plane.door2', open: 1, seconds: 0 },
        { do: 'drop', item: 'ammo', at: 'planeDropAmmo' },
        { do: 'drop', item: 'health', at: 'planeDropHealth' },
        { do: 'drop', item: 'ammo', at: 'planeBayAmmo' },
        { do: 'drop', item: 'health', at: 'planeBayHealth' },
        // The bay first: it is the one he can see into. They keep quiet until he is up the ramp and the door has gone behind them.
        { do: 'squad', tag: 'plane_bay1', men: ['warden', 'riot', 'gunner', 'trooper'], at: 'planeBay1', orders: 'ambush', ensure: true },
        { do: 'squad', tag: 'plane_forecourt', men: ['warden', 'trooper', 'trooper'], at: 'planeForecourtGuard', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'plane_forecourt_e', men: ['riot', 'gunner'], at: 'planeForecourtEast', orders: 'hold', ensure: true },
        { do: 'release', tag: 'plane_forecourt' },
        { do: 'call', name: 'dr.planeStart' },
        say('tiamat.plane.enter'),
        { do: 'objective', id: 'corner_quist', text: 'Storm the Cargo Plane and corner Hadrek Quist at the tail', at: 'quistTail' },
        { do: 'until', when: { signal: 'dr:quist_done' } },
        { do: 'done', id: 'corner_quist' },
        // What TIAMAT has to say about it, all of it, before the trucks.
        { do: 'until', when: { any: [{ signal: 'dr:quist_said' }, { after: 14 }] } },
        { do: 'wait', seconds: 0.6 },
        { do: 'goto', beat: 'exfil' },
      ],
      cues: [
        // The east pair come round the other side of the hull once the first lot are thinned out. Never as the door slams: somebody who ran
        // straight up the ramp had nine men on him from both ends.
        {
          when: { any: [{ left: 1, tag: 'plane_forecourt' }, { after: 45 }] },
          run: [{ do: 'release', tag: 'plane_forecourt_e' }],
        },
        {
          when: { signal: 'dr:door1_slam' },
          run: [
            { do: 'door', door: 'plane.door1', open: 0, seconds: 0.55 },
            { do: 'release', tag: 'plane_bay1' },
            // Behind the shut door, where nobody can see them take their places.
            { do: 'wait', seconds: 0.7 },
            { do: 'squad', tag: 'plane_bay2', men: ['brute', 'warden', 'gunner', 'riot'], at: 'planeBay2', orders: 'hold', ensure: true },
            say('tiamat.door1.locked'),
          ],
        },
        {
          when: { all: [{ signal: 'dr:bay2_in' }, { any: [{ cleared: 'plane_bay1' }, { signal: 'dr:door1_open' }] }] },
          run: [
            { do: 'wait', seconds: 0.8 },
            { do: 'door', door: 'plane.door1', open: 1, seconds: 1.0 },
            say('tiamat.door1.open'),
          ],
        },
        {
          when: { zone: 'planeMid' },
          run: [
            { do: 'release', tag: 'plane_bay2' },
          ],
        },
        {
          when: { signal: 'dr:door2_slam' },
          run: [
            { do: 'door', door: 'plane.door2', open: 0, seconds: 0.55 },
            { do: 'release', tag: 'plane_bay2' },
            { do: 'wait', seconds: 0.7 },
            { do: 'squad', tag: 'plane_tail_guard', men: ['warden', 'brute', 'gunner'], at: 'planeTailGuard', orders: 'hold', ensure: true },
            say('tiamat.door2.locked'),
          ],
        },
        {
          when: { all: [{ signal: 'dr:tail_in' }, { any: [{ cleared: 'plane_bay2' }, { signal: 'dr:door2_open' }] }] },
          run: [
            { do: 'wait', seconds: 0.8 },
            { do: 'door', door: 'plane.door2', open: 1, seconds: 1.0 },
            { do: 'release', tag: 'plane_tail_guard' },
            say('tiamat.door2.open'),
          ],
        },
        {
          when: { signal: 'dr:quist_cornered' },
          run: [
            { do: 'music', state: 'menu' },
            { do: 'hint', text: 'Quist is cornered. Hold {interact} to take him alive, tap {interact} to talk, shoot him, or let him finish.', seconds: 10 },
          ],
        },
        {
          when: { signal: 'dr:quist_captured' },
          run: [say('tiamat.quist.captured', { wait: true }), { do: 'signal', name: 'dr:quist_said' }],
        },
        {
          when: { signal: 'dr:quist_killed' },
          run: [say('tiamat.quist.killed', { now: true, wait: true }), { do: 'signal', name: 'dr:quist_said' }],
        },
        {
          when: { signal: 'dr:quist_suicide' },
          run: [say('tiamat.quist.suicide', { wait: true }), { do: 'signal', name: 'dr:quist_said' }],
        },
        {
          when: { signal: 'dr:quist_grenade_survived' },
          run: [say('tiamat.quist.grenade', { wait: true }), { do: 'signal', name: 'dr:quist_said' }],
        },
      ],
    },

    // -------------------------------------------------------------------------------------------
    // Section 8: Escort & Exfil + Town-Flattening Ending Cutscene
    // -------------------------------------------------------------------------------------------
    {
      id: 'exfil',
      title: 'Escort & Exfil',
      checkpoint: { at: 'exfilPickup', loadout: RAID_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'sweep' },
        { do: 'music', state: 'hard' },
        { do: 'banner', text: 'ESCORT & EXFIL', sub: 'CONVOY BREAKOUT // SURPLUS' },
        { do: 'call', name: 'dr.exfilArrive' },
        say('radio.exfil.arrive', { unless: 'dr:exfil_boarded' }),
        say('tiamat.exfil.board', { unless: 'dr:exfil_boarded' }),
        { do: 'objective', id: 'board_convoy', text: 'Board the middle convoy truck in the forecourt', at: 'exfilPickup' },
        { do: 'hint', text: 'The trucks are coming in off the bypass. Walk up to the middle one, or press {interact} beside it, to take the gun.', seconds: 6 },
        { do: 'until', when: { signal: 'dr:exfil_boarded' } },
        { do: 'done', id: 'board_convoy' },
        { do: 'sweep', tag: 'exfil_stragglers' },
        { do: 'call', name: 'dr.exfilChase' },
        say('radio.exfil.chase', { now: true }),
        { do: 'objective', id: 'escape_surplus', text: 'Fight off pursuing Saltbloods down the bypass canyon road' },
        // It ends with the Brine Hauler. The convoy always gets there: the time limit is only for a run that has gone wrong.
        { do: 'until', when: { any: [{ signal: 'dr:exfil_clear' }, { after: 240 }] } },
        { do: 'done', id: 'escape_surplus' },
        { do: 'done', id: 'kill_hauler' },
        { do: 'done', id: 'drop_arch' },
        { do: 'music', state: 'menu' },
        say('tiamat.exfil.airstrike', { now: true }),
        say('radio.exfil.strikes'),
        { do: 'call', name: 'dr.endingCutscene' },
        // With Quist in the truck he talks first (the cue), and they argue after.
        say('council.exfil.scold', { unless: 'dr:ending_quist_captured' }),
        say('tiamat.exfil.defiant', { unless: 'dr:ending_quist_captured' }),
        { do: 'until', when: { any: [{ signal: 'dr:ending_done' }, { after: 60 }] } },
        { do: 'wait', seconds: 0.25 },
        { do: 'finish' },
      ],
      cues: [
        {
          when: { signal: 'dr:escort_active' },
          run: [
            say('tiamat.escort.start'),
            { do: 'squad', tag: 'exfil_stragglers', men: ['trooper', 'trooper', 'gunner', 'riot', 'gunner'], at: 'exfilStragglers', ensure: true },
            { do: 'hint', text: 'Escort cuffed Quist from the tail to the middle truck — watch for falling scrap and Saltblood stragglers!', seconds: 9 },
          ],
        },
        {
          when: { signal: 'dr:hauler_out' },
          run: [
            { do: 'done', id: 'escape_surplus' },
            { do: 'banner', text: 'THE BRINE HAULER', sub: 'QUIST\'S WAR RIG // ON YOUR TAIL' },
            { do: 'objective', id: 'kill_hauler', text: 'Take the Brine Hauler apart: tyres, tubes, blade, cab' },
            { do: 'hint', text: 'It warns before it hits. Tyres or grille break a charge, the lit tubes blow up in their rack, the blade digs its own nose in.', seconds: 9 },
            say('radio.approach.bikes', { again: true, within: 14 }),
          ],
        },
        {
          when: { signal: 'dr:hauler_needle' },
          run: [
            { do: 'done', id: 'kill_hauler' },
            { do: 'objective', id: 'drop_arch', text: 'Bring the Needle\'s Eye down on the rig', at: 'needleArch' },
            { do: 'hint', text: 'It is lining up for one last run. Hold [R] for grenades and shoot the arch.', seconds: 6 },
          ],
        },
        {
          when: { signal: 'dr:hauler_dead' },
          run: [
            { do: 'done', id: 'kill_hauler' },
            { do: 'done', id: 'drop_arch' },
          ],
        },
        {
          when: { signal: 'dr:ending_quist_captured' },
          run: [
            say('quist.ending.1'),
            say('quist.ending.2'),
            say('quist.ending.3'),
            say('council.exfil.scold'),
            say('tiamat.exfil.defiant'),
          ],
        },
      ],
    },
  ],
};
