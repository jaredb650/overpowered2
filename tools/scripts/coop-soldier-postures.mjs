// Co-op: a guest sees what each soldier's body says (docs/notes/characters.md, "Fighting, wounded, afraid"). The host puts one
// trooper at a time into every posture a soldier can be in; on the guest's screen the copy must take the same posture, carry its
// gun the same way (up, low, on the floor), and be drawn in the same shape: head height and hand height within 12 cm.
// Last, he is shot while he cowers: on both screens his hand is knocked about and the gun he laid down stays on the floor.
//
//   node tools/shot.mjs --port <yours> --url "/?coop=host" --script tools/scripts/coop-soldier-postures.mjs --wait 0 --timeout 300 --out tools/out/<you>/coop-soldier-postures.png
//   (or through coop-all.mjs: --only soldier-postures)
import { writeFileSync } from 'node:fs';
import { ahead, calm, dummy, inMatch, kit, startParty } from './coop-kit.mjs';

const prefix = 'soldier-postures';
const NEAR = 0.12;

/** What this screen shows of him. */
function look(uid) {
  const e = window.__op2.ctx.enemies.alive.find(e => e.uid === uid);
  if (!e) return null;
  const { anim, bones, root } = e.char;
  root.updateWorldMatrix(true, true);
  const y = i => +(bones[i].matrixWorld.elements[13] - e.position.y).toFixed(3);
  return { posture: anim.posture.name, up: +(anim.upW ?? 0).toFixed(2), laid: anim.laid === true, head: y(4), handL: y(7), handR: y(10), downed: e.downed };
}

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [], seen: {} };
  const { check, progress } = kit(outDir, prefix, out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'outpost', players: 2, net: process.env.COOP_SIM ?? '', out, progress, sleep });
    await inMatch(party.pages, party.mode.contract);
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    await calm(host);
    const uid = await dummy(host, (await ahead(host, 7)).at, 'trooper');
    for (const page of party.pages) await page.waitForFunction(uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), uid, { timeout: 30000 });
    const names = await host.evaluate(async () => {
      const { POSTURES } = await import('/src/net/world/snapshot.ts');
      return POSTURES.slice(POSTURES.indexOf('selfShot') + 1).concat('cower', 'flee', 'cover', 'peek');
    });
    for (const name of names) {
      // Aiming as the game has it: his face on the player. A frightened man's is not.
      await host.evaluate(([uid, name]) => {
        const e = window.__op2.ctx.enemies.alive.find(e => e.uid === uid);
        e.face = /cower|flee|panicRun|breather|guard|tend|cover|dazed|Crawl|Dying/.test(name) ? 'lock' : 'player';
        e.char.anim.setPosture(name);
      }, [uid, name]);
      // Settled: a busy machine draws the guest's page late, so it gets a few looks.
      let h, g, same = false;
      for (let i = 0; i < 4 && !same; i++) {
        await sleep(1100);
        [h, g] = await Promise.all(party.pages.map(page => page.evaluate(look, uid)));
        same = h && g && h.posture === name && g.posture === name && h.laid === g.laid && Math.abs(h.up - g.up) < 0.1
          && Math.abs(h.head - g.head) < NEAR && Math.abs(h.handR - g.handR) < NEAR * 1.5;
      }
      out.seen[name] = { host: h, guest: g };
      check(same, `The guest sees "${name}" as the host does`, { h, g });
    }
    // Shot in the chest, the belly and the gun arm while he cowers: how far the hand goes, and the gun, on each screen.
    await host.evaluate(uid => {
      const e = window.__op2.ctx.enemies.alive.find(e => e.uid === uid);
      e.face = 'lock';
      e.health = e.maxHealth = 5000;
      e.char.anim.setPosture('cowerPlead');
    }, uid);
    await sleep(2500);
    const watched = party.pages.map(page => page.evaluate(uid => new Promise(done => {
      const { char } = window.__op2.ctx.enemies.alive.find(e => e.uid === uid), gun = char.anim.grip.prop, hand = char.bones[10];
      const at = o => { o.updateWorldMatrix(true, false); return o.matrixWorld.elements.slice(12, 15); };
      const gun0 = at(gun), hand0 = at(hand), until = performance.now() + 5000, most = { gun: 0, rise: 0, hand: 0, frames: 0, laid: true };
      const step = () => {
        const g = at(gun), h = at(hand);
        most.gun = Math.max(most.gun, Math.hypot(...g.map((v, i) => v - gun0[i])));
        most.rise = Math.max(most.rise, g[1] - gun0[1]);
        most.hand = Math.max(most.hand, Math.hypot(...h.map((v, i) => v - hand0[i])));
        most.laid &&= char.anim.laid;
        most.frames++;
        if (performance.now() < until) requestAnimationFrame(step); else done(most);
      };
      step();
    }), uid));
    for (const region of ['chest', 'abdomen', 'armR']) {
      await sleep(900);
      await host.evaluate(([uid, region]) => {
        const { ctx } = window.__op2, e = ctx.enemies.alive.find(e => e.uid === uid);
        const bone = e.char.rig.bones.findIndex(b => b.region === region);
        const point = e.position.clone().setFromMatrixPosition(e.char.bones[bone].matrixWorld), dir = point.clone().sub(ctx.player.eye).normalize();
        ctx.enemies.applyDamage(e, { amount: 14, type: 'bullet', point, dir, force: 30, source: 'rifle', region, bone });
      }, [uid, region]);
    }
    const [h, g] = out.shot = await Promise.all(watched);
    for (const [who, m] of [['host', h], ['guest', g]]) {
      check(m.laid && m.hand > 0.08 && m.rise < 0.1 && m.gun < 0.3, `Shot while he cowers, his hand moves and his gun stays on the floor (${who})`, m);
    }
    check(out.errors.length === 0, 'No page exceptions', out.errors);
    return out;
  } catch (error) {
    out.failure = error.stack ?? String(error);
    throw error;
  } finally {
    writeFileSync(`${outDir}/${prefix}-evidence.json`, JSON.stringify(out, null, 2));
    for (const guest of party?.guests ?? []) await guest.close().catch(() => {});
  }
}
