/**
 * The Outpost: docs/campaign/MISSION.md as rows. Beat ids are the ones the plan uses and `?beat=` takes.
 *
 * Teaching prompts are short and show keys. Each lesson says its piece once, and says it again only if the player stays stuck.
 */
import type { Beat, Cue, Loadout, Mission, RadioReplies, Step } from '../types';
import { OUTPOST_LINES } from './outpost.lines';
import { DOORS, LEVEL, MARKS, ROUTES, ZONES } from './outpost.places';

const say = (id: string, wait = false): Step => ({ do: 'say', line: `mission.${id}`, wait });
const commander = (id: string, wait = false): Step => say(`cmd.${id}`, wait);
const council = (id: string, wait = false): Step => say(`council.${id}`, wait);
const pilot = (id: string, wait = false): Step => say(`radio.${id}`, wait);
const reaction = (id: string): Step => ({ do: 'say', line: `mission.cmd.${id}`, within: 3 });
const passLine = (id: string): Step => ({ do: 'say', line: `mission.${id}`, unless: 'in.depart', within: 6 });
/** Time-critical orders and reactions interrupt the channel on every attempt. */
const order = (id: string, now: true | RadioReplies = true): Step => ({ do: 'say', line: `mission.cmd.${id}`, now, again: true });
const CLEAR_HINT: Step = { do: 'hint', text: '' };

/** Every squad on the pass. A clean sweep turns us early, stragglers never hold the flight. */
const INTRO = ['in.wall', 'in.apron', 'in.yard', 'in.road', 'in.ring', 'in.north'];

/** The kit a checkpoint promises, as the player gets further. */
const KIT = {
  issued: { weapons: ['smg', 'sprig', 'sword'], grenades: 0, mods: ['suppressor'] },
  shotgun: { weapons: ['smg', 'shotgun', 'sprig', 'sword'], grenades: 2, mods: ['suppressor'] },
  launcher: { weapons: ['rocket', 'smg', 'shotgun', 'sprig', 'sword'], grenades: 2, mods: ['suppressor'] },
  raid: { weapons: ['smg', 'shotgun', 'rocket', 'sprig', 'sword'], grenades: 3, mods: ['suppressor'] },
  // The armoury's rack hands out the autocannon, and so does this. The Sabot is first on key 4 in a wave run, but it does
  // not come with the autocannon, so the Outpost's key 4 stays the explosive cannon it was written for.
  full: { weapons: ['smg', 'shotgun', 'rocket', 'autocannon', 'sprig', 'sword'], grenades: 3, mods: ['suppressor'] },
} as const satisfies Record<string, Loadout>;

/** The armour that is on the apron from the heavy assault on. `ensure` brings it back after a restart, and leaves it alone otherwise. */
const ARMOUR = [
  { do: 'vehicle', tag: 'heavy.tank1', kind: 'tank', at: 'eastEdge', route: 'tankEast', ensure: true },
  { do: 'vehicle', tag: 'heavy.tank2', kind: 'tank', at: 'westEdge', route: 'tankWest', ensure: true },
] as const satisfies readonly Step[];
const [EAST_TANK, WEST_TANK] = ARMOUR;

/** The player has been stuck at this for a while. Re-arms on every firing, so `seconds` is also the gap between reminders. */
const nudge = (zone: string, seconds: number, text: string): Cue => ({
  when: { all: [{ zone }, { after: seconds }] },
  repeat: true,
  run: [{ do: 'hint', text, seconds: 8 }],
});

const BEATS: readonly Beat[] = [
  {
    id: 'briefing',
    title: 'Notice of Extermination',
    start: [
      { do: 'music', state: 'outpost' },
      council('brief.line'),
      council('brief.breach'),
      council('brief.officer'),
      council('brief.task'),
      council('brief.previous'),
      council('brief.thanks'),
      { do: 'cutscene', id: 'briefing' },
      { do: 'signal', name: 'briefed' },
    ],
    until: { signal: 'briefed' },
  },
  {
    id: 'insertion',
    title: 'Door gunner',
    // A restart here is a second go at the ride, not a second sitting through the notice.
    checkpoint: { at: 'lz', loadout: KIT.issued },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 1 },
      { do: 'objective', id: 'air', text: 'Sweep the wall and courtyard' },
      pilot('in.wire'),
      { do: 'vehicle', tag: 'in.parked', kind: 'tank', at: 'yardTank', state: 'parked' },
      { do: 'squad', tag: 'in.wall', men: ['trooper', 'trooper', 'brute', 'trooper'], at: 'wallWest', orders: 'hold' },
      { do: 'squad', tag: 'in.apron', men: ['trooper', 'gunner', 'trooper', 'gunner', 'trooper', 'trooper'], at: 'yardWest' },
      { do: 'ride', seat: 'doorGunner', route: 'insertion', circle: true },
      // The men the door gun did not reach have gone to ground. On foot, the player starts against three, not a garrison.
      { do: 'sweep' },
      { do: 'done', id: 'air' },
      { do: 'call', name: 'crash' },
      // Thrown clear of it, in the dark, which is how the body comes to be somewhere better than inside the airframe.
      { do: 'place', at: 'lzWake' },
      { do: 'signal', name: 'landed' },
    ],
    // The Packmule circles over whoever is left, as the call-in does. Each lot comes on as the last thins out, so the gun always has
    // somebody under it; the clocks are for a player who is not shooting.
    cues: [
      { when: { after: 2 }, run: [{ do: 'hint', text: 'Hold {fire} to fire the door gun  ·  Hold {aim} to zoom', seconds: 5 }] },
      { when: { any: [{ kills: 1 }, { after: 6 }] }, run: [passLine('cmd.in.hello')] },
      {
        when: { any: [{ kills: 4 }, { after: 11 }] },
        run: [
          passLine('cmd.in.door'),
          { do: 'squad', tag: 'in.yard', men: ['trooper', 'gunner', 'trooper', 'warden'], at: 'sandbagsWest' },
          { do: 'squad', tag: 'in.road', men: ['trooper', 'trooper', 'gunner', 'trooper'], at: 'guardPost' },
        ],
      },
      {
        when: { any: [{ kills: 11 }, { after: 21 }] },
        run: [passLine('radio.in.armour'), passLine('cmd.in.tank'), { do: 'squad', tag: 'in.ring', men: ['trooper', 'rocketeer', 'trooper', 'trooper'], at: 'apronEast' }],
      },
      {
        when: { any: [{ kills: 16 }, { after: 30 }] },
        run: [{ do: 'squad', tag: 'in.north', men: ['trooper', 'brute', 'trooper', 'gunner', 'trooper'], at: 'towerTwo' }],
      },
      // A strong pass starts the turn early. The crew can keep firing through the turn.
      { when: { all: [{ cleared: INTRO }, { not: { signal: 'in.depart' } }] }, run: [{ do: 'signal', name: 'in.depart' }, { do: 'say', line: 'mission.radio.in.clear', now: true }] },
      {
        when: { all: [{ any: [{ kills: 23 }, { after: 41 }] }, { not: { signal: 'in.depart' } }] },
        run: [
          { do: 'wait', seconds: 1.5 },
          passLine('radio.in.ground'),
          { do: 'wait', seconds: 3.5 },
          { do: 'signal', name: 'in.depart' },
        ],
      },
      { when: { signal: 'in.depart' }, run: [
        { do: 'objective', id: 'air', text: 'Cover the turn to the landing zone' },
        { do: 'call', name: 'comeAbout', arg: 'roofWest' },
      ] },
      // The missile set piece, said over what is seen: the lock as it turns onto the hot zone, then "Missile! Missile!" off the rail,
      // which brings "We're hit!" in on the hit itself.
      { when: { signal: 'ride:lock' }, run: [
        { do: 'say', line: 'mission.radio.in.lock', now: true, again: true },
        { do: 'objective', id: 'air', text: 'Missile lock · Eyes on the roof' },
      ] },
      { when: { signal: 'ride:launch' }, run: [{ do: 'say', line: 'mission.radio.in.missile', now: true, again: true }] },
      { when: { signal: 'ride:fly8' }, run: [
        { do: 'objective', id: 'air', text: 'Brace for impact' },
        { do: 'say', line: 'mission.radio.in.hit', now: true, again: true },
        commander('in.talk'),
      ] },
    ],
    until: { signal: 'landed' },
  },
  {
    id: 'lockout',
    title: 'Locked out',
    checkpoint: { at: 'lz', loadout: KIT.issued },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 1, grade: 'conscript' },
      // Straight after "Now we can talk properly", which is still being said as the ride comes down, so that it is over in the pit and
      // "Close the gate." lands as the gate does. It ends about 9 s after the crash. The pilot's sign-off goes after it: behind the
      // rental line it ended at about 14 s, and an ordinary run is at the road before that.
      commander('lz.file'),
      pilot('in.rental'),
      { do: 'objective', id: 'gate', text: 'Climb out and reach the main gate', at: 'gateMouth' },
      // They hold their fire until the player is up. Three guns on a man coming round at the bottom of a pit is a death nobody saw.
      { do: 'squad', tag: 'lz.rim', men: ['trooper', 'gunner', 'trooper'], at: 'lzRim', orders: 'hold' },
      { do: 'drop', item: 'health', at: 'lzHealth' },
    ],
    cues: [
      { when: { all: [{ zone: 'lzCut' }, { after: 1.5 }] }, run: [{ do: 'hint', text: 'Face the striped rim. Hold {forward} and press {jump} to climb out.', seconds: 6 }] },
      nudge('lzCut', 24, 'Stand against the striped wall. Hold {forward} and press {jump} to climb.'),
      { when: { zone: 'lzCut', outside: true }, run: [{ do: 'release', tag: 'lz.rim' }] },
      { when: { after: 20 }, run: [{ do: 'release', tag: 'lz.rim' }] },
      // Only a strafe-jump at the top of its speed beats the gate. The story needs them outside it.
      { when: { zone: 'gateOverrun' }, repeat: true, run: [{ do: 'place', at: 'gateMouth' }] },
      {
        when: { zone: 'gateApproach' },
        run: [
          order('lz.gate'),
          // Timed from the trigger: shut before a run with both dashes gets there.
          { do: 'door', door: 'mainGate', open: 0, seconds: 1, wait: true },
          commander('lz.hours', true),
          { do: 'done', id: 'gate' },
          // The beat ends here, so the checkpoint at the gate is saved now. A death during the call for the trucks comes back to the
          // gate, not the pit. The call is said at the top of `softskins`.
          { do: 'signal', name: 'gateShut' },
        ],
      },
    ],
    until: { signal: 'gateShut' },
  },
  {
    id: 'softskins',
    title: 'Reinforcements',
    checkpoint: { at: 'gateMouth', loadout: KIT.issued },
    start: [
      { do: 'music', state: 'outpost' },
      // The outside is where the player has the least, so it is the easiest fight on the map. The fear starts indoors.
      { do: 'threat', level: 2, grade: 'conscript' },
      { do: 'objective', id: 'trucks', text: 'Stop the east convoy and its crew' },
      { do: 'objective', id: 'guardhouse', text: 'Reach the Guardhouse for the shotgun', at: 'shotgunCrate' },
      // Those who were on the rim when the gate shut are still in it. A restart from here has to put them back.
      { do: 'squad', tag: 'lz.rim', men: ['trooper', 'gunner', 'trooper'], at: 'lzRim', ensure: true },
      { do: 'rack', weapon: 'shotgun', at: 'shotgunCrate' },
      { do: 'rack', weapon: 'judge', at: 'pumpRoof', optional: true },
      { do: 'drop', item: 'ammo', at: 'guardAmmo' },
      { do: 'drop', item: 'armor', at: 'guardArmour' },
      { do: 'drop', item: 'armor', at: 'guardArmourSouth' },
      { do: 'drop', item: 'health', at: 'guardHealth' },
      // The first truck comes once he has called for it, or it is on the road while he is still sending for it. After a restart the
      // call has been heard and holds nothing. A `wait` on a line still queued from `lockout` would not hold, so the call is said here.
      commander('lz.trucks', true),
      council('lz.account'),
      commander('soft.east'),
      { do: 'vehicle', tag: 'soft.truck1', kind: 'humvee', at: 'eastEdge', route: 'eastRoad', crew: ['trooper', 'gunner', 'trooper'], crewTag: 'soft.first' },
      // The fight's clocks run from the first truck, so however long the call holds it, the trucks are as far apart as they were.
      { do: 'signal', name: 'rolling' },
      { do: 'hint', text: 'Shoot the truck cabs or the fuel barrels beside the road.', seconds: 8 },
    ],
    cues: [
      { when: { kills: 1, tag: 'soft.first' }, run: [reaction('soft.driver')] },
      // One truck at a time. Every gun arriving at once on open ground left nothing to do but die.
      {
        when: { signal: 'rolling' },
        run: [
          { do: 'until', when: { any: [{ kills: 2, tag: 'soft.first' }, { after: 24 }] } },
          { do: 'vehicle', tag: 'soft.truck2', kind: 'truck', at: 'eastEdge', route: 'eastRoad', crew: ['trooper', 'trooper', 'trooper', 'trooper', 'gunner'], crewTag: 'soft.first' },
          { do: 'signal', name: 'secondTruck' },
        ],
      },
      { when: { kills: 3, tag: 'soft.first' }, run: [{ do: 'drill', tag: 'soft.first', drill: 'flank', line: 'mission.cmd.soft.left', within: 3 }] },
      {
        when: { signal: 'rolling' },
        run: [
          { do: 'wait', seconds: 29 },
          // A tower has no way down, so a man sent to hunt from one stays up there and works the lane.
          { do: 'squad', tag: 'soft.tower', men: ['brute'], at: 'towerTwo' },
          reaction('soft.tower'),
          { do: 'hint', text: 'Move from cover to cover to avoid fire from the tower.', seconds: 7 },
        ],
      },
      { when: { any: [{ event: 'weapon:unlocked', where: { weapon: 'shotgun' } }, { signal: 'took:shotgun' }] }, run: [{ do: 'done', id: 'guardhouse' }, { do: 'grenades', count: 2 }, { do: 'hint', text: 'Press {grenade} to throw grenades.' }] },
      {
        when: { all: [{ signal: 'secondTruck' }, { left: 2, tag: 'soft.first' }] },
        run: [
          { do: 'objective', id: 'trucks', text: 'Clear the west convoy and survivors' },
          order('soft.west'),
          { do: 'vehicle', tag: 'soft.truck3', kind: 'humvee', at: 'westEdge', route: 'westRoad', crew: ['trooper', 'gunner', 'trooper'], crewTag: 'soft.second' },
          { do: 'until', when: { any: [{ left: 1, tag: 'soft.second' }, { after: 10 }] } },
          { do: 'vehicle', tag: 'soft.truck4', kind: 'truck', at: 'westEdge', route: 'westRoad', crew: ['trooper', 'rocketeer', 'trooper'], crewTag: 'soft.second' },
          { do: 'signal', name: 'secondWave' },
        ],
      },
    ],
    until: { all: [{ signal: 'secondWave' }, { cleared: ['soft.first', 'soft.second', 'lz.rim'] }] },
  },
  {
    id: 'breather',
    title: 'The quiet road',
    checkpoint: { at: 'apronRally', loadout: KIT.shotgun },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'done', id: 'trucks' },
      { do: 'done', id: 'guardhouse' },
      // A breath is not a breath with a machine gun on it.
      { do: 'sweep', tag: 'soft.tower' },
      { do: 'drop', item: 'armor', at: 'apronAmmoWest' },
      { do: 'drop', item: 'ammo', at: 'apronAmmoEast' },
      { do: 'objective', id: 'regroup', text: 'Resupply before the counterattack', at: 'apronAmmoEast' },
      commander('soft.names', true),
      council('soft.receipts', true),
      { do: 'signal', name: 'receipts' },
    ],
    until: { all: [{ after: 10 }, { signal: 'receipts' }] },
  },
  {
    id: 'heavy',
    title: 'The heavy assault',
    checkpoint: { at: 'apronRally', loadout: KIT.shotgun },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 4, grade: 'conscript' },
      { do: 'done', id: 'regroup' },
      { do: 'objective', id: 'wreck', text: 'Evade the tanks' },
      commander('heavy.roll'),
      { do: 'banner', text: 'ARMOUR', sub: 'east road' },
      EAST_TANK,
      { do: 'vehicle', tag: 'heavy.truck1', kind: 'humvee', at: 'westEdge', route: 'westRoad', crew: ['trooper', 'gunner', 'trooper', 'trooper'], crewTag: 'heavy.men' },
      { do: 'squad', tag: 'heavy.towers', men: ['brute'], at: 'towerOne' },
      // The marker and the wreck checkpoint both give away the answer. A death mid-sentence mustn't skip it.
      { do: 'say', line: 'mission.council.heavy.salvage', wait: true, again: true },
      { do: 'objective', id: 'wreck', text: 'Find the rocket launcher at the wreck', at: 'wreckFoot' },
      { do: 'signal', name: 'toldOfWreck' },
      // Save the longer taunt for players still on the road. Give the shorter reaction room first.
      { do: 'wait', seconds: 6 },
      commander('heavy.look'),
    ],
    cues: [
      { when: { after: 11 }, run: [WEST_TANK] },
      { when: { all: [{ event: 'weapon:fired' }, { signal: 'toldOfWreck' }] }, run: [{ do: 'wait', seconds: 2 }, reaction('heavy.knock')] },
    ],
    until: { all: [{ signal: 'toldOfWreck' }, { zone: 'easternApron' }] },
  },
  {
    id: 'wreck',
    title: 'The wreck',
    checkpoint: { at: 'wreckFoot', loadout: KIT.shotgun },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 4, grade: 'conscript' },
      ...ARMOUR,
      commander('heavy.buried'),
      { do: 'squad', tag: 'wreck.guard', men: ['trooper', 'gunner', 'trooper'], at: 'apronEast' },
      { do: 'objective', id: 'wreck', text: 'Climb the wreck for the launcher', at: 'rocketRack' },
      { do: 'rack', weapon: 'rocket', at: 'rocketRack' },
      { do: 'drop', item: 'ammo', at: 'wreckAmmo' },
    ],
    cues: [
      { when: { zone: 'hullFoot' }, run: [{ do: 'hint', text: 'Stand against the hull. Hold {forward} and press {jump} twice to double jump.', seconds: 7 }] },
      nudge('hullFoot', 18, 'Start from a standstill at the hull. Hold {forward} and press {jump} twice.'),
      {
        // Landing directly on the case can also end the beat this frame.
        when: { all: [{ zone: 'wreckDeck' }, { not: { signal: 'took:rocket' } }] },
        run: [CLEAR_HINT, order('wreck.boots'), { do: 'done', id: 'wreck' }, { do: 'objective', id: 'launcher', text: 'Pick up the rocket launcher', at: 'rocketRack' }],
      },
    ],
    until: { signal: 'took:rocket' },
  },
  {
    id: 'turn',
    title: 'Turning it round',
    cutRadio: {
      replies: {
        'mission.cmd.heavy.buried': 'mission.cmd.wreck.regret',
        'mission.cmd.wreck.boots': 'mission.cmd.wreck.regret',
      },
      otherwise: 'mission.cmd.wreck.changes',
    },
    checkpoint: { at: 'wreckDeck', loadout: KIT.launcher },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 4, grade: 'conscript' },
      ...ARMOUR,
      { do: 'done', id: 'wreck' },
      { do: 'done', id: 'launcher' },
      { do: 'objective', id: 'armour', text: 'Destroy both tanks on the road' },
      { do: 'call', name: 'mark', arg: 'heavy.tank1' },
      { do: 'call', name: 'mark', arg: 'heavy.tank2' },
      { do: 'call', name: 'mark', arg: 'turn.chopper' },
      // The first kill cuts these off with the order to launch the gunship.
      { do: 'say', line: 'mission.cmd.turn.spread', within: 11 },
      { do: 'say', line: 'mission.council.wreck.balance', within: 11 },
      { do: 'hint', text: 'Hit the tank directly with a rocket. Aim for the tracks or hull.', seconds: 10 },
      { do: 'field', answer: 'spread' },
    ],
    cues: [
      // Before the kill's own line, which fires on the same frame: the chopper is on its way as he calls it.
      {
        when: { any: [{ cleared: 'heavy.tank1' }, { cleared: 'heavy.tank2' }] },
        run: [
          { do: 'objective', id: 'armour', text: 'Destroy the remaining armour and gunship' },
          order('turn.bird', {
            'mission.cmd.wreck.regret': 'mission.cmd.turn.already',
            'mission.cmd.wreck.changes': 'mission.cmd.turn.already',
            'mission.cmd.turn.spread': 'mission.cmd.turn.already',
          }),
          { do: 'vehicle', tag: 'turn.chopper', kind: 'chopper', at: 'skyNorth', route: 'chopper' },
          { do: 'vehicle', tag: 'turn.truck', kind: 'humvee', at: 'eastEdge', route: 'eastRoad', crew: ['trooper', 'trooper', 'gunner', 'warden'], crewTag: 'turn.men' },
        ],
      },
      { when: { any: [{ kills: 1, tag: 'heavy.tank1' }, { kills: 1, tag: 'heavy.tank2' }] }, run: [reaction('turn.forty')] },
      // Nothing else on this map can hurt a tank, so running out of rockets must never be the end of the mission.
      { when: { all: [{ ammo: 'rocket', under: 4 }, { after: 11 }] }, repeat: true, run: [{ do: 'drop', item: 'ammo', at: 'wreckAmmo' }, { do: 'drop', item: 'ammo', at: 'apronAmmoEast' }, { do: 'drop', item: 'ammo', at: 'apronAmmoWest' }, { do: 'hint', text: 'Resupply on the wreck or at the yellow squares on the apron.', seconds: 6 }] },
      { when: { kills: 1, tag: 'turn.chopper' }, run: [reaction('turn.form')] },
      {
        when: { cleared: ['heavy.tank1', 'heavy.tank2', 'turn.chopper'] },
        run: [
          { do: 'done', id: 'armour' },
          order('turn.bulwark'),
          { do: 'objective', id: 'bulwark', text: 'Destroy Bulwark in the gate', at: 'gateMouth' },
          { do: 'door', door: 'mainGate', open: 0.6 },
          { do: 'vehicle', tag: 'turn.bulwark', kind: 'tank', at: 'gateInside', route: 'gateTank', holds: 'gateHold' },
          { do: 'drop', item: 'ammo', at: 'gateAmmo' },
        ],
      },
    ],
    until: { cleared: 'turn.bulwark' },
  },
  {
    id: 'breach',
    title: 'The breach',
    cutRadio: { replies: { 'mission.cmd.turn.bulwark': 'mission.cmd.turn.doorstop' }, otherwise: 'mission.cmd.turn.jammed' },
    checkpoint: { at: 'gateMouth', loadout: KIT.launcher },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'done', id: 'bulwark' },
      // Already there if the player just made it. A restart from here has to put it back, or the gate has nothing jamming it.
      { do: 'vehicle', tag: 'turn.bulwark', kind: 'tank', at: 'gateHold', state: 'wrecked' },
      council('turn.fine'),
      { do: 'threat', level: 5 },
      { do: 'objective', id: 'citadel', text: 'Vault the tank and slide under the blast door', at: 'sallyHall' },
      { do: 'hint', text: 'Hold {forward} and press {jump} twice to jump over the tank.', seconds: 5 },
      { do: 'squad', tag: 'breach.west', men: ['trooper', 'brute', 'trooper'], at: 'sandbagsWest', orders: 'hold' },
      { do: 'squad', tag: 'breach.east', men: ['gunner', 'trooper', 'riot'], at: 'sandbagsEast', orders: 'hold' },
    ],
    cues: [
      { when: { zone: 'gateYard' }, run: [{ do: 'release', tag: 'breach.west' }, { do: 'release', tag: 'breach.east' }] },
      {
        when: { zone: 'blastLine' },
        run: [
          order('breach.seal'),
          { do: 'hint', text: 'Run toward the blast door and press {slide} to slide under it.', seconds: 6 },
          { do: 'door', door: 'blastDoor', open: 0 },
          { do: 'signal', name: 'sealing' },
        ],
      },
      // They still have men out here, so it comes up again: only as far as a body on the floor, so the lesson stands.
      {
        // Start the retry clock at the trigger, even if they spent a minute outside.
        when: { signal: 'sealing' },
        repeat: true,
        // The signal goes again at the end because a repeating cue is armed afresh, and a miss must never be the last chance.
        run: [{ do: 'wait', seconds: 6 }, { do: 'door', door: 'blastDoor', open: 0.4, seconds: 1.2 }, { do: 'hint', text: 'Run at the opening and press {slide} to slide under the door.', seconds: 5 }, { do: 'wait', seconds: 4 }, { do: 'door', door: 'blastDoor', open: 0, seconds: 1.2 }, { do: 'signal', name: 'sealing' }],
      },
    ],
    until: { zone: 'sallyHall' },
  },
  {
    id: 'barracks',
    title: 'The barracks',
    cutRadio: { replies: { 'mission.cmd.breach.seal': 'mission.cmd.breach.floor' }, otherwise: 'mission.cmd.breach.under' },
    checkpoint: { at: 'sallyHall', loadout: KIT.raid },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'done', id: 'citadel' },
      CLEAR_HINT,
      { do: 'door', door: 'blastDoor', open: 0, seconds: 0.2 },
      { do: 'sweep' },
      { do: 'objective', id: 'way', text: 'Wait for the west shutter', at: 'coolantNear' },
      commander('breach.locked', true),
      { do: 'call', name: 'lights', arg: 'emergency' },
      commander('bar.lights'),
      { do: 'wait', seconds: 0.75 },
      { do: 'door', door: 'sallyWest', open: 1 },
      { do: 'objective', id: 'way', text: 'Cut through the bunks to Coolant Hall', at: 'coolantNear' },
      { do: 'field', answer: 'crossfire' },
      { do: 'squad', tag: 'bar.pin', men: ['brute', 'trooper', 'trooper'], at: 'corridorMg', orders: 'hold' },
      { do: 'squad', tag: 'bar.flank', men: ['trooper', 'gunner', 'gunner', 'trooper'], at: 'northCorridorEast', orders: 'hold' },
      { do: 'squad', tag: 'bar.bunks', men: ['gunner', 'riot', 'trooper'], at: 'bunkFour', orders: 'hold' },
      { do: 'drop', item: 'health', at: 'barracksHealth' },
      { do: 'hint', text: 'Press {sonar} to reveal enemies in the dark.', seconds: 8 },
    ],
    cues: [
      {
        when: { zone: 'southCorridor' },
        run: [
          { do: 'call', name: 'lights', arg: 'normal' },
          commander('bar.circle'),
          { do: 'release', tag: 'bar.pin' },
          { do: 'wait', seconds: 3 },
          { do: 'drill', tag: 'bar.pin', drill: 'baseOfFire' },
          { do: 'drill', tag: 'bar.flank', drill: 'flank', line: 'mission.cmd.bar.pin', within: 3 },
          { do: 'release', tag: 'bar.flank' },
          { do: 'hint', text: 'A straight corridor is a death trap. Go round through the bunks.', seconds: 7 },
        ],
      },
      { when: { zone: 'bunks' }, run: [{ do: 'release', tag: 'bar.bunks' }, { do: 'wait', seconds: 3 }, reaction('bar.tired')] },
    ],
    // Whoever leaves men alive behind them still moves on: the rest of the raid is on the far side of that door.
    until: { any: [{ all: [{ cleared: ['bar.pin', 'bar.flank', 'bar.bunks'] }, { zone: 'northCorridor' }] }, { zone: 'coolantNear' }] },
  },
  {
    id: 'coolant',
    title: 'The bridge that went',
    checkpoint: { at: 'coolantNear', loadout: KIT.raid },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'done', id: 'way' },
      { do: 'objective', id: 'across', text: 'Double jump and dash across the gap', at: 'coolantFar' },
      { do: 'squad', tag: 'cool.sniper', men: ['sniper'], at: 'coolantFar', orders: 'hold' },
      { do: 'drop', item: 'armor', at: 'coolantArmor' },
    ],
    cues: [
      {
        when: { zone: 'coolantNear' },
        run: [
          // Lead with the boast at the lip so even a running jump can interrupt it.
          commander('cool.audit'),
          { do: 'release', tag: 'cool.sniper' },
          council('cool.dash'),
          // Both dashes, because that is the jump a person can make. One only crosses from the last metre of the lip.
          { do: 'hint', text: 'Run to the edge. Press {jump} twice, then press {dash} twice at the top of the jump.', seconds: 10 },
        ],
      },
      nudge('coolantPit', 6, 'Take a running start. Press {jump} twice to double jump, then {dash} twice in midair.'),
    ],
    until: { zone: 'coolantFar' },
  },
  {
    id: 'gallery',
    title: 'The cable gallery',
    cutRadio: {
      replies: {
        'mission.cmd.cool.audit': 'mission.cmd.cool.exception',
        'mission.council.cool.dash': 'mission.council.cool.demonstrated',
      },
    },
    checkpoint: { at: 'galleryNear', loadout: KIT.raid },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'done', id: 'across' },
      CLEAR_HINT,
      // The far deck is through a wall from here, so the marker shows the way down first.
      { do: 'objective', id: 'gallery', text: 'Take the stairs down to the gallery', at: 'galleryStairs' },
    ],
    cues: [
      {
        when: { zone: 'galleryNear' },
        run: [
          { do: 'objective', id: 'gallery', text: 'Wall-run along the lit wall', at: 'galleryFar' },
          commander('gal.walkway'),
          council('gal.walls'),
          { do: 'hint', text: 'Hold {forward} and press {jump} toward the lit wall. Press {jump} to leap off, then {jump} again in midair.', seconds: 12 },
        ],
      },
      nudge('galleryTrench', 6, 'Hold {forward} to run along the lit wall. Press {jump} to leap off, then {jump} again in midair.'),
    ],
    until: { zone: 'galleryFar' },
  },
  {
    id: 'mess',
    title: 'The mess hall',
    cutRadio: {
      replies: {
        'mission.cmd.gal.walkway': 'mission.cmd.gal.remove',
        'mission.council.gal.walls': 'mission.cmd.gal.boots',
      },
      otherwise: 'mission.cmd.gal.what',
    },
    checkpoint: { at: 'galleryFar', loadout: KIT.raid },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'done', id: 'gallery' },
      CLEAR_HINT,
      { do: 'sweep' },
      { do: 'threat', level: 6 },
      { do: 'field', answer: 'hiders' },
      { do: 'objective', id: 'mess', text: 'Go upstairs through the kitchen', at: 'messFloor' },
      { do: 'squad', tag: 'mess.floor', men: ['trooper', 'gunner', 'trooper', 'gunner'], at: 'messFloor', orders: 'ambush' },
      { do: 'squad', tag: 'mess.west', men: ['trooper', 'trooper', 'brute'], at: 'messWest', orders: 'ambush' },
      { do: 'squad', tag: 'mess.east', men: ['riot', 'gunner', 'trooper'], at: 'messEast', orders: 'ambush' },
      { do: 'rack', weapon: 'kiln', at: 'kilnRack', optional: true, mods: ['kilnTank', 'kilnNozzle'] },
      // Here and not at the door: anyone running reaches the first of them before a line said in the room has finished.
      commander('mess.hold'),
    ],
    cues: [
      // The floor first and the sides a beat later. All ten on one frame is a firing squad with nothing to read and nowhere to go.
      // They go when he has said it, however long the lines before it ran, and on every try.
      {
        when: { zone: 'messHall' },
        run: [
          { do: 'objective', id: 'mess', text: 'Enter through either kitchen door', at: 'messFloor' },
          { do: 'wait', seconds: 2.2 },
          { do: 'say', line: 'mission.cmd.mess.now', now: true, wait: true, again: true },
          { do: 'release', tag: 'mess.floor' },
          { do: 'wait', seconds: 1.4 },
          { do: 'release', tag: 'mess.west' },
          { do: 'wait', seconds: 1.6 },
          { do: 'release', tag: 'mess.east' },
        ],
      },
      { when: { zone: 'diningRoom' }, run: [{ do: 'objective', id: 'mess', text: 'Clear the mess hall' }] },
    ],
    until: { cleared: ['mess.floor', 'mess.west', 'mess.east'] },
  },
  {
    id: 'armoury',
    title: 'The armoury',
    checkpoint: { at: 'armoury', loadout: KIT.raid },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'done', id: 'mess' },
      { do: 'objective', id: 'arm', text: 'Take the autocannon', at: 'autocannonRack' },
      { do: 'rack', weapon: 'autocannon', at: 'autocannonRack' },
      { do: 'drop', item: 'health', at: 'armouryHealth' },
      { do: 'drop', item: 'armor', at: 'armouryArmor' },
      commander('mess.yesterday', true),
    ],
    cues: [
      { when: { signal: 'took:autocannon' }, run: [
        { do: 'done', id: 'arm' }, order('arm.mine', { 'mission.cmd.mess.yesterday': 'mission.cmd.arm.inventory' }), council('arm.take'),
        { do: 'objective', id: 'plates', text: 'Get ready at the south shutter', at: 'plateWest' },
        { do: 'wait', seconds: 5 }, { do: 'signal', name: 'armed' },
      ] },
    ],
    until: { signal: 'armed' },
  },
  {
    id: 'plates',
    title: 'Second Platoon',
    checkpoint: { at: 'armoury', loadout: KIT.full },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 7 },
      commander('plate.walk'),
      { do: 'door', door: 'armourySouth', open: 1 },
      { do: 'door', door: 'guardNorth', open: 1 },
      { do: 'door', door: 'sallyEast', open: 1 },
      { do: 'objective', id: 'plates', text: 'Break Second Platoon in Plate Hall', at: 'plateWest' },
      { do: 'hint', text: 'Hit armoured soldiers directly with rockets. The blast catches nearby enemies.', seconds: 10 },
      { do: 'squad', tag: 'plate.front', men: ['brute', 'brute'], at: 'plateWest' },
      { do: 'squad', tag: 'plate.back', men: ['trooper', 'trooper', 'warden', 'gunner'], at: 'plateWest', light: true },
      { do: 'until', when: { any: [{ left: 1, tag: 'plate.front' }, { after: 9 }] } },
      { do: 'squad', tag: 'plate.round', men: ['brute', 'trooper', 'gunner'], at: 'guardRoom' },
    ],
    cues: [
      { when: { zone: 'plateFloor' }, run: [{ do: 'objective', id: 'plates', text: 'Break Second Platoon in Plate Hall' }] },
      { when: { kills: 1, tag: 'plate.front' }, run: [reaction('plate.cost')] },
      { when: { cleared: ['plate.front', 'plate.back', 'plate.round'] }, run: [{ do: 'done', id: 'plates' }, { do: 'say', line: 'mission.cmd.plate.report', now: true, wait: true }, { do: 'signal', name: 'platoonGone' }] },
    ],
    until: { signal: 'platoonGone' },
  },
  {
    id: 'stack',
    title: 'The Stack',
    checkpoint: { at: 'stackFloor', loadout: KIT.full },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 8 },
      { do: 'call', name: 'op.stageCommander' },
      { do: 'objective', id: 'climb', text: 'Climb two levels to the War Room', at: 'warRoomDoor' },
      commander('stack.above'),
      { do: 'squad', tag: 'stack.base', men: ['trooper', 'gunner', 'trooper'], at: 'stackBase' },
      { do: 'squad', tag: 'stack.lower', men: ['trooper', 'brute', 'rocketeer', 'trooper'], at: 'stackLower', orders: 'hold' },
      { do: 'squad', tag: 'stack.upper', men: ['sniper', 'trooper', 'gunner', 'riot'], at: 'stackUpper', orders: 'hold' },
      { do: 'drop', item: 'health', at: 'stackHealth' },
      { do: 'hint', text: 'Take the stairs or press {jump} at each wall to climb the corner shaft.', seconds: 9 },
    ],
    cues: [
      { when: { after: 15 }, run: [reaction('stack.posts')] },
      { when: { after: 45 }, run: [reaction('stack.pension')] },
      { when: { left: 1, tag: 'stack.base' }, run: [{ do: 'release', tag: 'stack.lower' }] },
      { when: { left: 2, tag: 'stack.lower' }, run: [{ do: 'release', tag: 'stack.upper' }] },
    ],
    until: { zone: 'stackTop' },
  },
  {
    id: 'commander',
    title: 'The Commander',
    checkpoint: { at: 'warRoomDoor', loadout: KIT.full },
    start: [
      { do: 'music', state: 'outpost' },
      { do: 'threat', level: 9 },
      { do: 'sweep' },
      { do: 'done', id: 'climb' },
      commander('boss.stores'),
      { do: 'objective', id: 'boss', text: 'Confront the Commander behind the glass', at: 'warRoom' },
      { do: 'call', name: 'op.commanderIntro' },
    ],
    cues: [
      {
        when: { signal: 'op:glassShattered' },
        run: [
          { do: 'call', name: 'shatter', arg: 'warGlass' },
          { do: 'door', door: 'warGlass', open: 1, seconds: 0 },
        ],
      },
      {
        when: { signal: 'op:retreat' },
        run: [
          { do: 'door', door: 'warRoomStairs', open: 1 },
          { do: 'objective', id: 'boss', text: 'Through the glass · Take the left stairs', at: 'roofMast' },
        ],
      },
    ],
    until: { all: [{ signal: 'op:rooftopReady' }, { zone: 'commsRoof' }] },
  },
  {
    id: 'rooftop',
    title: 'Last transmission',
    checkpoint: { at: 'roofEntry', loadout: KIT.full },
    start: [
      { do: 'music', state: 'commander' },
      { do: 'threat', level: 9 },
      { do: 'call', name: 'op.rooftop' },
      { do: 'objective', id: 'boss', text: 'Destroy the Commander’s exosuit' },
      { do: 'drop', item: 'ammo', at: 'roofAmmo' },
      { do: 'drop', item: 'health', at: 'roofHealth' },
      { do: 'drop', item: 'armor', at: 'roofWest' },
      commander('boss.roof'),
    ],
    cues: [
      { when: { all: [{ signal: 'op:shield' }, { not: { signal: 'op:phase3' } }] }, run: [reaction('boss.shield')] },
      { when: { signal: 'op:phase2' }, run: [
        reaction('boss.charge'),
        { do: 'squad', tag: 'boss.east', men: ['gunner', 'trooper', 'trooper'], at: 'roofEast' },
        { do: 'banner', text: 'REINFORCEMENTS', sub: 'east dish' },
      ] },
      {
        when: { signal: 'op:phase3' },
        run: [
          { do: 'say', line: 'mission.council.boss.hours', now: true },
          { do: 'hint', text: 'Lure the Commander into a red circle, then press {dash} to escape.', seconds: 5 },
        ],
      },
      { when: { signal: 'op:eject' }, run: [
        { do: 'sweep', tag: 'boss.east' },
        { do: 'objective', id: 'boss', text: 'Track the ejecting Commander' },
      ] },
      { when: { signal: 'op:exploded' }, run: [order('boss.broken')] },
      { when: { signal: 'op:landed' }, run: [
        { do: 'objective', id: 'boss', text: 'Finish the Commander' },
        { do: 'say', line: 'mission.cmd.boss.wait', again: true, unless: 'op:finishing' },
        { do: 'wait', seconds: 8 },
        { do: 'say', line: 'mission.cmd.boss.sign', again: true, unless: 'op:finishing' },
        { do: 'wait', seconds: 9 },
        { do: 'say', line: 'mission.cmd.boss.boots', again: true, unless: 'op:finishing' },
      ] },
      { when: { all: [{ ammo: 'rocket', under: 3 }, { after: 14 }] }, repeat: true, run: [{ do: 'drop', item: 'ammo', at: 'roofAmmo' }] },
    ],
    until: { signal: 'op:bossDead' },
  },
  {
    id: 'ending',
    title: 'Notice of Completion',
    // He is dead. Whatever is still landing on the roof must not bring him back.
    checkpoint: { at: 'roofMast', loadout: KIT.full },
    start: [
      { do: 'sweep' },
      { do: 'done', id: 'boss' },
      { do: 'call', name: 'op.hideBoss' },
      { do: 'music', state: 'outpost' },
      { do: 'wait', seconds: 1.2 },
      council('end.complete'),
      council('end.fee'),
      pilot('end.walk'),
      council('end.retained'),
      { do: 'cutscene', id: 'ending' },
      { do: 'finish' },
    ],
    // He is in no state to greet anyone.
    redeployLines: ['mission.council.redeploy.fee', 'mission.council.redeploy.keep'],
  },
];

export const OUTPOST: Mission = {
  id: 'outpost',
  title: 'The Outpost',
  unlocks: true,
  // The armour encounters require a fight, and Bulwark's wreck opens the gate.
  allowVehicleHijack: false,
  loadout: KIT.issued,
  zones: ZONES,
  marks: MARKS,
  routes: ROUTES,
  doors: DOORS,
  cutscenes: {
    briefing: {
      shots: [
        // Pull back from Packmule's door to reveal the compound below the tail.
        { from: [-124, 51, 194], via: [-106, 48, 159], to: [-65, 49, 129], lookFrom: [-109, 49, 194], lookTo: [-35, 30, 82], seconds: 6.6, fov: 47, fadeIn: 0.65, caption: 'The Outpost', outpost: 'inbound' },
        { from: [-49, 12, 24], via: [-29, 7, 34], to: [-9, 5, 25], lookFrom: [-38, 8, 12], lookTo: [0, 5, 12], seconds: 4.6, fov: 53, caption: 'Form 7742-C   /   Notice of extermination' },
        { from: [19, 32, -94], via: [8, 28, -90], to: [-5, 21, -85], lookFrom: [0, 23, -70], lookTo: [0, 17, -66], seconds: 3.4, fov: 46 },
        // Meet his eye on "declined to sign", then cut on his order to the men running out of the gate.
        { from: [-2, 11.8, -52], via: [-1, 11.45, -61], to: [0.45, 11.45, -64.5], lookFrom: [0, 11.4, -67.4], lookTo: [0, 11.42, -67.4], seconds: 3.4, fov: 38, caption: 'Target   /   Commanding officer' },
        { from: [0.72, 11.45, -65.4], to: [-0.22, 11.52, -65.94], lookFrom: [0, 11.45, -67.4], lookTo: [0, 11.53, -67.4], seconds: 4.4, fov: 32, outpost: 'point' },
        { from: [0, 0.58, 17], via: [0.3, 0.65, 19], to: [0, 1.2, 23], lookFrom: [0, 1.7, 10], lookTo: [0, 1.25, 19], seconds: 4.1, fov: 61, outpost: 'scramble' },
        { from: [57, 14, 64], via: [69, 6, 68], to: [78, 6.5, 75], lookFrom: [84, 3, 84], lookTo: [86, 4.5, 84], seconds: 5.2, fov: 48, caption: 'Previous contractor   /   File closed' },
        { from: [84.4, 8.8, 86.8], to: [85.65, 6.38, 86.8], lookFrom: [86.79, 4.34, 84.96], lookTo: [86.86, 4.38, 85.12], seconds: 2.6, fov: 34 },
        { from: [73, 34, 111], via: [36.8, 32.2, 85.3], to: [3.8, 31.9, 70.55], lookFrom: [72, 31.9, 97], lookTo: [4.5, 31.55, 68.25], seconds: 4.4, fov: 49, fadeOut: 0.8, caption: 'Packmule 2-2   /   Inbound', outpost: 'boarding' },
      ],
      figure: { at: [0, LEVEL.command, -67.4], yaw: 0 },
    },
    ending: {
      shots: [
        { from: [-8, 15, -65], via: [-10, 18, -59], to: [1, 21, -56], lookFrom: [0, 17, -70], lookTo: [0, 20, -70], seconds: 4.6, fov: 52, fadeIn: 0.55, caption: 'Comms roof   /   Signal lost' },
        { from: [5, 27, -81], via: [17, 34, -71], to: [29, 41, -47], lookFrom: [0, 16, -66], lookTo: [0, 3, 12], seconds: 5.7, fov: 48 },
        // Cut to each deduction as she reads it.
        { from: [-41, 5, 96], via: [-38, 4, 98], to: [-32, 3, 98], lookFrom: [-32, 0, 86], lookTo: [-32, -1, 86], seconds: 2, fov: 48, caption: 'Packmule 2-2   /   Write-off', outpost: 'crash' },
        { from: [-7, 3, 32], via: [-3, 2.2, 30], to: [1, 2, 28], lookFrom: [0, 4.6, 12], lookTo: [0, 4, 12], seconds: 1.4, fov: 43 },
        { from: [85.65, 6.38, 86.8], to: [84.4, 8.8, 86.8], lookFrom: [86.86, 4.38, 85.12], lookTo: [86.79, 4.34, 84.96], seconds: 2.6, fov: 34 },
        { from: [88, 9, 92], via: [73, 13, 100], to: [54, 17, 101], lookFrom: [67, 4, 72], lookTo: [0, 4, 28], seconds: 2.4, fov: 55 },
        { from: [-27, 8, 93], via: [-18, 7, 101], to: [-3, 8, 109], lookFrom: [-47, 14, 58], lookTo: [62, 32, 116], seconds: 4.8, fov: 48, caption: 'Packmule 2-3   /   Outbound', outpost: 'leaving' },
        // Reverse the briefing's push in. His post behind the glass is empty.
        { from: [-0.22, 11.52, -65.94], to: [-1, 11.6, -56], lookFrom: [0, 11.53, -67.4], lookTo: [0, 11.4, -67.4], seconds: 3.4, fov: 38 },
        { from: [-32, 32, 96], via: [-51, 56, 123], to: [-93, 84, 174], lookFrom: [0, 2, 12], lookTo: [0, 0, -12], seconds: 6.7, fov: 49, fadeOut: 1.6, caption: 'Form 7742-C   /   Account settled' },
      ],
      endsBlack: true,
    },
  },
  lines: OUTPOST_LINES,
  redeployLines: ['mission.council.redeploy.fee', 'mission.cmd.redeploy.another', 'mission.council.redeploy.keep', 'mission.cmd.redeploy.told'],
  // The crash call continues into the pit. Everywhere else the new objective takes the radio.
  beats: BEATS.map(beat => ({ cutRadio: beat.id !== 'lockout', ...beat })),
};
