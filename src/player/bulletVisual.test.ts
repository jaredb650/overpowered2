import { Box3, Mesh, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../weapons/data';
import { moddedDef } from '../weapons/mods';
import { BulletCam } from './bulletCam';
import { rounds } from './bulletVisual';
import { models, shapeOf, ShotVisual, type Shape } from './shotVisual';

const from = new Vector3(0, 1.5, 0);
const point = new Vector3(0, 1.5, -16);
const dir = new Vector3(0, 0, -1);

describe('bullet cam calibers', () => {
  it('covers every gun that fires a bullet, stake or shell', () => {
    const guns = Object.values(WEAPONS).filter(w => w.round === 'stake' || w.round === 'shell'
      || (!w.round && !w.bellows && ['auto', 'semi', 'spin'].includes(w.mode)));
    expect(Object.fromEntries(guns.map(w => [w.id, shapeOf(w)]))).toEqual({
      smg: 'pistol', rivet: 'pistol', sprig: 'pistol', tacker: 'compact', autoraffica: 'subsonic',
      judge: 'revolver', ultramag: 'magnum', gimlet: 'carbine', flail: 'carbine', shear: 'hyperburst',
      harrow: 'rifle', buzzsaw: 'rotary', metalstorm: 'stacked', furrow: 'service', awl: 'heavy',
      piledriver: 'heavy', bodkin: 'bodkin', sabot: 'sabot', auger: 'auger',
      shotgun: 'pellet', billhook: 'pellet', thresher: 'pellet', deuce: 'pellet', mattock: 'pellet',
      autocannon: 'shell', howitzer: 'howitzer', stakegun: 'stake', gaff: 'spear',
    });
  });

  it('keeps the fitted chamber even when a mod changes the tracer or muzzle', () => {
    expect(shapeOf(moddedDef('awl', new Set(['awl50', 'awlCan', 'awlHp'])))).toBe('fifty');
    expect(shapeOf(moddedDef('buzzsaw', new Set(['trommel12'])))).toBe('heavy');
    expect(shapeOf(moddedDef('ultramag', new Set(['ultramagHyper', 'ultramagCan'])))).toBe('ghost');
    expect(shapeOf(moddedDef('tacker', new Set(['tackerNeedle'])))).toBe('needle');
    expect(shapeOf(moddedDef('bodkin', new Set(['bodkinTungsten'])))).toBe('bodkinTungsten');
    expect(shapeOf(moddedDef('auger', new Set(['augerTungsten'])))).toBe('tungsten');
    expect(shapeOf(moddedDef('auger', new Set(['augerScab'])))).toBe('scab');
    expect(shapeOf(moddedDef('autocannon', new Set(['autocannonFlak'])))).toBe('flak');
  });

  it('keeps the Hyper Mag core through ammo and muzzle changes, cooling only the suppressed version', () => {
    for (const muzzle of [null, 'ultramagCan', 'ultramagComp'] as const) {
      const def = moddedDef('ultramag', new Set(['ultramagHyper', 'ultramagHp', ...(muzzle ? [muzzle] : [])]));
      const kind = shapeOf(def);
      expect(kind).toBe(muzzle === 'ultramagCan' ? 'ghost' : 'hyper');
      const body = models[kind].build(def.load);
      const core = body.getObjectByName('bullet.hyperCore') as Mesh;
      expect(core).toBeDefined();
      expect(core.material).toMatchObject({ emissive: { r: muzzle === 'ultramagCan' ? 0 : 1 } });
      expect(models[kind].length).toBeGreaterThan(rounds.magnum.length);
    }
    expect(rounds.magnum.build().getObjectByName('bullet.hyperCore')).toBeUndefined();
  });

  it('keeps small pistol rounds blunt and rifle rounds pointed', () => {
    for (const kind of ['compact', 'pistol', 'subsonic', 'magnum', 'revolver', 'carbine', 'rifle', 'heavy'] as const) {
      const model = rounds[kind];
      const pos = (model.build().children[0] as Mesh).geometry.getAttribute('position');
      let shoulder = 0, width = 0;
      for (let i = 0; i < pos.count; i++) {
        const r = Math.hypot(pos.getX(i), pos.getY(i));
        width = Math.max(width, r);
        if (pos.getZ(i) > -model.length * 0.12) shoulder = Math.max(shoulder, r);
      }
      expect(shoulder / width > 0.5, kind).toBe(['compact', 'pistol', 'subsonic', 'magnum', 'revolver'].includes(kind));
    }
  });

  it('keeps different loads separate in the replay pool and the same burst', () => {
    const visual = new ShotVisual();
    const cam = BulletCam.replay(from, point, dir, models.rifle, () => true)!;
    const ball = visual.place('rifle', cam, [], 0);
    const hollow = visual.place('rifle', cam, [], 0, 'hp');
    expect(hollow).not.toBe(ball);
    expect(visual.place('rifle', cam, [], 0)).toBe(ball);
    const shot = { kind: 'rifle' as const, dir, origin: from, stop: 16, plane: 16, launch: 0 };
    const salvo = visual.follow([shot, { ...shot, finish: 'hp' }, shot], 0.2);
    expect(salvo.children).toHaveLength(2);
    expect(salvo.children[0].children[0]).toMatchObject({ count: 2 });
    expect(salvo.children[1].children[0]).toMatchObject({ count: 1 });
  });

  it('shows a clear size progression in the opening shot', () => {
    const lens = new PerspectiveCamera(38, 16 / 9, 0.1, 3600);
    function width(kind: Shape) {
      const cam = BulletCam.replay(from, point, dir, models[kind], () => true)!;
      lens.position.copy(cam.eye);
      lens.lookAt(cam.look);
      lens.updateMatrixWorld();
      const heel = cam.bullet.clone().addScaledVector(cam.tangent, -models[kind].length);
      return Math.abs(heel.project(lens).x - cam.bullet.clone().project(lens).x);
    }
    expect(width('pistol')).toBeLessThan(width('carbine'));
    expect(width('carbine')).toBeLessThan(width('rifle') * 0.7);
    expect(width('heavy')).toBeGreaterThan(width('rifle') * 1.3);
    expect(width('fifty')).toBeGreaterThan(width('heavy'));
    expect(width('auger')).toBeGreaterThan(width('fifty'));
    expect(width('sabot')).toBeGreaterThan(width('bodkin') * 1.4);
  });

  it.each(Object.keys(models) as Shape[])('frames the whole %s through the cut and lands its tip exactly', kind => {
    const model = models[kind];
    const cam = BulletCam.replay(from, point, dir, model, () => true)!;
    const lens = new PerspectiveCamera(38, 4 / 3, 0.1, 3600);
    const body = model.build();
    const bounds = new Box3().setFromObject(body, true);
    expect(bounds.max.z).toBeCloseTo(0, 5);
    expect(bounds.min.z).toBeCloseTo(-model.length, 4);
    const visual = new ShotVisual();
    const vertex = new Vector3();
    let extent = 0;
    for (const t of [0, cam.cut * 0.5, cam.cut * 0.7, cam.cut - 0.001, cam.cut, cam.contact - 0.1, cam.contact]) {
      cam.sample(t);
      lens.position.copy(cam.eye);
      lens.lookAt(cam.look);
      lens.fov = cam.fov;
      lens.updateProjectionMatrix();
      lens.updateMatrixWorld();
      const group = visual.place(kind, cam, [], t);
      group.updateMatrixWorld();
      group.traverse(mesh => {
        if (!(mesh instanceof Mesh) || mesh.name === 'bullet.vapor') return;
        const pos = mesh.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          vertex.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).project(lens);
          extent = Math.max(extent, Math.abs(vertex.x), Math.abs(vertex.y), Math.abs(vertex.z));
        }
      });
      if (t === cam.contact) expect(group.position.distanceTo(point)).toBeCloseTo(0, 6);
    }
    expect(extent).toBeLessThan(1);
  });
});
