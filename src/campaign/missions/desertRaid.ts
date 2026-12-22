/**
 * Campaign Mission 5 — "Desert Raid" (Surplus, the Saltblood shantytown).
 *
 * Led by TIAMAT (angry Council alien ogre-robot) with deadpan Council scolding & comedic trash-talk
 * against Hadrek Quist ("the Salt King").
 *
 * Eight full sections with checkpoints on every beat and Thermal Vision brain chip equipped:
 *   1. approach      — Dawn 3-truck convoy rollout under the Needle's Eye and over the dunes, 4 lookout posts & raiders off every crest
 *   2. the_wall      — Broadside pass along the scrap wall that hits back in three rising stages (battlements, side gates, everything), Warthog breach & dismount
 *   3. the_warren    — Multi-stage cut-your-own-way shantytown fight on foot (Wave 1 + Quist water-bounty Wave 2 horde) & optional rooftop Minigun
 *   4. pump_yard     — Fortified Pump Yard, Quist drops the 18.5 m Water Tower to flood & seal the street, 50 m dark Storm Sewer push with Thermal Vision & 3 ambush squads
 *   5. high_terraces — 3-tier vertical village ("The Perches") with watchtowers, stilted canvas tents & 21 enemies across y = 0 / 3.6 / 7.2
 *   6. salt_cave     — Subterranean sandstone cistern tunnels (y = -2.5) with timber mine-shoring & 14 cave elites
 *   7. the_plane     — Relocated northern Plane Canyon hull, 16 welded-armor guards, slammed bulkhead locks & Quist's goreable 5-outcome tail finale
 *   8. exfil         — Forecourt pickup, live cuffed Quist escort, running fight down the bypass canyon, the Brine Hauler over the dunes to the Needle's Eye & the town-flattening ending
 */
import type { Loadout, Mission, Step } from '../types';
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
  grenades: 4,
  chip: 'thermal',
};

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
            say('radio.wall.sidegates', { within: 12 }),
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
    // Section 3: The Warren (multi-stage cut-your-own-way shantytown on foot)
    // -------------------------------------------------------------------------------------------
    {
      id: 'the_warren',
      title: 'The Warren',
      checkpoint: { at: 'warrenStart', loadout: RAID_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 5, grade: 'regular' },
        { do: 'music', state: 'hard' },
        { do: 'sweep', tag: 'wall_west_top' },
        { do: 'sweep', tag: 'wall_center_top' },
        { do: 'sweep', tag: 'wall_east_top' },
        { do: 'sweep', tag: 'wall_towers_w' },
        { do: 'sweep', tag: 'wall_towers_e' },
        { do: 'sweep', tag: 'wall_reserve' },
        { do: 'banner', text: 'THE WARREN', sub: 'SHANTYTOWN // CUT YOUR OWN WAY' },
        { do: 'call', name: 'dr.warrenStart', arg: 'warrenMinigun' },
        { do: 'drop', item: 'ammo', at: 'warrenDropAmmo' },
        { do: 'drop', item: 'health', at: 'warrenDropHealth' },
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
        // Wave 1 (South/Mid Warren): 12 Saltblood raiders across shacks, alleys, and roofs
        { do: 'squad', tag: 'warren_south', men: ['trooper', 'trooper', 'gunner', 'riot'], at: 'warrenSouthPost', ensure: true },
        { do: 'squad', tag: 'warren_west_roof', men: ['trooper', 'gunner', 'sniper', 'trooper'], at: 'warrenWestRoof', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'warren_east_alley', men: ['trooper', 'gunner', 'trooper', 'riot'], at: 'warrenEastAlley', ensure: true },
        say('tiamat.warren.enter'),
        { do: 'objective', id: 'push_warren', text: 'Fight north through the Warren to the Pump Yard', at: 'pumpEntry' },
        { do: 'hint', text: 'Shack walls splinter under fire — blast through buildings, leap rooftops, or man the optional west rooftop Minigun.', seconds: 8 },
        {
          do: 'until',
          when: {
            any: [
              { all: [{ zone: 'pumpApproach' }, { kills: 6 }] },
              { cleared: ['warren_south', 'warren_west_roof', 'warren_east_alley', 'warren_bounty_w', 'warren_bounty_e', 'warren_bounty_n'] },
              { signal: 'dr:pump_reached' },
            ],
          },
        },
        { do: 'done', id: 'push_warren' },
        { do: 'goto', beat: 'pump_yard' },
      ],
      cues: [
        {
          when: { zone: 'warrenSouth' },
          run: [
            { do: 'wait', seconds: 3.0 },
            say('tiamat.warren.minigun'),
          ],
        },
        // Wave 2 (Water Bounty Horde — 12 fresh flankers & rooftop raiders + Quist/TIAMAT/Council banter)
        {
          when: { any: [{ zone: 'warrenMid' }, { cleared: ['warren_south', 'warren_west_roof', 'warren_east_alley'] }] },
          run: [
            say('quist.warren.bounty', { now: true }),
            { do: 'release', tag: 'warren_west_roof' },
            { do: 'squad', tag: 'warren_bounty_w', men: ['trooper', 'trooper', 'gunner', 'riot'], at: 'warrenBountyWest', ensure: true },
            { do: 'squad', tag: 'warren_bounty_e', men: ['trooper', 'gunner', 'brute', 'trooper'], at: 'warrenBountyEast', ensure: true },
            { do: 'squad', tag: 'warren_bounty_n', men: ['trooper', 'gunner', 'sniper', 'riot'], at: 'warrenBountyNorth', ensure: true },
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
    // Section 4: The Pump Yard & Extended 50 m Dark Storm Sewer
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
        { do: 'sweep', tag: 'warren_south' },
        { do: 'sweep', tag: 'warren_west_roof' },
        { do: 'sweep', tag: 'warren_east_alley' },
        { do: 'sweep', tag: 'warren_bounty_w' },
        { do: 'sweep', tag: 'warren_bounty_e' },
        { do: 'sweep', tag: 'warren_bounty_n' },
        { do: 'call', name: 'dr.pumpStart' },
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
        // Phase A (Pump Yard Surface): 12 fortified Saltblood pump guards
        { do: 'squad', tag: 'pump_west', men: ['trooper', 'gunner', 'warden', 'riot'], at: 'pumpWest', ensure: true },
        { do: 'squad', tag: 'pump_east', men: ['trooper', 'riot', 'sniper', 'gunner'], at: 'pumpEast', ensure: true },
        { do: 'squad', tag: 'pump_tower_guard', men: ['trooper', 'gunner', 'brute', 'warden'], at: 'pumpTowerGuard', ensure: true },
        say('tiamat.pump.enter'),
        { do: 'objective', id: 'cross_pump', text: 'Fight through the Pump Yard toward the Water Tower', at: 'waterTowerObj' },
        { do: 'until', when: { any: [{ signal: 'dr:tower_dropped' }, { zone: 'pumpTrigger' }, { zone: 'sewer' }, { zone: 'terracesEntry' }] } },
        { do: 'done', id: 'cross_pump' },
        say('quist.pump.tower', { now: true }),
        { do: 'wait', seconds: 1.6 },
        say('tiamat.pump.sewer'),
        { do: 'hint', text: 'Press [T] for your Thermal Vision brain chip — 50 m of pitch-black vaulted storm sewer ahead, packed with Saltblood ambushers!', seconds: 9 },
        { do: 'objective', id: 'enter_sewer', text: 'Drop into the west storm sewer and fight north to the exit ladder', at: 'sewerGrate' },
        { do: 'drop', item: 'health', at: 'sewerDropHealth' },
        { do: 'drop', item: 'ammo', at: 'sewerDropAmmo' },
        // Phase B (Extended Dark Storm Sewer): 3 staged underground ambush squads (11 enemies total)
        { do: 'squad', tag: 'sewer_sump', men: ['trooper', 'gunner', 'riot'], at: 'sewerSump', orders: 'ambush', ensure: true },
        { do: 'squad', tag: 'sewer_gallery', men: ['trooper', 'gunner', 'brute', 'riot', 'gunner'], at: 'sewerGallery', orders: 'ambush', ensure: true },
        { do: 'squad', tag: 'sewer_exit_guard', men: ['trooper', 'warden', 'gunner'], at: 'sewerExitGuard', orders: 'ambush', ensure: true },
        { do: 'until', when: { any: [{ zone: 'terracesEntry' }, { signal: 'dr:sewer_cleared' }] } },
        { do: 'done', id: 'enter_sewer' },
        { do: 'goto', beat: 'high_terraces' },
      ],
      cues: [
        {
          when: { zone: 'sewer' },
          run: [
            { do: 'music', state: 'easy' },
            { do: 'objective', id: 'exit_sewer', text: 'Fight through the storm sewer and climb the north ladder to the High Terraces', at: 'sewerExit' },
            say('quist.sewer.dark.1'),
            { do: 'wait', seconds: 4.5 },
            say('tiamat.sewer.ambush'),
            { do: 'wait', seconds: 4.0 },
            say('quist.sewer.dark.2'),
            say('tiamat.sewer.exit'),
          ],
        },
      ],
    },

    // -------------------------------------------------------------------------------------------
    // Section 5: The High Terraces ("The Perches" — 3-tier vertical village, y = 0 / 3.6 / 7.2)
    // -------------------------------------------------------------------------------------------
    {
      id: 'high_terraces',
      title: 'The High Terraces',
      checkpoint: { at: 'terracesStart', loadout: RAID_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'call', name: 'chip', arg: 'thermal' },
        { do: 'done', id: 'exit_sewer' },
        { do: 'sweep', tag: 'pump_west' },
        { do: 'sweep', tag: 'pump_east' },
        { do: 'sweep', tag: 'pump_tower_guard' },
        { do: 'sweep', tag: 'sewer_sump' },
        { do: 'sweep', tag: 'sewer_gallery' },
        { do: 'sweep', tag: 'sewer_exit_guard' },
        { do: 'threat', level: 6, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'banner', text: 'THE HIGH TERRACES', sub: 'THE PERCHES // VERTICAL VILLAGE' },
        { do: 'call', name: 'dr.terracesStart' },
        { do: 'drop', item: 'ammo', at: 'terracesDropAmmo' },
        { do: 'drop', item: 'health', at: 'terracesDropHealth' },
        // Hidden RGL Grenade Launcher right after emerging from the storm sewer (behind SW watchtower)
        { do: 'rack', weapon: 'mgl', at: 'secretRgl', optional: true, hidden: true, label: 'RGL GRENADE LAUNCHER' },
        // Dense vertical combat across 3 elevations (15 upfront + 6 upper-ridge cue = 21 enemies)
        { do: 'squad', tag: 'terrace_towers_low', men: ['sniper', 'gunner', 'trooper', 'sniper'], at: 'terraceTowersLow', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'terrace_tents_mid', men: ['trooper', 'trooper', 'gunner', 'sniper', 'trooper', 'gunner'], at: 'terraceTentsMid', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'terrace_courtyard', men: ['trooper', 'gunner', 'riot', 'trooper', 'brute'], at: 'terraceCourtyard', ensure: true },
        say('tiamat.terraces.start'),
        { do: 'objective', id: 'climb_terraces', text: 'Fight uphill through the High Terraces to the Salt Cave mouth', at: 'caveMouthObj' },
        { do: 'hint', text: 'Watch the upper perches — shoot out the timber legs under watchtowers and stilted tents to drop Saltblood snipers!', seconds: 8 },
        { do: 'until', when: { any: [{ zone: 'caveEntry' }, { signal: 'dr:cave_reached' }] } },
        { do: 'done', id: 'climb_terraces' },
        { do: 'goto', beat: 'salt_cave' },
      ],
      cues: [
        {
          when: { any: [{ zone: 'terraceMidZone' }, { cleared: ['terrace_courtyard', 'terrace_towers_low'] }] },
          run: [
            say('quist.terraces.mock', { now: true }),
            { do: 'squad', tag: 'terrace_upper_guard', men: ['sniper', 'gunner', 'warden', 'brute', 'sniper', 'trooper'], at: 'terraceUpperGuard', orders: 'hold', ensure: true },
            { do: 'release', tag: 'terrace_towers_low' },
            { do: 'release', tag: 'terrace_tents_mid' },
            { do: 'drop', item: 'ammo', at: 'terracesUpperAmmo' },
            say('quist.terraces.banter'),
            say('tiamat.terraces.push'),
          ],
        },
      ],
    },

    // -------------------------------------------------------------------------------------------
    // Section 6: The Salt Cave ("The Cistern Tunnels" — subterranean cavern at y = -2.5)
    // -------------------------------------------------------------------------------------------
    {
      id: 'salt_cave',
      title: 'The Salt Cave',
      checkpoint: { at: 'caveStart', loadout: RAID_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'call', name: 'chip', arg: 'thermal' },
        { do: 'sweep', tag: 'terrace_towers_low' },
        { do: 'sweep', tag: 'terrace_tents_mid' },
        { do: 'sweep', tag: 'terrace_courtyard' },
        { do: 'sweep', tag: 'terrace_upper_guard' },
        { do: 'threat', level: 7, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'banner', text: 'THE SALT CAVE', sub: 'THE CISTERN TUNNELS // SUBTERRANEAN PUSH' },
        { do: 'call', name: 'dr.caveStart' },
        { do: 'drop', item: 'ammo', at: 'caveDropAmmo' },
        { do: 'drop', item: 'health', at: 'caveDropHealth' },
        // 14 Saltblood Cave Elites across entry descent (4), main pillar chamber (6) & exit vanguard (4)
        { do: 'squad', tag: 'cave_mouth_guard', men: ['trooper', 'gunner', 'riot', 'gunner'], at: 'caveMouthGuard', orders: 'hold', ensure: true },
        say('tiamat.cave.start'),
        { do: 'objective', id: 'push_cave', text: 'Fight through the Salt Cave to emerge at the Crashed Cargo Plane', at: 'planeEntry' },
        { do: 'hint', text: 'Close-quarters cavern fight — drop the timber mine-shoring gantries and use Thermal [T] to spot elites behind the salt pillars.', seconds: 8 },
        { do: 'until', when: { any: [{ zone: 'planeForecourtZone' }, { signal: 'dr:plane_reached' }] } },
        { do: 'done', id: 'push_cave' },
        { do: 'goto', beat: 'the_plane' },
      ],
      cues: [
        {
          when: { any: [{ zone: 'caveMidZone' }, { cleared: 'cave_mouth_guard' }] },
          run: [
            say('quist.cave.warn', { now: true }),
            { do: 'squad', tag: 'cave_chamber_main', men: ['brute', 'gunner', 'gunner', 'riot', 'warden', 'trooper'], at: 'caveChamberMain', ensure: true },
            { do: 'squad', tag: 'cave_exit_ambush', men: ['warden', 'brute', 'riot', 'gunner'], at: 'caveExitAmbush', orders: 'hold', ensure: true },
            { do: 'drop', item: 'health', at: 'caveMidHealth' },
            say('tiamat.cave.push'),
          ],
        },
        {
          when: { cleared: 'cave_chamber_main' },
          run: [
            { do: 'release', tag: 'cave_exit_ambush' },
          ],
        },
      ],
    },

    // -------------------------------------------------------------------------------------------
    // Section 7: The Crashed Cargo Plane (Plane Canyon hull, bulkhead locks & Quist 5-outcome finale)
    // -------------------------------------------------------------------------------------------
    {
      id: 'the_plane',
      title: 'The Crashed Cargo Plane',
      checkpoint: { at: 'planeEntry', loadout: RAID_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'call', name: 'chip', arg: 'thermal' },
        { do: 'sweep', tag: 'cave_mouth_guard' },
        { do: 'sweep', tag: 'cave_chamber_main' },
        { do: 'sweep', tag: 'cave_exit_ambush' },
        { do: 'threat', level: 7, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'banner', text: 'THE PLANE', sub: 'HADREK QUIST // CRASHED FUSELAGE' },
        { do: 'door', door: 'plane.door1', open: 1, seconds: 0 },
        { do: 'door', door: 'plane.door2', open: 1, seconds: 0 },
        { do: 'drop', item: 'ammo', at: 'planeDropAmmo' },
        { do: 'drop', item: 'health', at: 'planeDropHealth' },
        // 16 welded-armor elite guards across forecourt, bay 1, bay 2, and tail
        { do: 'squad', tag: 'plane_forecourt', men: ['warden', 'gunner', 'riot', 'trooper'], at: 'planeForecourtGuard', ensure: true },
        { do: 'squad', tag: 'plane_bay1', men: ['warden', 'riot', 'gunner', 'trooper'], at: 'planeBay1', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'plane_bay2', men: ['brute', 'warden', 'gunner', 'riot'], at: 'planeBay2', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'plane_tail_guard', men: ['warden', 'brute', 'gunner', 'riot'], at: 'planeTailGuard', orders: 'hold', ensure: true },
        { do: 'call', name: 'dr.planeStart' },
        say('tiamat.plane.enter'),
        { do: 'objective', id: 'corner_quist', text: 'Storm the Cargo Plane and corner Hadrek Quist at the tail', at: 'quistTail' },
        { do: 'until', when: { signal: 'dr:quist_done' } },
        { do: 'done', id: 'corner_quist' },
        { do: 'wait', seconds: 2.6 },
        { do: 'goto', beat: 'exfil' },
      ],
      cues: [
        {
          when: { signal: 'dr:door1_slam' },
          run: [
            { do: 'door', door: 'plane.door1', open: 0, seconds: 0.55 },
            { do: 'release', tag: 'plane_bay1' },
            say('quist.door1', { now: true }),
            say('tiamat.door1.locked'),
          ],
        },
        {
          when: { all: [{ signal: 'dr:door1_slam' }, { any: [{ cleared: 'plane_bay1' }, { signal: 'dr:door1_open' }] }] },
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
            { do: 'call', name: 'dr.planeAdvanceTail' },
          ],
        },
        {
          when: { signal: 'dr:door2_slam' },
          run: [
            { do: 'door', door: 'plane.door2', open: 0, seconds: 0.55 },
            { do: 'release', tag: 'plane_bay2' },
            say('quist.door2', { now: true }),
            say('tiamat.door2.locked'),
          ],
        },
        {
          when: { all: [{ signal: 'dr:door2_slam' }, { any: [{ cleared: 'plane_bay2' }, { signal: 'dr:door2_open' }] }] },
          run: [
            { do: 'wait', seconds: 0.8 },
            { do: 'door', door: 'plane.door2', open: 1, seconds: 1.0 },
            { do: 'release', tag: 'plane_tail_guard' },
            say('tiamat.door2.open'),
          ],
        },
        {
          when: { zone: 'planeTail' },
          run: [
            { do: 'music', state: 'menu' },
            { do: 'hint', text: 'Quist is cornered: Hold {interact} to capture him, tap {interact} to talk, shoot him, or let him finish.', seconds: 10 },
          ],
        },
        {
          when: { signal: 'dr:quist_captured' },
          run: [say('tiamat.quist.captured')],
        },
        {
          when: { signal: 'dr:quist_killed' },
          run: [say('tiamat.quist.killed', { now: true })],
        },
        {
          when: { signal: 'dr:quist_suicide' },
          run: [say('tiamat.quist.suicide')],
        },
        {
          when: { signal: 'dr:quist_grenade_survived' },
          run: [say('tiamat.quist.grenade')],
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
        say('radio.exfil.arrive'),
        say('tiamat.exfil.board'),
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
