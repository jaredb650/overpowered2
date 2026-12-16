import { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioSystem, Ctx, DamageInfo, GameEvents, RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import type { EnemyInstance } from '../core/gameplay';
import { Gore6 } from '../core/gore6';
import { WoundTuning } from '../gore/wounds';
import { makeCtx } from '../sandbox/harness';
import { ContactAcoustics, ContactSpace, type ImpactOptions, type Landing, type Strike } from './contactAcoustics';
import type { Sound } from './bank';
import { Reactions } from './reactions';
import type { Voice } from './voices';

const original = Gore6.sound, echo = Gore6.echo, gore = WoundTuning.level, landing = DevFlags.landingSound;
afterEach(() => {
  Gore6.sound = original;
  Gore6.echo = echo;
  WoundTuning.level = gore;
  DevFlags.landingSound = landing;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const front = new Vector3(0, 1, -3);
const ear = new Vector3(0, 1, 0);
function room() {
  let walls = true;
  const cast = vi.fn((p: Vector3, dir: Vector3, _range: number, _mask: number, out: RayHit) => {
    if (!walls) return false;
    out.surface = dir.y ? 'metal' : dir.x < 0 ? 'dirt' : 'concrete';
    out.normal.copy(dir).negate();
    out.distance = dir.y ? 2 : dir.z ? 4 : 1;
    out.point.copy(p).addScaledVector(dir, out.distance);
    return true;
  });
  const ctx = makeCtx({ physics: {raycastInto:cast} as unknown as Ctx['physics'] });
  return { ctx, cast, open() { walls = false; } };
}

describe('nearby geometry', () => {
  it('measures two hard returns and rejects an absorbent wall and a doubled reflection', () => {
    const { ctx, cast } = room();
    const space = new ContactSpace();
    space.sample(ctx, front, ear);
    expect(cast).toHaveBeenCalledTimes(4);
    // 2 m up, then the slant path back to the ear. The opposite side is nearer.
    expect(space.delay[0]).toBeCloseTo((2 + Math.hypot(2, 3) - 3) / 343, 6);
    expect(space.delay[1]).toBeCloseTo((1 + Math.hypot(1, 3) - 3) / 343, 6);
    expect(space.gain[0]).toBeGreaterThan(space.gain[1]);
    expect(space.gain[1]).toBeGreaterThan(0);
  });

  it('bounds ray work for a burst and refuses to carry a wall across the room', () => {
    const { ctx, cast, open } = room();
    const space = new ContactSpace();
    space.sample(ctx, front, ear);
    const gains = space.gain.slice();
    open();
    space.sample(ctx, new Vector3(7,0,0), ear);
    expect(space.gain).toEqual([0,0]);
    for (let i = 0; i < 14; i++) { ctx.time.tick(1/60); space.sample(ctx, front, ear); }
    expect(space.gain).toEqual(gains);
    expect(cast).toHaveBeenCalledTimes(4);
    for (let i = 0; i < 6; i++) ctx.time.tick(1/60);
    space.sample(ctx, front, ear);
    expect(space.gain).toEqual([0,0]);
    expect(cast).toHaveBeenCalledTimes(8);
    space.reset();
    space.sample(ctx, front, ear);
    expect(cast).toHaveBeenCalledTimes(12);
  });
});

function rig() {
  const calls: (ImpactOptions & {id: string})[] = [];
  const audio = {
    play(id: string, opts: ImpactOptions) {
      calls.push({ ...opts, id, contact:opts.contact ? {...opts.contact} : undefined });
    },
  } as unknown as AudioSystem;
  const deck = {
    isFixed: () => false,
    velocityAtPoint(p: Vector3, out: Vector3) { return out.set(3,0,p.z === -3 ? 4 : 0); },
  };
  const cast = vi.fn((_p: Vector3,_dir: Vector3,_range:number,_mask:number,h: RayHit) => {
    h.normal.set(0,1,0);
    h.point.set(0,0,-3);
    h.surface = 'metal';
    h.collider = { parent:()=>deck } as unknown as RayHit['collider'];
    return true;
  });
  const wetAt = vi.fn((_x:number,y:number,z:number)=>y === 0 && z === -3);
  const ctx = makeCtx({
    player: {position: new Vector3(), armor: 0} as Ctx['player'],
    physics: {raycastInto:cast} as unknown as Ctx['physics'],
    gore: {wetAt} as unknown as Ctx['gore'],
    enemies: {alive:[]} as unknown as Ctx['enemies'],
  });
  const reactions = new Reactions(ctx,audio);
  const actor = { id:'trooper', center:front, uid:21, alive:true, char:{burn:0} } as unknown as EnemyInstance;
  function strike(rapid = false) {
    const damage: DamageInfo = {
      type:'bullet', point: front, dir: new Vector3(0,0,-1), amount:rapid ? 22 : 120, force: 10,
      source:rapid ? 'smg' : 'judge', region:'chest',
    };
    ctx.events.emit('enemy:hit', {enemy:actor,damage,result:{blocked:false,headshot:false,killed:false,severed:[],dealt:damage.amount}});
    reactions.update(1/60, null);
  }
  const drop = (over: Partial<GameEvents['gore:impact']> = {}) => ctx.events.emit('gore:impact',
    {position:new Vector3(0,0.1,-3),strength:0.6,kind:'organ',wet:false,...over});
  return { ctx, calls, actor, reactions, strike, drop, wetAt, cast };
}

describe('material and ownership', () => {
  it('reads the moving receiver at the collision, queries the surface for wetness and limits detail per frame', () => {
    const r = rig();
    const rand = vi.spyOn(Math,'random');
    r.drop();
    r.drop({wet:true});
    r.drop({wet:true});
    expect(r.calls.map(c=>c.id)).toEqual(['ragdoll_bump','gib_flop','gib_flop']);
    expect(r.calls[0]!.contact).toEqual({kind:'fragment',surface:'metal',pool:true,wet:false,speed:5,strength:0.6});
    expect(r.calls.slice(1).every(c=>!c.contact)).toBe(true);
    expect(r.cast).toHaveBeenCalledOnce();
    expect(r.wetAt).toHaveBeenCalledWith(0,0,-3,0.085);
    r.drop({kind:'body',surface:'flesh',wet:true});
    expect(r.calls.at(-1)!.contact).toMatchObject({kind:'body',surface:'flesh',pool:false,wet:true,speed:0});
    expect(r.cast).toHaveBeenCalledOnce();
    expect(rand).not.toHaveBeenCalled();
  });

  it('leaves the machine, distance, execution and low setting paths alone', () => {
    for (const mode of ['switch','low','machine','paused','execution','distant','landing']) {
      const r = rig();
      Gore6.sound = mode !== 'switch';
      WoundTuning.level = mode === 'low' ? 0 : 1;
      DevFlags.landingSound = mode !== 'landing';
      r.ctx.time.paused = mode === 'paused';
      if (mode === 'execution') r.ctx.events.emit('execution:start',{enemy:r.actor,kind:'takedown'});
      r.drop({position:new Vector3(0,.1, mode === 'distant' ? 19 : 3), material:mode === 'machine' ? 'machine' : 'flesh'});
      expect(r.cast,mode).not.toHaveBeenCalled();
      expect(r.calls[0]?.contact,mode).toBeUndefined();
      if (!['distant','machine','landing'].includes(mode)) {
        r.strike();
        expect(r.calls.find(c=>c.id==='hit_punch')?.contact,mode).toBeUndefined();
      }
    }
  });

  it('limits the local reduction to a few incidental sounds for 110 ms, without rearming it on the next hit', () => {
    const {ctx,reactions,strike} = rig();
    const m = reactions.contacts!;
    strike();
    const drop = (p = front) => m.detailGain('impact_decal_drop_large',p);
    expect(drop()).toBeCloseTo(0.37);
    expect(drop(new Vector3(0,1,-7))).toBe(1);
    for (const id of ['hit_marker','hit_punch','pain_yelp_t2','wound_minor','gib_flop','body_fall_metal','armor_hit','amb_transit']) {
      expect(m.detailGain(id,front),id).toBe(1);
    }
    ctx.time.tick(.05); ctx.time.tick(.033);
    strike();
    expect(drop()).toBeGreaterThan(.65);
    ctx.time.tick(.04);
    expect(drop()).toBe(1);
    m.reset();
    expect(drop()).toBe(1);
  });

  it('keeps the rapid alternation past saturation, lets a cold site reset and damps scorched material', () => {
    const {ctx,calls,actor,reactions,strike} = rig();
    const rand = vi.spyOn(Math,'random');
    for (let i=0;i<7;i++) { strike(true); ctx.time.tick(.04); ctx.time.tick(.04); }
    const accents = calls.filter(c=>c.id==='hit_punch').map(c=>c.contact as Strike);
    expect(accents.map(a=>Math.sign(a.pulse))).toEqual([0,1,-1,1,-1,1,-1]);
    expect(calls.filter(c=>c.id==='hit_marker').every(c=>!c.contact)).toBe(true);
    for (let i=0;i<6;i++) ctx.time.tick(.05);
    strike();
    const c = reactions.contacts!;
    expect(c.strike?.pulse).toBe(0);
    const wet = c.material('flesh_bullet_impact',ctx.time.frame,front,1,7)!.gain;
    for (let i=0;i<6;i++) ctx.time.tick(.05);
    Object.assign(actor.char,{burn:1});
    strike();
    expect(c.material('flesh_bullet_impact',ctx.time.frame,front,1,7)!.gain).toBeLessThan(wet*.35);
    expect(rand).not.toHaveBeenCalled();
  });
});

// Exercise the sample editor in Node. Browser captures use real decoded takes,
// render-thread rate automation, the mixer and its final limiter.
class Sample {
  readonly channels: Float32Array[];
  readonly length: number;
  readonly numberOfChannels: number;
  constructor({length,numberOfChannels=1}: {length:number; numberOfChannels?:number}) {
    this.channels = Array.from({length:numberOfChannels},()=>new Float32Array(length));
    this.length = length;
    this.numberOfChannels = numberOfChannels;
  }
  copyFromChannel(out: Float32Array, c: number, start = 0) {
    out.set(this.channels[c].subarray(start,start+out.length));
  }
  copyToChannel(src: Float32Array, c: number) { this.channels[c].set(src); }
  getChannelData(c: number) { return this.channels[c]; }
}

describe('editing recorded sounds in their original pool slots', () => {
  it('never edits an active neighbour or a bank buffer, caps peaks and clears the tail of a reused slot', () => {
    vi.stubGlobal('AudioBuffer', Sample);
    const {ctx} = room();
    const raw = new Sample({length:32000,numberOfChannels:2});
    for (const a of raw.channels) for (let i=0;i<a.length;i++) a[i]=Math.sin(i*0.093);
    const original = raw.getChannelData(0).slice();
    const pack = { lastPick:3, buffers:[raw] } as unknown as Sound;
    const m = new ContactAcoustics(ctx, new Map([
      ['ragdoll_joint_crack',pack],['skull_fragments',pack],['limb_thud_metal',pack],['wet_slap',pack],
    ]),48000);
    const a = {} as Voice, b = {} as Voice;
    const s: Landing = {kind:'fragment',surface:'metal',speed:7,wet:false,pool:false,strength:.7};
    const edit = (slot: Voice,duration:number) =>
      m.mix(slot,raw as unknown as AudioBuffer,s,2,front,ear,1,duration,0).getChannelData(0);
    const rand = vi.spyOn(Math,'random');
    const first = edit(a,.32);
    const snapshot = first.slice();
    s.pool = true;
    const second = edit(b,.32);
    expect(first.some((v,i)=>Math.abs(v-second[i])>.01)).toBe(true);
    expect(first.every((v,i)=>v===snapshot[i] && Math.abs(v)<0.971)).toBe(true);
    const reuse = edit(a,.125);
    expect(reuse).toBe(first);
    expect(reuse.slice(6000).every(v=>v===0)).toBe(true);
    expect(reuse[0]).toBe(0);
    expect(second.slice(6000).some(v=>v!==0)).toBe(true);
    expect(raw.getChannelData(0).every((v,i)=>v===original[i])).toBe(true);
    expect(pack.lastPick).toBe(3);
    expect(rand).not.toHaveBeenCalled();
  });

  it('rolls off a screened contact and restores the old edit when echo is disabled', () => {
    vi.stubGlobal('AudioBuffer', Sample);
    const buffer = new Sample({ length: 12000 });
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.sin(i * Math.PI / 3) * 0.3;
    const cast = vi.fn((origin: Vector3, _ray: Vector3, _range: number, _mask: number, h: RayHit) => {
      h.surface = 'concrete';
      return origin === ear;
    });
    const ctx = makeCtx({ physics: { raycastInto: cast } as unknown as Ctx['physics'] });
    const m = new ContactAcoustics(ctx, new Map(), 48000);
    const s: Landing = { kind: 'body', surface: 'concrete', speed: 0, wet: false, pool: false, strength: 0.7 };
    const edit = () => m.mix({} as Voice, buffer as unknown as AudioBuffer, s, 0, front, ear, 1, 0.2, 0)
      .getChannelData(0).reduce((sum, v) => sum + v * v, 0);
    const screened = edit();
    expect(m.paths?.cover).toBe(1);
    Gore6.echo = false;
    const old = edit();
    expect(m.paths).toBeNull();
    expect(screened).toBeLessThan(old * 0.05);
    Gore6.echo = true;
    WoundTuning.level = 0;
    expect(edit()).toBeCloseTo(old);
    expect(m.paths).toBeNull();
  });

  it('handles missing packs, short partial excerpts and 44.1 kHz without reading past a sample', () => {
    vi.stubGlobal('AudioBuffer', Sample);
    const raw = new Sample({length:1000});
    raw.getChannelData(0).fill(.15);
    const s: Landing = {kind:'fragment',surface:'metal',speed:3,wet:true,pool:false,strength:.7};
    const m = new ContactAcoustics(makeCtx(),new Map([
      ['limb_thud_metal',{buffers:[raw]} as unknown as Sound],
    ]),44100);
    expect(m.lead('ragdoll_bump',2,6)).toBe(0);
    expect(m.lead('flesh_slosh',2,3)).toBe(0);
    expect(m.lengthFor('flesh_slosh',3,{ ...s, kind:'body' },0)).toBe(0);
    expect(m.lead('flesh_slosh',3,4)).toBeGreaterThan(.4);
    const samples = m.mix({} as Voice,raw as unknown as AudioBuffer,s,1,front,ear,1,.14,0).getChannelData(0);
    expect(samples.every(Number.isFinite)).toBe(true);
    expect(samples.some(v=>v>0)).toBe(true);
    expect(samples.slice(1000).every(v=>v===0)).toBe(true);
  });
});
