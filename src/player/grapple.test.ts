import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sampleZipline, ZIPLINE_DEFAULTS } from '../campaign/deprecation/zipline';
import { GRAPPLE_ANCHORS, ZIPLINES } from '../world/map/openmind/plan';
import { Harpoon } from '../weapons/harpoon';
import { createHeadlessGame, type HeadlessGame } from './testkit/headless';
import { MOVE } from './tuning';

const V = THREE.Vector3;
const TOP = 12;
const FACE = -24;

async function course(fps: number, noClimb = false) {
  const game = await createHeadlessGame(physics => {
    const wall = physics.addStaticBox(new V(0, TOP / 2, FACE - 10), new V(10, TOP / 2, 10), null, 'concrete');
    if (noClimb) physics.markNoClimb(wall);
    physics.addStaticBox(new V(0, -0.5, 0), new V(10, 0.5, 10), null, 'concrete');
    physics.addStaticBox(new V(0, 32, -6), new V(10, 0.5, 10), null, 'metal');
  });
  return rig(game, fps);
}

function rig(game: HeadlessGame, fps: number) {
  const { player: p, ctx, input } = game;
  const hook = new Harpoon(ctx);
  Object.assign(ctx, { weapons: { harpoon: hook, occupy() { hook.cut(); } } });
  const states = new Set<string>();
  const dt = 1 / fps;
  function run(seconds: number) {
    for (let i = 0; i < Math.round(seconds * fps); i++) {
      game.frame(dt);
      states.add(p.state);
      hook.update(dt, input.isDown('fire'), false, p.eye, p.eye, p.forward);
    }
  }
  p.teleport(new V(0, 0.05, 0), 0);
  run(0.1);
  const fire = (target: THREE.Vector3) => {
    expect(hook.fire(p.eye, target.clone().sub(p.eye).normalize(), p.eye)).toBe(true);
  };
  return { ctx, p, hook, input, run, fire, states };
}

describe('Gaff cable on the real movement controller', () => {
  it.each([30, 60, 144])('catches the Deprecation rescue crane from the snapped zipline at %i fps', async fps => {
    const crane = GRAPPLE_ANCHORS.find(a => a.id === 'tower2_rescue_crane')!;
    const zip = ZIPLINES.find(z => z.id === 'canyon_zipline')!;
    const [x0, y0, z0, x1, y1, z1] = crane.beam;
    const game = await createHeadlessGame(physics => {
      physics.addStaticBox(new V(...crane.pos), new V(x1 - x0, y1 - y0, z1 - z0).multiplyScalar(0.5), null, 'metal');
    });
    const { p, input, run, fire, hook, states } = rig(game, fps);
    const snap = sampleZipline(zip.start, zip.end, zip.snapAt!);
    snap.position.y -= ZIPLINE_DEFAULTS.hangOffset;
    p.teleport(snap.position);
    p.launch(snap.direction.multiplyScalar(ZIPLINE_DEFAULTS.maxSpeed).setY(ZIPLINE_DEFAULTS.snapUpwardLift));
    run(0.12);
    input.simulate('fire', true);
    fire(new V(...crane.pos));
    run(0.2);
    expect(hook.state).toBe('anchored_wall');
    run(1);
    expect(states).toContain('mantle');
    expect(p.position.y).toBeCloseTo(y1, 1);
  });

  it('lets a moving helicopter tow the player, then boards on a full reel', async () => {
    const { p, ctx, input, run, fire, hook } = await course(60);
    const hull = new V(0, 31.5, 0);
    let boarded = -1;
    ctx.events.on('vehicle:grapple_hijack', e => { boarded = e.vehicleId; });
    Object.assign(ctx, { enemies: { vehicles: {
      resolveGrapple: () => ({ vehicleId: 7, point: hull, normal: new V(0, -1, 0), localOffset: new V() }),
      grappleAnchor: (_id: number, _offset: THREE.Vector3, out: THREE.Vector3) => { out.copy(hull); return true; },
    } } });
    fire(hull);
    run(0.4);
    const length = hook.grapple!.length;
    for (let i = 0; i < 90; i++) {
      hull.y += 0.06;
      hull.x += 0.12;
      run(1 / 60);
    }
    expect(boarded).toBe(-1);
    expect(p.position.y).toBeGreaterThan(5);
    expect(p.position.x).toBeGreaterThan(2);
    expect(hook.grapple!.length).toBe(length);
    expect(p.eye.distanceTo(hull)).toBeLessThan(length + 0.25);
    input.simulate('fire', true);
    run(0.7);
    expect(boarded).toBe(7);
    expect(hook.ropeOut).toBe(false);
  });

  it.each([30, 60, 144])('zips into a roof mantle at %i fps with no movement key', async fps => {
    const { p, input, run, fire, states, hook } = await course(fps);
    input.simulate('fire', true);
    fire(new V(0, TOP - 0.12, FACE));
    run(0.55);
    expect(p.velocity.length()).toBeGreaterThan(50);
    run(0.65);
    expect(states).toContain('mantle');
    expect(p.position.y).toBeCloseTo(TOP, 1);
    expect(p.position.z).toBeLessThan(FACE);
    expect(hook.ropeOut).toBe(false);
  });

  it('climbs from a lower anchor and continues into the mantle', async () => {
    const { p, input, run, fire, states } = await course(60);
    input.simulate('fire', true);
    fire(new V(0, TOP - 2, FACE));
    run(1.5);
    expect(states).toContain('climb');
    expect(states).toContain('mantle');
    expect(p.position.y).toBeCloseTo(TOP, 1);
  });

  it('honors a no-climb face below mantle reach', async () => {
    const { input, run, fire, states, hook } = await course(60, true);
    input.simulate('fire', true);
    fire(new V(0, TOP - 3, FACE));
    run(1.3);
    expect(states).not.toContain('climb');
    expect(states).not.toContain('mantle');
    expect(hook.ropeOut).toBe(false);
  });

  it('takes up slack after a jump off a roof without reeling or bouncing back', async () => {
    const { p, input, run, fire, hook } = await course(60);
    p.teleport(new V(0, TOP + 0.05, FACE - 1), Math.PI);
    run(0.1);
    fire(new V(0, 31.5, -12));
    run(0.3);
    const length = hook.grapple!.length;
    input.simulate('forward', true);
    input.simulate('jump', true);
    run(0.1);
    input.simulate('jump', false);
    run(0.2);
    expect(p.eye.distanceTo(hook.anchor)).toBeLessThan(length - 1);
    run(0.25);
    input.simulate('forward', false);
    run(1.1);
    expect(p.position.z).toBeGreaterThan(FACE + 5);
    expect(p.position.y).toBeLessThan(TOP);
    expect(hook.grapple!.length).toBe(length);
    expect(p.eye.distanceTo(hook.anchor)).toBeCloseTo(length, 2);
    expect(p.velocity.z).toBeGreaterThan(5);
  });

  it.each([30, 60, 144])('coasts through a partial reel release and swings on the same line at %i fps', async fps => {
    const game = await createHeadlessGame(physics => {
      physics.addStaticBox(new V(0, -0.5, 0), new V(5, 0.5, 4), null, 'concrete');
      physics.addStaticBox(new V(0, 10, -28), new V(10, 0.6, 0.6), null, 'metal');
    });
    const { p, input, run, fire, hook } = rig(game, fps);
    input.simulate('fire', true);
    fire(new V(0, 10, -28));
    run(0.6);
    const launch = p.velocity.clone();
    expect(launch.z).toBeLessThan(-50);
    const before = hook.grapple!.length;
    input.simulate('fire', false);
    run(0.1);
    const length = hook.grapple!.length;
    expect(p.velocity.z).toBeCloseTo(launch.z, 3);
    // The spool finishes the last tick of actual travel on release.
    expect(length).toBeLessThanOrEqual(before);
    expect(length).toBeGreaterThan(before - 1);
    expect(p.eye.distanceTo(hook.anchor)).toBeLessThan(length - 4);
    run(0.2);
    expect(p.position.z).toBeLessThan(hook.anchor.z);
    expect(p.velocity.z).toBeCloseTo(launch.z, 3);
    // The line catches on the far side and gravity swings us back under the beam.
    run(1);
    expect(hook.grapple!.length).toBe(length);
    expect(p.eye.distanceTo(hook.anchor)).toBeCloseTo(length, 2);
    expect(p.velocity.z).toBeGreaterThan(5);
  });

  it.each([30, 120])('holds a shortened line, pumps sideways and cuts at speed at %i fps', async fps => {
    const { p, input, run, fire, hook } = await course(fps);
    input.simulate('fire', true);
    fire(new V(0, 31.5, 0));
    run(0.6);
    input.simulate('fire', false);
    run(0.1);
    const length = hook.grapple!.length;
    expect(length).toBeGreaterThan(8);
    expect(length).toBeLessThan(23);
    // The upward launch now coasts to the ceiling before falling back onto the line.
    run(1.5);
    expect(p.eye.distanceTo(hook.anchor)).toBeCloseTo(length, 2);
    input.simulate('right', true);
    run(0.6);
    expect(p.velocity.x).toBeGreaterThan(10);
    expect(hook.grapple!.length).toBe(length);
    expect(p.eye.distanceTo(hook.anchor)).toBeCloseTo(length, 2);
    const v = p.velocity.clone();
    hook.cut();
    input.simulate('right', false);
    run(0.1);
    expect(p.velocity.x).toBeCloseTo(v.x, 4);
    expect(p.velocity.y).toBeCloseTo(v.y - MOVE.gravity * 0.1, 3);
  });
});
