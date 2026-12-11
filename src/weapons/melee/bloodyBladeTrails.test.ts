import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SlashLayer } from '../../fx/layers/slashes';
import { makeUniforms } from '../../fx/layers/shared';
import { bladeTrail, type TrailSource } from '../viewmodels/models/sword';
import { STEEL_TRAIL, SwordSmear, setSteelSmearStyle } from '../viewmodels/models/swordSmear';
import { computeSlashBloodAt, type ActiveSlash } from './Melee';

describe('SlashLayer split clean-to-bloody arc trails', () => {
  it('defaults new slashes to clean (aS.w >= 1.5), stains from entry onward, keeps earliest hit, and survives compaction', () => {
    const scene = new THREE.Scene();
    const layer = new SlashLayer(scene, makeUniforms(), 8);
    const mat = layer.ring.object.material as THREE.ShaderMaterial;
    expect(mat.blending).toBe(THREE.CustomBlending);
    expect(mat.blendSrc).toBe(THREE.OneFactor);
    expect(mat.blendDst).toBe(THREE.OneMinusSrcAlphaFactor);

    const c = new THREE.Vector3(0, 1.5, 0);
    const start = new THREE.Vector3(-1, 0, 0);
    const perp = new THREE.Vector3(0, 0, -1);
    const color = { r: 0.9, g: 0.95, b: 1.0 };

    // Slot 0 expires early; slot 1 stays alive and gets compacted into slot 0 on sync.
    const tagExpired = layer.add(c, start, perp, 2.5, 2.4, color, 0.3, 0, 0.05, 0.5, 0.4, 3.0);
    const tagLive = layer.add(c, start, perp, 2.5, 2.4, color, 0.3, 0, 0.30, 0.5, 0.4, 3.0);
    expect(tagExpired).toBeGreaterThan(0);
    expect(tagLive).toBeGreaterThan(tagExpired);

    // Before any hit, both records are clean (aS.w = 2).
    expect(layer.ring.data[19]).toBe(2);
    expect(layer.ring.data[20 + 19]).toBe(2);

    // Advance past slot 0's death so compaction moves slot 1 into slot 0.
    layer.sync(0.10);
    expect(layer.ring.highCount).toBe(1);
    expect(layer.ring.data[19]).toBe(2);

    // Staining tagLive updates the compacted slot 0.
    layer.stain(tagLive, 0.48);
    expect(layer.ring.data[19]).toBeCloseTo(0.48, 5);

    // A later hit further along the arc does NOT push bloodAt backward; an earlier hit pulls it earlier.
    layer.stain(tagLive, 0.72);
    expect(layer.ring.data[19]).toBeCloseTo(0.48, 5);
    layer.stain(tagLive, 0.25);
    expect(layer.ring.data[19]).toBeCloseTo(0.25, 5);

    // Staining an already-expired tag is a safe no-op.
    layer.stain(tagExpired, 0.1);
    expect(layer.ring.data[19]).toBeCloseTo(0.25, 5);
  });
});

describe('computeSlashBloodAt', () => {
  const makeDirectionalSlash = (): ActiveSlash => {
    const center = new THREE.Vector3(0, 1.6, 0.3);
    const reach = new THREE.Vector3(0, 0, -1);
    const sweep = new THREE.Vector3(1, 0, 0);
    const arc = 2.3;
    const half = arc / 2;
    const start = reach.clone().multiplyScalar(Math.cos(half)).addScaledVector(sweep, -Math.sin(half));
    const normal = new THREE.Vector3().crossVectors(reach, sweep);
    const perp = new THREE.Vector3().crossVectors(normal, start).normalize();
    return { handle: 1, center, reach, sweep, start, perp, arc, radius: 2.5 };
  };

  it('splits centered hits roughly half white / half bloody, and shifts cleanly for left/right targets', () => {
    const s = makeDirectionalSlash();

    const centered = computeSlashBloodAt(s, new THREE.Vector3(0, 1.4, -1.8));
    expect(centered).toBeGreaterThan(0.40);
    expect(centered).toBeLessThan(0.50);

    const earlyApproach = computeSlashBloodAt(s, new THREE.Vector3(-0.9, 1.4, -1.6));
    expect(earlyApproach).toBeLessThan(centered - 0.12);
    expect(earlyApproach).toBeGreaterThan(0.15);

    const lateFollow = computeSlashBloodAt(s, new THREE.Vector3(0.9, 1.4, -1.6));
    expect(lateFollow).toBeGreaterThan(centered + 0.12);
    expect(lateFollow).toBeLessThan(0.82);
  });

  it('computes forward arc fraction on a full-circle tornado sweep', () => {
    const start = new THREE.Vector3(0, 0, -1);
    const perp = new THREE.Vector3(-1, 0, 0); // UP x (0, 0, -1) = (-1, 0, 0)
    const tornado: ActiveSlash = {
      handle: 2,
      center: new THREE.Vector3(0, 0.6, 0),
      reach: start.clone(),
      sweep: perp.clone(),
      start,
      perp,
      arc: Math.PI * 2,
      radius: 2.7,
    };
    // Target 90 degrees along the sweep -> ~0.25 minus small entry bias.
    const quarter = computeSlashBloodAt(tornado, new THREE.Vector3(-2.0, 0.6, 0));
    expect(quarter).toBeGreaterThan(0.18);
    expect(quarter).toBeLessThan(0.26);
  });
});

describe('SwordSmear per-sample clean-to-bloody ribbon', () => {
  it('keeps pre-contact samples clean (aBlood = 0) and marks post-contact samples bloody (aBlood = 1) in the same ribbon', () => {
    const clock = { t: 0 };
    const bladeObj = new THREE.Group();
    const smear = new SwordSmear(
      [{ obj: bladeObj, root: new THREE.Vector3(0, 0, -0.1), tip: new THREE.Vector3(0, 0, -1.0) }],
      clock,
    );
    const scene = new THREE.Scene();
    scene.add(bladeObj);
    scene.add(smear.group);
    const cam = new THREE.PerspectiveCamera();
    cam.updateMatrixWorld();

    const ribbon = smear.group.getObjectByName('bladeTrail') as THREE.Mesh;
    const renderStep = (t: number, rotY: number, blood: number) => {
      clock.t = t;
      bladeObj.rotation.y = rotY;
      bladeObj.updateMatrixWorld(true);
      setSteelSmearStyle('light', 0.6, blood);
      smear.follow(STEEL_TRAIL);
      ribbon.onBeforeRender({} as THREE.WebGLRenderer, scene, cam, ribbon.geometry, ribbon.material as THREE.Material, null as unknown as THREE.Group);
    };

    // Two fast pre-entry frames (clean white/steel).
    renderStep(0.010, -0.7, 0);
    renderStep(0.025, -0.25, 0);
    // Contact occurs: two post-entry frames (bloody), even slowed down by hit-drag.
    renderStep(0.045, 0.05, 1);
    renderStep(0.065, 0.45, 1);

    const drawCount = ribbon.geometry.drawRange.count;
    expect(drawCount).toBeGreaterThan(0);
    const liveSamples = drawCount / 6 + 1;
    const bAttr = ribbon.geometry.getAttribute('aBlood') as THREE.BufferAttribute;

    // Newest samples (index 0) are bloody (1); oldest live samples (pre-entry) are still clean (0)!
    expect(bAttr.getX(0)).toBe(1);
    expect(bAttr.getX(1)).toBe(1);
    const oldestTipVertex = (liveSamples - 1) * 2 + 1;
    expect(bAttr.getX(oldestTipVertex)).toBe(0);
    // Both sides of each station share its sample time, independent of brightness.
    expect(bAttr.getY(0)).toBeCloseTo(0.065);
    expect(bAttr.getY(1)).toBeCloseTo(0.065);
    expect(bAttr.getY(oldestTipVertex)).toBeCloseTo(0.010);
  });
});

describe('bladeTrail per-sample clean-to-bloody prop ribbon', () => {
  it('preserves clean pre-entry samples after s.blood turns on for execution and iaido cuts', () => {
    const clock = { t: 0 };
    const bladeObj = new THREE.Group();
    const ts: TrailSource = {
      src: bladeObj,
      root: new THREE.Vector3(0, 0, -0.1),
      tip: new THREE.Vector3(0, 0, -1.0),
      life: 0.18,
      on: true,
      blood: 0,
    };
    const trail = bladeTrail(ts, clock, 32, [0.55, 0.62, 0.72]);
    const scene = new THREE.Scene();
    scene.add(bladeObj);
    scene.add(trail);
    const cam = new THREE.PerspectiveCamera();
    cam.updateMatrixWorld();

    const step = (t: number, rotY: number, blood: number) => {
      clock.t = t;
      ts.blood = blood;
      bladeObj.rotation.y = rotY;
      bladeObj.updateMatrixWorld(true);
      trail.onBeforeRender({} as THREE.WebGLRenderer, scene, cam, trail.geometry, trail.material as THREE.Material, null as unknown as THREE.Group);
    };

    // Crossing a second must not introduce a jump in the interpolated pattern.
    step(0.97, -0.6, 0);
    step(0.99, -0.2, 0);
    step(1.01, 0.2, 1);
    step(1.03, 0.6, 1);

    const drawCount = trail.geometry.drawRange.count;
    expect(drawCount).toBeGreaterThan(0);
    const liveSamples = drawCount / 6 + 1;
    expect(liveSamples).toBe(4);
    const bAttr = trail.geometry.getAttribute('aBlood') as THREE.BufferAttribute;
    // Newest 2 samples are bloody (1), oldest 2 samples before entry stay clean (0).
    expect(bAttr.getX(0)).toBe(1);
    expect(bAttr.getX(2)).toBe(1);
    expect(bAttr.getX(4)).toBe(0);
    expect(bAttr.getX(6)).toBe(0);
    expect(bAttr.getY(2) - bAttr.getY(4)).toBeCloseTo(0.02, 5);
  });
});

describe('Melee end-to-end bloody blade trail feedback', () => {
  it('stains the active crescent bloody from entry onward on steel flesh hit, and keeps misses, machines, and energy cuts clean', async () => {
    const { makeRange } = await import('../testkit');
    const r = await makeRange();

    let nextHandle = 1;
    const stains: { handle: number; bloodAt: number }[] = [];
    const contacts: string[] = [];

    const baseFx = r.ctx.fx;
    const slashFn = vi.fn(() => nextHandle++);
    const stainSlashFn = vi.fn((handle: number, bloodAt: number) => { stains.push({ handle, bloodAt }); });
    r.ctx.fx = new Proxy(baseFx, {
      get: (t, k) => (k === 'slash' ? slashFn : k === 'stainSlash' ? stainSlashFn : Reflect.get(t, k)),
    }) as typeof r.ctx.fx;
    const vm = r.ctx.viewmodel as unknown as { contact?: (k: string) => void };
    vm.contact = (k: string) => contacts.push(k);

    const setupSword = (energy: boolean) => {
      stains.length = 0;
      contacts.length = 0;
      r.reset();
      r.player.alive = true;
      r.player.position.set(0, 0, 0);
      r.player.eye.set(0, 1.6, 0);
      r.player.forward.set(0, 0, -1);
      r.player.yaw = 0;
      r.player.velocity.set(0, 0, 0);
      r.player.grounded = true;
      r.weapons.give('sword');
      r.weapons.grantMod('swordEnergy');
      r.weapons.fitMod('swordEnergy', energy);
      r.weapons.switchTo('sword');
      r.weapons.katanaSheath.state = 'drawn';
      r.run(0.5);
      stains.length = 0;
      contacts.length = 0;
    };

    const tapSlash = () => {
      r.input.simulate('fire', true);
      r.run(1 / 60, 60);
      r.input.simulate('fire', false);
      r.run(0.35, 60);
    };

    // 1. Clean miss: no stain, no contact.
    setupSword(false);
    tapSlash();
    expect(stains.length).toBe(0);
    expect(contacts.length).toBe(0);

    // 2. Steel katana slash hitting a centered fleshy enemy: stains active crescent near half-arc & reports flesh/kill contact.
    setupSword(false);
    r.enemies.add(0, -1.7, 200);
    tapSlash();
    expect(stains.length).toBeGreaterThanOrEqual(1);
    expect(stains[0]!.bloodAt).toBeGreaterThan(0.35);
    expect(stains[0]!.bloodAt).toBeLessThan(0.55);
    expect(contacts).toContain('flesh');

    // 3. Machine enemy: sparks + hard contact, NO blood stain.
    setupSword(false);
    const bot = r.enemies.add(0, -1.7, 200);
    (bot as { machine: boolean }).machine = true;
    tapSlash();
    expect(stains.length).toBe(0);
    expect(contacts).toContain('hard');

    // 4. Energy blade (vaporize): cauterizes, NO blood stain.
    setupSword(true);
    r.enemies.add(0, -1.7, 200);
    tapSlash();
    expect(stains.length).toBe(0);
  });
});
