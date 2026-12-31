/**
 * Web Audio does not exist under Node, so what is tested here is everything around it: the catalogue, the voice
 * rules, the distance model, the analysis itself and, when a browser run has left it behind, the measurements of
 * every real render in tools/out/audio-report.json.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DevFlags } from '../core/devflags';
import type { DamageResult, EnemyInstance, PerkId, PickupKind, PowerupId } from '../core/gameplay';
import type { AudioSystem, Ctx, DamageInfo, DamageType, GameEvents, LoopHandle, LoopOptions, PlayOptions, RagdollSlide, RayHit, SurfaceKind } from '../core/contracts';
import { makeCtx } from '../sandbox/harness';
import { AudioEngine } from './AudioEngine';
import { arbitrate, type VoiceSlot } from './allocator';
import { analyze, checkStats, loudness, type AudioStats } from './analyze';
import { audibleSpan } from './bank';
import { LoadGovernor, VOICE_BUDGETS, quietFloor, repeatGap } from './budget';
import { ALIASES, CATALOG, lookup, renderRank, type SoundDef } from './catalog';
import { MIX } from './mix';
import { Reactions, bodyHitLevels, hitWeight } from './reactions';
import { ROOMS, ROOM_IDS, generateImpulse, measureT60, roomForZone } from './reverb';
import { trimFor } from './synth/render';
import { airCutoff, attenuation, distanceBlend, Voice, VoiceHandle, wetness } from './voices';
import { TUNING, WEAPONS } from '../weapons/data';

const RATE = 48000;

function sine(freq: number, seconds: number, envelope: (t: number) => number = () => 1): Float32Array {
  const out = new Float32Array(Math.floor(seconds * RATE));
  for (let i = 0; i < out.length; i++) out[i] = Math.sin((2 * Math.PI * freq * i) / RATE) * envelope(i / RATE);
  return out;
}

describe('catalogue', () => {
  it('resolves every alias, group member, stack layer and distance blend', () => {
    for (const [alias, target] of Object.entries(ALIASES)) expect(CATALOG.has(target), `${alias} -> ${target}`).toBe(true);
    for (const def of CATALOG.values()) {
      for (const member of def.members ?? []) expect(lookup(member), `${def.id} member ${member}`).toBeDefined();
      for (const layer of def.layers ?? []) expect(lookup(layer.id), `${def.id} layer ${layer.id}`).toBeDefined();
      if (def.distance) {
        expect(lookup(def.distance.close), `${def.id} close ${def.distance.close}`).toBeDefined();
        expect(lookup(def.distance.far), `${def.id} far ${def.distance.far}`).toBeDefined();
      }
    }
  });

  it('covers every id built from a string', () => {
    const surfaces: SurfaceKind[] = ['concrete', 'metal', 'grate', 'dirt', 'glass', 'flesh', 'armor', 'energy', 'lava'];
    const perks: PerkId[] = ['bloodthirst', 'hellfire', 'berserk', 'adrenaline', 'slowmo', 'chainStorm', 'butcher', 'skyfall', 'chainReaction', 'overdrive'];
    const powerups: PowerupId[] = ['quad', 'haste', 'vampire', 'ricochet', 'shock', 'ghost', 'magnet', 'regen', 'frostNova', 'timeWarp'];
    const pickups: PickupKind[] = ['health', 'ammo', 'armor', 'megaHealth', 'heavyArmor', 'weaponCache', ...powerups];
    const zones = ROOM_IDS as readonly string[];
    const ids = [
      ...surfaces.map(s => `impact_${s}`), ...surfaces.map(s => `footstep_${s}`), ...perks.map(p => `perk_${p}`),
      ...powerups.map(p => `powerup_${p}`), ...pickups.map(p => `pickup_${p}`), ...zones.map(z => `amb_${z}`),
    ];
    for (const id of ids) expect(lookup(id), id).toBeDefined();
  });

  it('resolves every sound id used anywhere in the game', () => {
    const root = join(__dirname, '..');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (name !== 'audio' && name !== 'sandbox') walk(path);
        } else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) files.push(path);
      }
    };
    walk(root);
    // Anything on a line that reaches audio, or fills a field that later does. Ids always contain an underscore.
    // A mission's `say` names squads and signals, not sounds.
    const audible = /audio|[sS]ound|Foley|voice|[lL]oop\b|say\((?!'mission\.)|tell|extra|shockwave\(/;
    const notIds = /^(fx|ui|hud|sfx|run|wave|player|enemy|perk|world|combo|score|weapon|pickup|callin)_?$/;
    // Names that hold the word "tell" but are not sounds: the Damaged Titan's wind-up state (campaign/sump/enemies/variants.ts).
    const notSounds = new Set(['stump_tell']);
    const unknown: string[] = [];
    for (const file of files) {
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        if (!audible.test(line) || line.trimStart().startsWith('//') || line.trimStart().startsWith('*')) continue;
        for (const m of line.matchAll(/'([a-zA-Z0-9]+_[a-zA-Z0-9_]+)'/g)) {
          const id = m[1]!;
          if (!notIds.test(id) && !notSounds.has(id) && !lookup(id)) unknown.push(`${file.slice(root.length + 1)}: ${id}`);
        }
      }
    }
    expect(unknown).toEqual([]);
  });

  it('matches the published list in docs/notes/audio.md', () => {
    const doc = readFileSync(join(__dirname, '../../docs/notes/audio.md'), 'utf8');
    const named = new Set([...doc.matchAll(/`([a-zA-Z0-9_]+)`/g)].map(m => m[1]!));
    const missing = [...CATALOG.keys()].filter(id => !named.has(id));
    expect(missing).toEqual([]);
  });

  it('renders what a run reaches first before what it reaches last', () => {
    const rank = (id: string) => renderRank(CATALOG.get(id)!, 0);
    expect(rank('impact_concrete')).toBeLessThan(rank('limb_sever'));
    expect(rank('limb_sever')).toBeLessThan(rank('perk_chainStorm'));
    expect(rank('perk_chainStorm')).toBeLessThan(rank('titan_roar'));
    expect(renderRank(CATALOG.get('impact_concrete')!, 1)).toBeLessThan(rank('limb_sever'));
  });
});

describe('sample trimming', () => {
  it('starts enemy_headshot3 style samples on their attack, skipping the silence', () => {
    const seconds = 2;
    const data = new Float32Array(seconds * RATE);
    const onset = Math.floor(0.8 * RATE);
    for (let i = onset; i < RATE * 1.4; i++) data[i] = Math.sin(i * 0.05) * Math.exp(-(i - onset) / (RATE * 0.2)) * 0.7;
    const { start, end } = audibleSpan([data], RATE);
    expect(start / RATE).toBeGreaterThan(0.79);
    expect(start / RATE).toBeLessThanOrEqual(0.8);
    expect(end / RATE).toBeLessThan(1.5);
  });
});

describe('voice rules', () => {
  it('cuts a one-shot immediately on stop(0) and leaves the next sound in that slot alone', () => {
    const ac = { sampleRate: RATE, createGain: () => ({ gain: { value: 0 }, connect() {} }) } as unknown as AudioContext;
    const free = vi.fn();
    const voice = new Voice(ac, {} as AudioNode, null, false, false, free);
    const source = { stop: vi.fn(), disconnect: vi.fn() };
    voice.source = source as unknown as AudioBufferSourceNode;
    const handle = new VoiceHandle(voice, 1, 0.02);
    handle.stop(0);
    expect(source.stop).toHaveBeenCalledWith();
    expect(source.disconnect).toHaveBeenCalledOnce();
    expect(free).toHaveBeenCalledOnce();
    const next = { stop: vi.fn(), disconnect: vi.fn() };
    voice.source = next as unknown as AudioBufferSourceNode;
    handle.stop(0);
    expect(next.stop).not.toHaveBeenCalled();
    expect(free).toHaveBeenCalledOnce();
  });

  const slot = (over: Partial<VoiceSlot>): VoiceSlot => ({
    soundId: 'a', family: undefined, priority: 5, critical: false, order: 0, loudness: 0.5, releasing: false, loop: false, ...over,
  });
  const free = () => slot({ soundId: null });
  const request = { id: 'a', maxVoices: 2, priority: 5, critical: false };

  it('retriggers the oldest voice at an id cap, which is the first game SMG and shell stutter', () => {
    const voices = [slot({ order: 3 }), slot({ order: 1 }), free(), free()];
    const d = arbitrate(voices, request);
    expect(d.kind).toBe('steal');
    if (d.kind === 'steal') expect(d.victim.order).toBe(1);
  });

  it('never lets a weak sound cut a strong one when the pool is full', () => {
    const voices = [slot({ soundId: 'x', priority: 9 }), slot({ soundId: 'y', priority: 9 })];
    expect(arbitrate(voices, { ...request, maxVoices: 4, priority: 3 }).kind).toBe('drop');
    expect(arbitrate(voices, { ...request, maxVoices: 4, priority: 9 }).kind).toBe('steal');
  });

  it('never refuses a critical sound, whatever the mix is full of', () => {
    const shot = { id: 'gun', maxVoices: 4, priority: 8, critical: true };
    const blasts = [slot({ soundId: 'x', priority: 10 }), slot({ soundId: 'y', priority: 10 })];
    expect(arbitrate(blasts, shot).kind).toBe('steal');
    const allCritical = [slot({ soundId: 'x', priority: 9, critical: true }), slot({ soundId: 'y', priority: 9, critical: true })];
    expect(arbitrate(allCritical, shot).kind).toBe('steal');
    const allFading = [slot({ soundId: 'x', releasing: true }), slot({ soundId: 'y', releasing: true })];
    expect(arbitrate(allFading, shot).kind).toBe('steal');
    expect(arbitrate(allFading, request).kind).toBe('drop');
  });

  it('protects critical voices from everything that is not critical', () => {
    const voices = [slot({ soundId: 'gun', priority: 1, critical: true }), slot({ soundId: 'x', priority: 9 })];
    const d = arbitrate(voices, { ...request, id: 'b', maxVoices: 4, priority: 9 });
    expect(d.kind).toBe('steal');
    if (d.kind === 'steal') expect(d.victim.soundId).toBe('x');
    const guarded = [slot({ soundId: 'gun', priority: 1, critical: true })];
    expect(arbitrate(guarded, { ...request, id: 'b', maxVoices: 4, priority: 9 }).kind).toBe('drop');
  });

  it('treats a spent budget like a full pool, even with free voices left', () => {
    const voices = [slot({ soundId: 'x', priority: 2 }), slot({ soundId: 'y', priority: 6 }), free(), free()];
    expect(arbitrate(voices, { ...request, id: 'b', maxVoices: 4 }, 4).kind).toBe('free');
    const d = arbitrate(voices, { ...request, id: 'b', maxVoices: 4 }, 2);
    expect(d.kind).toBe('steal');
    if (d.kind === 'steal') expect(d.victim.soundId).toBe('x');
    expect(arbitrate(voices, { ...request, id: 'b', maxVoices: 4, priority: 1 }, 2)).toEqual({ kind: 'drop', reason: 'budget' });
  });

  it('caps a family, cutting its weakest and sparing better sounds', () => {
    const voices = [slot({ soundId: 'x', family: 'f', priority: 2 }), slot({ soundId: 'y', family: 'f', priority: 6 }), free()];
    const d = arbitrate(voices, { ...request, family: 'f', familyMax: 2, maxVoices: 4, priority: 4 });
    expect(d.kind).toBe('steal');
    if (d.kind === 'steal') expect(d.victim.soundId).toBe('x');
  });
});

describe('budget', () => {
  it('leaves a normal fight alone and thins a full one', () => {
    expect(quietFloor(0.5)).toBe(quietFloor(0));
    expect(repeatGap(0.5)).toBe(0);
    expect(quietFloor(1)).toBeGreaterThan(quietFloor(0.8));
    expect(quietFloor(0.8)).toBeGreaterThan(quietFloor(0.5));
    expect(repeatGap(1)).toBeGreaterThan(repeatGap(0.8));
    expect(repeatGap(3)).toBe(repeatGap(1));
  });

  it('gives voices up when the clock falls behind, and takes them back slowly', () => {
    const g = new LoadGovernor();
    g.sample(1, 1, 0);
    expect(g.budget).toBe(VOICE_BUDGETS[0]);
    g.sample(0.9, 1, 0.5);
    expect(g.budget).toBe(VOICE_BUDGETS[1]);
    g.sample(0.9, 1, null);
    expect(g.budget).toBe(VOICE_BUDGETS[2]);
    g.sample(0.5, 1, 0.9);
    expect(g.budget).toBe(VOICE_BUDGETS[2]);
    g.sample(1, 1, null);
    expect(g.step).toBe(2);
    for (let i = 0; i < 5; i++) g.sample(1, 1, 0);
    expect(g.step).toBe(1);
    for (let i = 0; i < 6; i++) g.sample(1, 1, 0);
    expect(g.step).toBe(0);
  });

  it('believes counted underruns over a clock read across one long frame', () => {
    const g = new LoadGovernor();
    g.sample(0.9, 1, 0);
    expect(g.step).toBe(0);
  });

  it('ignores a window with no time in it', () => {
    const g = new LoadGovernor();
    g.sample(0, 0, null);
    expect(g.step).toBe(0);
  });
});

const actionSounds = [...CATALOG.values()].filter(d => (d.file ?? d.files?.[0])?.startsWith('action/'));

describe('movement and combat samples', () => {
  it('ships each take and keeps the same voice and loop rules while loading', () => {
    const files = actionSounds.flatMap(d => d.files ?? [d.file!]);
    expect(files.sort()).toEqual(readdirSync(join(__dirname, '../../public/audio/sfx/action')).map(f => 'action/' + f).sort());
    for (const d of actionSounds) {
      expect(lookup(d.fallback!), d.id).toMatchObject({
        kind: 'synth', loop: d.loop, critical: d.critical, maxVoices: d.maxVoices, priority: d.priority,
      });
      if (d.loop) expect(d.file).toMatch(/\.wav$/);
    }
  });

  it('uses the original dash and wall-run recipes at their original levels', () => {
    expect(lookup('dash')).toMatchObject({ kind: 'synth', volume: 0.55, recipe: { n: 3 } });
    expect(lookup('wallrun_loop')).toMatchObject({ kind: 'synth', loop: true, volume: 0.32 });
    for (const id of ['wallrun_start', 'wallrun_slip', 'wall_kick']) {
      expect(lookup(id), id).toMatchObject({ kind: 'synth', loop: false });
    }
  });

  it('uses sampled fast fall, contact and rebound, and varies repeated shots', () => {
    expect(lookup('slam_fall_loop')).toMatchObject({ kind: 'sample', loop: true });
    expect(lookup('slam_bounce')).toMatchObject({ kind: 'sample', loop: false });
    for (const id of ['slam_start', 'slam_impact', 'enemy_smg_close', 'enemy_pistol_close', 'enemy_shotgun_close', 'enemy_rifle_close', 'ricochet']) {
      expect(lookup(id)?.files?.length, id).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('sample packs', () => {
  const packs = [...CATALOG.values()].filter(d => d.files);
  const credits = readFileSync(join(__dirname, '../../docs/CREDITS.md'), 'utf8');

  it('ships the complete Frame sample bank with lossless motor loops and varied contacts', () => {
    const frame = [...CATALOG.values()].filter(d => d.id.startsWith('frame_'));
    const files = frame.flatMap(d => d.files ?? [d.file!]);
    const dir = join(__dirname, '../../public/audio/sfx/frame');
    expect(files.sort()).toEqual(readdirSync(dir).map(file => 'frame/' + file).sort());
    expect(lookup('frame_step')!.files!.length).toBeGreaterThanOrEqual(5);
    for (const sound of frame) {
      expect(sound.kind, sound.id).toBe('sample');
      expect(sound.loop, sound.id).toBe(sound.id.endsWith('_loop'));
      if (sound.loop) expect(sound.file).toMatch(/\.wav$/);
      expect(sound.pitchJitter, sound.id).toBeLessThanOrEqual(0.03);
    }
  });

  it('keeps confirmed Frame hits audible during hit stop and outside the machinery voice limit', () => {
    for (const name of ['roundhouse', 'breaker', 'knuckle', 'shear']) {
      const hit = lookup('frame_' + name)!;
      expect(hit).toMatchObject({ keepStart: true, exempt: true, critical: true, perFrame: 1 });
      expect(hit.family).toBeUndefined();
      expect(hit.priority).toBeGreaterThan(lookup('frame_thrust_loop')!.priority);
      expect(lookup(hit.fallback!)?.kind).toBe('synth');
    }
  });

  it('keeps every droplet take in its size pack close to recorded pitch', () => {
    for (const [size, count] of [['small', 7], ['medium', 7], ['large', 6]] as const) {
      const pack = lookup(`impact_decal_drop_${size}`)!;
      expect(pack.files).toEqual(Array.from({ length: count }, (_, i) => `gore3/drop_${size}_${i + 1}.mp3`));
      expect(pack.pitchJitter).toBeLessThanOrEqual(0.02);
      expect(pack.exempt).toBe(true);
    }
  });

  it('exist on disk, are credited, and have a synthesized way out', () => {
    expect(packs.length).toBeGreaterThan(10);
    for (const def of packs) {
      expect(lookup(def.fallback!)?.kind, `${def.id} fallback`).toBe('synth');
      expect(def.files!.length, def.id).toBeGreaterThanOrEqual(3);
      for (const file of def.files!) {
        expect(statSync(join(__dirname, '../../public/audio/sfx', file)).size, file).toBeGreaterThan(1000);
        expect(credits, file).toContain(file.split('/').pop()!);
      }
    }
  });

  it('leaves nothing in the folder that the catalogue does not use', () => {
    const used = new Set(
      [...CATALOG.values()].flatMap(d => [
        ...(d.files ?? []).map(f => f.split('/').pop()!),
        ...(d.file ? [d.file.split('/').pop()!] : []),
      ]),
    );
    for (const folder of ['gore', 'ragdoll', 'burn', 'pain']) {
      const dir = join(__dirname, '../../public/audio/sfx', folder);
      const onDisk = readdirSync(dir).filter(f => f.endsWith('.mp3'));
      expect(onDisk.filter(f => !used.has(f)), folder).toEqual([]);
      for (const file of onDisk) {
        expect(statSync(join(dir, file)).size, `${folder}/${file}`).toBeGreaterThan(1000);
        expect(credits, `${folder}/${file}`).toContain(file);
      }
    }
  });

  it('never stand in the way of what must be heard', () => {
    // The Sabot's shot is a pack of three takes and still the player's own gun, so it is one of the things that must be heard.
    for (const def of packs) if (def.id !== 'sabot_shot') expect(def.critical, def.id).toBe(false);
    expect(lookup('sabot_shot')!.critical).toBe(true);
    for (const id of ['smg_fire', 'hit_marker', 'hit_marker_head', 'enemy_headshot', 'perk_slowmo', 'perk_overdrive', 'minigun_fire_loop']) {
      expect(lookup(id)!.critical, id).toBe(true);
    }
  });
});

/** A weapon's round as the hit sees it: its damage, pellets as pellets, and its push. */
function weightOf(id: keyof typeof WEAPONS, force: number = WEAPONS[id].force): number {
  const w = WEAPONS[id];
  return hitWeight(w.damage, w.pellets > 1 ? 'pellet' : 'bullet', force);
}

describe('body hits', () => {
  const def = (id: string): SoundDef => lookup(id)!;

  it('weighs a round by what it is: SMG, the rotary cannon, pellets, Judge, then the heaviest', () => {
    // `buzzsaw` is the 7.62 mm rotary cannon since its rework: a round heavier than the SMG's, where the old one was the lightest.
    const buzzsaw = weightOf('buzzsaw');
    const smg = weightOf('smg');
    const pellets = weightOf('shotgun');
    const judge = weightOf('judge');
    const stake = weightOf('stakegun');
    expect(smg).toBeLessThan(buzzsaw);
    expect(buzzsaw).toBeLessThan(judge);
    // The heavy machine gun beside it lands heavier than the cannon's round and lighter than a stake.
    expect(weightOf('piledriver')).toBeGreaterThan(buzzsaw);
    expect(weightOf('piledriver')).toBeLessThan(stake);
    expect(smg).toBeLessThan(pellets);
    expect(pellets).toBeLessThan(judge);
    expect(judge).toBeLessThan(stake);
    expect(weightOf('lance')).toBe(1);
    expect(smg).toBeLessThan(0.35);
    // A point-blank blast carries its full push, and lands as one of the heaviest things in the game.
    expect(weightOf('shotgun', WEAPONS.shotgun.force * TUNING.shotgun.pointBlankForce)).toBeGreaterThan(0.95);
    expect(hitWeight(0, 'bullet', 0)).toBe(0);
    expect(hitWeight(Number.NaN, 'bullet', 0)).toBe(0);
  });

  it('lands heavier rounds louder and lower, under one curve', () => {
    let last = bodyHitLevels(0);
    for (let w = 0.1; w <= 1.0001; w += 0.1) {
      const l = bodyHitLevels(w);
      expect(l.punchVolume).toBeGreaterThan(last.punchVolume);
      expect(l.punchPitch).toBeLessThan(last.punchPitch);
      expect(l.confirmVolume).toBeGreaterThan(last.confirmVolume);
      expect(l.gap).toBeLessThanOrEqual(last.gap);
      last = l;
    }
    expect(bodyHitLevels(2)).toEqual(bodyHitLevels(1));
  });

  it('plays every SMG round, even a frame early, and turns a stream faster than that into a beat', () => {
    const frame = 1 / 60;
    expect(bodyHitLevels(weightOf('smg')).gap).toBeLessThan(WEAPONS.smg.interval - frame);
    expect(bodyHitLevels(weightOf('judge')).gap).toBeLessThan(WEAPONS.judge.interval);
    // The rotary cannon's 25 a second land as a beat of about 18: more rounds than the ear is given hits.
    const buzzsaw = bodyHitLevels(weightOf('buzzsaw')).gap;
    expect(buzzsaw).toBeGreaterThan(WEAPONS.buzzsaw.interval);
    expect(1 / buzzsaw).toBeLessThan(20);
    // A light round at the old Buzzsaw's 50 a second is still thinned to under ten.
    expect(1 / bodyHitLevels(hitWeight(13, 'bullet', 6)).gap).toBeLessThan(10);
    // The heavy machine gun's eight a second all land.
    expect(bodyHitLevels(weightOf('piledriver')).gap).toBeLessThan(WEAPONS.piledriver.interval - frame);
  });

  it('keeps a hit 30 m away inside hearing, where the old curve had it at an eighth', () => {
    expect(attenuation(30, 5, 55)).toBeLessThan(0.13);
    expect(attenuation(30, def('bullet_body').near, def('bullet_body').far)).toBeGreaterThan(0.25);
    expect(attenuation(30, def('hit_punch').near, def('hit_punch').far)).toBeGreaterThan(0.38);
    expect(attenuation(30, def('machine_clang').near, def('machine_clang').far)).toBeGreaterThan(0.3);
    expect(attenuation(60, def('hit_punch').near, def('hit_punch').far)).toBeGreaterThan(0.15);
  });

  it('plays the hits from where they landed at the raised levels of 2026-11-16, and keeps the 2D confirm as it was', () => {
    const level = (id: string) => ({ volume: def(id).volume, near: def(id).near, far: def(id).far });
    expect(level('bullet_body')).toEqual({ volume: 0.54, near: 12, far: 110 });
    expect(level('hit_punch')).toEqual({ volume: 0.54, near: 16, far: 160 });
    expect(level('machine_clang')).toEqual({ volume: 0.6, near: 14, far: 150 });
    expect(level('impact_armor')).toEqual({ volume: 0.7, near: 9, far: 110 });
    // A plate's clank is no longer one of the wall impacts' twelve, which could thin it.
    expect(def('impact_armor').family).toBeUndefined();
    expect(def('corpse_body').volume).toBe(0.52);
    expect(def('corpse_punch').volume).toBe(0.48);
    expect(def('hit_confirm').volume).toBe(0.15);
    // Nearby hits are at full level out to 12 m, where they began to fall away at 8.
    expect(attenuation(12, def('bullet_body').near, def('bullet_body').far)).toBe(1);
  });

  it('gives body hits their own voices, one transient a frame, above landings and below blasts', () => {
    const living = ['bullet_body', 'hit_punch', 'hit_confirm', 'machine_clang'];
    for (const id of living) {
      const d = def(id);
      expect(d.family, id).toBeUndefined();
      expect(d.priority, id).toBeGreaterThan(MIX.flesh.priority);
      expect(d.priority, id).toBeLessThan(MIX.blast.priority);
      expect(d.maxVoices, id).toBeLessThanOrEqual(3);
      // A shotgun blast is one hit. A second wet layer on its frame only added level, and at point blank pushed the limiter.
      expect(d.perFrame, id).toBe(1);
    }
    // The dead are struck on the same frames under ids of their own, so they cannot take a living hit's start or voices.
    for (const id of ['corpse_body', 'corpse_punch']) {
      const d = def(id);
      expect(d.family, id).toBe('flesh');
      for (const hit of living) expect(d.priority, `${id} under ${hit}`).toBeLessThan(def(hit).priority);
    }
    // Under the headshot's own layers, which are what a head is meant to sound like.
    expect(def('hit_punch').priority).toBeLessThan(def('enemy_headshot').priority);
    expect(def('hit_confirm').priority).toBeLessThan(def('enemy_headshot').priority);
  });

  it('leaves the world its metal: doors, shutters, snares and rams keep the clank they had', () => {
    const world = def('metal_clang');
    expect({ ...world, recipe: undefined }).toEqual({ ...MIX.impact, volume: 0.46, send: 0.22, id: 'metal_clang', kind: 'synth', loop: false, recipe: undefined });
    // The same plate, rendered by the same build.
    expect(def('machine_clang').recipe!.build).toBe(world.recipe!.build);
  });

  it('builds the layers from approved recordings and a metal that is not flesh', () => {
    expect(def('hit_punch').files!.every(f => /^gore\/limb_thud_\d\.mp3$/.test(f))).toBe(true);
    expect(def('hit_confirm').files!.every(f => /^gore\/wet_slap_[1-4]\.mp3$/.test(f))).toBe(true);
    expect(def('corpse_body').files).toEqual(def('bullet_body').files);
    expect(def('corpse_punch').files).toEqual(def('hit_punch').files);
    const machine = def('machine_hit');
    expect(machine.kind).toBe('stack');
    expect(machine.layers!.map(l => l.id)).toEqual(['machine_clang']);
    expect(machine.layers![0]!.duration).toBeLessThan(0.3);
    expect(def('machine_clang').kind).toBe('synth');
  });
});

describe('casing impacts', () => {
  it('plays a distinct sample pack at each casing’s landing position and thins quiet rebounds', () => {
    const ctx = makeCtx();
    const plays: string[] = [];
    const position = new Vector3(2, 0, 1);
    const audio = {
      play(id: string, options: PlayOptions) {
        expect(options.position).toBe(position);
        expect(options.pitch).toBe(1);
        plays.push(id);
      },
    } as unknown as AudioSystem;
    new Reactions(ctx, audio);
    for (const kind of ['pistol', 'rifle', 'shotgun', 'cannon'] as const) {
      ctx.events.emit('fx:casing', { kind, position, strength: 0.8 });
      ctx.events.emit('fx:casing', { kind, position, strength: 0.2 });
    }
    expect(plays).toEqual(['casing_drop_pistol', 'casing_drop_rifle', 'casing_drop_shotgun', 'casing_drop_cannon']);
    const files = plays.flatMap(id => lookup(id)!.files!);
    expect(new Set(files).size).toBe(16);
  });
});

describe('body hit reactions', () => {
  interface Played { id: string; volume: number; pitch: number; spatial: boolean; delay: number }
  const rig = () => {
    const ctx = makeCtx({ enemies: { alive: [] } as unknown as Ctx['enemies'] });
    const plays: Played[] = [];
    const audio = {
      play: (id: string, o: PlayOptions = {}) => plays.push({ id, volume: o.volume ?? 1, pitch: o.pitch ?? 1, spatial: o.position !== undefined, delay: o.delay ?? 0 }),
    } as unknown as AudioSystem;
    const reactions = new Reactions(ctx, audio);
    const hit = (source: string, type: DamageType, amount: number, force: number, over: Partial<DamageResult> = {}, enemy = 'trooper', load?: DamageInfo['load']) => {
      ctx.events.emit('enemy:hit', {
        enemy: { id: enemy, machine: enemy === 'drone', center: new Vector3() } as unknown as EnemyInstance,
        damage: { amount, type, point: new Vector3(4, 1, 20), dir: new Vector3(0, 0, 1), force, source, load },
        result: { dealt: amount, killed: false, headshot: false, severed: [], blocked: false, ...over },
      });
    };
    // Audio runs after Weapons and Combat, so the end of the frame is where a held hit lands.
    const endFrame = () => reactions.update(1 / 60, null);
    const frames = (n: number) => {
      for (let i = 0; i < n; i++) {
        endFrame();
        ctx.time.tick(1 / 60);
      }
    };
    const count = (id: string) => plays.filter(p => p.id === id).length;
    return { ctx, plays, hit, endFrame, frames, count };
  };

  it('plays one katana chop for a cut that takes two regions (arm and forearm come off as two events, one cut)', () => {
    const r = rig();
    const enemy = { id: 'trooper', center: new Vector3() } as unknown as EnemyInstance;
    const damage = { amount: 90, type: 'slash', point: new Vector3(1, 1, -2), dir: new Vector3(0, 0, -1), force: 40, source: 'sword' } as DamageInfo;
    // As damage.ts sever() tells it: the region cut first, with `cut`, then the one below it.
    r.ctx.events.emit('enemy:severed', { enemy, region: 'armL', damage, cut: 'armL' });
    r.ctx.events.emit('enemy:severed', { enemy, region: 'forearmL', damage });
    expect(r.count('katana_sever')).toBe(1);
    r.ctx.events.emit('enemy:severed', { enemy, region: 'head', damage, cut: 'head' });
    expect(r.count('katana_behead')).toBe(1);
  });

  it('lands an SMG round as a punch where it struck and a 2D confirmation, every round at 800 a minute', () => {
    const r = rig();
    // 800 a minute at 60 fps is 4 and 5 frames apart in turn.
    for (let i = 0; i < 10; i++) {
      r.hit('smg', 'bullet', WEAPONS.smg.damage, WEAPONS.smg.force);
      r.frames(i % 2 ? 5 : 4);
    }
    expect(r.count('hit_punch')).toBe(10);
    expect(r.count('hit_confirm')).toBe(10);
    expect(r.plays.find(p => p.id === 'hit_punch')!.spatial).toBe(true);
    expect(r.plays.find(p => p.id === 'hit_confirm')!.spatial).toBe(false);
    expect(r.count('hit_marker')).toBe(10);
  });

  it('keeps the marker immediate, staggers the two body layers and leaves machines alone', () => {
    const r = rig();
    r.hit('smg', 'bullet', 25, 0);
    expect(r.plays.find(p => p.id === 'hit_marker')!.delay).toBe(0);
    r.endFrame();
    const thud = r.plays.find(p => p.id === 'hit_punch')!.delay;
    const wet = r.plays.find(p => p.id === 'hit_confirm')!.delay;
    expect(thud).toBeGreaterThan(0);
    expect(wet).toBeGreaterThan(thud);
    expect(wet).toBeLessThan(0.03);
    const machine = rig();
    machine.hit('smg', 'bullet', 25, 0, {}, 'drone');
    machine.endFrame();
    expect(machine.plays.find(p => p.id === 'hit_punch')!.delay).toBe(0);
    expect(machine.count('hit_confirm')).toBe(0);
  });

  it('keeps the hit marker without wet confirmation or a second punch for blunt loads', () => {
    for (const load of ['rubber', 'flash'] as const) {
      const r = rig();
      r.hit('smg', 'bullet', 25, 0, {}, 'trooper', load);
      r.endFrame();
      expect(r.count('hit_marker')).toBe(1);
      expect(r.count('hit_confirm')).toBe(0);
      expect(r.count('hit_punch')).toBe(0);
    }
  });

  it('hears six pellets on one frame as one heavier hit', () => {
    const r = rig();
    r.hit('smg', 'bullet', WEAPONS.smg.damage, 0);
    r.endFrame();
    const smg = r.plays.find(p => p.id === 'hit_punch')!;
    r.frames(30);
    r.plays.length = 0;
    for (let i = 0; i < 6; i++) r.hit('shotgun', 'pellet', WEAPONS.shotgun.damage, WEAPONS.shotgun.force);
    r.endFrame();
    expect(r.count('hit_punch')).toBe(1);
    expect(r.count('hit_confirm')).toBe(1);
    const pellets = r.plays.find(p => p.id === 'hit_punch')!;
    expect(pellets.volume).toBeGreaterThan(smg.volume);
    expect(pellets.pitch).toBeLessThan(smg.pitch);
  });

  it('deepens a burst and leaves the first hit clear again after a pause', () => {
    const r = rig();
    for (const gap of [5, 5, 18, 1]) {
      r.hit('smg', 'bullet', 25, 0);
      r.frames(gap);
    }
    const punch = r.plays.filter(p => p.id === 'hit_punch');
    const confirm = r.plays.filter(p => p.id === 'hit_confirm');
    expect(punch).toHaveLength(4);
    expect(punch[2]!.pitch).toBeLessThan(punch[0]!.pitch);
    expect(confirm[2]!.volume).toBeLessThan(confirm[0]!.volume);
    expect(punch[3]!.pitch).toBe(punch[0]!.pitch);
  });

  it('turns a stream of light rounds into a beat', () => {
    // The old Buzzsaw's round, 13 damage pushing with 6, one a frame: no gun fires it now, and the rule still holds.
    const r = rig();
    for (let i = 0; i < 60; i++) {
      r.hit('buzzsaw', 'bullet', 13, 6);
      r.frames(1);
    }
    expect(r.count('hit_punch')).toBeGreaterThanOrEqual(7);
    expect(r.count('hit_punch')).toBeLessThanOrEqual(10);
    // The rotary cannon's own round is heavier and is let through more often, and still not every frame.
    const heavy = rig();
    for (let i = 0; i < 60; i++) {
      heavy.hit('buzzsaw', 'bullet', WEAPONS.buzzsaw.damage, WEAPONS.buzzsaw.force);
      heavy.frames(1);
    }
    expect(heavy.count('hit_punch')).toBeGreaterThan(r.count('hit_punch'));
    expect(heavy.count('hit_punch')).toBeLessThanOrEqual(16);
  });

  it('leaves headshots, blocked rounds, blades, fire, assists and enemies to their own sounds', () => {
    const r = rig();
    r.hit('smg', 'bullet', 25, 0, { headshot: true });
    r.hit('shotgun', 'pellet', 20, 18);
    r.frames(10);
    r.hit('smg', 'bullet', 25, 0, { blocked: true });
    r.hit('sword', 'slash', 75, 60);
    r.hit('kiln', 'fire', 9, 1);
    r.hit('rocket', 'explosive', 100, 90, { killed: true });
    r.hit('sentry', 'bullet', 20, 5);
    r.hit('trooper', 'bullet', 10, 0);
    r.frames(10);
    expect(r.count('hit_punch')).toBe(0);
    expect(r.count('hit_confirm')).toBe(0);
  });

  it('keeps the headshot to itself whichever pellet of the blast landed first', () => {
    const r = rig();
    r.hit('shotgun', 'pellet', WEAPONS.shotgun.damage, WEAPONS.shotgun.force);
    r.hit('shotgun', 'pellet', WEAPONS.shotgun.damage, WEAPONS.shotgun.force, { headshot: true });
    r.hit('shotgun', 'pellet', WEAPONS.shotgun.damage, WEAPONS.shotgun.force);
    r.frames(1);
    expect(r.count('hit_punch')).toBe(0);
    expect(r.count('hit_confirm')).toBe(0);
    // The next blast, with no head in it, is a body hit again.
    r.frames(30);
    r.hit('shotgun', 'pellet', WEAPONS.shotgun.damage, WEAPONS.shotgun.force);
    r.endFrame();
    expect(r.count('hit_punch')).toBe(1);
  });

  it('drops a hit held over a pause rather than land it out of time', () => {
    const r = rig();
    r.hit('smg', 'bullet', WEAPONS.smg.damage, WEAPONS.smg.force);
    r.ctx.events.emit('game:state', { from: 'playing', to: 'paused' });
    r.frames(1);
    expect(r.count('hit_punch')).toBe(0);
  });

  it('gives a machine a lower, quieter punch under its clank and no flesh', () => {
    const r = rig();
    r.hit('smg', 'bullet', 25, 0);
    r.endFrame();
    const flesh = r.plays.find(p => p.id === 'hit_punch')!;
    r.frames(10);
    r.plays.length = 0;
    r.hit('smg', 'bullet', 25, 0, {}, 'drone');
    r.endFrame();
    expect(r.count('hit_confirm')).toBe(0);
    const metal = r.plays.find(p => p.id === 'hit_punch')!;
    expect(metal.volume).toBeLessThan(flesh.volume);
    expect(metal.pitch).toBeLessThan(flesh.pitch);
  });

  it('lands the killing round with its weight, and leaves the 2D confirmation to the kill marker', () => {
    const r = rig();
    r.hit('judge', 'bullet', 120, 40, { killed: true });
    r.endFrame();
    expect(r.count('hit_punch')).toBe(1);
    expect(r.count('hit_confirm')).toBe(0);
    expect(r.count('hit_marker')).toBe(0);
    // A blast whose first pellet wounds and a later one kills is a kill too.
    r.frames(30);
    r.hit('shotgun', 'pellet', WEAPONS.shotgun.damage, WEAPONS.shotgun.force);
    r.hit('shotgun', 'pellet', WEAPONS.shotgun.damage, WEAPONS.shotgun.force, { killed: true });
    r.endFrame();
    expect(r.count('hit_punch')).toBe(2);
    expect(r.count('hit_confirm')).toBe(0);
  });

  const man = (uid = 1) => ({ uid, id: 'trooper', alive: true, machine: false, center: new Vector3() }) as unknown as EnemyInstance;
  const wound = (r: ReturnType<typeof rig>, enemy: EnemyInstance, zone: string, source = 'smg') => {
    r.ctx.events.emit('enemy:wounded', {
      enemy, zone, label: '', bonus: 0,
      damage: { amount: 30, type: 'bullet', point: new Vector3(), dir: new Vector3(0, 0, 1), force: 0, source },
    } as unknown as GameEvents['enemy:wounded']);
  };

  it('plays the worst wound of the frame in place of the crunch, and nothing for a wound he died of', () => {
    const r = rig();
    const e = man();
    r.hit('smg', 'bullet', 30, 0);
    wound(r, e, 'thigh');
    wound(r, e, 'gut');
    r.endFrame();
    expect(r.count('hit_punch')).toBe(1);
    expect(r.count('hit_confirm')).toBe(0);
    expect(r.count('wound_crippling')).toBe(1);
    expect(r.count('wound_minor')).toBe(0);
    r.frames(30);
    r.plays.length = 0;
    wound(r, e, 'arm');
    (e as { alive: boolean }).alive = false;
    r.endFrame();
    expect(r.count('wound_minor')).toBe(0);
    // A bomber's blast is not the player's to be told about.
    wound(r, man(2), 'arm', 'bomber');
    r.endFrame();
    expect(r.count('wound_minor')).toBe(0);
  });

  it('says a dying line once per man, and never for one with a hole in his lung', () => {
    const r = rig();
    const a = man(1);
    const b = man(2);
    r.ctx.events.emit('enemy:condition', { enemy: a, condition: 'mortal' });
    r.endFrame();
    r.ctx.events.emit('enemy:condition', { enemy: a, condition: 'downed' });
    // The lung's wound and the mortal it causes can come in either order on the frame.
    r.ctx.events.emit('enemy:condition', { enemy: b, condition: 'mortal' });
    wound(r, b, 'lung');
    r.endFrame();
    expect(r.count('vox_dying_human')).toBe(1);
  });

  it('knocks a rolling ragdoll softly, and caps the knocks of a pile apart from its landings', () => {
    const r = rig();
    const land = (strength: number, kind = 'body') =>
      r.ctx.events.emit('gore:impact', { position: new Vector3(0, 0, 5), strength, kind } as GameEvents['gore:impact']);
    for (let i = 0; i < 20; i++) land(0.1);
    land(0.8);
    r.endFrame();
    expect(r.count('ragdoll_bump')).toBe(3);
    expect(r.count('body_fall_concrete') + r.count('body_fall_metal')).toBe(1);
    // A second's worth of frames refills about six.
    r.plays.length = 0;
    for (let i = 0; i < 60; i++) {
      land(0.1);
      r.frames(1);
    }
    expect(r.count('ragdoll_bump')).toBeGreaterThanOrEqual(5);
    expect(r.count('ragdoll_bump')).toBeLessThanOrEqual(7);
  });

  it('confirms a body kill from the player\'s gun with its own 2D sound, and rains a gib down where it happened', () => {
    const r = rig();
    const kill = (over: Partial<GameEvents['enemy:killed']>, source = 'smg') => r.ctx.events.emit('enemy:killed', {
      enemy: man(), damage: { amount: 99, type: 'bullet', point: new Vector3(), dir: new Vector3(0, 0, 1), force: 0, source },
      headshot: false, gibbed: false, ...over,
    } as GameEvents['enemy:killed']);
    kill({});
    kill({ headshot: true });
    kill({ gibbed: true });
    kill({}, 'bomber');
    expect(r.count('kill_body')).toBe(1);
    expect(r.count('gib_rain')).toBe(1);
  });
});

describe('ragdoll audio', () => {
  interface LoopRec {
    id: string;
    alive: boolean;
    volume: number;
    pitch: number;
    stopped: boolean;
    pos: Vector3;
    handle: LoopHandle;
  }

  const rig = (
    raycast?: (origin: Vector3, dir: Vector3, maxDist: number, mask: number, out: RayHit) => boolean,
    slides: RagdollSlide[] = [],
  ) => {
    const plays: { id: string; volume: number; pitch: number; delay: number; duration: number }[] = [];
    const loops: LoopRec[] = [];
    const ctx = makeCtx({
      player: { position: new Vector3() } as unknown as Ctx['player'],
      enemies: { alive: [] } as unknown as Ctx['enemies'],
      physics: raycast ? ({ raycastInto: raycast } as unknown as Ctx['physics']) : undefined,
      gore: { slidingRagdolls: () => slides } as unknown as Ctx['gore'],
    });
    const audio = {
      play: (id: string, o: PlayOptions = {}) => plays.push({
        id, volume: o.volume ?? 1, pitch: o.pitch ?? 1, delay: o.delay ?? 0, duration: o.duration ?? 0,
      }),
      startLoop: (id: string, o: LoopOptions = {}): LoopHandle => {
        const rec: LoopRec = {
          id,
          alive: true,
          volume: o.volume ?? 1,
          pitch: o.pitch ?? 1,
          stopped: false,
          pos: o.position ? o.position.clone() : new Vector3(),
          handle: null as unknown as LoopHandle,
        };
        rec.handle = {
          get alive() { return rec.alive; },
          setVolume(v: number) { rec.volume = v; },
          setPitch(p: number) { rec.pitch = p; },
          setPosition(pos: Vector3) { rec.pos.copy(pos); },
          stop() { rec.alive = false; rec.stopped = true; },
        };
        loops.push(rec);
        return rec.handle;
      },
    } as unknown as AudioSystem;
    const reactions = new Reactions(ctx, audio);
    const step = (n = 1, dt = 1 / 60) => {
      for (let i = 0; i < n; i++) {
        reactions.update(dt, null);
        ctx.time.tick(dt);
      }
    };
    const count = (id: string) => plays.filter(p => p.id === id).length;
    return { ctx, reactions, plays, loops, step, count };
  };

  it('probes along -dir to catch walls, falls back downward, and honors corpse-pile flesh overrides', () => {
    const probes: Vector3[] = [];
    const r = rig((_o, dir, _max, _mask, out) => {
      probes.push(dir.clone());
      // Wall on +X is glass; floor below (-Y) is dirt.
      if (dir.x > 0.7) { out.surface = 'glass'; return true; }
      if (dir.y < -0.7) { out.surface = 'dirt'; return true; }
      return false;
    });

    // Rebound direction is -X -> probes +X wall -> glass impact.
    r.ctx.events.emit('gore:impact', {
      position: new Vector3(0, 1, 4), strength: 0.6, kind: 'body', dir: new Vector3(-1, 0, 0),
    });
    expect(r.count('ragdoll_impact_glass')).toBe(1);
    expect(probes[0]!.x).toBeGreaterThan(0.9);

    // Rebound direction is +X -> probes -X (miss) -> falls back down (-Y) -> dirt impact.
    r.ctx.events.emit('gore:impact', {
      position: new Vector3(0, 1, 4), strength: 0.6, kind: 'body', dir: new Vector3(1, 0, 0),
    });
    expect(r.count('ragdoll_impact_dirt')).toBe(1);

    // Explicit corpse-on-corpse surface override bypasses world raycast and plays flesh pile impact.
    r.ctx.events.emit('gore:impact', {
      position: new Vector3(0, 1, 4), strength: 0.6, kind: 'body', surface: 'flesh',
    });
    expect(r.count('ragdoll_impact_flesh')).toBe(1);
  });

  it('routes impacts by velocity band, surface, part kind, armor, and machine material', () => {
    let floorSurface: SurfaceKind = 'concrete';
    const r = rig((_o, _dir, _max, _mask, out) => {
      out.surface = floorSurface;
      return true;
    });
    const emit = (over: Partial<GameEvents['gore:impact']>) => {
      r.ctx.events.emit('gore:impact', {
        position: new Vector3(0, 0, 5), strength: 0.55, kind: 'body', ...over,
      });
    };

    // Velocity bands on concrete: soft (<0.45), medium, hard slam (>=0.72 layers ragdoll_impact_hard).
    emit({ strength: 0.35 });
    emit({ strength: 0.58 });
    emit({ strength: 0.8 });
    expect(r.count('ragdoll_impact_soft')).toBe(1);
    expect(r.count('body_fall_concrete')).toBe(2);
    expect(r.count('ragdoll_impact_hard')).toBe(1);

    // Metal surface routes limbs & heads to their dedicated metal thuds.
    r.step(60);
    r.plays.length = 0;
    floorSurface = 'metal';
    emit({ kind: 'limb', strength: 0.5 });
    emit({ kind: 'head', strength: 0.5 });
    expect(r.count('limb_thud_metal')).toBe(1);
    expect(r.count('head_thud_metal')).toBe(1);

    // Armored ragdoll layers armor thud and close-range gear rattle.
    r.step(60);
    r.plays.length = 0;
    floorSurface = 'concrete';
    emit({ material: 'armored', strength: 0.6 });
    expect(r.count('body_fall_concrete')).toBe(1);
    expect(r.count('ragdoll_armor_thud')).toBe(1);
    expect(r.count('ragdoll_gear_rattle')).toBe(1);

    // Machine ragdoll uses mechanical bumps and impacts instead of flesh/concrete falls.
    r.step(60);
    r.plays.length = 0;
    emit({ material: 'machine', strength: 0.15 });
    emit({ material: 'machine', strength: 0.7 });
    expect(r.count('mech_ragdoll_bump')).toBe(2);
    expect(r.count('mech_ragdoll_impact')).toBe(1);
    expect(r.count('body_fall_concrete')).toBe(0);
    expect(r.count('ragdoll_bump')).toBe(0);
  });

  it('plays loose movement foley inside detail range on its own token bucket', () => {
    const r = rig();
    r.ctx.events.emit('gore:rustle', { position: new Vector3(0, 1, 5), strength: 0.6, material: 'flesh', kind: 'rustle' });
    r.ctx.events.emit('gore:rustle', { position: new Vector3(0, 1, 5), strength: 0.6, material: 'armored', kind: 'gear' });
    r.ctx.events.emit('gore:rustle', { position: new Vector3(0, 1, 5), strength: 0.7, material: 'flesh', kind: 'joint' });
    // Burst cap is 3; a 4th in the same frame is dropped, and distant (>18 m) rustles are culled.
    r.ctx.events.emit('gore:rustle', { position: new Vector3(0, 1, 5), strength: 0.8, material: 'flesh', kind: 'rustle' });
    expect(r.count('ragdoll_rustle')).toBe(1);
    expect(r.count('ragdoll_gear_rattle')).toBe(1);
    expect(r.count('ragdoll_joint_crack')).toBe(1);

    r.step(60);
    r.plays.length = 0;
    r.ctx.events.emit('gore:rustle', { position: new Vector3(0, 1, 30), strength: 0.9, material: 'flesh', kind: 'joint' });
    expect(r.count('ragdoll_joint_crack')).toBe(0);
  });

  it('lets a heavy wet flop through a shower of taps and keeps dry fragments dry', () => {
    const r = rig();
    const position = new Vector3(1, 0, 2);
    const hit = (strength: number, wet = true) =>
      r.ctx.events.emit('gore:impact', { position, kind: 'organ', strength, wet });
    hit(0.8, false);
    for (let i = 0; i < 10; i++) hit(0.15);
    hit(0.85);
    hit(0.95);
    expect(r.plays.map(p => p.id)).toEqual(['ragdoll_bump', 'gib_pat', 'gib_flop']);
    expect(r.plays[2]!.pitch).toBeLessThan(r.plays[1]!.pitch);
    expect(r.plays[2]!.volume).toBeGreaterThan(r.plays[1]!.volume);
    r.ctx.events.emit('gore:rustle', { position, kind: 'slosh', strength: 1, material: 'flesh' });
    expect(r.count('gib_slosh')).toBe(1);
    for (const id of ['gib_flop', 'gib_pat', 'gib_slosh']) expect(lookup(id)!.family).toBe('giblets');
  });

  it('keeps a gib’s chunks from using up the landings of the bodies coming down after it', () => {
    const r = rig((_o, _dir, _max, _mask, out) => {
      out.surface = 'concrete';
      return true;
    });
    // Thirty organ chunks land on one frame, then three bodies slam down on the next.
    for (let i = 0; i < 30; i++) {
      r.ctx.events.emit('gore:impact', { position: new Vector3(0, 0, 6), strength: 0.6, kind: 'organ' });
    }
    r.step(1);
    for (let i = 0; i < 3; i++) {
      r.ctx.events.emit('gore:impact', { position: new Vector3(i, 0, 8), strength: 0.8, kind: 'body' });
    }
    expect(r.count('body_fall_concrete')).toBe(3);
    expect(r.count('ragdoll_impact_hard')).toBe(3);
    // A pile is still capped: past the landing budget only hard slams get through, and only a few more of them.
    r.step(1);
    r.plays.length = 0;
    for (let i = 0; i < 20; i++) {
      r.ctx.events.emit('gore:impact', { position: new Vector3(0, 0, 8), strength: 0.85, kind: 'body' });
    }
    expect(r.count('body_fall_concrete')).toBeGreaterThan(2);
    expect(r.count('body_fall_concrete')).toBeLessThan(10);
  });

  it('gives a flung body the heavy slam, a bone break on some, and caps the breaks over a pile', () => {
    const r = rig((_o, _dir, _max, _mask, out) => {
      out.surface = 'concrete';
      return true;
    });
    // Use the actual repeatable series of accent choices across the whole pile.
    r.ctx.events.emit('gore:impact', { position: new Vector3(0, 0, 8), strength: 0.95, kind: 'body' });
    expect(r.count('body_fall_concrete')).toBe(1);
    expect(r.count('ragdoll_slam_heavy')).toBe(1);
    expect(r.count('ragdoll_impact_hard')).toBe(0);
    expect(r.count('ragdoll_bone_break')).toBe(1);
    // Twelve more flung bodies at once: every one slams, but the breaks stop at the budget.
    for (let i = 0; i < 12; i++) r.ctx.events.emit('gore:impact', { position: new Vector3(i, 0, 8), strength: 1, kind: 'body' });
    expect(r.count('ragdoll_bone_break')).toBe(2);
    // A limb arriving flat out can break as well; a machine never does.
    r.step(60);
    r.plays.length = 0;
    r.ctx.events.emit('gore:impact', { position: new Vector3(0, 0, 8), strength: 0.97, kind: 'limb' });
    expect(r.count('ragdoll_bone_break')).toBe(1);
    r.step(60);
    r.plays.length = 0;
    r.ctx.events.emit('gore:impact', { position: new Vector3(0, 0, 8), strength: 1, kind: 'body', material: 'machine' });
    expect(r.count('ragdoll_bone_break') + r.count('ragdoll_slam_heavy')).toBe(0);
    // Under the heavy band, the old hard layer and no break.
    r.step(60);
    r.plays.length = 0;
    r.ctx.events.emit('gore:impact', { position: new Vector3(0, 0, 8), strength: 0.8, kind: 'body' });
    expect(r.count('ragdoll_impact_hard')).toBe(1);
    expect(r.count('ragdoll_slam_heavy') + r.count('ragdoll_bone_break')).toBe(0);
  });

  it('hears a body slammed down 50 m away, and a knock or a chunk that far is not worth a voice', () => {
    const r = rig((_o, _dir, _max, _mask, out) => {
      out.surface = 'concrete';
      return true;
    });
    r.ctx.events.emit('gore:impact', { position: new Vector3(0, 0, 50), strength: 0.8, kind: 'body' });
    expect(r.count('body_fall_concrete')).toBe(1);
    expect(r.count('ragdoll_impact_hard')).toBe(1);
    r.ctx.events.emit('gore:impact', { position: new Vector3(0, 0, 70), strength: 0.15, kind: 'body' });
    r.ctx.events.emit('gore:impact', { position: new Vector3(0, 0, 70), strength: 0.6, kind: 'organ' });
    expect(r.count('ragdoll_bump')).toBe(0);
    expect(r.count('gib_flop') + r.count('gib_pat')).toBe(0);
    // The catalogue carries a landing that far: in range, and in a family of its own that gunfire and gore cannot thin.
    for (const id of ['body_fall_concrete', 'body_fall_metal', 'ragdoll_impact_hard', 'ragdoll_slam_heavy', 'ragdoll_bone_break', 'ragdoll_impact_dirt', 'limb_thud', 'head_thud']) {
      const def = lookup(id)!;
      expect(def.family, id).toMatch(/^ragdoll(Land|Heavy)$/);
      expect(attenuation(50, def.near, def.far), id).toBeGreaterThan(0.1);
    }
    expect(lookup('ragdoll_bump')!.family).toBe('ragdollKnock');
  });

  it('shapes just the near wet layer by weight and floor, without another start or random draw', () => {
    const r = rig();
    const land = (surface: SurfaceKind, massScale: number, at = 3, wet = true) => {
      r.plays.length = 0;
      r.ctx.events.emit('gore:impact', {
        position: new Vector3(0, 0, at), strength: 0.65, kind: 'body', wet, surface, massScale,
      });
      return r.plays.slice();
    };
    const draw = vi.spyOn(Math, 'random');
    try {
      const light = land('concrete', 0.5);
      const heavy = land('concrete', 2);
      const metal = land('metal', 2);
      const dirt = land('dirt', 2);
      const far = land('concrete', 2, 30);
      const dry = land('concrete', 2, 3, false);
      expect(draw).not.toHaveBeenCalled();
      expect(heavy.map(p => p.id)).toEqual(['body_fall_concrete', 'flesh_slosh']);
      expect(dry).toEqual([heavy[0]]);
      expect(heavy[1]!.delay).toBe(0.03);
      expect(heavy[1]!.volume).toBeGreaterThan(light[1]!.volume);
      expect(heavy[1]!.pitch).toBeLessThan(light[1]!.pitch);
      expect(metal[1]!.pitch).toBeGreaterThan(dirt[1]!.pitch);
      expect(dirt[1]!.volume).toBeLessThan(heavy[1]!.volume);
      expect(far[1]!.volume).toBeCloseTo(far[0]!.volume * 0.6);
    } finally { draw.mockRestore(); }
  });

  it('leaves the sustained drag to the moving voice and clears the cut for the next sound', () => {
    const r = rig();
    const before = DevFlags.landingSound;
    try {
      const hit = () => r.ctx.events.emit('gore:impact', {
        position: new Vector3(0, 0, 4), strength: 0.8, kind: 'body', wet: true, surface: 'concrete',
      });
      hit();
      const first = r.plays.slice();
      expect(first.at(-1)).toMatchObject({ id: 'body_drag', duration: 0.32, delay: 0.12 });
      r.reactions.reset();
      DevFlags.landingSound = false;
      r.plays.length = 0;
      hit();
      expect(r.plays.map(p => p.id)).toEqual(first.map(p => p.id));
      expect(r.plays.every(p => p.duration === 0)).toBe(true);
      expect(r.plays[0]).toEqual(first[0]);
    } finally { DevFlags.landingSound = before; }
  });

  it('bends an existing wet skid into its stop, follows its position and forgets it on slot reuse', () => {
    const slide: RagdollSlide = { id: 1, position: new Vector3(0, 0, 3), speed: 6, material: 'flesh', wet: true };
    const slides = [slide];
    const r = rig(undefined, slides);
    r.step(1, 0.1);
    slide.speed = 3;
    slide.position.x = 1;
    r.step(1, 0.1);
    expect(r.loops).toHaveLength(1);
    const loop = r.loops[0]!;
    expect(loop.pos).toEqual(slide.position);
    const slowingPitch = loop.pitch, slowingVolume = loop.volume;
    slides.length = 0;
    r.step(1, 0.04);
    expect(loop.pitch).toBeLessThan(slowingPitch);
    expect(loop.alive).toBe(true);
    r.step(2, 0.04);
    expect(loop.alive).toBe(false);
    slides.push({ ...slide, id: 2 });
    r.step(2, 0.1);
    expect(r.loops).toHaveLength(2);
    expect(r.loops[1]!.pitch).toBeGreaterThan(slowingPitch);
    expect(r.loops[1]!.volume).toBeLessThan(slowingVolume);
  });

  it('leaves dry and mechanical slides alone and restores the previous wet response with the switch off', () => {
    const before = DevFlags.landingSound;
    const skid = (enabled: boolean, material: RagdollSlide['material'], wet: boolean) => {
      DevFlags.landingSound = enabled;
      const slides: RagdollSlide[] = [{ id: 1, position: new Vector3(0, 0, 4), speed: 6, material, wet }];
      const r = rig(undefined, slides);
      r.step(1, 0.1);
      slides[0]!.speed = 3;
      r.step(1, 0.1);
      slides.length = 0;
      r.step(1, 0.04);
      const { pitch, volume } = r.loops[0]!;
      return { pitch, volume };
    };
    try {
      const old = skid(false, 'flesh', true);
      expect(skid(true, 'flesh', false)).toEqual(old);
      expect(skid(true, 'machine', true)).toEqual(old);
      expect(skid(true, 'flesh', true).pitch).toBeLessThan(old.pitch);
    } finally { DevFlags.landingSound = before; }
  });

  it('drives a 3-slot continuous scrape loop pool with surface swaps and clean shutdown', () => {
    let surface: SurfaceKind = 'concrete';
    const slides: RagdollSlide[] = [
      { id: 1, position: new Vector3(0, 0, 3), speed: 4.0, material: 'flesh', wet: false },
      { id: 2, position: new Vector3(0, 0, 5), speed: 3.5, material: 'machine', wet: false },
      { id: 3, position: new Vector3(0, 0, 7), speed: 3.5, material: 'flesh', wet: true },
      // 4th farther ragdoll must not steal a slot beyond the 3-slot cap.
      { id: 4, position: new Vector3(0, 0, 15), speed: 5.0, material: 'flesh', wet: false },
    ];
    const r = rig((_o, _dir, _max, _mask, out) => {
      out.surface = surface;
      return true;
    }, slides);

    r.step(1, 0.1);
    expect(r.loops.map(l => l.id)).toEqual([
      'ragdoll_scrape_concrete_loop',
      'mech_ragdoll_scrape_loop',
      'ragdoll_scrape_wet_loop',
    ]);
    expect(r.loops.filter(l => l.alive).length).toBe(3);

    // Moving onto metal swaps flesh/wet scrapes to metal on the next scan tick while keeping machine on mech scrape.
    surface = 'metal';
    r.step(2, 0.1);
    expect(r.loops.filter(l => l.alive).map(l => l.id).sort()).toEqual([
      'mech_ragdoll_scrape_loop',
      'ragdoll_scrape_metal_loop',
      'ragdoll_scrape_metal_loop',
    ]);

    // Stopping all ragdolls releases every active loop after the short hold window.
    slides.length = 0;
    r.step(3, 0.05);
    expect(r.loops.filter(l => l.alive).length).toBe(0);

    // Dirt surface selection and reset() cleanup.
    surface = 'dirt';
    slides.push({ id: 5, position: new Vector3(0, 0, 4), speed: 3.0, material: 'flesh', wet: false });
    r.step(2, 0.1);
    expect(r.loops.filter(l => l.alive).map(l => l.id)).toEqual(['ragdoll_scrape_dirt_loop']);
    r.reactions.reset();
    expect(r.loops.filter(l => l.alive).length).toBe(0);
  });
});

describe('distance', () => {
  it('is flat inside near, falls after it, and is silent at far', () => {
    expect(attenuation(3, 5, 90)).toBe(1);
    expect(attenuation(40, 5, 90)).toBeLessThan(attenuation(20, 5, 90));
    expect(attenuation(90, 5, 90)).toBe(0);
  });

  it('darkens with range', () => {
    expect(airCutoff(100)).toBeLessThan(airCutoff(20));
    expect(airCutoff(5000)).toBeGreaterThanOrEqual(500);
  });

  it('gets wetter against the direct sound with range, but the room itself still fades', () => {
    const near = 5;
    const far = 90;
    const ratio = (d: number) => wetness(d, near, attenuation(d, near, far)) / attenuation(d, near, far);
    expect(ratio(60)).toBeGreaterThan(ratio(20));
    expect(wetness(80, near, attenuation(80, near, far))).toBeLessThan(wetness(6, near, attenuation(6, near, far)));
    expect(wetness(far, near, 0)).toBe(0);
  });

  it('crossfades close and far recordings at equal power across [from, to]', () => {
    expect(distanceBlend(0, 18, 45)).toEqual({ close: 1, far: 0 });
    expect(distanceBlend(18, 18, 45)).toEqual({ close: 1, far: 0 });
    const mid = distanceBlend(31.5, 18, 45);
    expect(mid.close).toBeCloseTo(Math.SQRT1_2, 5);
    expect(mid.far).toBeCloseTo(Math.SQRT1_2, 5);
    expect(Math.hypot(mid.close, mid.far)).toBeCloseTo(1, 5);
    expect(distanceBlend(45, 18, 45)).toEqual({ close: 0, far: 1 });
    expect(distanceBlend(120, 18, 45)).toEqual({ close: 0, far: 1 });
  });

  it('carries enemy shots across the map while protecting nearby fire and player sounds', () => {
    for (const id of [
      'enemy_pistol', 'enemy_smg', 'enemy_rifle', 'enemy_shotgun', 'enemy_shoot', 'elite_flail_shot',
      'bastion_rotary', 'mounted_gun', 'gunship_gun', 'sniper_fire', 'enemy_rocket_fire',
    ]) {
      const blend = lookup(id)!.distance!;
      const close = lookup(blend.close)!;
      const far = lookup(blend.far)!;
      expect(close.kind, id).toMatch(/^(sample|synth)$/);
      expect(far.files, id).toHaveLength(3);
      expect(close.critical || far.critical, id).toBe(false);
      expect(far.priority, id).toBeLessThanOrEqual(close.priority);
      expect(far.airDelay, id).toBe(close.airDelay);
      expect(close.near, id).toBeGreaterThanOrEqual(15);
      expect(close.far, id).toBeGreaterThan(blend.to);
      expect(far.volume * attenuation(150, far.near, far.far), id).toBeGreaterThan(quietFloor(1));
      expect(far.volume * attenuation(300, far.near, far.far), id).toBeGreaterThan(quietFloor(0));
      expect(attenuation(700, far.near, far.far), id).toBe(0);
    }
  });

  it('wires grenade_explode to close and far recordings on disk with a synth fallback', () => {
    const def = lookup('grenade_explode')!;
    expect(def.kind).toBe('distance');
    expect(def.distance).toEqual({ close: 'grenade_explode_close', far: 'grenade_explode_far', from: 18, to: 45 });
    for (const id of [def.distance!.close, def.distance!.far]) {
      const sampleDef = lookup(id)!;
      expect(sampleDef.kind).toBe('sample');
      expect(statSync(join(__dirname, '../../public/audio/sfx', sampleDef.file!)).size).toBeGreaterThan(1000);
      expect(lookup(sampleDef.fallback!)?.kind).toBe('synth');
    }
  });
});

describe('autocannon_fire', () => {
  // The first recording held a second shot at 0.82 s. Frame count comes from the MP3's Info tag.
  it('ends before a second shot could start', () => {
    const mp3 = readFileSync(join(__dirname, '../../public/audio/sfx/autocannon_fire.mp3'));
    const tag = mp3.indexOf('Info');
    expect(tag).toBeGreaterThan(0);
    expect(mp3.readUInt32BE(tag + 8) * 1152 / 48000).toBeLessThan(0.9);
  });
});

describe('rooms', () => {
  it('measure close to their spec, and the Foundry is the longest', () => {
    const times = ROOM_IDS.map(id => {
      const [left] = generateImpulse(ROOMS[id], RATE, 7);
      const t60 = measureT60(left, RATE);
      expect(t60, id).toBeGreaterThan(ROOMS[id].t60[1] * 0.7);
      expect(t60, id).toBeLessThan(Math.max(...ROOMS[id].t60) * 1.25);
      return { id, t60 };
    });
    expect(times.sort((a, b) => b.t60 - a.t60)[0]!.id).toBe('foundry');
  });

  it('map every world zone', () => {
    for (const id of ROOM_IDS) expect(roomForZone(id)).toBe(id);
    expect(roomForZone(null)).toBe('core');
  });
});

describe('analysis', () => {
  it('reads level and envelope from a known decaying tone', () => {
    const s = analyze([sine(1000, 1, t => 0.8 * Math.exp(-t * 12))], RATE);
    expect(s.peak).toBeGreaterThan(0.75);
    expect(s.peak).toBeLessThan(0.81);
    expect(s.attackMs).toBeLessThan(5);
    expect(s.decaySeconds).toBeGreaterThan(0.25);
    expect(s.decaySeconds).toBeLessThan(0.5);
    expect(Math.abs(s.centroid - 1000)).toBeLessThan(150);
  });

  it('reads a slow swell as a slow attack', () => {
    expect(analyze([sine(440, 1, t => t * 0.8)], RATE).attackMs).toBeGreaterThan(700);
  });

  it('fails silence, clipping, NaN and DC', () => {
    const fails = (data: Float32Array) => checkStats(analyze([data], RATE), undefined, false, 0.89);
    expect(fails(new Float32Array(RATE)).join()).toMatch(/silent/);
    const clipped = sine(200, 0.5, () => 1.4).map(v => Math.max(-1, Math.min(1, v)));
    expect(fails(clipped).join()).toMatch(/clipped/);
    const nan = sine(200, 0.5, () => 0.89);
    nan[100] = Number.NaN;
    expect(fails(nan).join()).toMatch(/non-finite/);
    expect(fails(sine(200, 0.5, () => 0.6).map(v => v + 0.29)).join()).toMatch(/dc offset/);
  });

  it('finds a sustained tone louder than a click of the same peak', () => {
    const click = new Float32Array(RATE / 2);
    click[1000] = 0.9;
    expect(loudness([sine(1000, 0.5, () => 0.9)], RATE)).toBeGreaterThan(loudness([click], RATE) * 5);
  });
});

/** Let parallel browser runs keep separate audio-report.mjs measurements.
 * A missing explicitly requested report should fail the check. */
const reportPath = process.env.OP2_AUDIO_REPORT || join(__dirname, '../../tools/out/audio-report.json');
const report = process.env.OP2_AUDIO_REPORT || existsSync(reportPath)
  ? JSON.parse(readFileSync(reportPath, 'utf8')) as { failures: number; lines: { id: string; kind: string; mixLoud: number; stats: AudioStats[]; failures: string[] }[] }
  : null;

describe.skipIf(!report)('real renders', () => {
  const synths = report?.lines.filter(l => l.kind === 'synth') ?? [];

  it('covers every synthesized id', () => {
    const expected = [...CATALOG.values()].filter(d => d.kind === 'synth').map(d => d.id).sort();
    expect(synths.map(l => l.id).sort()).toEqual(expected);
  });

  it('decodes all Sump takes with headroom and consistent levels', () => {
    for (const sound of CATALOG.values()) {
      if (!sound.id.startsWith('sump_')) continue;
      const line = report!.lines.find(l => l.id === sound.id)!;
      expect(line.stats, sound.id).toHaveLength(sound.files!.length);
      for (const take of line.stats) {
        expect(take.peak, sound.id).toBeLessThan(0.98);
        expect(take.loud, sound.id).toBeGreaterThan(0.16);
        expect(take.loud, sound.id).toBeLessThan(0.23);
      }
    }
  });

  it('decodes the movement and combat takes without clipping, level jumps or loop clicks', () => {
    for (const sound of actionSounds) {
      const stats = report!.lines.find(l => l.id === sound.id)!.stats;
      expect(stats, sound.id).toHaveLength(sound.files?.length ?? 1);
      const levels = stats.map(s => s.loud);
      expect(Math.max(...levels) / Math.min(...levels), sound.id).toBeLessThan(1.12);
      for (const s of stats) {
        expect(s.peak, sound.id).toBeLessThan(1);
        expect(s.rms, sound.id).toBeGreaterThan(0.002);
        if (sound.loop) expect(s.seam, sound.id).toBeLessThan(6);
      }
    }
  });

  it('keeps a close enemy shot just under its player counterpart and rolls off the distant crack', () => {
    const line = (id: string) => report!.lines.find(l => l.id === id)!;
    const level = (id: string) => line(id).mixLoud;
    for (const [id, player] of Object.entries({
      enemy_pistol: 'pistol_shot', enemy_smg: 'smg_shot', enemy_rifle: 'harrow_shot',
      enemy_shotgun: 'pump_shotgun_shot', sniper_fire: 'awl_shot', elite_flail_shot: 'flail_shot',
    })) {
      const { close, far } = lookup(id)!.distance!;
      // Mono directly ahead in equal-power stereo loses 3 dB per channel.
      const ratio = level(close) * Math.SQRT1_2 / level(player);
      expect(ratio, id).toBeGreaterThan(0.55);
      expect(ratio, id).toBeLessThan(1);
      expect(level(far), id).toBeLessThan(level(close));
      const centroid = (name: string) => line(name).stats.reduce((sum, s) => sum + s.centroid, 0) / line(name).stats.length;
      expect(centroid(far), id).toBeLessThan(centroid(close));
    }
    for (const def of CATALOG.values()) {
      if (!def.files?.[0]?.startsWith('gunfire/')) continue;
      const stats = line(def.id).stats;
      expect(stats, def.id).toHaveLength(3);
      for (const take of stats) {
        expect(take.peak, def.id).toBeLessThan(1);
        expect(take.loud, def.id).toBeGreaterThan(0.18);
        expect(take.tail, def.id).toBeLessThan(0.1);
      }
    }
  });

  it('decodes every Frame take and keeps the motor loops continuous', () => {
    for (const sound of CATALOG.values()) {
      if (!sound.id.startsWith('frame_')) continue;
      const line = report!.lines.find(l => l.id === sound.id)!;
      expect(line.stats, sound.id).toHaveLength(sound.files?.length ?? 1);
      for (const stats of line.stats) {
        expect(stats.peak, sound.id).toBeLessThan(1);
        expect(stats.rms, sound.id).toBeGreaterThan(0.002);
        if (sound.loop) expect(stats.seam, sound.id).toBeLessThan(6);
      }
    }
  });

  it('decodes continuous Jackal and Warthog loops with procedural fallbacks', () => {
    for (const id of ['warthog_burst_loop', 'warthog_engine_loop', 'jackal_engine_loop']) {
      const sound = lookup(id)!;
      expect(sound).toMatchObject({ kind: 'sample', loop: true });
      expect(lookup(sound.fallback!)).toMatchObject({ kind: 'synth', loop: true });
      const stats = report!.lines.find(l => l.id === id)!.stats[0]!;
      expect(stats.seam, id).toBeLessThan(6);
      expect(stats.peak, id).toBeLessThan(1);
      expect(stats.rms, id).toBeGreaterThan(0.05);
    }
  });

  it('passes every recipe check', () => {
    expect(report!.lines.filter(l => l.failures.length > 0).map(l => `${l.id}: ${l.failures.join('; ')}`)).toEqual([]);
  });

  it('keeps level inside bounds and every envelope finite', () => {
    for (const line of synths) {
      for (const s of line.stats) {
        expect(s.nan, line.id).toBe(0);
        expect(s.peak, line.id).toBeLessThan(1);
        expect(s.rms, line.id).toBeGreaterThan(0.002);
        expect(s.seconds, line.id).toBeGreaterThanOrEqual(0.015);
      }
    }
  });

  /**
   * Levels from the report's own measurements of the recordings each layer reuses. A pack's level is its mean loudness
   * matched by `trimFor`, as the bank does at load. A 3D voice in front plays a mono buffer 3 dB down, as the panner does.
   */
  it('puts a body hit over the gun up close, under the headshot, and keeps it heard at 30 m', () => {
    const line = (id: string) => report!.lines.find(l => l.id === id)!;
    const mixLoud = (id: string) => line(id).mixLoud;
    const packLevel = (id: string, recordings: string, count: number) => {
      const louds = line(recordings).stats.slice(0, count).map(s => s.loud);
      const mean = louds.reduce((a, b) => a + b, 0) / louds.length;
      return mean * trimFor(mean) * lookup(id)!.volume;
    };
    const front = Math.SQRT1_2;
    const smg = mixLoud('smg_fire');
    const headshot = Math.max(mixLoud('enemy_headshot'), mixLoud('enemy_headshot2'), mixLoud('enemy_headshot3'));
    const wet = packLevel('bullet_body', 'bullet_body', 6);
    const punch = packLevel('hit_punch', 'limb_thud', 5);
    const confirm = packLevel('hit_confirm', 'wet_slap', 4);
    const at = (id: string, d: number) => attenuation(d, lookup(id)!.near, lookup(id)!.far);
    // Loudness of layers that do not share a band adds as power.
    const hit = (w: number, d: number) => {
      const l = bodyHitLevels(w);
      return Math.hypot(wet * at('bullet_body', d) * front, punch * l.punchVolume * at('hit_punch', d) * front, confirm * l.confirmVolume);
    };
    const smgWeight = hitWeight(WEAPONS.smg.damage, 'bullet', 0);

    // The confirmation alone stays well under the gun and the headshot, at any weight.
    expect(confirm * bodyHitLevels(smgWeight).confirmVolume).toBeLessThan(smg * 0.4);
    expect(confirm * bodyHitLevels(1).confirmVolume).toBeLessThan(smg * 0.6);
    // The heaviest rounds may land over it up close (2026-11-16): a headshot drops the body hit on its frame, so they never meet.
    expect(hit(smgWeight, 3)).toBeLessThan(headshot);
    // Up close an SMG hit reads over its own shot, by 2 to 6 dB. Before 2026-11-16 it was level with it, and went unheard.
    expect(hit(smgWeight, 3) / smg).toBeGreaterThan(1.25);
    expect(hit(smgWeight, 3) / smg).toBeLessThan(2);
    // At 30 m it is under 4.5 dB down, where it was 7 dB down and the old wet hit alone 21 dB down.
    expect(hit(smgWeight, 30) / smg).toBeGreaterThan(0.6);
    expect((wet / lookup('bullet_body')!.volume) * 0.42 * 0.8 * attenuation(30, 5, 55) * front / smg).toBeLessThan(0.1);
    // A heavier round is a heavier hit at every range.
    for (const d of [3, 10, 30, 60]) expect(hit(weightOf('judge'), d), `${d} m`).toBeGreaterThan(hit(smgWeight, d) * 1.15);
  });

  it('lets a hit ring out rather than get cut off', () => {
    for (const line of synths) {
      // A radio clicks off, which is the one hit that is meant to end on a hard edge.
      if (CATALOG.get(line.id)!.loop || line.id === 'vox_radio') continue;
      for (const s of line.stats) if (s.attackMs < 30) expect(s.tail, line.id).toBeLessThan(0.5);
    }
  });
});

describe('head stomp impact rotation', () => {
  it('defines stomp_impact as a rotating group of four critical samples on disk', () => {
    const def = lookup('stomp_impact')!;
    expect(def.kind).toBe('group');
    expect(def.rotate).toBe(true);
    expect(def.members).toEqual(['stomp_impact_1', 'stomp_impact_2', 'stomp_impact_3', 'stomp_impact_4']);
    for (const id of def.members!) {
      const m = lookup(id)!;
      expect(m.kind, id).toBe('sample');
      expect(m.critical, id).toBe(true);
      expect(statSync(join(__dirname, '../../public/audio/sfx', m.file!)).size, m.file).toBeGreaterThan(1000);
    }
    expect(lookup('stomp_hit')!.layers!.map(l => l.id)).toEqual(['stomp_impact', 'stomp_sub', 'stomp_crunch', 'stomp_splat']);
  });

  it('cycles stomp_impact_1..4 in order on each stomp_hit alongside its other stack layers', () => {
    const engine = new AudioEngine(makeCtx());
    // Seed a lightweight AudioContext stub and pretend every sound has a decoded buffer so layer() reaches startVoice.
    const internal = engine as unknown as {
      ac: { currentTime: number; state: string };
      sounds: Map<string, { def: SoundDef; buffers: unknown[] | null; trim: number; loudSum: number; lastPick: number; lastFrame: number; frameCount: number; wanted: boolean }>;
      startVoice: (sound: { def: SoundDef }) => null;
    };
    internal.ac = { currentTime: 1, state: 'running' };
    for (const def of CATALOG.values()) {
      internal.sounds.set(def.id, { def, buffers: [{}], trim: 1, loudSum: 0, lastPick: -1, lastFrame: -1, frameCount: 0, wanted: false });
    }
    const started: string[] = [];
    internal.startVoice = (sound) => {
      started.push(sound.def.id);
      return null;
    };

    const hits: string[][] = [];
    for (let i = 0; i < 5; i++) {
      started.length = 0;
      engine.play('stomp_hit');
      hits.push([...started]);
    }

    expect(hits).toEqual([
      ['stomp_impact_1', 'stomp_sub', 'stomp_crunch', 'stomp_splat'],
      ['stomp_impact_2', 'stomp_sub', 'stomp_crunch', 'stomp_splat'],
      ['stomp_impact_3', 'stomp_sub', 'stomp_crunch', 'stomp_splat'],
      ['stomp_impact_4', 'stomp_sub', 'stomp_crunch', 'stomp_splat'],
      ['stomp_impact_1', 'stomp_sub', 'stomp_crunch', 'stomp_splat'],
    ]);
  });
});
