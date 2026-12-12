// node tools/shot.mjs --url '/?map=range' --w 1080 --h 780 --script tools/scripts/face-detail.mjs --timeout 240 --out tools/out/face-detail/test.png
// Real skin contacts on held poses, with the face chains stepped at 60 Hz. MOVIE=1 saves a 30 fps sequence.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
// CRANIAL=1 adds the comparison sequence. The split-colour test card is behind
// the fourth actor and moves across the opening in the movie.
const cranial = !!process.env.CRANIAL;
// MOTION=1 plays the stacked wounds and controlled head roll at half speed.
const motion = !!process.env.MOTION;
// VARIANTS=1 inspects the moving pieces and both stages of a follow-up hit.
const variants = !!process.env.VARIANTS;
const scenes = variants ? ['bridge', 'arch', 'hinge', 'cheek', 'lateral', 'stacked'] :
  motion ? ['stack','single','spill','release'] : cranial ? ['teeth','tongue','eyes','through','crown','side','progression'] : ['eye', 'teeth', 'jaw', 'tongue', 'vault', 'combo'];
export default async function capture(page, h) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const info = await page.evaluate(async ({cranial, motion, variants, scenes}) => {
    const three = performance.getEntriesByType('resource').find(e => e.name.includes('/deps/three.js?'));
    const T = cranial ? await import(/* @vite-ignore */ three?.name ?? '/node_modules/.vite/deps/three.js') : null;
    const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render;
    const V = ctx.player.position.constructor;
    r.dynamicResolution.enabled = false;
    r.viewScene.visible = false;
    lab.settings.overlay = false;
    const canvas = document.querySelector('canvas#game');
    ctx.enemies.reset();
    const models = variants ? ['trooper', 'trooper', 'trooper', 'gunner', 'trooper', 'trooper'] :
      motion ? scenes.map(() => 'trooper') : cranial ? ['gunner','husk','trooper','gunner','trooper','gunner','trooper'] : ['trooper', 'gunner', 'trooper', 'husk', 'gunner', 'trooper'];
    const actors = models.map((id, i) =>
      lab.spawner.place(id, new V(motion ? i * 2 - 1 : (cranial && i < 2 ? 1 - i : i) * 2 - 5, 0, 2), 'off'));
    for (let i = 0; i < 16; i++) await new Promise(requestAnimationFrame);
    for (const e of actors) {
      e.char.shedHeadgear([]);
      e.char.setLod(0);
    }
    game.frame = () => {};
    const card = cranial ? new T.Group() : null;
    if (cranial) {
      for (const side of [-1, 1]) {
        const patch = new T.Mesh(new T.PlaneGeometry(.5, .56), new T.MeshBasicMaterial({color:side < 0 ? 0x13f2cc : 0xffb444, side:T.DoubleSide}));
        patch.position.x = side * .25;
        card.add(patch);
      }
      r.scene.add(card);
    }
    const start = ctx.time.elapsed;
    const rest = actors.map(e => e.char.bones[4].quaternion.clone());
    const roots = actors.map(e => ({p:e.char.root.position.clone(),q:e.char.root.quaternion.clone()}));
    window.faceFrame = (i, n, fire, angle) => {
      const e = actors[i], c = e.char, b = c.bones[4], f = c.faceFit;
      b.quaternion.copy(rest[i]);
      const roll = Math.min(1, Math.max(0, (n - 37) / 44));
      if (motion && i === 2) {
        c.root.position.copy(roots[i].p);
        c.root.quaternion.copy(roots[i].q);
        const pivot = b.getWorldPosition(new V());
        c.root.rotateZ(-1.46 * roll * roll * (3 - 2 * roll));
        c.root.position.add(pivot.sub(b.getWorldPosition(new V())));
      } else b.rotateZ(Math.sin(n * 0.092) * Math.min(1, n / 14) * 0.24);
      c.root.updateMatrixWorld(true);
      const local = (x, y, z) => new V(x, y, z).applyMatrix4(b.matrixWorld);
      const center = i === 4 ? local(0, f.eyeY + 0.029, -0.05) : local(0, f.eyeY - 0.029, 0.04);
      const cam = r.camera;
      cam.position.copy(local(0.64 * Math.sin(angle), f.eyeY + (i === 4 ? 0.16 : -0.018), 0.04 + 0.64 * Math.cos(angle)));
      if (variants) {
        center.copy(local(0, f.eyeY - (i === 4 ? -0.024 : 0.04), 0.04));
        cam.position.copy(local(.655 * Math.sin(angle), f.eyeY + (i === 4 ? 0.32 : i === 5 ? 0.105 : -0.036), 0.04 + .655 * Math.cos(angle)));
      } else if (motion) {
        center.copy(local(0, f.eyeY + (i === 2 ? .028 : .006), .032));
        cam.position.copy(local(.57 * Math.sin(angle), f.eyeY + (i === 2 ? .31 : .169), .032 + .57 * Math.cos(angle)));
      } else if (cranial) {
        card.visible = i === 3;
        if (i === 3) {
          const x = 0.006, y = f.eyeY + 0.038;
          center.copy(local(x, y, 0));
          cam.position.copy(local(x + 0.53 * Math.sin(angle), y, 0.53 * Math.cos(angle)));
          card.position.copy(local(x + 0.075 * Math.sin(n * 0.165), y, -0.24));
          b.getWorldQuaternion(card.quaternion);
        } else {
          center.copy(local(0, f.eyeY + (i >= 4 ? 0.023 : -0.035), 0.04));
          cam.position.copy(local(.59 * Math.sin(angle), f.eyeY + (i >= 4 ? .30 : -.02), .04 + .59 * Math.cos(angle)));
        }
      }
      cam.fov = 34; cam.updateProjectionMatrix(); cam.lookAt(center); cam.updateMatrixWorld();
      // Keep transient deformation and the strand solver on the same clock, including
      // on machines where reading a single canvas takes longer than a simulation tick.
      const time = n < 0 ? Number(fire !== 1) : n / (motion ? 60 : 30);
      ctx.time.elapsed = start + i * 4 + time;
      ctx.time.frame++;
      let contact;
      if (fire) {
        const [x,y,source] = (variants ? [
          [0, f.mouthY + .037, 'harrow'],
          [.029, f.mouthY - .016, 'smg'],
          [fire === 1 ? .043 : -.035, f.mouthY - .017, 'awl'],
          [.052, f.mouthY + .032, 'awl'],
          [.057, f.eyeY + .043, 'furrow'],
          fire === 1 ? [.012, f.eyeY + .068, 'awl'] : fire === 2 ? [0, f.eyeY, 'awl'] : [-.031, f.mouthY - .018, 'awl'],
        ] : motion ? [
          fire === 2 ? [0, f.eyeY, 'awl'] : [.012, f.eyeY + .068, 'awl'],
          [0, f.eyeY + .002, 'awl'], [.012, f.eyeY + .068, 'awl'],
          [.012, f.eyeY + .068, fire===2 ? 'harrow' : 'awl']
        ] : cranial ? [
          [0,f.mouthY + 0.004,'harrow'], [0, f.mouthY,'awl'], [0,f.eyeY,'awl'],
          [.006, f.eyeY+.038,'awl'], [.012, f.eyeY+.068,'awl'], [.055, f.eyeY+.037,'furrow'],
          fire===2 ? [.057, f.eyeY+.037,'furrow'] : [-.015, f.eyeY+.069,'awl']
        ] : [
          [f.eyeX, f.eyeY, 'harrow'], [0, f.mouthY + 0.008, 'harrow'], [0, f.mouthY - 0.017, 'awl'],
          [0, f.mouthY, 'awl'], [0.03, f.eyeY + 0.052, 'harrow'],
          fire === 2 ? [0, f.mouthY - 0.016, 'awl'] : [-f.eyeX, f.eyeY, 'harrow']
        ])[i];
        const origin = local(x, y, 1), dir = local(x, y, 0).sub(origin).normalize();
        if (motion && i === 1) {
          origin.copy(local(x, y, .129));
          dir.copy(local(x, y + .66, -.871)).sub(origin).normalize();
          origin.addScaledVector(dir, -.62);
        }
        if (motion && i === 3 && fire === 2) {
          const site = ctx.gore.faces.snapshot(c).flaps[0];
          dir.copy(site.outward).negate().transformDirection(b.matrixWorld);
          origin.copy(site.root).applyMatrix4(b.matrixWorld).addScaledVector(dir, -.62);
        }
        const hit = ctx.gore.raycastCharacter(c, origin, dir, 2, true);
        if (hit?.bone !== 4) throw Error('Expected a head contact for ' + i);
        contact = [hit.bone, hit.surface?.part, b.worldToLocal(hit.point.clone()).toArray()];
        ctx.gore.wound(c, {source, type: 'bullet', amount: 80, bone: hit.bone, region: hit.region,
          point: hit.point.clone(), dir, force: 0, surface: hit.surface}, 1);
      }
      const steps = motion ? 1 : n === -1 ? 45 : 2;
      if (n === -1) ctx.time.elapsed += steps / 60;
      for (let j = 0; j < steps; j++) {
        ctx.gore.faces.update(1 / 60, () => false);
        if (!motion && !variants) continue;
        ctx.physics.step(1 / 60);
        ctx.gore.chunks.update(1 / 60);
        ctx.gore.sliced.update(1 / 60);
      }
      // Keep large free pieces out of the inspection camera. See the live ragdoll take.
      for (const piece of ctx.gore.sliced.halves) piece.mesh.visible = motion && piece.mesh.geometry.hasAttribute('aRest');
      r.render();
      return { jpg: canvas.toDataURL('image/jpeg', 0.96).split(',')[1], contact, spilled:ctx.gore.faces.snapshot(c)?.spilled,
        hinge: ctx.gore.faces.snapshot(c)?.hinge, missing: c.missingTeeth, chipped: c.chippedTeeth, cuts: ctx.gore.faces.snapshot(c)?.cuts,
        visible: b.getObjectByName('wound:face')?.children.map(o => o.name), gone: c.organsGone };
    };
    return actors.map(e => e.char.faceFit);
  }, {cranial, motion, variants, scenes});
  const result = [];
  let index = 0;
  for (const [i, name] of scenes.entries()) {
    const frame = async (n, fire, angle, suffix) => {
      const {jpg, ...data} = await page.evaluate(args => window.faceFrame(...args), [i, n, fire, angle]);
      if (fire || (motion && suffix)) result.push({ name, n, ...data });
      const bytes = Buffer.from(jpg, 'base64');
      if (suffix) writeFileSync(join(h.outDir, name + suffix + '.jpg'), bytes);
      if (process.env.MOVIE) writeFileSync(join(h.outDir, String(index++).padStart(4, '0') + '.jpg'), bytes);
    };
    const a = cranial ? [0.03,0.07,0.05,0,0.38,0.69,0.46][i] : i === 4 ? Math.PI - 0.25 : 0.16;
    const combo = cranial ? i === 6 : i === 5;
    const travel = cranial && i === 3 ? 0.086 : i === 4 ? 0.32 : 0.46;
    if (variants) {
      const angle = [0, .24, -.12, .36, .53, .11][i];
      const times = i === 5 ? [9, 36, 65] : i === 1 || i === 2 ? [9, 54] : [9];
      if (process.env.MOVIE) {
        for (let n = 0; n < 96; n++) await frame(n, times.indexOf(n) + 1,
          angle + .31 * Math.sin(n * .061), [22, 45, 81].includes(n) ? '-' + n : '');
      } else {
        for (let j = 1; j <= times.length; j++) await frame(-1, j, angle, '-' + j);
        await frame(-1, 0, angle + .48, '-side');
      }
    } else if (motion) {
      for (let n = 0; n < 120; n++) await frame(n, n === 10 ? 1 : (i === 0 || i === 3) && n === 56 ? 2 : 0,
        (i === 2 ? .3 : i === 3 ? .74 : .14) + .24 * Math.sin(n * .058), [27,48,73,84,95,116].includes(n) ? '-' + n : '');
    } else if (process.env.MOVIE) {
      for (let n = 0; n < 80; n++) await frame(n, n === 10 ? 1 : combo && n === 36 ? 2 : 0,
        a + travel * Math.sin(n * Math.PI / 40), n === 42 ? '-front' : n === 66 ? '-side' : '');
    } else {
      await frame(-1, 1, a, combo ? '-first' : '-front');
      if (combo) await frame(-1, 2, a, '-front');
      await frame(-1, 0, a + 0.64, '-side');
    }
  }
  return {info, result};
}
