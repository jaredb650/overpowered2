/**
 * Every hidden system gets a voice (docs/design/squad-comms.md, "Audio highlights every system"). The armour, wound and gore code
 * already raise events; this listens to them and has the man say what just happened to him, on top of the sound it already makes.
 * Nothing here changes what anyone does, and nothing reaches into the gore or damage code: if their events change, only this file
 * follows.
 *
 *   enemy:hit        armour 'stopped' -> plateHeld, 'broken' -> plateGone, through a plate or past it on AP -> pierced;
 *                    a helmet (`result.helmet`) -> helmetHeld / helmetGone instead, said dazed (the hit rings his bell)
 *   prisoner:cuffed, prisoner:secured   the captive's own words in cuffs and on the drone's line
 *   enemy:wounded    an artery (carotid, inner thigh) -> artery, the gut or pelvis -> gut
 *   enemy:severed    an arm or a leg, while he lives -> limbLost, with the `arm` or `leg` fact
 *   enemy:condition  downed -> downed
 *   player:damaged   a bullet from a man's own gun -> playerHit ("Tagged him!")
 */
import type { GoreRegion } from '../../../characters/rig';
import type { AiWorld } from '../../aiWorld';
import type { Comms } from '../comms';
import { soldierOf, type Soldier } from '../soldier';

/** How far a shot's origin may be from a man's chest and still be his. */
const TAGGED_REACH = 2.5;
/** Seconds after a round has rung his helmet before he has anything to say about it. */
const HELMET_LATER = 2.6;
const ARTERY = new Set(['carotid', 'innerThigh']);
const GUT = new Set(['gut', 'pelvis']);
const ARM: ReadonlySet<GoreRegion> = new Set<GoreRegion>(['armL', 'forearmL', 'armR', 'forearmR', 'handL', 'handR']);
const LEG: ReadonlySet<GoreRegion> = new Set<GoreRegion>(['legL', 'shinL', 'legR', 'shinR', 'footL', 'footR']);

export function listenForWounds(w: AiWorld, comms: Comms): void {
  const events = w.ctx.events;
  /** A man still able to talk about it. */
  const live = (e: object): Soldier | null => {
    const s = soldierOf(e);
    return s && s.e.alive && !s.surrendered ? s : null;
  };
  events.on('enemy:hit', ({ enemy, damage, result }) => {
    const s = live(enemy);
    if (!s || result.killed) return;
    const plated = s.e.plates.some(p => p.hp > 0);
    // A helmet is not a plate (squad chatter 2, part A): the same hit rings his bell, so its lines are dazed ones. A round
    // through the helmet is the head wound's to voice.
    if (result.helmet) {
      const kind = result.armour === 'stopped' ? 'helmetHeld' : result.armour === 'broken' ? 'helmetGone' : null;
      if (!kind) return;
      if (!result.headStun) return void comms.say(kind, s);
      // It rang his bell: a groan is all there is for now. He says it when his head has cleared, if he is still there to.
      const uid = s.e.uid;
      comms.after(HELMET_LATER, () => { if (s.e.uid === uid && s.e.alive && s.fighting && !s.e.downed) comms.say(kind, s); });
      return;
    }
    if (result.armour === 'stopped') comms.say('plateHeld', s);
    else if (result.armour === 'broken') comms.say('plateGone', s);
    else if (result.armour === 'through' || (plated && (damage.pierces || damage.armorPiercing || damage.load === 'ap') && result.dealt > 0)) comms.say('pierced', s);
  });
  events.on('enemy:wounded', ({ enemy, zone }) => {
    const s = live(enemy);
    if (!s) return;
    if (ARTERY.has(zone)) comms.say('artery', s);
    else if (GUT.has(zone)) comms.say('gut', s);
  });
  events.on('enemy:severed', ({ enemy, region }) => {
    const s = live(enemy);
    if (!s || !(ARM.has(region) || LEG.has(region))) return;
    comms.say('limbLost', s, null, { flags: { arm: ARM.has(region), leg: LEG.has(region) } });
  });
  // "Tagged him!": the man whose round it was, if he can be told from where it came.
  events.on('player:damaged', ({ from, type }) => {
    if (!from || type !== 'bullet') return;
    let best: Soldier | null = null;
    let near = TAGGED_REACH * TAGGED_REACH;
    for (const s of w.enemies.outpost?.soldiers ?? []) {
      const d = s.fighting ? s.e.center.distanceToSquared(from) : Infinity;
      if (d < near) {
        near = d;
        best = s;
      }
    }
    if (best) comms.say('playerHit', best);
  });
  events.on('enemy:condition', ({ enemy, condition }) => {
    const s = live(enemy);
    if (s && condition === 'downed') comms.say('downed', s);
  });
  // A prisoner in cuffs, and then on the drone's line (squad chatter 2, part A: captive lines).
  events.on('prisoner:cuffed', ({ enemy }) => {
    const s = soldierOf(enemy);
    if (s?.e.alive) comms.say('cuffed', s);
  });
  events.on('prisoner:secured', ({ enemy, onFoot }) => {
    if (onFoot) return;
    const s = soldierOf(enemy);
    if (s?.e.alive) comms.say('lifted', s);
  });
}
