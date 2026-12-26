/**
 * The Frame as a seat whose mount walks: the body parked and carried in the cockpit, every hit the Frame's, full pilot look
 * and optional contact tracking, no way out, and everything given back on the way out. Real Rapier under the walker; the rest stands in.
 */
import * as THREE from 'three';
import { SEATED } from './models/cabin';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx, PlayerDamage } from '../core/contracts';
import { wrapAngle } from '../core/math';
import { Physics } from '../physics/Physics';
import { ModelMaterials } from '../progression/modelkit';
import type { SeatRig } from '../vehicles/seat';
import { ROUND_KINDS } from '../progression/callins/ac130Rounds';
import { FRAME } from './data';
import { defaultLoadout, fitPart, kitIds } from './loadout';
import { MECH_POSE } from './puppet';
import { Frame, solveSlamMarker } from './seat';

const DT = 1 / 60;

/** Anything not given is a function that returns itself, so the Frame can call into any system it likes. */
const sink: unknown = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : sink), apply: () => sink });

function stub<T>(o: Record<string, unknown>): T {
  return new Proxy(o, {
    get(t, k) {
      if (!(k in t)) return sink;
      const v = t[k as string];
      return v && typeof v === 'object' && v.constructor === Object ? stub(v as Record<string, unknown>) : v;
    },
  }) as T;
}

let physics: Physics;
let frame: Frame;
let rig: SeatRig;
const campaign = { runner: { mission: { id: '' } } };
const keys = { down: new Set<string>(), pressed: new Set<string>() };
const contacts: { alive: boolean; center: THREE.Vector3 }[] = [];
const labels: Record<string, string> = { streak: 'X', callinWarthog: 'Z', fire: 'LMB', aim: 'RMB', stim: 'Q' };
const look = { x: 0, y: 0 };
const underfoot = vi.fn(() => false);
const vehicleKick = vi.fn(() => 1);
const played: string[] = [];
const log = { parked: [] as { feet: THREE.Vector3; exposed: boolean }[], carried: [] as THREE.Vector3[], unparked: 0, teleported: 0 };
const camera = new THREE.PerspectiveCamera(84, 1.6, 0.05, 2000);
const viewScene = new THREE.Scene();
const hooks = new Map<string, () => void>();
let heldView: unknown;
let holstered = false;
const player = {
  parked: false, boardingFrame: false,
  position: new THREE.Vector3(), alive: true, sensitivity: 0.002, lookScale: 1, invertY: false, grounded: true,
  interceptor: null as ((d: PlayerDamage) => boolean) | null,
  park: (feet: THREE.Vector3, exposed = false) => { player.parked = true; log.parked.push({ feet: feet.clone(), exposed }); },
  unpark: () => { player.parked = false; log.unparked++; },
  carry: (feet: THREE.Vector3) => log.carried.push(feet.clone()),
  teleport: (at: THREE.Vector3) => {
    player.position.copy(at);
    log.teleported++;
  },
};

beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(100, 0.5, 100), null, 'concrete');
  physics.flushQueries();
  const ctx = stub<Ctx>({
    physics,
    camera: { movementMotion: 1, setSeat: (v: unknown) => { heldView = v; } },
    weapons: { setHolstered: (b: boolean) => { holstered = b; } },
    time: { dt: DT },
    campaign,
    audio: { play: (id: string) => played.push(id) },
    player,
    input: {
      frameLook: look, isDown: (a: string) => keys.down.has(a), pressed: (a: string) => keys.pressed.has(a), labelFor: (a: string) => labels[a] ?? a,
    },
    render: {
      scene: new THREE.Scene(), camera, viewScene, materials: { patch: (m: THREE.Material) => m },
      renderer: { domElement: { clientHeight: 900, style: {} } },
    },
    world: { bounds: new THREE.Box3(new THREE.Vector3(-100, -1, -100), new THREE.Vector3(100, 30, 100)), nav: { nearest: () => false } },
    progression: { driveables: { crushUnderTracks: underfoot, frameKick: vehicleKick } },
    enemies: { alive: contacts, query: () => 0, vehicles: null },
    events: { on: (event: string, cb: () => void) => { hooks.set(event, cb); return () => {}; } },
  });
  rig = {
    seat: null, get occupied() { return rig.seat !== null; },
    prisoners: new Set<number>(), shell: { show() {}, hide() {}, update() {} }, hud: { open() {} }, holdGrade() {},
  } as unknown as SeatRig;
  frame = new Frame(ctx, new ModelMaterials(ctx), rig, () => undefined);
});

beforeEach(() => {
  frame.clear();
  player.alive = true;
  camera.position.set(0, 1.62, 4.5);
  played.length = 0;
  campaign.runner.mission.id = '';
  contacts.length = 0;
  keys.down.clear();
  keys.pressed.clear();
  look.x = look.y = 0;
  log.parked.length = log.carried.length = 0;
  log.unparked = log.teleported = 0;
  player.position.set(0, 0, 0);
  frame.board(new THREE.Vector3(0, 0, 0), 0);
});

const frames = (n: number) => {
  for (let i = 0; i < n; i++) frame.update(DT);
};

describe('rear hatch', () => {
  it('skips direct starts, stages the plates on deploy, seals on entry and bursts open on launch', () => {
    const hatch = frame.hatch.body.hatch;
    expect(frame.occupied).toBe(true);
    expect(hatch.progress).toBe(0);
    frame.deploy(new THREE.Vector3(), 0);
    frames(11);
    expect(hatch.cheeks[1]!.position.x).toBeGreaterThan(1);
    expect(hatch.step.rotation.x).toBe(0);
    frames(32);
    expect(hatch.progress).toBe(1);
    expect(hatch.step.rotation.x).toBeCloseTo(Math.PI / 2);
    frame.enter();
    frames(28);
    expect(player.boardingFrame && frame.claimsInteract && holstered).toBe(true);
    expect(hatch.progress).toBe(1);
    frames(43);
    expect(hatch.progress).toBeLessThan(1);
    expect(frame.occupied).toBe(false);
    frames(17);
    expect(frame.occupied).toBe(true);
    expect(hatch.progress).toBe(0);
    frame.leave();
    expect(hatch.progress).toBeGreaterThan(0);
    frames(37);
    expect(hatch.progress).toBe(1);
    frame.enter();
    frames(90);
    expect(frame.occupied).toBe(true);
    expect(hatch.progress).toBe(0);
  });

  it.each(['death', 'destroy', 'clear', 'mission end'])('releases hands, view and controls on %s', reason => {
    frame.deploy(new THREE.Vector3(), 0);
    frame.enter();
    frames(68);
    expect(frame.hatch.body.hatch.cabin.optics.inside).toBe(true);
    expect(heldView).toBeTruthy();
    expect(viewScene.children).toHaveLength(1);
    expect(player.parked && player.boardingFrame && holstered).toBe(true);
    if (reason === 'death') { player.alive = false; frames(1); }
    if (reason === 'destroy') frame.destroy();
    if (reason === 'clear') frame.clear();
    if (reason === 'mission end') hooks.get('campaign:complete')!();
    expect(player.parked || player.boardingFrame || holstered).toBe(false);
    expect(frame.occupied || frame.claimsInteract).toBe(false);
    expect(heldView).toBeNull();
    expect(viewScene.children).toHaveLength(0);
    expect(frame.hatch.body.hatch.cabin.optics.inside).toBe(false);
    player.alive = true;
    if (!frame.deployed) frame.deploy(new THREE.Vector3(), 0);
    frame.enter();
    frames(90);
    expect(frame.occupied).toBe(true);
  });

  it('climbs through the cab, round the chair and into it without touching it', () => {
    frame.deploy(new THREE.Vector3(), 0);
    frames(43);
    player.position.set(0, 0, 5);
    camera.position.set(0, 1.62, 5);
    frame.enter();
    const { torso, hatch } = frame.hatch.body;
    const chair = torso.getObjectByName('frame.chair')!;
    const eye = new THREE.Vector3(), near = new THREE.Vector3(), tri = new THREE.Triangle();
    let closest = 9, inside = 0, deepest = 9;
    for (let i = 0; i < 90 && !frame.occupied; i++) {
      frames(1);
      if (frame.occupied || !hatch.cabin.optics.inside) continue;
      inside++;
      torso.updateMatrixWorld(true);
      const world = (heldView as { position: THREE.Vector3 }).position;
      deepest = Math.min(deepest, torso.worldToLocal(eye.copy(world)).z);
      chair.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        const p = o.geometry.getAttribute('position'), index = o.geometry.index;
        for (let k = 0; k < (index?.count ?? p.count); k += 3) {
          const [a, b, c] = [tri.a, tri.b, tri.c].map((v, n) => v.fromBufferAttribute(p, index ? index.getX(k + n) : k + n).applyMatrix4(o.matrixWorld));
          closest = Math.min(closest, new THREE.Triangle(a, b, c).closestPointToPoint(world, near).distanceTo(world));
        }
      });
    }
    expect(frame.occupied).toBe(true);
    expect(inside).toBeGreaterThan(20);
    expect(deepest).toBeCloseTo(SEATED.z, 1);
    expect(closest).toBeGreaterThan(0.12);
  });

  it('can board from the front in place when the step is against a wall', () => {
    const wall = physics.addStaticBox(new THREE.Vector3(30, 3, 3.55), new THREE.Vector3(7, 3, 0.3), null, 'concrete');
    physics.flushQueries();
    try {
      frame.deploy(new THREE.Vector3(30, 0, 0), 0);
      player.position.set(30, 0, -4);
      camera.position.set(30, 1.62, -4);
      frame.enter();
      frames(18);
      expect((heldView as { position: THREE.Vector3 }).position).toEqual(camera.position);
      frames(12);
      expect(frame.occupied).toBe(true);
    } finally { physics.world.removeCollider(wall, true); }
  });
});

describe('mech duels', () => {
  it('blocks a second stagger during recovery, and ignores ordinary infantry fire for strain', () => {
    frames(2);
    player.interceptor!({ amount: 90, type: 'bullet', source: 'rifle' });
    expect(frame.balance.strain).toBe(0);
    const hit = () => player.interceptor!({ amount: 300, type: 'crush', source: 'rival_ram' });
    hit();
    expect(frame.balance.open).toBe(1);
    keys.down.add('fire');
    keys.pressed.add('dash');
    frames(2);
    keys.pressed.clear();
    expect(frame.walker.boosting).toBe(false);
    frames(34);
    hit();
    expect(frame.balance.stagger).toBe(0);
    frames(112);
    hit();
    expect(frame.balance.open).toBe(1);
  });

  it('grazes only the first shell across a fresh lateral boost', () => {
    frames(2);
    keys.down.add('right');
    keys.pressed.add('dash');
    frames(1);
    keys.pressed.clear();
    frames(3);
    expect(frame.walker.boosting).toBe(true);
    const hit = () => player.interceptor!({ amount: 50, type: 'explosive', source: 'captured_frame_cannon', from: new THREE.Vector3(0, 4, -42) });
    const before = frame.health;
    hit();
    const graze = before - frame.health;
    hit();
    expect(before - frame.health - graze).toBeGreaterThan(graze * 4);
  });

  it('tells other pilots about destruction only once, never on a quiet reset', () => {
    const events: string[] = [];
    frame.net = { pose() {}, news: kind => events.push(kind) };
    try {
      frames(3);
      player.interceptor!({ amount: 10000, type: 'explosive', source: 'tank' });
      frame.clear();
      expect(events.filter(e => e === 'wreck')).toHaveLength(1);
    } finally { frame.net = null; }
  });
});

describe('gauntlet combo', () => {
  it('converts a new boost into one forward impact on extension, with no free crush during the draw', () => {
    const events: string[] = [];
    frame.net = { pose() {}, news: kind => events.push(kind) };
    try {
      frames(2);
      underfoot.mockClear();
      vehicleKick.mockClear();
      frame.attachSapper(5);
      keys.pressed.add('dash');
      keys.pressed.add('melee');
      frames(1);
      keys.pressed.clear();
      expect(rig.seat!.status).toContain('BOOST KICK');
      expect(frame.walker.boosting).toBe(false);
      frames(9);
      expect(vehicleKick).not.toHaveBeenCalled();
      expect(played).not.toContain('frame_roundhouse');
      expect(underfoot).not.toHaveBeenCalled();
      expect(frame.hasSapper).toBe(true);
      frames(1);
      expect(frame.hasSapper).toBe(false);
      expect(vehicleKick).toHaveBeenCalledOnce();
      expect(events.filter(kind => kind === 'boostKick')).toHaveLength(1);
      frames(50);
      expect(vehicleKick).toHaveBeenCalledOnce();
      expect(rig.seat!.status).not.toContain('BOOST KICK');
      expect(played.filter(id => id === 'frame_roundhouse')).toHaveLength(1);
    } finally {
      frame.net = null;
    }
  });

  it('plays only the air sweep when a boost kick misses', () => {
    vehicleKick.mockReturnValueOnce(0);
    keys.pressed.add('dash');
    keys.pressed.add('melee');
    frames(1);
    keys.pressed.clear();
    frames(40);
    expect(played).toContain('frame_blade');
    expect(played).not.toContain('frame_roundhouse');
  });

  it.each(['engineRotor', 'engineAssault', 'engineAfterburner', 'engineJet', 'engineDiesel', 'engineOvercharge',
    'engineStandard', 'engineBlink', 'engineRedline'] as const)('allows a deliberate kick on %s', id => {
    frame.board(new THREE.Vector3(), 0, Infinity, false, fitPart(defaultLoadout(), id));
    if (id === 'engineRotor' || id === 'engineAfterburner') {
      keys.down.add('jump');
      frames(23);
    }
    keys.down.add('dash');
    keys.pressed.add('dash');
    frames(1);
    keys.pressed.clear();
    keys.pressed.add('melee');
    frames(1);
    keys.pressed.clear();
    expect(rig.seat!.status).toContain('BOOST KICK');
    frames(12);
    expect(frame.walker.boosting).toBe(false);
  });

  it('keeps the shot solution on the sight while the same arm is sweeping', () => {
    const shells: number[][] = [];
    frame.net = { pose() {}, news: (kind, values) => { if (kind === 'shell' && values) shells.push(values); } };
    try {
      const kit = fitPart(defaultLoadout(), 'cannonL');
      for (const attacking of [false, true]) {
        frame.board(new THREE.Vector3(), 0, Infinity, false, kit);
        frames(60);
        if (attacking) keys.down.add('melee');
        frames(13);
        keys.down.add('fire');
        const spread = vi.spyOn(Math, 'random').mockReturnValue(0.31);
        try {
          frames(1);
        } finally {
          spread.mockRestore();
        }
        keys.down.clear();
      }
      expect(shells).toHaveLength(2);
      // Origin and aim are independent of the display-only hook.
      expect(shells[1]!.slice(1, 7)).toEqual(shells[0]!.slice(1, 7));
    } finally {
      frame.net = null;
    }
  });

  it('clears a charge on contact, queues a single follow-up and mirrors each beat to co-op', () => {
    const swings: number[] = [];
    frame.net = { pose() {}, news: (kind, v) => { if (kind === 'swing') swings.push(v![0]!); } };
    try {
      frame.attachSapper(5);
      keys.pressed.add('melee');
      frames(1);
      keys.pressed.clear();
      expect(frame.hasSapper).toBe(true);
      expect(rig.seat!.status).toContain('LEFT HOOK');
      frames(9);
      expect(frame.hasSapper).toBe(false);
      frames(10);
      keys.pressed.add('melee');
      frames(1);
      keys.pressed.clear();
      frames(10);
      expect(rig.seat!.status).toContain('RIGHT CROSS');
      expect(swings).toEqual([0, 1]);
      keys.down.add('melee');
      frames(32);
      keys.down.clear();
      expect(rig.seat!.status).toContain('HAMMER');
      frames(90);
      expect(swings).toEqual([0, 1, 2]);
      expect(rig.seat!.status).not.toContain('HAMMER');
    } finally {
      frame.net = null;
    }
  });
});

describe('boarding', () => {
  it('cycles the instruments and contacts once on each entry without blocking normal combat', () => {
    campaign.runner.mission.id = 'foreclosure';
    expect(rig.seat!.frameHud!.boot).toBe(0);
    player.interceptor!({ amount: 500, type: 'bullet', source: 'test' });
    const damaged = frame.health;
    expect(damaged).toBeLessThan(FRAME.hull.maxHealth);
    keys.down.add('forward');
    expect(rig.seat!.frameHud!.display).toBe(0);
    frames(8);
    expect(played).not.toContain('frame_monitor');
    frames(28);
    expect(frame.walker.speed).toBeGreaterThan(0);
    expect(played.filter(id => id === 'frame_monitor')).toHaveLength(1);
    expect(played).not.toContain('frame_lock');
    expect(rig.seat!.frameHud!.boot).toBe(0);
    frames(42);
    expect(rig.seat!.frameHud!.display).toBe(1);
    expect(rig.seat!.frameHud!.boot).toBeCloseTo(0.25);
    expect(played.filter(id => id === 'frame_lock')).toHaveLength(1);
    keys.down.clear();
    frames(160);
    expect(rig.seat!.frameHud!.boot).toBe(1);
    expect(played.filter(id => id === 'frame_lock')).toHaveLength(5);
    expect(played.filter(id => id === 'frame_ready')).toHaveLength(1);
    expect(played.filter(id => id === 'frame_spool')).toHaveLength(1);
    expect(played.filter(id => id === 'frame_link')).toHaveLength(1);
    frame.leave();
    frame.enter();
    for (let i = 0; i < 90 && !frame.occupied; i++) frame.update(DT);
    expect(rig.seat!.frameHud!.boot).toBe(0);
    expect(rig.seat!.frameHud!.hp).toBe(Math.ceil(damaged));
    expect(rig.seat!.frameHud!.display).toBe(0);
    frames(190);
    expect(played.filter(id => id === 'frame_monitor')).toHaveLength(2);
    expect(played.filter(id => id === 'frame_ready')).toHaveLength(2);
  });

  it('leaves the open cage unobstructed while its switches still power up', () => {
    frame.clear();
    frame.board(new THREE.Vector3(), 0, Infinity, false, fitPart(defaultLoadout(), 'cockpitOpen'));
    expect(rig.seat!.frameHud!.display).toBe(1);
    frames(20);
    expect(rig.seat!.frameHud!.spill).toBe(0);
    expect(played).not.toContain('frame_monitor');
    frames(46);
    expect(played).toContain('frame_lock');
  });

  it('skips the window cue in chase view and cancels remaining contacts on exit', () => {
    frame.setThirdPerson(true);
    frames(30);
    expect(rig.seat!.frameHud!.external).toBe(true);
    expect(played).not.toContain('frame_monitor');
    frame.setThirdPerson(false);
    frames(18);
    expect(rig.seat!.frameHud!.display).toBe(1);
    expect(played).not.toContain('frame_monitor');
    frame.leave();
    frames(190);
    expect(played).not.toContain('frame_spool');
    expect(played).not.toContain('frame_link');
  });

  it('reserves interaction for the Holdfast cockpit and protects the hull only during the scripted rise', () => {
    frame.clear();
    campaign.runner.mission.id = 'foreclosure';
    player.position.set(0, 0, 3);
    let online = false;
    frame.kneel(new THREE.Vector3(), 0, () => { online = true; });
    frames(1);
    expect(frame.claimsInteract).toBe(true);
    keys.pressed.add('interact');
    frames(1);
    keys.pressed.clear();
    expect(online).toBe(false);
    for (let i = 0; i < 90 && !frame.occupied; i++) frame.update(DT);
    expect(online && frame.occupied).toBe(true);
    expect(frame.claimsInteract).toBe(false);
    const hit = () => player.interceptor!({ amount: 500, type: 'bullet', source: 'test' });
    hit();
    expect(frame.health).toBe(FRAME.hull.maxHealth);
    frames(148);
    expect(rig.seat!.frameHud!.boot).toBeLessThan(1);
    hit();
    expect(frame.health).toBeLessThan(FRAME.hull.maxHealth);
  });

  it('parks the body where the hits still reach it, and routes hits into the 4000 HP armored hull', () => {
    expect(log.parked).toHaveLength(1);
    expect(log.parked[0]!.exposed).toBe(true);
    expect(frame.occupied).toBe(true);
    expect(frame.deployed).toBe(true);
    expect(rig.seat).not.toBeNull();
    expect(rig.seat!.noWayOut).toBe(false);
    expect(player.interceptor).not.toBeNull();
    expect(frame.health).toBe(FRAME.hull.maxHealth);
    // Small arms are heavily mitigated by the armor plates.
    expect(player.interceptor!({ amount: 500, type: 'bullet', source: 'test' })).toBe(true);
    expect(frame.health).toBeCloseTo(FRAME.hull.maxHealth - 500 * FRAME.hull.bulletMult, 1);
    // Hits from behind into the reactor slats deal 1.5x damage.
    const beforeRear = frame.health;
    expect(player.interceptor!({ amount: 200, type: 'explosive', source: 'rocket', from: new THREE.Vector3(0, 2, 10) })).toBe(true);
    expect(beforeRear - frame.health).toBeCloseTo(200 * FRAME.hull.rearMult, 1);
  });

  it('carries the body in the cockpit every frame, the eye at 5.2 m over the feet, as it walks', () => {
    keys.down.add('forward');
    frames(120);
    expect(log.carried).toHaveLength(120);
    const body = log.carried[119]!;
    const feet = frame.walker.feet;
    expect(feet.z).toBeLessThan(-5);
    // The body's own eye (1.6 m over its feet) is the Frame's: 5.2 m up, give or take the stride's dip.
    expect(body.y + 1.6 - feet.y).toBeGreaterThan(FRAME.eye - 0.3);
    expect(body.y + 1.6 - feet.y).toBeLessThan(FRAME.eye + 0.3);
    expect(Math.hypot(body.x - feet.x, body.z - feet.z)).toBeLessThan(FRAME.podAhead + 0.2);
    // And the view is that eye.
    expect(rig.seat!.view.position.distanceTo(body.clone().setY(body.y + 1.6))).toBeLessThan(0.01);
  });
});

describe('the view', () => {
  it('takes an entire flick once and keeps the seat aligned with the torso across the angle seam', () => {
    const seat = rig.seat!;
    for (let i = 1; i <= 3; i++) {
      look.x = -1400;
      frames(1);
      expect(wrapAngle(seat.yaw - 2.8 * i)).toBeCloseTo(0, 6);
      expect(wrapAngle(seat.yaw - frame.walker.viewYaw)).toBeCloseTo(0, 6);
      if (i === 1) expect(wrapAngle(seat.yaw - frame.walker.legYaw)).toBeGreaterThan(FRAME.turn.arc);
    }
  });

  it.each([false, true])('tracks one visible contact during a strafe and releases on a flick (chase %s)', chase => {
    frame.setThirdPerson(chase);
    frames(2);
    const seat = rig.seat!;
    const target = { alive: true, center: new THREE.Vector3(6, 4, -45) };
    contacts.push(target);
    keys.pressed.add('sonar');
    frames(1);
    keys.pressed.clear();
    expect(seat.frameHud?.focus).toContain('LOCK');
    keys.down.add('left');
    frames(45);
    expect(seat.aim.dot(target.center.clone().sub(seat.view.position).normalize())).toBeGreaterThan(0.999);
    look.x = 220;
    frames(1);
    expect(seat.frameHud?.focus).toBe('');
    expect(seat.yaw).toBeLessThan(-0.45);
  });

  it('keeps a protruding canopy in sight and releases on intervening cover', () => {
    frames(2);
    const shell = physics.addStaticBox(new THREE.Vector3(0, 5, -34), new THREE.Vector3(1, 1, 0.5), null, 'metal');
    const target = { alive: true, center: new THREE.Vector3(0, 5, -38), paintRadius: 2.8,
      ownsCollider: (collider: { handle: number }) => collider.handle === shell.handle };
    contacts.push(target);
    physics.flushQueries();
    try {
      keys.pressed.add('sonar');
      frames(1);
      keys.pressed.clear();
      frames(3);
      expect(rig.seat!.frameHud?.focus).toContain('LOCK');
      const wall = physics.addStaticBox(new THREE.Vector3(0, 5, -12), new THREE.Vector3(2, 2, 1), null, 'concrete');
      physics.flushQueries();
      try {
        frames(1);
        expect(rig.seat!.frameHud?.focus).toBe('');
      } finally { physics.world.removeCollider(wall, false); }
    } finally {
      physics.world.removeCollider(shell, false);
      physics.flushQueries();
    }
  });

  it('breaks lock on cover and does not reacquire or snap to a second target', () => {
    frames(2);
    contacts.push({ alive: true, center: new THREE.Vector3(0, 5, -38) });
    keys.pressed.add('sonar');
    frames(1);
    keys.pressed.clear();
    expect(rig.seat!.frameHud?.focus).toContain('LOCK');
    const wall = physics.addStaticBox(new THREE.Vector3(0, 5, -10), new THREE.Vector3(3, 4, 1), null, 'concrete');
    physics.flushQueries();
    try {
      frames(1);
      expect(rig.seat!.frameHud?.focus).toBe('');
    } finally {
      physics.world.removeCollider(wall, false);
      physics.flushQueries();
    }
    frames(3);
    expect(rig.seat!.frameHud?.focus).toBe('');
  });

  it('pulls the chase camera inside a close wall and eases back out', () => {
    frame.setThirdPerson(true);
    frames(2);
    const clearDistance = rig.seat!.view.position.z;
    const wall = physics.addStaticBox(new THREE.Vector3(4, 5, 2), new THREE.Vector3(2, 4, 0.3), null, 'concrete');
    physics.flushQueries();
    try {
      frames(1);
      expect(rig.seat!.view.position.z).toBeLessThan(1.7);
    } finally {
      physics.world.removeCollider(wall, false);
      physics.flushQueries();
    }
    frames(1);
    expect(rig.seat!.view.position.z).toBeLessThan(6);
    frames(30);
    expect(rig.seat!.view.position.z).toBeCloseTo(clearDistance, 1);
  });

  it('honours mapped buttons for view, shoulder, lock, arms and expansion', () => {
    const saved = { ...labels };
    try {
      Object.assign(labels, { streak: 'J', callinWarthog: 'P', fire: 'MB4', aim: 'MB5', stim: 'U', sonar: 'O' });
      keys.pressed.add('streak');
      frames(1);
      keys.pressed.clear();
      keys.pressed.add('callinWarthog');
      frames(1);
      const seat = rig.seat!;
      expect(seat.hintText).toContain('J VIEW (3P)');
      expect(seat.hintText).toContain('P SHOULDER (L)');
      expect(seat.hintText).toContain('O LOCK');
      expect(seat.weapons[0]!.name).toContain('MB4');
      expect(seat.weapons[1]!.name).toContain('MB5');
      expect(seat.weapons[3]!.name).toBe('U SMOKE');
    } finally {
      Object.assign(labels, saved);
      delete labels.sonar;
    }
  });

  it('displays drive-specific actions, reserve and cooldown', () => {
    frames(1);
    keys.pressed.add('dash');
    frames(1);
    keys.pressed.clear();
    expect(rig.seat!.frameHud?.boost).toContain('+3.5s');
    frame.board(new THREE.Vector3(), 0, Infinity, false, fitPart(defaultLoadout(), 'engineRotor'));
    frames(1);
    expect(rig.seat!.hintText).not.toContain('dash');
    expect(rig.seat!.frameHud?.drive).toBe('ROTOR');
    expect(rig.seat!.frameHud?.reserve).toBe(1);
  });
});

describe('arm input', () => {
  it('fires short taps, queues a second tap once near recovery, and clears cooldown on fresh deployment', () => {
    const tap = () => {
      keys.pressed.add('aim');
      frames(1);
      keys.pressed.clear();
    };
    const ammo = () => rig.seat!.weapons[1]!.ammo;
    tap();
    expect(ammo()).toBe(9);
    frames(11);
    tap();
    expect(ammo()).toBe(9);
    frames(6);
    expect(ammo()).toBe(8);
    frames(25);
    expect(ammo()).toBe(8);
    tap();
    frame.board(new THREE.Vector3(), 0);
    tap();
    expect(ammo()).toBe(9);
  });
});

describe('vehicle contact', () => {
  it('identifies the actual supporting roof while stomping and settles after it folds', () => {
    const roof = physics.addStaticBox(new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(2, 1.5, 4), null, 'metal');
    physics.flushQueries();
    try {
      const w = frame.walker;
      w.feet.y = 12;
      w.grounded = false;
      underfoot.mockClear();
      keys.pressed.add('slide');
      frames(1);
      keys.pressed.clear();
      expect(w.stomping).toBe(true);
      expect(underfoot).not.toHaveBeenCalled();
      for (let i = 0; i < 60 && !w.grounded; i++) frames(1);
      expect(w.feet.y).toBeCloseTo(3, 2);
      expect(underfoot).toHaveBeenCalledWith(w.feet, w.legYaw, expect.objectContaining({ frame: 'stomp', support: roof.handle }));
    } finally {
      physics.world.removeCollider(roof, true);
      physics.flushQueries();
    }
    frames(50);
    expect(frame.walker.feet.y).toBeCloseTo(0, 2);
  });
});

describe('the way out and re-boarding', () => {
  it('keeps an ejected chassis moving, lands it under gravity and parks at the end of its skid', () => {
    frame.board(new THREE.Vector3(), 0, Infinity, false, { ...defaultLoadout(), engine: 'engineAfterburner' });
    keys.down.add('jump');
    keys.down.add('dash');
    frames(18);
    const w = frame.walker;
    expect(w.jetMode).toBe(true);
    const from = w.feet.clone();
    frame.leave();
    keys.down.clear();
    expect(player.position.y).toBeGreaterThan(from.y);
    expect(w.jetMode).toBe(false);
    frames(6);
    expect(w.feet.z).toBeLessThan(from.z - 4);
    expect(w.velocity.y).toBeLessThan(0);
    frames(160);
    expect(w.grounded).toBe(true);
    expect(w.feet.y).toBeCloseTo(0, 2);
    expect(w.speed).toBe(0);
    expect(frame.parked).toBe(true);
  });

  it('never resumes a rush or buffered input when climbing back in', () => {
    keys.pressed.add('dash');
    frames(1);
    keys.pressed.clear();
    frames(37);
    keys.pressed.add('dash');
    frames(1);
    keys.pressed.clear();
    const releaseSpeed = frame.walker.speed;
    frame.leave();
    frames(5);
    expect(frame.walker.speed).toBeGreaterThan(0);
    expect(frame.walker.speed).toBeLessThan(releaseSpeed);
    frame.enter();
    for (let i = 0; i < 90 && !frame.occupied; i++) frame.update(DT);
    frames(12);
    expect(frame.walker.charging).toBe(0);
    frames(45);
    expect(frame.walker.charges).toBe(1);
    expect(frame.walker.speed).toBe(0);
    expect(frame.walker.charging).toBe(0);
  });

  it('E launches the pilot and E beside the parked mech climbs back in with health preserved', () => {
    // Take some hull damage first so we can verify persistence across exit/re-board.
    player.interceptor!({ amount: 500, type: 'explosive', source: 'rocket' });
    const damagedHp = frame.health;
    expect(damagedHp).toBe(FRAME.hull.maxHealth - 500);
    // Advance past the 0.25 s interact guard, then press E to disembark.
    frames(20);
    keys.pressed.add('interact');
    frames(1);
    keys.pressed.clear();
    expect(frame.occupied).toBe(false);
    expect(frame.deployed).toBe(true);
    expect(frame.parked).toBe(true);
    expect(log.unparked).toBe(1);
    expect(log.teleported).toBe(1);
    expect(player.interceptor).toBeNull();
    // Put the stub at the end of the ballistic arc.
    player.position.set(0, 0, 4.5);
    frames(20);
    keys.pressed.add('interact');
    frames(1);
    keys.pressed.clear();
    expect(frame.occupied).toBe(false);
    frames(95);
    expect(frame.occupied).toBe(true);
    expect(frame.health).toBe(damagedHp);
    expect(player.interceptor).not.toBeNull();
  });

  it('gives everything back when the seat is emptied from outside: death, a new run', () => {
    rig.seat!.leave();
    frames(1);
    expect(frame.occupied).toBe(false);
    expect(log.unparked).toBe(1);
    expect(player.interceptor).toBeNull();
    frames(10);
    expect(log.carried).toHaveLength(0);
  });

  it('explodes and safely ejects the pilot when hull health hits zero', () => {
    player.interceptor!({ amount: FRAME.hull.maxHealth + 500, type: 'explosive', source: 'tank' });
    expect(frame.health).toBe(0);
    expect(frame.occupied).toBe(false);
    expect(frame.deployed).toBe(false);
    expect(log.teleported).toBe(1);
    expect(player.interceptor).toBeNull();
  });

  it('leaves by a script with the body launched, keeping the Frame parked', () => {
    frame.leave();
    expect(frame.occupied).toBe(false);
    expect(frame.deployed).toBe(true);
    expect(log.unparked).toBe(1);
    expect(log.teleported).toBe(1);
    expect(player.interceptor).toBeNull();
  });
});

describe('the loadout', () => {
  it('boards the standard Frame unless told otherwise: the rotary left, the 40 mm right, the pod on', () => {
    expect(frame.loadout).toEqual(defaultLoadout());
    expect(frame.guns.left.kind).toBe('rotary');
    expect(frame.guns.right.kind).toBe('cannon40');
    expect(frame.armWeapon).toBe('cannon40');
    expect(frame.guns.podOnline).toBe(true);
    expect(rig.seat!.status).toBe('ROTARY 20MM AP · 40MM HE');
  });

  it('builds a call-in from its loadout, each arm on its side, and tells the other players the parts with every pose', () => {
    const poses: number[][] = [];
    const shells: number[][] = [];
    frame.net = { pose: v => { if (v) poses.push(v); }, news: (k, v) => { if (k === 'shell' && v) shells.push(v); } };
    const kit = fitPart(fitPart(defaultLoadout(), 'cannonL'), 'howitzerR');
    frame.board(new THREE.Vector3(0, 0, 0), 0, Infinity, false, kit);
    expect(frame.loadout).toEqual(kit);
    expect(frame.guns.left.kind).toBe('cannon40');
    expect(frame.guns.right.kind).toBe('howitzer105');
    // LMB: a 40 mm from the left arm, said as the left's.
    keys.down.add('fire');
    frames(2);
    keys.down.delete('fire');
    expect(shells).toHaveLength(1);
    expect(shells[0]![8]).toBe(0);
    // RMB: the 105 mm, from the right.
    keys.down.add('aim');
    frames(2);
    keys.down.delete('aim');
    expect(shells).toHaveLength(2);
    expect(shells[1]![0]).toBe(ROUND_KINDS.indexOf('g105'));
    expect(shells[1]![8]).toBe(1);
    frames(30);
    const last = poses[poses.length - 1]!;
    expect(last.slice(MECH_POSE)).toEqual(kitIds(kit));
    expect(rig.seat!.status).toBe('40MM HE · 105MM HOWITZER');
    // Foreclosure's upgrade swaps only the right arm, and the next pose says so.
    frame.installWeapon('cannon40', true);
    expect(frame.loadout.rightArm).toBe('cannonR');
    expect(frame.loadout.leftArm).toBe('cannonL');
    frame.net = null;
  });
});

describe('chassis feedback', () => {
  it('loads each pad once and settles quietly after the drive stops', () => {
    keys.down.add('forward');
    frames(121);
    const plants = Math.floor(frame.walker.stride * 2);
    expect(plants).toBeGreaterThan(4);
    expect(played.filter(id => id === 'frame_step')).toHaveLength(plants);
    keys.down.clear();
    frames(15);
    expect(frame.walker.speed).toBe(0);
    played.length = 0;
    frames(60);
    expect(played).not.toContain('frame_step');
    expect(rig.seat!.view.roll).toBeCloseTo(0);
  });

  it.each(['legsTreads', 'legsWheels', 'legsHover'] as const)('keeps %s free of walking thumps', id => {
    frame.clear();
    frame.board(new THREE.Vector3(), 0, Infinity, false, fitPart(defaultLoadout(), id));
    keys.down.add('forward');
    frames(90);
    expect(frame.walker.speed).toBeGreaterThan(3);
    expect(played).not.toContain('frame_step');
    expect(rig.seat!.view.roll).toBeCloseTo(0);
  });

  it('banks the instrument rack into a lateral boost, vents once and leaves pilot aim alone', () => {
    frames(200);
    played.length = 0;
    const seat = rig.seat!;
    const aim = seat.aim.clone();
    keys.down.add('right');
    keys.pressed.add('dash');
    frames(1);
    keys.pressed.clear();
    keys.down.clear();
    frames(14);
    expect(seat.frameHud!.cabBank).toBeLessThan(-0.25);
    expect(seat.frameHud!.cabHeave).toBeLessThan(-0.2);
    expect(seat.aim.distanceTo(aim)).toBeLessThan(1e-6);
    frames(80);
    expect(played).not.toContain('frame_step');
    expect(played.filter(id => id === 'frame_vent')).toHaveLength(1);
    expect(Math.abs(seat.frameHud!.cabBank!)).toBeLessThan(0.01);
    expect(seat.aim.distanceTo(aim)).toBeLessThan(1e-6);
  });

  it('lets a boost get ahead of the chase camera and keeps the sight on its ray', () => {
    frame.setThirdPerson(true);
    frames(3);
    const seat = rig.seat!;
    const start = seat.view.position.clone();
    keys.pressed.add('dash');
    frames(1);
    keys.pressed.clear();
    frames(14);
    const offset = seat.view.position.clone().sub(frame.walker.feet);
    expect(offset.z).toBeGreaterThan(start.z + 0.6);
    expect(offset.y).toBeLessThan(start.y - 0.6);
    expect(seat.point.clone().sub(seat.view.position).normalize().distanceTo(seat.aim)).toBeLessThan(1e-6);
    expect(seat.frameHud!.shotRange).toBeCloseTo(400);
  });
});

describe('third-person view', () => {
  it('toggles cleanly between 1P cockpit and pulled-back over-the-right-shoulder 3P camera, and swaps shoulders smoothly', () => {
    expect(frame.thirdPerson).toBe(false);
    expect(frame.shoulderSide).toBe(1);
    // Past the stand-up out of the parked crouch, which carries the eye with it.
    frames(80);
    const firstPersonPos = rig.seat!.view.position.clone();
    frame.toggleThirdPerson();
    expect(frame.thirdPerson).toBe(true);
    frames(20);
    const rightShoulderPos = rig.seat!.view.position.clone();
    expect(rig.seat!.frameHud?.external).toBe(true);
    expect(rig.seat!.frameHud?.shotRange).toBeCloseTo(400);
    expect(rig.seat!.range).toBeGreaterThan(rig.seat!.frameHud!.shotRange! + 10);
    // Looking down -Z (yaw = 0): 3P camera sits well back (+Z > 12 m), clear over the right shoulder (+X > 3 m), and elevated.
    expect(rightShoulderPos.z - firstPersonPos.z).toBeGreaterThan(12);
    expect(rightShoulderPos.x - firstPersonPos.x).toBeGreaterThan(3);
    expect(rightShoulderPos.y).toBeGreaterThan(firstPersonPos.y + 1.5);
    expect(rig.seat!.status).toContain('· 3P-R');
    expect(rig.seat!.hintText).toContain('X VIEW (3P)');
    expect(rig.seat!.hintText).toContain('Z SHOULDER (R)');

    // Swap to left shoulder -> glides smoothly across to -X and updates HUD badge/hint.
    frame.toggleShoulder();
    expect(frame.shoulderSide).toBe(-1);
    frames(30);
    const leftShoulderPos = rig.seat!.view.position.clone();
    expect(leftShoulderPos.x - firstPersonPos.x).toBeLessThan(-3);
    expect(leftShoulderPos.z - firstPersonPos.z).toBeGreaterThan(12);
    expect(rig.seat!.status).toContain('· 3P-L');
    expect(rig.seat!.hintText).toContain('Z SHOULDER (L)');

    // Swap back to right shoulder cleanly.
    frame.toggleShoulder();
    expect(frame.shoulderSide).toBe(1);
    frames(30);
    expect(rig.seat!.view.position.x - firstPersonPos.x).toBeGreaterThan(3);
    expect(rig.seat!.status).toContain('· 3P-R');

    // Aim convergence point in 3P is always ahead of the mech (never behind the chassis).
    expect(rig.seat!.point.z).toBeLessThan(frame.walker.feet.z);

    // Toggling back to 1P snaps right back to cockpit eye.
    frame.toggleThirdPerson();
    expect(frame.thirdPerson).toBe(false);
    frames(2);
    expect(rig.seat!.frameHud?.external).toBe(false);
    expect(rig.seat!.frameHud?.shotRange).toBeUndefined();
    expect(rig.seat!.view.position.distanceTo(firstPersonPos)).toBeLessThan(0.2);
    expect(rig.seat!.status).not.toContain('· 3P');
    expect(rig.seat!.hintText).not.toContain('Z SHOULDER');
  });
});

describe('Pile-Driver aimed angled slam', () => {
  it('solveSlamMarker paints walkable ground along aim, clamps far targets, and falls back smoothly when aiming at sky', () => {
    const out = new THREE.Vector3();
    const feet = new THREE.Vector3(0, 8, 0);
    const origin = new THREE.Vector3(0, 12, 0);
    // Downward-forward aim hits the y = 0 floor ahead (-Z).
    const aimDown = new THREE.Vector3(0, -0.5, -0.866).normalize();
    expect(solveSlamMarker(physics, origin, aimDown, feet, out)).toBe(true);
    expect(out.y).toBeCloseTo(0, 1);
    expect(out.z).toBeLessThan(-10);
    // Far aim gets clamped within maxHoriz (25 m test limit).
    expect(solveSlamMarker(physics, origin, new THREE.Vector3(0, -0.05, -0.998).normalize(), feet, out, 90, 25)).toBe(true);
    expect(Math.hypot(out.x - feet.x, out.z - feet.z)).toBeLessThanOrEqual(25.1);
    // Aiming into open sky projects down onto reachable floor ahead instead of failing.
    expect(solveSlamMarker(physics, origin, new THREE.Vector3(0, 0.7, -0.714).normalize(), feet, out, 58, 42)).toBe(true);
    expect(out.y).toBeCloseTo(0, 1);
    expect(out.z).toBeLessThan(-10);
  });

  it('holds C/Ctrl mid-air with Pile-Driver legs to paint target and hover-brake, then releases to angled dive-slam forward', () => {
    const heavyKit = fitPart(defaultLoadout(), 'legsHeavy');
    frame.board(new THREE.Vector3(0, 0, 0), 0, Infinity, false, heavyKit);
    expect(rig.seat!.hintText).toContain('AIM SLAM');

    // Lift off with jump jets.
    keys.down.add('jump');
    frames(35);
    keys.down.delete('jump');
    expect(frame.walker.grounded).toBe(false);
    expect(frame.walker.clearance()).toBeGreaterThan(1.2);

    // Pitch slightly downward so crosshair aims at the floor ahead, then hold C/Ctrl ('slide').
    rig.seat!.pitch = -0.35;
    keys.down.add('slide');
    keys.pressed.add('slide');
    frames(1);
    keys.pressed.clear();
    frames(14);
    expect(frame.slamAiming).toBe(true);
    expect(frame.walker.stomping).toBe(false);
    expect(frame.slamTarget.z).toBeLessThan(-5);
    expect(rig.seat!.status).toContain('SLAM LOCKED');

    // Release C/Ctrl to rocket diagonally into the painted ground target.
    const paintedZ = frame.slamTarget.z;
    keys.down.delete('slide');
    frames(1);
    expect(frame.slamAiming).toBe(false);
    expect(frame.walker.stomping).toBe(true);
    expect(frame.walker.stompTargeted).toBe(true);

    // Advance until touchdown; mech should land well forward toward the painted target.
    for (let i = 0; i < 90 && !frame.walker.grounded; i++) frames(1);
    expect(frame.walker.grounded).toBe(true);
    expect(frame.walker.stompTargeted).toBe(false);
    expect(frame.walker.feet.z).toBeLessThan(-4);
    expect(Math.abs(frame.walker.feet.z - paintedZ)).toBeLessThan(6);
  });
});

