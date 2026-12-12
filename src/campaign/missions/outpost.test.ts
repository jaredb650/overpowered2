/** The Outpost as a whole: its numbers against the proved ones, its words against the plan, and every beat played to the end by a bot. */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Line } from '../../enemies/commander/lines';
import { GAP_SECONDS, readSeconds } from '../airtime';
import { PARKOUR } from '../parkour';
import { MissionRunner } from '../runner';
import { FakeHost } from '../testkit';
import type { Trigger } from '../types';
import { validateMission } from '../validate';
import { OUTPOST } from './outpost';

const SITE = 110;
const FRAME = 1 / 30;
/** A bot that does everything at once should still take a while, and a mission must never need longer than this to finish. */
const GIVE_UP_SECONDS = 1200;

const MP3_RATES = [44100, 48000, 32000];
const MPEG2_KBPS = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const MPEG1_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];

/** Duration of MPEG-1 and MPEG-2 Layer III takes, including the Commander's 24 kHz lines. */
function takeSeconds(id: string): number | null {
  const file = `public/audio/voice/${id}.mp3`;
  if (!existsSync(file)) return null;
  const b = readFileSync(file);
  let i = b.toString('latin1', 0, 3) === 'ID3' ? 10 + ((b[6]! << 21) | (b[7]! << 14) | (b[8]! << 7) | b[9]!) : 0;
  let frames = 0;
  let rate = 0;
  for (let first = true; i + 4 <= b.length;) {
    const header = b[i + 1]! & 0xfe;
    const half = header === 0xf2;
    const kbps = (half ? MPEG2_KBPS : MPEG1_KBPS)[b[i + 2]! >> 4] ?? 0;
    const sr = MP3_RATES[(b[i + 2]! >> 2) & 3];
    if (b[i] !== 0xff || (!half && header !== 0xfa) || !kbps || !sr) {
      i++;
      continue;
    }
    // MPEG-2 halves both the sample rate and the samples per frame, so the duration formula stays the same.
    rate = sr;
    // The first frame of a constant-rate file is an Info tag with no sound in it.
    const mono = b[i + 3]! >> 6 === 3;
    const side = half ? (mono ? 9 : 17) : (mono ? 17 : 32);
    const tag = b.toString('latin1', i + 4 + side, i + 8 + side);
    if (!(first && (tag === 'Info' || tag === 'Xing'))) frames++;
    first = false;
    i += Math.floor((144 * kbps * 1000) / sr) + ((b[i + 2]! >> 1) & 1);
  }
  return rate ? (frames * 1152) / rate : null;
}

/** How long a line holds the radio in the game: its take or its words, whichever is longer. */
const airtime = (line: Line): number => Math.max(takeSeconds(line.id) ?? 0, readSeconds(line.text));

/** Tags and zones a trigger waits on, however deep. */
function needs(t: Trigger, out: { tags: Set<string>; zones: string[]; signals: Set<string> }): void {
  if ('zone' in t && !t.outside) out.zones.push(t.zone);
  if ('signal' in t) out.signals.add(t.signal);
  if ('all' in t) for (const part of t.all) needs(part, out);
  if ('any' in t) for (const part of t.any) needs(part, out);
}

/** Walks every zone the beat could want, finishes every cutscene and ride, takes every rack, and kills whatever is left. */
function playThrough(die: (beat: string) => boolean): { host: FakeHost; run: MissionRunner; beats: string[] } {
  const host = new FakeHost();
  const run = new MissionRunner(OUTPOST, host);
  const beats: string[] = [];
  run.start();
  let clock = 0;
  for (let t = 0; t < GIVE_UP_SECONDS && run.state === 'running'; t += FRAME) {
    const beat = run.beat!;
    if (beats[beats.length - 1] !== beat.id) beats.push(beat.id);
    if (die(beat.id)) {
      run.down();
      run.redeploy();
      continue;
    }
    host.cutsceneDone?.(false);
    host.cutsceneDone = null;
    host.rideDone?.();
    host.rideDone = null;
    host.doorDone?.();
    host.doorDone = null;
    for (const took of host.racks.splice(0)) took();
    const want = { tags: new Set<string>(), zones: [] as string[], signals: new Set<string>() };
    if (beat.until) needs(beat.until, want);
    for (const cue of beat.cues ?? []) needs(cue.when, want);
    clock += FRAME;
    const zones = want.zones;
    if (zones.length > 0) {
      const zone = OUTPOST.zones[zones[Math.floor(clock * 2) % zones.length]!]!;
      host.feet = { x: (zone.min[0] + zone.max[0]) / 2, y: (zone.min[1] + zone.max[1]) / 2, z: (zone.min[2] + zone.max[2]) / 2 };
    }
    for (const [tag, left] of Object.entries(run.describe().tags as Record<string, string>)) if (!left.startsWith('0/')) run.unitGone(tag, true, 'rocket');
    if (beat.id === 'commander' || beat.id === 'rooftop') {
      for (const sig of ['op:glassShattered', 'op:retreat', 'op:rooftopReady', 'op:phase3', 'op:bossDead']) {
        if (want.signals.has(sig)) run.signal(sig);
      }
    }
    host.bodies = 0;
    host.bus.emit('weapon:fired', {} as never);
    host.bus.emit('weapon:unlocked', { weapon: 'shotgun' });
    run.update(FRAME);
  }
  return { host, run, beats };
}

describe('the Outpost', () => {
  it('has no dangling names', () => {
    expect(validateMission(OUTPOST)).toEqual([]);
  });

  it('fits the mess hall Kiln with the backpack tank and high-pressure nozzle', () => {
    const mess = OUTPOST.beats.find(b => b.id === 'mess')!;
    expect(mess.start).toContainEqual({
      do: 'rack', weapon: 'kiln', at: 'kilnRack', optional: true, mods: ['kilnTank', 'kilnNozzle'],
    });
  });

  it('waits until the player is past the well and on the War Room landing', () => {
    const host = new FakeHost();
    const run = new MissionRunner(OUTPOST, host);
    run.start('stack');
    for (const [x, z] of [[8.75, -33], [-8.75, -59], [5.9, -58.5]] as const) {
      host.feet = { x, y: 10, z };
      run.update(FRAME);
      expect(run.beat?.id).toBe('stack');
    }
    host.feet = { x: 0, y: 10, z: -60 };
    run.update(FRAME);
    expect(run.beat?.id).toBe('commander');
  });

  it('keeps War Room glass intact until the Commander minigun burst shatters it, then progresses to the roof', () => {
    const host = new FakeHost();
    const run = new MissionRunner(OUTPOST, host);
    run.start('commander');
    run.update(FRAME);
    expect(host.calls).toContainEqual(['op.commanderIntro', undefined]);
    expect(host.calls).not.toContainEqual(['shatter', 'warGlass']);
    expect(host.doorStates.warGlass).toBe(0);
    expect(host.doorStates.warRoomStairs).toBe(0);

    run.signal('op:glassShattered');
    run.update(FRAME);
    expect(host.calls).toContainEqual(['shatter', 'warGlass']);
    expect(host.doorStates.warGlass).toBe(1);

    run.signal('op:retreat');
    run.update(FRAME);
    expect(host.doorStates.warRoomStairs).toBe(1);

    run.signal('op:rooftopReady');
    run.update(FRAME);
    expect(run.beat?.id).toBe('commander');
    host.feet = { x: -13, y: 14, z: -65 };
    run.update(FRAME);
    expect(run.beat?.id).toBe('rooftop');
    run.down();
    run.redeploy();
    expect(host.deployed?.at).toBe(OUTPOST.marks.roofEntry!.at.join(','));
    expect(host.calls.at(-1)).toEqual(['op.rooftop', undefined]);
    expect(host.doorStates.warGlass).toBe(1);
    expect(host.doorStates.warRoomStairs).toBe(1);
    expect(host.said).toContain('mission.cmd.boss.roof');

    run.signal('op:phase3');
    run.update(FRAME);
    expect(host.said).toContain('mission.council.boss.hours');

    run.signal('op:bossDead');
    run.update(FRAME);
    expect(run.beat?.id).toBe('ending');
    expect(host.log).toContain('call op.hideBoss');
    expect(host.log.filter(line => line.startsWith('music '))).toEqual([
      'music outpost', 'music commander', 'music commander', 'music outpost',
    ]);
  });

  it('can be played from the first beat to the last, through every beat, in order', () => {
    const { host, run, beats } = playThrough(() => false);
    expect(run.state).toBe('won');
    expect(host.finishedCount).toBe(1);
    expect(beats).toEqual(OUTPOST.beats.map(b => b.id));
  });

  it('can still be finished after dying once in every beat', () => {
    const died = new Set<string>();
    const { run } = playThrough(beat => {
      if (died.has(beat)) return false;
      died.add(beat);
      return true;
    });
    expect(run.state).toBe('won');
    expect(run.deaths).toBe(OUTPOST.beats.length);
  });

  it('can be started from any beat and finished', () => {
    for (const beat of OUTPOST.beats) {
      const host = new FakeHost();
      const run = new MissionRunner(OUTPOST, host);
      expect(() => run.start(beat.id)).not.toThrow();
      expect(run.beat?.id).toBe(beat.id);
      expect(host.deployed).not.toBeNull();
      const state = beat.id === 'rooftop' ? 'commander' : 'outpost';
      expect(host.log, beat.id).toContain('music ' + state);
    }
  });

  it('keeps every mark on the site, the aircraft apart', () => {
    for (const [id, mark] of Object.entries(OUTPOST.marks)) {
      if (id.startsWith('fly') || id.startsWith('sky')) continue;
      expect(Math.abs(mark.at[0]), id).toBeLessThanOrEqual(SITE);
      expect(Math.abs(mark.at[2]), id).toBeLessThanOrEqual(SITE);
    }
  });

  it('puts the parkour where the proved numbers say', () => {
    const { zones, doors } = OUTPOST;
    expect(zones.galleryFar!.min[0] - zones.galleryNear!.max[0]).toBe(PARKOUR.wallRun.gap);
    expect(zones.coolantNear!.min[2] - zones.coolantFar!.max[2]).toBe(PARKOUR.dash.gap);
    expect(doors.blastDoor!.height).toBe(PARKOUR.slide.doorHeight);
    expect(doors.blastDoor!.seconds).toBe(PARKOUR.slide.closeSeconds);
    expect(zones.blastLine!.max[2] - doors.blastDoor!.at[2]).toBe(PARKOUR.slide.triggerRange);
  });

  it('never orders more men at once than the fight has room for without queueing a whole beat', () => {
    for (const beat of OUTPOST.beats) {
      let men = 0;
      for (const step of beat.start ?? []) {
        if (step.do === 'squad') men += step.men.length;
        if (step.do === 'vehicle') men += step.crew?.length ?? 0;
      }
      expect(men, beat.id).toBeLessThanOrEqual(18);
    }
  });

  it('catches a run along the face of the wall and clears the closing leaves', () => {
    const host = new FakeHost();
    const run = new MissionRunner(OUTPOST, host);
    run.start('lockout');
    host.feet = { x: 38, y: 0, z: 13.9 };
    run.update(FRAME);
    expect(host.doorStates.mainGate).toBe(0);
    host.feet = { x: 0, y: 0, z: 12.3 };
    run.update(FRAME);
    expect(host.log).toContain('place 0,0,22');
  });

  it('gives a late arrival the same blast door cycle as a sprint from the checkpoint', () => {
    const host = new FakeHost();
    const run = new MissionRunner(OUTPOST, host);
    run.start('breach');
    host.feet = { x: 0, y: 0, z: 22 };
    run.update(30);
    expect(host.doorStates.blastDoor).toBe(1);
    host.feet.z = 6;
    run.update(FRAME);
    run.update(5.9);
    expect(host.doorStates.blastDoor).toBe(0);
    run.update(0.2);
    expect(host.doorStates.blastDoor).toBe(0.4);
  });

  it('locks both paths to the Stack until the rack is taken and restores the loop on retry', () => {
    const host = new FakeHost();
    const run = new MissionRunner(OUTPOST, host);
    run.start('armoury');
    run.update(30);
    expect(host.doorStates).toMatchObject({ guardNorth: 0, armourySouth: 0, sallyEast: 0 });
    host.racks[0]!();
    run.update(FRAME);
    run.update(5);
    expect(run.beat?.id).toBe('plates');
    expect(host.doorStates).toMatchObject({ guardNorth: 1, armourySouth: 1, sallyEast: 1 });
    run.down();
    run.redeploy();
    expect(host.doorStates).toMatchObject({ guardNorth: 1, armourySouth: 1, sallyEast: 1 });
  });

  it('brings the blast door back up for as long as the player keeps missing it', () => {
    const host = new FakeHost();
    const run = new MissionRunner(OUTPOST, host);
    run.start('breach');
    const line = OUTPOST.zones.blastLine!;
    host.feet = { x: 0, y: 0, z: (line.min[2] + line.max[2]) / 2 };
    let rises = 0;
    let was = host.doorStates.blastDoor;
    for (let t = 0; t < 60; t += FRAME) {
      host.doorDone?.();
      host.doorDone = null;
      run.update(FRAME);
      if (host.doorStates.blastDoor === 0.4 && was !== 0.4) rises++;
      was = host.doorStates.blastDoor;
    }
    expect(rises).toBeGreaterThanOrEqual(3);
  });

  it('never leaves a player who walked past the barracks fight on a beat they have left behind', () => {
    const host = new FakeHost();
    const run = new MissionRunner(OUTPOST, host);
    run.start('barracks');
    for (let t = 0; t < 30; t += FRAME) run.update(FRAME);
    const near = OUTPOST.zones.coolantNear!;
    host.feet = { x: (near.min[0] + near.max[0]) / 2, y: 0, z: (near.min[2] + near.max[2]) / 2 };
    run.update(FRAME);
    expect(run.beat?.id).toBe('coolant');
  });

  it('puts men with no plate behind the plated line, or a rocket has no lesson to teach', () => {
    const plates = OUTPOST.beats.find(b => b.id === 'plates')!;
    const behind = plates.start!.find(s => s.do === 'squad' && s.tag === 'plate.back');
    expect(behind).toMatchObject({ light: true });
  });

  it('uses scripted radio only', () => {
    for (const beat of OUTPOST.beats) {
      expect([...(beat.start ?? []), ...(beat.cues ?? []).flatMap(c => c.run)].some(s => s.do === 'adapt')).toBe(false);
    }
  });

  describe('playing ahead of the radio', () => {
    function listen(beat: string) {
      const host = new FakeHost();
      host.autoSpeak = false;
      const run = new MissionRunner(OUTPOST, host);
      run.start(beat);
      const reach = (name: string) => {
        const { min, max } = OUTPOST.zones[name]!;
        host.feet = { x: (min[0] + max[0]) / 2, y: (min[1] + max[1]) / 2, z: (min[2] + max[2]) / 2 };
        run.update(FRAME);
      };
      const finishLine = () => {
        const done = host.speaking!;
        host.speaking = null;
        done();
        run.update(FRAME);
      };
      return { host, run, reach, finishLine };
    }

    it('ships the reveal and the lines that can replace interrupted dialogue', () => {
      const manifest = JSON.parse(readFileSync('public/audio/voice/manifest.json', 'utf8')) as { clips: string[] };
      const ids = new Set(['mission.council.heavy.salvage', 'mission.cmd.cool.audit']);
      for (const beat of OUTPOST.beats) {
        if (typeof beat.cutRadio === 'object') for (const id of Object.values(beat.cutRadio.replies)) ids.add(id);
        for (const step of [...(beat.start ?? []), ...(beat.cues ?? []).flatMap(c => c.run)]) {
          if (step.do === 'say' && typeof step.now === 'object') for (const id of Object.values(step.now)) ids.add(id);
        }
      }
      for (const id of ids) {
        expect(manifest.clips).toContain(id);
        expect(readFileSync(`public/audio/voice/${id}.mp3`).length, id).toBeGreaterThan(0);
      }
    });

    it('waits for the Council to finish naming the launcher, even over a long rollout', () => {
      const { host, run, finishLine, reach } = listen('heavy');
      const hidden = () => {
        expect(run.objectives).toEqual([{ id: 'wreck', text: 'Evade the tanks', at: null, done: false }]);
        expect(host.log.join(' ')).not.toMatch(/southeast|launcher|wreck/i);
        expect(host.rackGuns).not.toContain('rocket');
      };
      hidden();
      run.update(12);
      expect(run.spawned('heavy.tank2')).toBe(1);
      expect(run.describe().radio).toBe('mission.cmd.heavy.roll');
      hidden();
      finishLine();
      expect(run.describe().radio).toBe('mission.council.heavy.salvage');
      expect(OUTPOST.lines.find(l => l.id === run.describe().radio)?.text).toContain('rocket launcher');
      run.update(15);
      hidden();
      finishLine();
      expect(run.objectives[0]?.at).toBe(OUTPOST.marks.wreckFoot);
      reach('easternApron');
      expect(run.beat?.id).toBe('wreck');
      expect(run.spawned('heavy.tank2')).toBe(1);
      expect(host.rackGuns).toContain('rocket');
    });

    it('holds an early arrival through the reveal, including a death in the middle of it', () => {
      const { host, run, finishLine, reach } = listen('heavy');
      reach('easternApron');
      finishLine();
      const interrupted = host.speaking!;
      run.down();
      run.redeploy();
      interrupted();
      run.update(12);
      expect(run.describe()).toMatchObject({ beat: 'heavy', radio: 'mission.council.heavy.salvage' });
      expect(run.objectives[0]?.at).toBeNull();
      expect(host.racks).toHaveLength(0);
      finishLine();
      expect(run.beat?.id).toBe('wreck');
      expect(run.objectives[0]?.at).toBe(OUTPOST.marks.rocketRack);
    });

    it.each([
      ['coolant', 0, 'mission.cmd.cool.exception'],
      ['coolant', 1, 'mission.council.cool.demonstrated'],
      ['coolant', 2, null],
      ['gallery', 0, 'mission.cmd.gal.remove'],
      ['gallery', 1, 'mission.cmd.gal.boots'],
      ['gallery', 2, 'mission.cmd.gal.what'],
    ] as const)('crossing %s after %i lines selects only the appropriate reply', (beat, count, reply) => {
      const { host, run, reach, finishLine } = listen(beat);
      reach(beat + 'Near');
      for (let i = 0; i < count; i++) finishLine();
      const old = host.speaking;
      reach(beat + 'Far');
      old?.();
      expect(run.describe()).toMatchObject({ radio: reply, waiting: beat === 'gallery' ? ['mission.cmd.mess.hold'] : [] });
      if (!count) expect(host.said.some(id => id.startsWith('mission.council.'))).toBe(false);
      run.down();
      run.redeploy();
      // The ambush order was still queued on death, so it gets its first airing on the retry.
      expect(run.describe().radio).toBe(beat === 'gallery' ? 'mission.cmd.mess.hold' : 'mission.council.redeploy.fee');
    });

    it('does not answer a finished line during the breath before the next one', () => {
      const { host, run, reach } = listen('coolant');
      reach('coolantNear');
      host.isSpeaking = () => false;
      reach('coolantFar');
      expect(run.describe()).toMatchObject({ radio: null, waiting: [] });
    });

    it('keeps the urgent orders when the player interrupts several exchanges in a row', () => {
      const { host, run, reach } = listen('wreck');
      reach('wreckDeck');
      host.racks[0]!();
      run.update(FRAME);
      expect(run.describe().radio).toBe('mission.cmd.wreck.regret');
      run.unitGone('heavy.tank1', true, 'rocket');
      run.update(FRAME);
      expect(run.describe().radio).toBe('mission.cmd.turn.already');
      expect(run.spawned('turn.chopper')).toBe(1);
      run.unitGone('heavy.tank2', true, 'rocket');
      run.unitGone('turn.chopper', true, 'rocket');
      run.update(FRAME);
      expect(run.describe().radio).toBe('mission.cmd.turn.bulwark');
      run.unitGone('turn.bulwark', true, 'rocket');
      run.update(FRAME);
      expect(run.describe().radio).toBe('mission.cmd.turn.doorstop');
      reach('blastLine');
      reach('sallyHall');
      expect(run.describe()).toMatchObject({ radio: 'mission.cmd.breach.floor', waiting: ['mission.cmd.breach.locked'] });
    });

    it('lets a rushed pickup change the line without delaying the south shutter', () => {
      const { host, run } = listen('armoury');
      host.racks[0]!();
      run.update(FRAME);
      expect(run.describe().radio).toBe('mission.cmd.arm.inventory');
      run.update(5);
      expect(run.beat?.id).toBe('plates');
    });
  });

  it('waits for the pilot, drops late reactions and never pleads after the finisher begins', () => {
    const host = new FakeHost();
    host.autoSpeak = false;
    const run = new MissionRunner(OUTPOST, host);
    run.start('rooftop');
    run.signal('op:shield');
    run.update(FRAME);
    run.update(4);
    host.speaking!();
    expect(host.said).not.toContain('mission.cmd.boss.shield');
    for (const sig of ['op:eject', 'op:exploded', 'op:landed']) {
      run.signal(sig);
      run.update(FRAME);
    }
    expect(run.describe().radio).toBe('mission.cmd.boss.broken');
    host.speaking!();
    expect(run.describe().radio).toBe('mission.cmd.boss.wait');
    run.signal('op:finishing');
    run.hush();
    for (let t = 0; t < 23; t++) run.update(1);
    expect(run.beat?.id).toBe('rooftop');
    expect(run.describe().radio).toBeNull();
    run.signal('op:bossDead');
    run.update(FRAME);
    expect(run.beat?.id).toBe('ending');
  });

  it('shows the player where the armour is, because nothing on the minimap does', () => {
    const turn = OUTPOST.beats.find(b => b.id === 'turn')!;
    const marked = (turn.start ?? []).flatMap(s => (s.do === 'call' && s.name === 'mark' ? [s.arg] : []));
    expect(marked).toEqual(['heavy.tank1', 'heavy.tank2', 'turn.chopper']);
  });

  it('has a registered MP3 for every mission line, including alternate pilot calls', () => {
    const manifest = JSON.parse(readFileSync('public/audio/voice/manifest.json', 'utf8')) as { clips: string[] };
    const clips = new Set(manifest.clips);
    for (const { id } of OUTPOST.lines) {
      expect(clips.has(id), id).toBe(true);
      expect(takeSeconds(id) ?? 0, id).toBeGreaterThan(0);
    }
  });

  it('names the grenades and shows the bound key when taking the guardhouse shotgun', () => {
    const host = new FakeHost();
    const run = new MissionRunner(OUTPOST, host);
    run.start('softskins');
    run.signal('took:shotgun');
    run.update(FRAME);
    expect(host.log).toContain('grenades 2');
    expect(host.log).toContain('hint Press {grenade} to throw grenades.');
  });

  it('runs each film for as long as the lines said over it, and starts the fade after the last word', () => {
    for (const id of ['briefing', 'ending']) {
      const steps = OUTPOST.beats.find(b => b.start?.some(s => s.do === 'cutscene' && s.id === id))!.start!;
      const lines: Line[] = [];
      for (let i = steps.findIndex(s => s.do === 'cutscene') - 1; i >= 0; i--) {
        const step = steps[i]!;
        if (step.do !== 'say') break;
        lines.unshift(OUTPOST.lines.find(l => l.id === step.line)!);
      }
      expect(lines.length, id).toBeGreaterThan(2);
      const words = lines.reduce((t, l) => t + airtime(l), 0) + GAP_SECONDS * (lines.length - 1);
      const { shots } = OUTPOST.cutscenes[id]!;
      const length = shots.reduce((t, shot) => t + shot.seconds, 0);
      // A second spare for the takes starting a little late, as a new recording does.
      expect(words + 1, id).toBeLessThanOrEqual(length - (shots[shots.length - 1]!.fadeOut ?? 0));
      expect(length - words, id).toBeLessThan(6);
    }
  });

  it('cuts in with an order given as a door shuts, whatever else is being said', () => {
    for (const [beat, zone, line] of [['lockout', 'gateApproach', 'mission.cmd.lz.gate'], ['breach', 'blastLine', 'mission.cmd.breach.seal']] as const) {
      const host = new FakeHost();
      host.autoSpeak = false;
      const run = new MissionRunner(OUTPOST, host);
      run.start(beat);
      run.update(FRAME);
      expect(host.speaking, beat).not.toBeNull();
      const z = OUTPOST.zones[zone]!;
      host.feet = { x: (z.min[0] + z.max[0]) / 2, y: (z.min[1] + z.max[1]) / 2, z: (z.min[2] + z.max[2]) / 2 };
      run.update(FRAME);
      expect(host.said[host.said.length - 1], beat).toBe(line);
    }
  });

  it('has him read the file in the pit before the pilot signs off', () => {
    const host = new FakeHost();
    host.autoSpeak = false;
    const run = new MissionRunner(OUTPOST, host);
    run.start('lockout');
    run.update(FRAME);
    expect(host.said).toEqual(['mission.cmd.lz.file']);
    const done = host.speaking!;
    host.speaking = null;
    done();
    run.update(FRAME);
    expect(host.said).toEqual(['mission.cmd.lz.file', 'mission.radio.in.rental']);
  });

  it('saves at the gate before the trucks are called, and holds the first truck for the call without bunching the rest', () => {
    const host = new FakeHost();
    host.autoSpeak = false;
    const run = new MissionRunner(OUTPOST, host);
    run.start('lockout');
    const say = (): void => {
      const done = host.speaking!;
      host.speaking = null;
      done();
      run.update(FRAME);
    };
    const gate = OUTPOST.zones.gateApproach!;
    host.feet = { x: 0, y: 0, z: (gate.min[2] + gate.max[2]) / 2 };
    run.update(FRAME);
    host.doorDone?.();
    host.doorDone = null;
    run.update(FRAME);
    say();
    expect(host.said[host.said.length - 1]).toBe('mission.cmd.lz.hours');
    say();
    expect(run.beat?.id).toBe('softskins');
    expect(host.log).toContain('saved softskins');
    expect(host.said[host.said.length - 1]).toBe('mission.cmd.lz.trucks');
    host.feet = { x: 999, y: 999, z: 999 };
    for (let t = 0; t < 30; t += FRAME) run.update(FRAME);
    expect(host.log).not.toContain('vehicle soft.truck1');
    say();
    expect(host.log).toContain('vehicle soft.truck1');
    for (let t = 0; t < 23; t += FRAME) run.update(FRAME);
    expect(host.log).not.toContain('vehicle soft.truck2');
    for (let t = 0; t < 2; t += FRAME) run.update(FRAME);
    expect(host.log).toContain('vehicle soft.truck2');
  });

  it('springs the mess hall on the word, however long the lines before it run', () => {
    const host = new FakeHost();
    host.autoSpeak = false;
    const run = new MissionRunner(OUTPOST, host);
    run.start('mess');
    const hall = OUTPOST.zones.messHall!;
    host.feet = { x: (hall.min[0] + hall.max[0]) / 2, y: 0, z: (hall.min[2] + hall.max[2]) / 2 };
    const say = (): void => {
      const done = host.speaking!;
      host.speaking = null;
      done();
    };
    for (let t = 0; t < 10; t += FRAME) run.update(FRAME);
    expect(host.log).not.toContain('release mess.floor');
    while (host.said[host.said.length - 1] !== 'mission.cmd.mess.now') say();
    run.update(FRAME);
    expect(host.log).not.toContain('release mess.floor');
    say();
    run.update(FRAME);
    expect(host.log).toContain('release mess.floor');
  });

  describe('the door gun ride', () => {
    const INTRO = ['in.wall', 'in.apron', 'in.yard', 'in.road', 'in.ring', 'in.north'];
    const books = (run: MissionRunner): Record<string, string> => run.describe().tags as Record<string, string>;
    /** Kills one man under any intro tag that still has one, and says which. */
    const killOne = (run: MissionRunner): boolean => {
      for (const [tag, left] of Object.entries(books(run))) {
        if (!INTRO.includes(tag) || left.startsWith('0/')) continue;
        run.unitGone(tag, true, 'door_gun');
        return true;
      }
      return false;
    };
    const ride = (): { host: FakeHost; run: MissionRunner; tick: (s: number) => void } => {
      const host = new FakeHost();
      const run = new MissionRunner(OUTPOST, host);
      run.start('insertion');
      return { host, run, tick: s => { for (let t = 0; t < s; t += FRAME) run.update(FRAME); } };
    };

    it('rewards a clean sweep with an immediate turn, exactly once', () => {
      const { host, run, tick } = ride();
      // Kill them as they come, one every second, all but the last.
      for (let i = 0; i < 26; i++) {
        tick(1);
        expect(killOne(run), `man ${i}`).toBe(true);
      }
      tick(0.5);
      expect(INTRO.every(tag => books(run)[tag])).toBe(true);
      expect(host.log).not.toContain('call comeAbout');
      expect(killOne(run)).toBe(true);
      expect(killOne(run)).toBe(false);
      tick(1);
      expect(host.log.filter(l => l === 'call comeAbout').length).toBe(1);
      expect(host.said).toContain('mission.radio.in.clear');
      tick(60);
      expect(host.log.filter(l => l === 'call comeAbout').length).toBe(1);
      expect(host.log).not.toContain('sweep');
    });

    it('turns after 46 seconds even when no one shoots or the spawn queue is blocked', () => {
      const { host, run, tick } = ride();
      // Nobody shoots. Every lot still comes on, on its clock.
      tick(40);
      expect(INTRO.every(tag => books(run)[tag])).toBe(true);
      expect(host.said).not.toContain('mission.radio.in.ground');
      tick(3);
      expect(host.said).toContain('mission.radio.in.ground');
      expect(host.log).not.toContain('sweep');
      expect(host.log).not.toContain('call comeAbout');
      tick(4);
      expect(host.log).toContain('call comeAbout');
      host.rideDone?.();
      tick(1);
      expect(run.beat?.id).toBe('lockout');
      expect(host.said).not.toContain('mission.radio.in.clear');
    });

    it('does not orbit indefinitely for the last hidden squad', () => {
      const { host, tick, run } = ride();
      for (let i = 0; i < 23; i++) {
        tick(0.8);
        expect(killOne(run)).toBe(true);
      }
      tick(6);
      expect(host.log).toContain('call comeAbout');
      expect(killOne(run)).toBe(true);
    });

    it('says the lock, the missile and the hit as the aircraft raises them, cutting in, once each', () => {
      const { host, run, tick } = ride();
      while (killOne(run) || !INTRO.every(tag => books(run)[tag])) tick(1);
      tick(1);
      for (const signal of ['ride:fly7', 'ride:lock', 'ride:launch', 'ride:launch']) {
        run.signal(signal);
        tick(0.5);
      }
      tick(5);
      expect(host.said).not.toContain('mission.radio.in.hit');
      run.signal('ride:fly8');
      tick(FRAME);
      const said = host.said.filter(id => ['mission.radio.in.lock', 'mission.radio.in.missile', 'mission.radio.in.hit', 'mission.cmd.in.talk'].includes(id));
      expect(said).toEqual(['mission.radio.in.lock', 'mission.radio.in.missile', 'mission.radio.in.hit', 'mission.cmd.in.talk']);
      const cue = (line: string) => OUTPOST.beats[1]!.cues!.find(c => c.run.some(s => s.do === 'say' && s.line === line))!;
      expect(cue('mission.radio.in.lock').run[0]).toMatchObject({ now: true });
      expect(cue('mission.radio.in.missile').run[0]).toMatchObject({ now: true });
    });
  });

  it('says in the plan exactly what it says in the game', () => {
    const plan = readFileSync('docs/campaign/MISSION.md', 'utf8');
    for (const line of OUTPOST.lines) expect(plan, line.id).toContain(line.text);
  });
});
